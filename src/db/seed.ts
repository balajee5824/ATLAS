import { count, eq, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  approvalActions,
  categories,
  collectionItems,
  collections,
  connectors,
  customApps,
  documentVersions,
  documents,
  notifications,
  orgDirectory,
  orgSettings,
  prompts,
  rolloutMilestones,
  searchLogs,
  users,
} from './schema.ts';
import { ONE_CLOUD_HUB_TAXONOMY } from '../utils/taxonomy.ts';
import { isValidRole, normalizeRole } from '../utils/rbac.ts';
import { seedRichEnterpriseData } from './richSeedData.ts';
import { seedOneCloudHubStructure } from './oneCloudHubSeed.ts';
import { REAL_1CH_ORG_DIRECTORY } from '../data/orgDirectorySeed.ts';
import {
  assertOrgTreeIntegrity,
  isExcludedServiceAccount,
  validateOrgDirectoryEntries,
} from '../utils/orgChart.ts';

export const CONNECTOR_DESCRIPTIONS: Record<string, string> = {
  sharepoint:
    'Ingest SharePoint team sites, policy document libraries, and enterprise intranet pages with ACL mirroring and read-only legacy transition.',
  teams:
    'Index Teams channels, architecture threads, meeting decisions, and shared files across sales and delivery.',
  onedrive:
    'Synchronize approved OneDrive shared folders and migrate departmental decks into the official Knowledge Library.',
  outlook: 'Extract executive email threads, vendor approvals, and email attachments.',
  slack:
    'Search public and authorized private Slack channels, deal-desk decisions, and incident threads.',
  google_drive:
    'Index Google Drive shared drives, Docs, Sheets, and Slides while preserving source permissions.',
  gmail: 'Index designated enterprise mailboxes, partner threads, and compliance notices.',
  confluence: 'Synchronize engineering spaces, runbooks, RFCs, and product knowledge wikis.',
  jira: 'Index Jira epics, incident postmortems, and architecture decision tickets via REST API.',
  notion: 'Connect Notion team workspaces, product specs, and playbooks via Notion API.',
  dropbox: 'Synchronize Dropbox Business team folders and partner media assets.',
};

export function checkConnectorEnvConfigured(provider: string): boolean {
  switch (provider) {
    case 'sharepoint':
    case 'teams':
    case 'onedrive':
    case 'outlook':
      return Boolean(
        process.env.MS_GRAPH_TENANT_ID &&
          process.env.MS_GRAPH_CLIENT_ID &&
          process.env.MS_GRAPH_CLIENT_SECRET,
      );
    case 'slack':
      return Boolean(process.env.SLACK_BOT_TOKEN);
    case 'google_drive':
    case 'gmail':
      return Boolean(process.env.GOOGLE_WORKSPACE_ACCESS_TOKEN);
    case 'confluence':
      return Boolean(
        process.env.CONFLUENCE_BASE_URL &&
          process.env.CONFLUENCE_EMAIL &&
          process.env.CONFLUENCE_API_TOKEN,
      );
    case 'jira':
      return Boolean(process.env.JIRA_BASE_URL && process.env.JIRA_API_TOKEN);
    case 'notion':
      return Boolean(process.env.NOTION_API_KEY);
    case 'dropbox':
      return Boolean(process.env.DROPBOX_ACCESS_TOKEN);
    default:
      return false;
  }
}

let seededChecked = false;

export async function ensureDatabaseSeeded(): Promise<void> {
  if (seededChecked) return;

  // 0. Backfill legacy document_versions file metadata rows (schema managed via drizzle-kit push)
  await db.execute(sql`
    UPDATE document_versions dv
    SET
      file_name = COALESCE(NULLIF(dv.file_name, ''), d.file_name),
      mime_type = COALESCE(NULLIF(dv.mime_type, ''), d.mime_type),
      file_size = CASE
        WHEN COALESCE(dv.file_size, 0) > 0 THEN dv.file_size
        WHEN dv.version_number = d.current_version AND COALESCE(d.file_size, 0) > 0 THEN d.file_size
        ELSE GREATEST(octet_length(COALESCE(dv.content, '')), 1)
      END,
      storage_path = CASE
        WHEN dv.storage_path IS NOT NULL THEN dv.storage_path
        WHEN dv.version_number = d.current_version THEN d.storage_path
        ELSE NULL
      END
    FROM documents d
    WHERE dv.document_id = d.id
      AND (dv.file_name = '' OR dv.mime_type = '' OR COALESCE(dv.file_size, 0) = 0);
  `);

  // 1. Ensure exact 1CloudHub Taxonomy Categories (A-F) exist
  const catIdBySlug = new Map<string, number>();
  const existingCats = await db.select().from(categories);
  for (const c of existingCats) catIdBySlug.set(c.slug, c.id);

  for (const def of ONE_CLOUD_HUB_TAXONOMY) {
    if (!catIdBySlug.has(def.slug)) {
      const [inserted] = await db
        .insert(categories)
        .values({
          name: def.name,
          slug: def.slug,
          description: def.description,
          color: def.color,
        })
        .onConflictDoNothing()
        .returning();
      if (inserted) {
        catIdBySlug.set(def.slug, inserted.id);
      } else {
        const [found] = await db
          .select()
          .from(categories)
          .where(eq(categories.slug, def.slug))
          .limit(1);
        if (found) catIdBySlug.set(def.slug, found.id);
      }
    }
  }

  // 2. Ensure core 4-role RBAC users (Admin, Sales, Presales, Delivery) exist
  const seedUsers = [
    {
      uid: 'demo-test-admin',
      email: 'admin@1cloudhub.com',
      fullName: 'Demo Admin (Test)',
      role: 'admin',
      department: 'Operations',
      country: 'Global',
      jobTitle: 'Demo Test Administrator',
      managerUid: '',
      location: 'Global Test Sandbox',
      status: 'active',
    },
    {
      uid: 'seed-workspace-admin',
      email: 'alex.morgan@1cloudhub.com',
      fullName: 'Alex Morgan',
      role: 'admin',
      department: 'Operations',
      country: 'Singapore',
      jobTitle: 'Enterprise Workspace Administrator',
      managerUid: 'seed-content-approver',
      location: 'Singapore HQ',
      status: 'active',
    },
    {
      uid: 'seed-content-approver',
      email: 'meilin.tan@1cloudhub.com',
      fullName: 'Mei Lin Tan',
      role: 'admin',
      department: 'Executive Governance',
      country: 'Singapore',
      jobTitle: 'VP Content Governance & Strategy',
      managerUid: '',
      location: 'Singapore HQ',
      status: 'active',
    },
    {
      uid: 'seed-brand-owner',
      email: 'elena.vance@1cloudhub.com',
      fullName: 'Elena Vance',
      role: 'presales',
      department: 'Presales & Solutions',
      country: 'Global',
      jobTitle: 'Principal Presales Solutions Lead',
      managerUid: 'seed-content-approver',
      location: 'Singapore HQ',
      status: 'active',
    },
    {
      uid: 'seed-delivery-reviewer',
      email: 'marcus.chen@1cloudhub.com',
      fullName: 'Marcus Chen',
      role: 'delivery',
      department: 'Delivery',
      country: 'Singapore',
      jobTitle: 'Head of Cloud Delivery & Architecture',
      managerUid: 'seed-content-approver',
      location: 'Singapore HQ',
      status: 'active',
    },
    {
      uid: 'seed-legal-owner',
      email: 'priya.nair@1cloudhub.com',
      fullName: 'Priya Nair',
      role: 'presales',
      department: 'Legal',
      country: 'Singapore',
      jobTitle: 'General Counsel, APAC',
      managerUid: 'seed-content-approver',
      location: 'Singapore HQ',
      status: 'active',
    },
    {
      uid: 'seed-finance-owner',
      email: 'sarah.patel@1cloudhub.com',
      fullName: 'Sarah Patel',
      role: 'presales',
      department: 'Finance',
      country: 'Global',
      jobTitle: 'Commercial Finance Director',
      managerUid: 'seed-content-approver',
      location: 'Singapore HQ',
      status: 'active',
    },
    {
      uid: 'seed-country-head-ph',
      email: 'mateo.reyes@1cloudhub.com',
      fullName: 'Mateo Reyes',
      role: 'sales',
      department: 'Sales',
      country: 'Philippines',
      jobTitle: 'Enterprise Sales Director',
      managerUid: 'seed-brand-owner',
      location: 'Manila Office',
      status: 'active',
    },
    {
      uid: 'seed-country-head-id',
      email: 'rina.suryani@1cloudhub.com',
      fullName: 'Rina Suryani',
      role: 'sales',
      department: 'Sales',
      country: 'Indonesia',
      jobTitle: 'Country Sales Director, Indonesia',
      managerUid: 'seed-brand-owner',
      location: 'Jakarta Office',
      status: 'active',
    },
    {
      uid: 'seed-sales-sg',
      email: 'lucas.ng@1cloudhub.com',
      fullName: 'Lucas Ng',
      role: 'sales',
      department: 'Sales',
      country: 'Singapore',
      jobTitle: 'Enterprise Account Executive',
      managerUid: 'seed-brand-owner',
      location: 'Singapore HQ',
      status: 'active',
    },
    {
      uid: 'seed-arch-in',
      email: 'arjun.mehta@1cloudhub.com',
      fullName: 'Arjun Mehta',
      role: 'delivery',
      department: 'Delivery',
      country: 'India',
      jobTitle: 'Principal Cloud Migration Architect',
      managerUid: 'seed-delivery-reviewer',
      location: 'Bengaluru Hub',
      status: 'active',
    },
    {
      uid: 'seed-migration-my',
      email: 'hannah.lim@1cloudhub.com',
      fullName: 'Hannah Lim',
      role: 'delivery',
      department: 'Delivery',
      country: 'Malaysia',
      jobTitle: 'Cloud AI/ML Delivery Lead',
      managerUid: 'seed-delivery-reviewer',
      location: 'Kuala Lumpur Hub',
      status: 'active',
    },
  ];
  const seedTimestamp = new Date();
  for (const u of seedUsers) {
    await db
      .insert(users)
      .values({
        ...u,
        joinedAt: seedTimestamp,
        lastLoginAt: seedTimestamp,
        onboardingCompletedAt: seedTimestamp,
      })
      .onConflictDoNothing({ target: users.uid });
  }

  // Normalize any remaining legacy roles/statuses without touching pending onboarding accounts
  const allDbUsers = await db.select().from(users);
  for (const existingUser of allDbUsers) {
    const isPendingAccount =
      existingUser.status === 'pending' || existingUser.role === 'pending';
    const needsRoleNormalization = !isPendingAccount && !isValidRole(existingUser.role);
    const needsStatusNormalization = existingUser.status === 'inactive';
    const needsSeedOnboardingBackfill =
      existingUser.uid.startsWith('seed-') &&
      existingUser.status === 'active' &&
      (!existingUser.joinedAt || !existingUser.onboardingCompletedAt);
    if (
      needsRoleNormalization ||
      needsStatusNormalization ||
      needsSeedOnboardingBackfill
    ) {
      await db
        .update(users)
        .set({
          role: needsRoleNormalization
            ? normalizeRole(existingUser.role, existingUser.department)
            : existingUser.role,
          status: needsStatusNormalization ? 'deactivated' : existingUser.status,
          joinedAt:
            needsSeedOnboardingBackfill && !existingUser.joinedAt
              ? existingUser.createdAt ?? seedTimestamp
              : existingUser.joinedAt,
          onboardingCompletedAt:
            needsSeedOnboardingBackfill && !existingUser.onboardingCompletedAt
              ? existingUser.createdAt ?? seedTimestamp
              : existingUser.onboardingCompletedAt,
        })
        .where(eq(users.id, existingUser.id));
    }
  }

  // 3. Ensure Organization Settings reflect quarterly review cycle & 1CH ATLAS branding
  const existingOrg = await db
    .select()
    .from(orgSettings)
    .where(eq(orgSettings.key, 'organization'))
    .limit(1);

  if (!existingOrg.length) {
    await db
      .insert(orgSettings)
      .values({
        key: 'organization',
        value: {
          organizationName: '1CH ATLAS',
          departments: [
            'Brand/Marketing',
            'Delivery',
            'Legal',
            'Finance',
            'Sales',
            'Regional Sales',
            'Engineering',
            'Operations',
          ],
          countries: ['Global', 'Singapore', 'Philippines', 'Malaysia', 'Indonesia', 'India'],
          industries: [
            'Banking & Finance',
            'Healthcare',
            'Manufacturing',
            'Retail',
            'Insurance',
            'Cross-Industry',
          ],
          defaultReviewCycleDays: 90,
          enforceSourcePermissions: true,
          enforceApprovalBeforePublish: true,
          aiCitationStrictMode: true,
        },
      })
      .onConflictDoNothing();
  } else {
    const val = (existingOrg[0].value ?? {}) as Record<string, unknown>;
    const currentOrgName = typeof val.organizationName === 'string' ? val.organizationName : '';
    if (!currentOrgName || /knowledgehub/i.test(currentOrgName)) {
      await db
        .update(orgSettings)
        .set({ value: { ...val, organizationName: '1CH ATLAS' } })
        .where(eq(orgSettings.id, existingOrg[0].id));
    }
  }

  // 4. Seed authentic 1CloudHub governed taxonomy assets (idempotent via assetKey check)
  const existingDocs = await db.select({ id: documents.id, assetKey: documents.assetKey }).from(documents);
  const existingKeys = new Set(existingDocs.map((d) => d.assetKey).filter(Boolean));

  const masterCompanyKey = '1ch-master-company-deck';
  let masterCompanyId = existingDocs.find((d) => d.assetKey === masterCompanyKey)?.id ?? null;

  const taxonomyAssets = [
    {
      assetKey: masterCompanyKey,
      title: '1CloudHub Master Company Pitch Deck (2026 Official)',
      fileName: '1CH-Master-Company-Pitch-Deck-v4.pptx',
      folder: '/Company Pitch Deck',
      categorySlug: 'company-pitch-deck',
      subcategory: 'Master Company Pitch Deck',
      serviceLine: 'Discovery',
      dealStage: 'Awareness',
      sourceApp: 'knowledge_library',
      country: 'Global',
      industry: 'Cross-Industry',
      department: 'Brand/Marketing',
      docType: 'pitch_deck',
      ownerUid: 'seed-brand-owner',
      ownerName: 'Elena Vance',
      ownerTeam: 'Brand/Marketing',
      reviewerName: 'Elena Vance (Brand/Marketing)',
      reviewerTeam: 'Brand/Marketing',
      approverName: 'Mei Lin Tan',
      status: 'published',
      tags: ['master-deck', 'company-overview', 'official', 'brand-approved'],
      summary:
        'Single official master 1CloudHub company overview deck covering cloud transformation credentials, ASEAN & India delivery hubs, AWS/GCP partnerships, and executive value propositions.',
      content:
        '# 1CloudHub Master Company Pitch Deck (Official v4)\n\n## Core Positioning\n1CloudHub accelerates cloud discovery, migration, modernization, data lakes, managed services, and enterprise AI/ML across Singapore, Philippines, Malaysia, Indonesia, and India.\n\n## Governance Policy\n- Single Official Master maintained exclusively by Brand/Marketing.\n- Country Heads must request controlled localizations rather than editing or redistributing local copies.\n- Mandatory quarterly brand and credential review every 90 days.',
      currentVersion: 4,
      lastPublishedAt: new Date('2026-11-18T09:00:00Z'),
      nextReviewDate: '2027-02-16',
      migrationStatus: 'native',
      viewCount: 312,
      downloadCount: 148,
    },
    {
      assetKey: '1ch-solution-migration',
      title: 'Cloud Migration Solution Pitch Deck — Enterprise Factory',
      fileName: '1CH-Solution-Migration-v3.pptx',
      folder: '/Solution Pitch Decks/Migration',
      categorySlug: 'solution-pitch-decks',
      subcategory: 'Migration',
      serviceLine: 'Migration',
      dealStage: 'Solutioning',
      sourceApp: 'knowledge_library',
      country: 'Global',
      industry: 'Cross-Industry',
      department: 'Brand/Marketing',
      docType: 'pitch_deck',
      ownerUid: 'seed-brand-owner',
      ownerName: 'Elena Vance',
      ownerTeam: 'Brand/Marketing',
      reviewerName: 'Marcus Chen (Delivery)',
      reviewerTeam: 'Brand/Marketing',
      approverName: 'Mei Lin Tan',
      status: 'published',
      tags: ['migration', 'solution-deck', 'cloud-factory', 'landing-zone'],
      summary:
        'Approved solution deck for 6R workload migration factory, zero-downtime database cutovers, landing zone readiness, and TCO optimization.',
      content:
        '# Cloud Migration Solution Pitch Deck (v3)\n\n## Delivery Accelerator\n- Automated discovery & dependency mapping (2 weeks).\n- Wave-based migration factory with zero-downtime cutover playbooks.\n- FinOps guardrails achieving 28-35% post-migration infrastructure reduction.',
      currentVersion: 3,
      lastPublishedAt: new Date('2026-10-20T08:00:00Z'),
      nextReviewDate: '2027-01-02', // Approaching quarterly review!
      migrationStatus: 'native',
      viewCount: 244,
      downloadCount: 97,
    },
    {
      assetKey: '1ch-solution-aiml',
      title: 'Enterprise AI/ML & Generative AI Solution Pitch Deck',
      fileName: '1CH-Solution-AI-ML-v2.pptx',
      folder: '/Solution Pitch Decks/AI-ML',
      categorySlug: 'solution-pitch-decks',
      subcategory: 'AI/ML',
      serviceLine: 'AI/ML',
      dealStage: 'Discovery',
      sourceApp: 'knowledge_library',
      country: 'Global',
      industry: 'Cross-Industry',
      department: 'Brand/Marketing',
      docType: 'pitch_deck',
      ownerUid: 'seed-brand-owner',
      ownerName: 'Elena Vance',
      ownerTeam: 'Brand/Marketing',
      reviewerName: 'Elena Vance (Brand/Marketing)',
      reviewerTeam: 'Brand/Marketing',
      approverName: 'Mei Lin Tan',
      status: 'published',
      tags: ['ai-ml', 'genai', 'solution-deck', 'rag'],
      summary:
        'Official AI/ML capability deck covering enterprise RAG architectures, MLOps governance, document intelligence, and responsible AI deployment.',
      content:
        '# Enterprise AI/ML Solution Pitch Deck (v2)\n\n## Core Offerings\n- Grounded Enterprise Knowledge Search & AI Assistants.\n- Predictive ML pipelines on governed Data Lake foundations.\n- Responsible AI compliance & auditability.',
      currentVersion: 2,
      lastPublishedAt: new Date('2026-11-28T08:00:00Z'),
      nextReviewDate: '2027-02-26',
      migrationStatus: 'native',
      viewCount: 198,
      downloadCount: 84,
    },
    {
      assetKey: '1ch-solution-datalake',
      title: 'Modern Data Lake & Analytics Solution Pitch Deck',
      fileName: '1CH-Solution-Data-Lake-v2.pptx',
      folder: '/Solution Pitch Decks/Data Lake',
      categorySlug: 'solution-pitch-decks',
      subcategory: 'Data Lake',
      serviceLine: 'Data Lake',
      dealStage: 'Solutioning',
      sourceApp: 'knowledge_library',
      country: 'Global',
      industry: 'Cross-Industry',
      department: 'Brand/Marketing',
      docType: 'pitch_deck',
      ownerUid: 'seed-brand-owner',
      ownerName: 'Elena Vance',
      ownerTeam: 'Brand/Marketing',
      reviewerName: 'Elena Vance (Brand/Marketing)',
      reviewerTeam: 'Brand/Marketing',
      approverName: 'Mei Lin Tan',
      status: 'published',
      tags: ['data-lake', 'analytics', 'lakehouse'],
      summary:
        'Reference architecture and business case pitch deck for governed enterprise data lakes, streaming ingestion, and self-service BI.',
      content:
        '# Modern Data Lake Solution Pitch Deck\n\nIncludes medallion architecture blueprints, data catalog governance, and regional data residency patterns.',
      currentVersion: 2,
      lastPublishedAt: new Date('2026-11-05T08:00:00Z'),
      nextReviewDate: '2027-02-03',
      migrationStatus: 'native',
      viewCount: 152,
      downloadCount: 61,
    },
    {
      assetKey: '1ch-industry-bfsi',
      title: 'Banking & Finance Industry Pitch Deck — Regulated Cloud',
      fileName: '1CH-Industry-Banking-Finance-v3.pptx',
      folder: '/Industry Pitch Decks/Banking & Finance',
      categorySlug: 'industry-pitch-decks',
      subcategory: 'Banking & Finance',
      serviceLine: 'Modernization',
      dealStage: 'Proposal',
      sourceApp: 'knowledge_library',
      country: 'Global',
      industry: 'Banking & Finance',
      department: 'Brand/Marketing',
      docType: 'pitch_deck',
      ownerUid: 'seed-brand-owner',
      ownerName: 'Elena Vance',
      ownerTeam: 'Brand/Marketing',
      reviewerName: 'Elena Vance (Brand/Marketing)',
      reviewerTeam: 'Brand/Marketing',
      approverName: 'Mei Lin Tan',
      status: 'published',
      tags: ['banking', 'finance', 'mas-trm', 'compliance'],
      summary:
        'Vertical pitch deck tailored to regional banks and financial institutions covering MAS TRM, BSP, OJK, and RBI cloud compliance.',
      content:
        '# Banking & Finance Industry Pitch Deck (v3)\n\nAddresses core banking modernization, real-time fraud analytics, and regulatory audit readiness across ASEAN and India.',
      currentVersion: 3,
      lastPublishedAt: new Date('2026-11-12T08:00:00Z'),
      nextReviewDate: '2027-02-10',
      migrationStatus: 'native',
      viewCount: 175,
      downloadCount: 73,
    },
    {
      assetKey: '1ch-industry-healthcare',
      title: 'Healthcare Industry Pitch Deck — Clinical Cloud & AI',
      fileName: '1CH-Industry-Healthcare-v1.pptx',
      folder: '/Industry Pitch Decks/Healthcare',
      categorySlug: 'industry-pitch-decks',
      subcategory: 'Healthcare',
      serviceLine: 'AI/ML',
      dealStage: 'Discovery',
      sourceApp: 'knowledge_library',
      country: 'Global',
      industry: 'Healthcare',
      department: 'Brand/Marketing',
      docType: 'pitch_deck',
      ownerUid: 'seed-brand-owner',
      ownerName: 'Elena Vance',
      ownerTeam: 'Brand/Marketing',
      reviewerName: 'Elena Vance (Brand/Marketing)',
      reviewerTeam: 'Brand/Marketing',
      approverName: 'Mei Lin Tan',
      status: 'in_review',
      tags: ['healthcare', 'clinical', 'industry-deck'],
      summary:
        'Hospital and life-sciences cloud modernization deck awaiting final Brand/Marketing and Content Approver sign-off.',
      content:
        '# Healthcare Industry Pitch Deck (v1 — In Review)\n\nCovers EHR cloud hosting, patient data privacy, and AI diagnostic workflow acceleration.',
      currentVersion: 1,
      lastPublishedAt: null,
      nextReviewDate: '2027-03-01',
      migrationStatus: 'native',
      viewCount: 64,
      downloadCount: 19,
    },
    {
      assetKey: '1ch-casestudy-asean-bank-migration',
      title: 'Case Study: Tier-1 ASEAN Bank Core Cloud Migration',
      fileName: '1CH-CS-ASEAN-Bank-Migration-v2.pdf',
      folder: '/Case Studies',
      categorySlug: 'case-studies',
      subcategory: 'Migration',
      serviceLine: 'Migration',
      dealStage: 'Proposal',
      sourceApp: 'knowledge_library',
      country: 'Singapore',
      industry: 'Banking & Finance',
      department: 'Brand/Marketing',
      docType: 'case_study',
      ownerUid: 'seed-brand-owner',
      ownerName: 'Elena Vance',
      ownerTeam: 'Brand/Marketing',
      reviewerName: 'Marcus Chen (Delivery Fact-Check)',
      reviewerTeam: 'Delivery (Fact-Check) & Brand/Marketing',
      approverName: 'Mei Lin Tan',
      status: 'published',
      tags: ['case-study', 'migration', 'banking', 'singapore', 'fact-checked'],
      summary:
        'Delivery fact-checked case study: migrated 48 mission-critical banking workloads with zero customer downtime and 34% annual cloud cost savings.',
      content:
        '# Case Study: Tier-1 ASEAN Bank Core Cloud Migration\n\n- **Service Line**: Migration\n- **Industry**: Banking & Finance\n- **Country**: Singapore\n- **Delivery Fact-Check Verified By**: Marcus Chen (Delivery)\n\n## Verified Outcomes\n- 48 workloads migrated in 16 weeks.\n- 99.995% availability maintained across cutover.\n- 34% run-rate infrastructure savings validated post-cutover.',
      currentVersion: 2,
      lastPublishedAt: new Date('2026-11-22T08:00:00Z'),
      nextReviewDate: '2027-02-20',
      migrationStatus: 'native',
      viewCount: 221,
      downloadCount: 109,
    },
    {
      assetKey: '1ch-casestudy-hospital-aiml',
      title: 'Case Study: Multi-Hospital AI Triage & Clinical Data Lake',
      fileName: '1CH-CS-Hospital-AI-Triage-v1.pdf',
      folder: '/Case Studies',
      categorySlug: 'case-studies',
      subcategory: 'AI/ML',
      serviceLine: 'AI/ML',
      dealStage: 'Solutioning',
      sourceApp: 'knowledge_library',
      country: 'Malaysia',
      industry: 'Healthcare',
      department: 'Brand/Marketing',
      docType: 'case_study',
      ownerUid: 'seed-brand-owner',
      ownerName: 'Elena Vance',
      ownerTeam: 'Brand/Marketing',
      reviewerName: 'Marcus Chen (Delivery Fact-Check)',
      reviewerTeam: 'Delivery (Fact-Check) & Brand/Marketing',
      approverName: 'Mei Lin Tan',
      status: 'published',
      tags: ['case-study', 'ai-ml', 'healthcare', 'malaysia', 'data-lake'],
      summary:
        'Delivery fact-checked healthcare AI case study reducing radiology triage turnaround by 42% using a governed clinical Data Lake.',
      content:
        '# Case Study: Multi-Hospital AI Triage & Clinical Data Lake\n\n- **Service Line**: AI/ML\n- **Industry**: Healthcare\n- **Country**: Malaysia\n- **Delivery Fact-Check**: Verified clinical throughput metrics.',
      currentVersion: 1,
      lastPublishedAt: new Date('2026-12-01T08:00:00Z'),
      nextReviewDate: '2027-03-01',
      migrationStatus: 'native',
      viewCount: 138,
      downloadCount: 54,
    },
    {
      assetKey: '1ch-casestudy-retail-modernization',
      title: 'Case Study: Omnichannel Retail App Modernization & Managed Services',
      fileName: '1CH-CS-Retail-Modernization-v1.pdf',
      folder: '/Case Studies',
      categorySlug: 'case-studies',
      subcategory: 'Modernization',
      serviceLine: 'Modernization',
      dealStage: 'Proposal',
      sourceApp: 'knowledge_library',
      country: 'Indonesia',
      industry: 'Retail',
      department: 'Brand/Marketing',
      docType: 'case_study',
      ownerUid: 'seed-brand-owner',
      ownerName: 'Elena Vance',
      ownerTeam: 'Brand/Marketing',
      reviewerName: 'Marcus Chen (Delivery Fact-Check)',
      reviewerTeam: 'Delivery (Fact-Check) & Brand/Marketing',
      approverName: 'Mei Lin Tan',
      status: 'published',
      tags: ['case-study', 'modernization', 'retail', 'indonesia'],
      summary:
        'Containerized legacy monolithic POS and e-commerce backend for 600+ retail stores in Indonesia with 24x7 Managed Services.',
      content:
        '# Case Study: Omnichannel Retail Modernization\n\n- **Service Line**: Modernization\n- **Industry**: Retail\n- **Country**: Indonesia\n- Scaled peak holiday traffic 8x with zero checkout errors.',
      currentVersion: 1,
      lastPublishedAt: new Date('2026-09-01T08:00:00Z'),
      nextReviewDate: '2026-11-30', // Overdue quarterly review!
      migrationStatus: 'native',
      viewCount: 112,
      downloadCount: 41,
    },
    {
      assetKey: '1ch-legal-mutual-nda',
      title: '1CloudHub Standard Mutual NDA Template (ASEAN & India)',
      fileName: '1CH-Standard-Mutual-NDA-2026-v3.docx',
      folder: '/NDAs & Quote Templates/NDAs',
      categorySlug: 'ndas-quote-templates',
      subcategory: 'NDA Templates',
      serviceLine: 'Discovery',
      dealStage: 'Negotiation',
      sourceApp: 'knowledge_library',
      country: 'Global',
      industry: 'Cross-Industry',
      department: 'Legal',
      docType: 'nda_template',
      ownerUid: 'seed-legal-owner',
      ownerName: 'Priya Nair',
      ownerTeam: 'Legal',
      reviewerName: 'Priya Nair (Legal)',
      reviewerTeam: 'Legal Clause Review',
      approverName: 'Mei Lin Tan',
      status: 'published',
      tags: ['nda', 'legal', 'template', 'official'],
      summary:
        'Legal-owned official Mutual Non-Disclosure Agreement template with governing law schedules for Singapore, Philippines, Malaysia, Indonesia, and India.',
      content:
        '# 1CloudHub Standard Mutual NDA Template (Official v3)\n\n- **Responsible Owner**: Legal (Priya Nair)\n- **Accountable Approver**: Content Approver (Mei Lin Tan)\n- **Confidentiality Term**: 3 years from disclosure.\n- **Rule**: Sales teams must use this exact published version; any redlines require Legal review.',
      currentVersion: 3,
      lastPublishedAt: new Date('2026-11-15T08:00:00Z'),
      nextReviewDate: '2027-02-13',
      migrationStatus: 'native',
      viewCount: 289,
      downloadCount: 164,
    },
    {
      assetKey: '1ch-finance-quote-template',
      title: '1CloudHub Commercial Proposal & Quotation Template (Q4 2026)',
      fileName: '1CH-Commercial-Quotation-Template-v2.xlsx',
      folder: '/NDAs & Quote Templates/Quotation Templates',
      categorySlug: 'ndas-quote-templates',
      subcategory: 'Commercial & Quotation Templates',
      serviceLine: 'Managed Services',
      dealStage: 'Proposal',
      sourceApp: 'knowledge_library',
      country: 'Global',
      industry: 'Cross-Industry',
      department: 'Finance',
      docType: 'quote_template',
      ownerUid: 'seed-finance-owner',
      ownerName: 'Sarah Patel',
      ownerTeam: 'Finance',
      reviewerName: 'Sarah Patel (Finance)',
      reviewerTeam: 'Finance Commercial Review',
      approverName: 'Mei Lin Tan',
      status: 'published',
      tags: ['quotation', 'commercial', 'finance', 'pricing-template'],
      summary:
        'Finance-owned official commercial quotation workbook covering rate cards, margin thresholds, multi-currency FX buffers, and payment terms.',
      content:
        '# 1CloudHub Commercial & Quotation Template (Official v2)\n\n- **Responsible Owner**: Finance (Sarah Patel)\n- **Accountable Approver**: Content Approver (Mei Lin Tan)\n- Includes approved ASEAN & India cloud engineering rate cards and discount approval matrix.',
      currentVersion: 2,
      lastPublishedAt: new Date('2026-10-01T08:00:00Z'),
      nextReviewDate: '2026-12-29', // Nearing quarterly review!
      migrationStatus: 'native',
      viewCount: 256,
      downloadCount: 132,
    },
    {
      assetKey: '1ch-legacy-sharepoint-unowned-deck',
      title: 'Legacy SharePoint Import: 2025 Unclassified Managed Services Deck',
      fileName: 'OLD-Managed-Services-Draft-v0.pptx',
      folder: '/Migration Staging/SharePoint',
      categorySlug: 'solution-pitch-decks',
      subcategory: 'Managed Services',
      serviceLine: 'Managed Services',
      dealStage: 'Discovery',
      sourceApp: 'sharepoint',
      country: 'Global',
      industry: 'Cross-Industry',
      department: 'Operations',
      docType: 'pitch_deck',
      ownerUid: '',
      ownerName: '', // Deliberately unowned for Ownership Dashboard & Migration Triage!
      ownerTeam: 'Brand/Marketing',
      reviewerName: 'Elena Vance (Brand/Marketing)',
      reviewerTeam: 'Brand/Marketing',
      approverName: 'Mei Lin Tan',
      status: 'draft',
      tags: ['legacy-import', 'needs-owner', 'migration-review'],
      summary:
        'Imported from legacy SharePoint Sales library during initial migration. Requires owner assignment, taxonomy confirmation, and governance approval or retirement.',
      content:
        '# Legacy SharePoint Import: 2025 Managed Services Deck\n\nPreserved per retention policy during legacy repository migration. Not official until owner is assigned and formal approval completes.',
      currentVersion: 1,
      lastPublishedAt: null,
      nextReviewDate: '2026-12-24',
      migrationStatus: 'imported_pending',
      viewCount: 14,
      downloadCount: 2,
    },
    {
      assetKey: '1ch-legacy-onedrive-obsolete-nda',
      title: 'Legacy OneDrive Import: 2023 Outdated Mutual NDA Copy',
      fileName: 'Old-NDA-2023-LocalCopy.docx',
      folder: '/Migration Staging/OneDrive',
      categorySlug: 'ndas-quote-templates',
      subcategory: 'NDA Templates',
      serviceLine: 'Discovery',
      dealStage: 'Negotiation',
      sourceApp: 'onedrive',
      country: 'India',
      industry: 'Cross-Industry',
      department: 'Legal',
      docType: 'nda_template',
      ownerUid: 'seed-legal-owner',
      ownerName: 'Priya Nair',
      ownerTeam: 'Legal',
      reviewerName: 'Priya Nair (Legal)',
      reviewerTeam: 'Legal Clause Review',
      approverName: 'Mei Lin Tan',
      status: 'draft',
      tags: ['legacy-import', 'obsolete', 'duplicate-risk'],
      summary:
        'Flagged as obsolete legacy OneDrive copy superseded by 1CloudHub Standard Mutual NDA Template (v3). Preserved for retention without auto-deletion.',
      content:
        '# Legacy OneDrive 2023 NDA Copy\n\nFlagged obsolete during migration triage. Superseded by the official Legal-owned 2026 Mutual NDA Template.',
      currentVersion: 1,
      lastPublishedAt: null,
      nextReviewDate: '2026-10-01',
      migrationStatus: 'obsolete',
      viewCount: 8,
      downloadCount: 0,
    },
    {
      assetKey: 'glean-q4-company-goals',
      title: 'Company quarterly goals (Q4 2026 OKRs)',
      fileName: 'Company-Quarterly-Goals-Q4.gdoc',
      categorySlug: 'company-pitch-deck',
      subcategory: 'Executive OKRs',
      serviceLine: 'Discovery',
      dealStage: 'Awareness',
      folder: '/Executive Strategy/Goals',
      sourceApp: 'google_drive',
      country: 'Global',
      industry: 'Cross-Industry',
      department: 'Executive Governance',
      docType: 'strategy_doc',
      ownerUid: 'seed-content-approver',
      ownerName: 'Mei Lin Tan',
      ownerTeam: 'Executive Governance',
      reviewerName: 'Elena Vance',
      reviewerTeam: 'Brand/Marketing',
      approverName: 'Mei Lin Tan',
      status: 'in_review',
      tags: ['quarterly', 'goals', 'okr', 'q4', 'enterprise'],
      summary:
        'Company-wide Q4 strategic objectives covering Enterprise Growth, 1CH ATLAS Governance Adoption, and ASEAN Cloud Modernization.',
      content: `# Company quarterly goals\n\nOBJECTIVE: Grow enterprise knowledge adoption across ASEAN and India by Q4\n1. KR1: Reach 94% weekly search engagement across Sales, Delivery, and Legal teams.\n2. KR2: Complete 100% Verification attestation on all customer-facing pitch decks and templates.\n3. KR3: Cut average deal asset lookup time under 25 seconds across all 5 priority countries.\n\nOBJECTIVE: Scale AI/ML & Data Lake reference delivery\n1. KR1: Ship 6 verified industry solution blueprints and architecture visual kits.\n2. KR2: Maintain zero unapproved commercial quotation deviations across active RFPs.`,
      currentVersion: 1,
      lastPublishedAt: null,
      nextReviewDate: '2027-01-15',
      migrationStatus: 'native',
      viewCount: 284,
      downloadCount: 41,
    },
    {
      assetKey: '1ch-architecture-visual-png',
      title: '1CloudHub Enterprise Cloud & RAG Architecture Diagram',
      fileName: '1CH-Enterprise-RAG-Architecture.png',
      categorySlug: 'solution-pitch-decks',
      subcategory: 'AI/ML',
      serviceLine: 'AI/ML',
      dealStage: 'Solutioning',
      folder: '/Solution Pitch Decks/Visuals',
      sourceApp: 'google_drive',
      country: 'Global',
      industry: 'Cross-Industry',
      department: 'Delivery',
      docType: 'diagram',
      ownerUid: 'seed-delivery-reviewer',
      ownerName: 'Marcus Chen',
      ownerTeam: 'Delivery',
      reviewerName: 'Elena Vance',
      reviewerTeam: 'Brand/Marketing',
      approverName: 'Mei Lin Tan',
      status: 'published',
      tags: ['architecture', 'diagram', 'image', 'rag', 'ai-ml'],
      summary:
        'High-resolution architectural schematic depicting 1CloudHub multi-connector ingestion, vector grounding, and permission-aware synthesis.',
      content: `# 1CloudHub Enterprise Cloud & RAG Architecture Diagram (PNG)\n\nVisual reference plate illustrating end-to-end connector ingestion, document verification metadata, and hybrid lexical + semantic search ranking.`,
      currentVersion: 2,
      lastPublishedAt: new Date('2026-11-28T08:00:00Z'),
      nextReviewDate: '2027-02-26',
      migrationStatus: 'native',
      viewCount: 196,
      downloadCount: 73,
    },
    {
      assetKey: '1ch-q4-pipeline-excel',
      title: 'Q4 ASEAN Revenue & Deal Governance Forecast',
      fileName: '1CH-Q4-ASEAN-Pipeline-Targets.xlsx',
      categorySlug: 'ndas-quote-templates',
      subcategory: 'Commercial & Quotation Templates',
      serviceLine: 'Managed Services',
      dealStage: 'Proposal',
      folder: '/Finance/Forecasts',
      sourceApp: 'sharepoint',
      country: 'Singapore',
      industry: 'Banking & Finance',
      department: 'Finance',
      docType: 'quote_template',
      ownerUid: 'seed-finance-owner',
      ownerName: 'Sarah Patel',
      ownerTeam: 'Finance',
      reviewerName: 'Marcus Chen',
      reviewerTeam: 'Delivery',
      approverName: 'Mei Lin Tan',
      status: 'in_review',
      tags: ['excel', 'forecast', 'q4', 'pricing', 'finance'],
      summary:
        'Regional spreadsheet workbook tracking Q4 pipeline coverage, margin thresholds, and country head commercial targets across ASEAN & India.',
      content: `# Q4 ASEAN Revenue & Deal Governance Forecast (.xlsx)\n\nCountry,Target_USD,Pipeline_USD,Margin_Floor\nSingapore,4200000,6800000,32%\nMalaysia,2100000,3400000,30%\nPhilippines,1850000,2950000,29%\nIndonesia,2400000,3900000,31%\nIndia,3800000,6100000,34%`,
      currentVersion: 1,
      lastPublishedAt: null,
      nextReviewDate: '2027-01-20',
      migrationStatus: 'native',
      viewCount: 162,
      downloadCount: 29,
    },
    {
      assetKey: '1ch-confluence-runbook',
      title: 'Engineering Cloud Failover & Disaster Recovery Runbook',
      fileName: 'Cloud-Failover-DR-Runbook.md',
      categorySlug: 'solution-pitch-decks',
      subcategory: 'Managed Services',
      serviceLine: 'Managed Services',
      dealStage: 'Solutioning',
      folder: '/Engineering/Runbooks',
      sourceApp: 'confluence',
      country: 'Global',
      industry: 'Cross-Industry',
      department: 'Delivery',
      docType: 'runbook',
      ownerUid: 'seed-delivery-reviewer',
      ownerName: 'Marcus Chen',
      ownerTeam: 'Delivery',
      reviewerName: 'Arjun Mehta',
      reviewerTeam: 'Delivery',
      approverName: 'Mei Lin Tan',
      status: 'in_review',
      tags: ['confluence', 'runbook', 'dr', 'failover', 'sre'],
      summary:
        'Step-by-step multi-region failover playbook for Tier-1 financial and healthcare managed cloud workloads.',
      content: `# Engineering Cloud Failover & DR Runbook\n\n1. Verify primary region health probe alerts across Singapore and Jakarta zones.\n2. Execute automated DNS traffic shift and PostgreSQL read-replica promotion.\n3. Confirm RTO < 15 minutes and RPO < 60 seconds with Delivery Incident Lead.`,
      currentVersion: 3,
      lastPublishedAt: null,
      nextReviewDate: '2026-12-22',
      migrationStatus: 'native',
      viewCount: 147,
      downloadCount: 18,
    },
    {
      assetKey: '1ch-jira-launch-en1181',
      title: 'EN-1181 · Enterprise Search & Verification Gateways Rollout',
      fileName: 'EN-1181-Verification-Rollout.md',
      categorySlug: 'solution-pitch-decks',
      subcategory: 'AI/ML',
      serviceLine: 'AI/ML',
      dealStage: 'Proposal',
      folder: '/Jira/Engineering',
      sourceApp: 'jira',
      country: 'Global',
      industry: 'Cross-Industry',
      department: 'Delivery',
      docType: 'ticket',
      ownerUid: 'seed-arch-in',
      ownerName: 'Arjun Mehta',
      ownerTeam: 'Delivery',
      reviewerName: 'Marcus Chen',
      reviewerTeam: 'Delivery',
      approverName: 'Mei Lin Tan',
      status: 'published',
      tags: ['jira', 'en-1181', 'verification', 'search', 'release'],
      summary:
        'Jira epic tracking Verification badges, Collections hierarchy, and permission-aware connector indexing for 1CH ATLAS.',
      content: `# EN-1181 · Enterprise Search & Verification Gateways Rollout\n\nAcceptance criteria completed: inline Verify/Deprecate controls, green verified badges across Search & Collections, and quarterly review reminders.`,
      currentVersion: 1,
      lastPublishedAt: new Date('2026-12-01T08:00:00Z'),
      nextReviewDate: '2027-03-01',
      migrationStatus: 'native',
      viewCount: 112,
      downloadCount: 9,
    },
    {
      assetKey: '1ch-slack-product-thread',
      title: '#product-team · Q4 Launch & Customer Enablement Alignment',
      fileName: 'slack-product-team-q4-thread.txt',
      categorySlug: 'company-pitch-deck',
      subcategory: 'Team Threads',
      serviceLine: 'Discovery',
      dealStage: 'Awareness',
      folder: '/Slack/#product-team',
      sourceApp: 'slack',
      country: 'Singapore',
      industry: 'Cross-Industry',
      department: 'Brand/Marketing',
      docType: 'thread',
      ownerUid: 'seed-brand-owner',
      ownerName: 'Elena Vance',
      ownerTeam: 'Brand/Marketing',
      reviewerName: 'Lucas Ng',
      reviewerTeam: 'Sales',
      approverName: 'Mei Lin Tan',
      status: 'in_review',
      tags: ['slack', 'product-team', 'launch', 'quarterly'],
      summary:
        'Summary of #product-team Slack thread aligning regional sales leaders and brand owners on verified Q4 pitch collateral.',
      content: `# #product-team · Q4 Launch Alignment\n\nElena Vance: All country pitch decks are linked cleanly inside Collections -> Pillars & Onboarding.\nLucas Ng: Confirmed MAS TRM slides verified for Banking & Finance demos in Singapore.`,
      currentVersion: 1,
      lastPublishedAt: null,
      nextReviewDate: '2027-01-10',
      migrationStatus: 'native',
      viewCount: 94,
      downloadCount: 5,
    },
  ];

  for (const item of taxonomyAssets) {
    if (existingKeys.has(item.assetKey)) continue;
    const catId = catIdBySlug.get(item.categorySlug) ?? null;
    const isPub = item.status === 'published';
    const isObsolete = item.migrationStatus === 'obsolete';
    const vStatus = isObsolete ? 'deprecated' : isPub ? 'verified' : 'unverified';
    const vReason = !isPub && !isObsolete
      ? item.assetKey.includes('goals')
        ? 'Popular document'
        : item.assetKey.includes('runbook')
          ? 'Incorrect or Outdated'
          : 'Incomplete'
      : '';
    const vRequestedBy = !isPub && !isObsolete ? 'Lucas Ng' : '';
    const [inserted] = await db
      .insert(documents)
      .values({
        title: item.title,
        fileName: item.fileName,
        mimeType: item.fileName.endsWith('.png')
          ? 'image/png'
          : item.fileName.endsWith('.xlsx')
            ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
            : item.fileName.endsWith('.pdf')
              ? 'application/pdf'
              : item.fileName.endsWith('.docx')
                ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
                : 'text/markdown',
        fileSize: Buffer.byteLength(item.content, 'utf8'),
        folder: item.folder,
        categoryId: catId,
        subcategory: item.subcategory,
        serviceLine: item.serviceLine,
        dealStage: item.dealStage,
        sourceApp: item.sourceApp,
        sourceUrl: '',
        country: item.country,
        industry: item.industry,
        department: item.department,
        docType: item.docType,
        ownerUid: item.ownerUid,
        ownerName: item.ownerName,
        ownerTeam: item.ownerTeam,
        reviewerName: item.reviewerName,
        reviewerTeam: item.reviewerTeam,
        approverName: item.approverName,
        status: item.status,
        accessLevel: 'public',
        allowedDepartments: [item.department],
        tags: item.tags,
        summary: item.summary,
        content: item.content,
        currentVersion: item.currentVersion,
        reviewFrequency: 'quarterly',
        lastPublishedAt: item.lastPublishedAt,
        nextReviewDate: item.nextReviewDate,
        isOutdated: item.nextReviewDate ? new Date(item.nextReviewDate) < new Date() : false,
        verificationStatus: vStatus,
        verifiedByUid: vStatus === 'verified' ? 'seed-content-approver' : '',
        verifiedByName: vStatus === 'verified' ? 'Mei Lin Tan' : '',
        verifiedAt: vStatus === 'verified' ? item.lastPublishedAt ?? new Date() : null,
        verifiedUntil: vStatus === 'verified' ? item.nextReviewDate : null,
        verificationReminder: '3 months',
        verificationReason: vReason,
        verificationRequestedBy: vRequestedBy,
        hideStickyTab: false,
        assetKey: item.assetKey,
        masterAssetId: null,
        isLocalized: false,
        isAuthorizedLocalization: true,
        migrationStatus: item.migrationStatus,
        viewCount: item.viewCount,
        downloadCount: item.downloadCount,
      })
      .returning();

    if (item.assetKey === masterCompanyKey) {
      masterCompanyId = inserted.id;
    }

    // Record version history (including prior archived version for published multi-version docs)
    if (item.currentVersion > 1 && item.status === 'published') {
      const prevContent = `${item.content}\n\n(Prior archived revision v${item.currentVersion - 1})`;
      await db.insert(documentVersions).values({
        documentId: inserted.id,
        versionNumber: item.currentVersion - 1,
        title: item.title,
        fileName: inserted.fileName,
        mimeType: inserted.mimeType,
        fileSize: Buffer.byteLength(prevContent, 'utf8'),
        storagePath: null,
        content: prevContent,
        summary: item.summary,
        changeNote: 'Superseded and auto-archived upon publication of newer official version',
        changedByUid: item.ownerUid || 'seed-brand-owner',
        changedByName: item.ownerName || 'Elena Vance',
        approvedByName: item.approverName,
        publishedAt: new Date('2026-08-15T08:00:00Z'),
        isOfficialLatest: false,
        status: 'archived',
      });
    }

    await db.insert(documentVersions).values({
      documentId: inserted.id,
      versionNumber: item.currentVersion,
      title: item.title,
      fileName: inserted.fileName,
      mimeType: inserted.mimeType,
      fileSize: inserted.fileSize,
      storagePath: inserted.storagePath ?? null,
      content: item.content,
      summary: item.summary,
      changeNote:
        item.status === 'published'
          ? 'Approved and published as single official version'
          : 'Initial governed draft',
      changedByUid: item.ownerUid || 'seed-brand-owner',
      changedByName: item.ownerName || 'Unassigned',
      approvedByName: item.status === 'published' ? item.approverName : '',
      publishedAt: item.lastPublishedAt,
      isOfficialLatest: item.status === 'published',
      status: item.status,
    });
  }

  // 5. Seed Country Pitch Decks (Controlled Localizations linked to Master Company Pitch Deck)
  const countryDecks = [
    {
      assetKey: '1ch-country-singapore',
      country: 'Singapore',
      title: '1CloudHub Singapore Country Pitch Deck (Localized Official)',
      status: 'published',
      lastPublishedAt: new Date('2026-11-20T08:00:00Z'),
      nextReviewDate: '2027-02-18',
      summary:
        'Brand-approved Singapore localized deck incorporating MAS TRM compliance credentials, local public-sector references, and Singapore HQ leadership.',
    },
    {
      assetKey: '1ch-country-malaysia',
      country: 'Malaysia',
      title: '1CloudHub Malaysia Country Pitch Deck (Localized Official)',
      status: 'published',
      lastPublishedAt: new Date('2026-11-10T08:00:00Z'),
      nextReviewDate: '2027-02-08',
      summary:
        'Approved Malaysia localized deck featuring BNM RMiT alignment, Kuala Lumpur delivery hub, and local healthcare & enterprise case credentials.',
    },
    {
      assetKey: '1ch-country-india',
      country: 'India',
      title: '1CloudHub India Country Pitch Deck (Localized Official)',
      status: 'published',
      lastPublishedAt: new Date('2026-11-25T08:00:00Z'),
      nextReviewDate: '2027-02-23',
      summary:
        'Approved India localized deck highlighting Chennai & Bengaluru Cloud Engineering Centers, RBI data localization, and AI/ML factory scale.',
    },
    {
      assetKey: '1ch-country-philippines',
      country: 'Philippines',
      title: '1CloudHub Philippines Country Pitch Deck (Country Head Localization Request)',
      status: 'in_review',
      lastPublishedAt: null,
      nextReviewDate: '2027-03-10',
      summary:
        'Localized draft requested by Philippines Country Head (Mateo Reyes) adding BSP banking slides — awaiting Brand/Marketing brand check and Content Approver sign-off.',
    },
    {
      assetKey: '1ch-country-indonesia',
      country: 'Indonesia',
      title: '1CloudHub Indonesia Country Pitch Deck (Approved — Ready to Publish)',
      status: 'approved',
      lastPublishedAt: null,
      nextReviewDate: '2027-03-05',
      summary:
        'Brand-reviewed and approved Indonesia localized deck covering OJK compliance and Jakarta cloud region — ready for single-click official publication.',
    },
  ];

  const countryCatId = catIdBySlug.get('country-pitch-decks') ?? null;
  for (const cd of countryDecks) {
    if (existingKeys.has(cd.assetKey)) continue;
    const content = `# ${cd.title}\n\n- **Master Asset**: 1CloudHub Master Company Pitch Deck (v4)\n- **Country**: ${cd.country}\n- **Localization Governance**: Reviewed by Brand/Marketing and signed off by Content Approver prior to publication.\n\n${cd.summary}`;
    const [inserted] = await db
      .insert(documents)
      .values({
        title: cd.title,
        fileName: `1CH-Country-${cd.country}-Deck-v2.pptx`,
        mimeType: 'text/markdown',
        fileSize: Buffer.byteLength(content, 'utf8'),
        folder: `/Country Pitch Decks/${cd.country}`,
        categoryId: countryCatId,
        subcategory: cd.country,
        serviceLine: 'Discovery',
        dealStage: 'Awareness',
        sourceApp: 'knowledge_library',
        sourceUrl: '',
        country: cd.country,
        industry: 'Cross-Industry',
        department: 'Brand/Marketing',
        docType: 'pitch_deck',
        ownerUid: 'seed-brand-owner',
        ownerName: 'Elena Vance',
        ownerTeam: 'Brand/Marketing',
        reviewerName: 'Elena Vance (Brand/Marketing)',
        reviewerTeam: 'Brand/Marketing',
        approverName: 'Mei Lin Tan',
        status: cd.status,
        accessLevel: 'public',
        allowedDepartments: ['Brand/Marketing', 'Regional Sales', 'Sales'],
        tags: ['country-deck', cd.country.toLowerCase(), 'localized'],
        summary: cd.summary,
        content,
        currentVersion: 2,
        reviewFrequency: 'quarterly',
        lastPublishedAt: cd.lastPublishedAt,
        nextReviewDate: cd.nextReviewDate,
        isOutdated: false,
        assetKey: cd.assetKey,
        masterAssetId: masterCompanyId,
        isLocalized: true,
        isAuthorizedLocalization: true,
        migrationStatus: 'native',
        viewCount: cd.status === 'published' ? 124 : 31,
        downloadCount: cd.status === 'published' ? 52 : 4,
      })
      .returning();

    await db.insert(documentVersions).values({
      documentId: inserted.id,
      versionNumber: 2,
      title: cd.title,
      fileName: inserted.fileName,
      mimeType: inserted.mimeType,
      fileSize: inserted.fileSize,
      storagePath: inserted.storagePath ?? null,
      content,
      summary: cd.summary,
      changeNote: `Controlled ${cd.country} localization linked to Master Company Pitch Deck`,
      changedByUid: cd.country === 'Philippines' ? 'seed-country-head-ph' : 'seed-brand-owner',
      changedByName: cd.country === 'Philippines' ? 'Mateo Reyes (Country Head)' : 'Elena Vance',
      approvedByName: cd.status === 'published' || cd.status === 'approved' ? 'Mei Lin Tan' : '',
      publishedAt: cd.lastPublishedAt,
      isOfficialLatest: cd.status === 'published',
      status: cd.status,
    });
  }

  // 6. Seed Notifications if empty
  const [{ value: notifCount }] = await db.select({ value: count() }).from(notifications);
  if (notifCount === 0) {
    await db.insert(notifications).values([
      {
        recipientUid: 'all',
        recipientEmail: 'sales-and-delivery@1cloudhub.com',
        eventType: 'published',
        title: 'New Official Version Published: 1CloudHub Master Company Pitch Deck v4',
        message:
          'Brand/Marketing published v4 as the single official Master Company Pitch Deck. Previous v3 has been automatically archived.',
        documentId: masterCompanyId,
        channel: 'in_app_and_email',
        emailStatus: 'logged',
        isRead: false,
      },
      {
        recipientUid: 'seed-content-approver',
        recipientEmail: 'meilin.tan@1cloudhub.com',
        eventType: 'submitted_for_review',
        title: 'Localization Submitted: Philippines Country Pitch Deck',
        message:
          'Country Head Mateo Reyes submitted a localized Philippines pitch deck for Brand/Marketing consistency review and Content Approver sign-off.',
        documentId: null,
        channel: 'in_app_and_email',
        emailStatus: 'logged',
        isRead: false,
      },
      {
        recipientUid: 'seed-brand-owner',
        recipientEmail: 'elena.vance@1cloudhub.com',
        eventType: 'review_overdue',
        title: 'Quarterly Review Overdue: Omnichannel Retail Case Study',
        message:
          'Mandatory 90-day quarterly review passed on Nov 30, 2026. Escalated to Content Owner & Administrator.',
        documentId: null,
        channel: 'in_app_and_email',
        emailStatus: 'logged',
        isRead: false,
      },
      {
        recipientUid: 'seed-finance-owner',
        recipientEmail: 'sarah.patel@1cloudhub.com',
        eventType: 'review_approaching',
        title: 'Quarterly Review Due Soon: Commercial & Quotation Template',
        message:
          'Mandatory quarterly review is scheduled for Dec 29, 2026. Verify regional rate cards and discount tiers.',
        documentId: null,
        channel: 'in_app_and_email',
        emailStatus: 'logged',
        isRead: true,
      },
    ]);
  }

  // 7. Seed 4-Stage Rollout Milestones if empty
  const [{ value: milestoneCount }] = await db.select({ value: count() }).from(rolloutMilestones);
  if (milestoneCount === 0) {
    await db.insert(rolloutMilestones).values([
      {
        phase: 'foundation',
        title: 'Configure 1CloudHub A–F Content Taxonomy',
        description:
          'Company, Solution, Industry, Country Pitch Decks, dual-dimension Case Studies, and Legal/Finance NDAs & Quote Templates.',
        ownerRole: 'Administrator',
        status: 'completed',
        progressPct: 100,
        sortOrder: 1,
      },
      {
        phase: 'foundation',
        title: 'Configure Roles, Permissions & Ownership Matrix',
        description:
          'Assign Brand/Marketing, Delivery fact-checkers, Legal, Finance, Country Heads, and accountable Content Approvers.',
        ownerRole: 'Administrator',
        status: 'completed',
        progressPct: 100,
        sortOrder: 2,
      },
      {
        phase: 'migration',
        title: 'Import Legacy SharePoint, Teams & OneDrive Repositories',
        description:
          'Ingest existing sales & delivery decks into migration staging without auto-deleting legacy files.',
        ownerRole: 'Migration Lead',
        status: 'in_progress',
        progressPct: 75,
        sortOrder: 3,
      },
      {
        phase: 'migration',
        title: 'Tag, Deduplicate & Assign Accountable Owners',
        description:
          'Triage potential duplicates, obsolete copies, and unassigned assets before official publication.',
        ownerRole: 'Brand/Marketing & Legal',
        status: 'in_progress',
        progressPct: 68,
        sortOrder: 4,
      },
      {
        phase: 'governance_activation',
        title: 'Activate Formal Approval Workflow & Notifications',
        description:
          'Enforce Draft → Review → Approve → Publish → Notify → Quarterly Review with in-app and email alerts.',
        ownerRole: 'Content Approver',
        status: 'completed',
        progressPct: 100,
        sortOrder: 5,
      },
      {
        phase: 'governance_activation',
        title: 'Transition Legacy Channels & Drives to Read-Only',
        description:
          'Switch legacy SharePoint/OneDrive sales folders to read-only access while preserving retention copies.',
        ownerRole: 'IT Administrator',
        status: 'in_progress',
        progressPct: 50,
        sortOrder: 6,
      },
      {
        phase: 'ongoing_operations',
        title: 'Quarterly Content Review Cycles (90-Day SLA)',
        description:
          'Run scheduled quarterly reviews, owner attestations, and overdue escalations across all published assets.',
        ownerRole: 'Content Owners',
        status: 'in_progress',
        progressPct: 80,
        sortOrder: 7,
      },
      {
        phase: 'ongoing_operations',
        title: 'Executive Governance & Search Adoption Reporting',
        description:
          'Track <2 min time-to-find, 1 official version/asset, 100% owner coverage, 0 unapproved edits, and 90%+ search share.',
        ownerRole: 'Leadership & Admin',
        status: 'pending',
        progressPct: 40,
        sortOrder: 8,
      },
    ]);
  }

  // 8. Seed a few realistic failed/successful searches if search logs have few entries
  const [{ value: searchCount }] = await db.select({ value: count() }).from(searchLogs);
  if (searchCount < 6) {
    await db.insert(searchLogs).values([
      {
        userUid: 'seed-country-head-ph',
        query: 'Banking & Finance Singapore pitch deck',
        filters: { country: 'Singapore', industry: 'Banking & Finance' },
        resultCount: 2,
        latencyMs: 112,
      },
      {
        userUid: 'seed-brand-owner',
        query: 'Mutual NDA template ASEAN',
        filters: { docType: 'nda_template' },
        resultCount: 1,
        latencyMs: 95,
      },
      {
        userUid: 'seed-delivery-reviewer',
        query: 'SAP S/4HANA aerospace case study',
        filters: {},
        resultCount: 0,
        latencyMs: 88,
      },
    ]);
  }

  // 9. Seed Prompts Library if empty
  const [{ value: promptCount }] = await db.select({ value: count() }).from(prompts);
  if (promptCount === 0) {
    await db.insert(prompts).values([
      {
        title: 'Account & Deal Brief Snapshot',
        description:
          'Synthesizes official pitch decks, relevant industry case studies, and NDA requirements for an upcoming customer meeting.',
        promptTemplate:
          'Prepare a concise executive customer brief for {{industry}} in {{country}} focusing on {{service_line}}. Summarize official pitch positioning, verified delivery metrics from matching case studies, and NDA/quote templates required.',
        goal: 'Equip account teams in under 60 seconds with verified, compliant positioning.',
        steps: [
          'Search official Industry and Country Pitch Decks for {{country}} and {{industry}}.',
          'Cross-reference Delivery fact-checked Case Studies matching {{service_line}}.',
          'List applicable Mutual NDA and Commercial Quotation templates with current owners.',
        ],
        inputFields: [
          { key: 'industry', label: 'Customer industry', placeholder: 'e.g. Banking & Finance' },
          { key: 'country', label: 'Target country', placeholder: 'e.g. Singapore' },
          { key: 'service_line', label: 'Primary service line', placeholder: 'e.g. Migration' },
        ],
        category: 'Sales Enablement',
        department: 'Sales',
        creatorName: 'Elena Vance',
        creatorUid: 'seed-brand-owner',
        usageCount: 1706,
        isFavorite: true,
      },
      {
        title: 'Solution Status & Governance Update',
        description:
          'Builds a clear summary of official deck versions, pending approvals, and upcoming quarterly review deadlines.',
        promptTemplate:
          'Provide a status update for {{topic}} across our 1CH ATLAS repository. Detail current official published version, accountable owner, approver, and any upcoming or overdue quarterly review dates.',
        goal: 'Keep stakeholders aligned on what is approved for external use versus in review.',
        steps: [
          'Inspect matching assets and version history in Knowledge Library.',
          'Highlight Official Published vN versions vs Draft or In Review assets.',
          'Flag approaching 90-day quarterly review dates or missing owners.',
        ],
        inputFields: [
          { key: 'topic', label: 'Solution or asset name', placeholder: 'e.g. Cloud Migration' },
        ],
        category: 'Governance',
        department: 'Brand/Marketing',
        creatorName: 'Mei Lin Tan',
        creatorUid: 'seed-content-approver',
        usageCount: 842,
        isFavorite: true,
      },
      {
        title: 'Case Study Pitch Comparison',
        description:
          'Compares verified customer outcomes across two service lines or ASEAN/India markets.',
        promptTemplate:
          'Compare verified case studies for {{service_line}} against {{industry}} benchmarks. Present a structured comparison table with customer outcome metrics, delivery verification status, and country.',
        goal: 'Accelerate RFP & solutioning responses using fact-checked Delivery outcomes.',
        steps: [
          'Filter Case Studies across both service line and industry dimensions.',
          'Extract verified uptime, cost savings, and timeline metrics.',
          'Output a markdown comparison table ready for proposal slides.',
        ],
        inputFields: [
          { key: 'service_line', label: 'Service line', placeholder: 'e.g. AI/ML or Migration' },
          { key: 'industry', label: 'Industry', placeholder: 'e.g. Healthcare' },
        ],
        category: 'Delivery',
        department: 'Delivery',
        creatorName: 'Marcus Chen',
        creatorUid: 'seed-delivery-reviewer',
        usageCount: 519,
        isFavorite: false,
      },
      {
        title: 'NDA & Commercial Pre-Check',
        description:
          'Validates governing law schedules, confidentiality terms, and pricing approval rules for a target country.',
        promptTemplate:
          'Summarize the approved NDA confidentiality clauses and commercial quotation rules for a deal in {{country}}. Cite the official Legal and Finance owners and current approved versions.',
        goal: 'Prevent unapproved contract forks or outdated pricing templates from reaching prospects.',
        steps: [
          'Retrieve official Legal-owned Mutual NDA template and Finance Quotation workbook.',
          'Verify governing law and discount/FX guardrails for {{country}}.',
          'Return an actionable checklist before sending to the customer.',
        ],
        inputFields: [
          { key: 'country', label: 'Governing country', placeholder: 'e.g. Malaysia' },
        ],
        category: 'Legal & Finance',
        department: 'Legal',
        creatorName: 'Priya Nair',
        creatorUid: 'seed-legal-owner',
        usageCount: 394,
        isFavorite: false,
      },
    ]);
  }

  // 10. Seed Custom AI Apps if empty
  const [{ value: appsCount }] = await db.select({ value: count() }).from(customApps);
  if (appsCount === 0) {
    await db.insert(customApps).values([
      {
        name: 'Proposal & Pitch Desk',
        description:
          'Builds deal-ready executive summaries using only official published Company, Solution, Industry, and Country decks.',
        iconKey: 'briefcase',
        iconColor: '#2F55FA',
        instructions:
          'You are 1CloudHub Proposal & Pitch Desk. Always prioritize Official Published pitch decks and Delivery-verified case studies. Cite exact version numbers and accountable owners, and never invent unverified SLA numbers.',
        useCompanyKnowledge: true,
        useWorldKnowledge: false,
        creatorName: 'Elena Vance',
        creatorUid: 'seed-brand-owner',
        starterPrompts: [
          'Build a 3-bullet executive pitch for a Singapore Banking cloud migration deal',
          'Which official decks are approved for Malaysia Healthcare?',
        ],
        usageCount: 640,
      },
      {
        name: 'Security & NDA Desk',
        description:
          'Answers Legal confidentiality, MAS/BNM/BSP/OJK compliance, and Mutual NDA questions using Legal-owned templates.',
        iconKey: 'shield',
        iconColor: '#0F766E',
        instructions:
          'You are 1CloudHub Security & NDA Desk. Answer exclusively from Legal-owned NDA templates and regulatory compliance decks. Always state when redlines require Legal review from Priya Nair.',
        useCompanyKnowledge: true,
        useWorldKnowledge: false,
        creatorName: 'Priya Nair',
        creatorUid: 'seed-legal-owner',
        starterPrompts: [
          'What is the confidentiality term in the 2026 Standard Mutual NDA?',
          'Which ASEAN banking compliance frameworks do our BFSI decks cover?',
        ],
        usageCount: 418,
      },
      {
        name: 'Cloud Architecture & AI Advisor',
        description:
          'Combines 1CH ATLAS assets with broad cloud engineering and GenAI best practices.',
        iconKey: 'cpu',
        iconColor: '#6D28D9',
        instructions:
          'You are 1CloudHub Cloud Architecture & AI Advisor. Combine internal 1CH ATLAS solution blueprints and case studies with external AWS/GCP/ML best practices, clearly distinguishing internal facts from external recommendations.',
        useCompanyKnowledge: true,
        useWorldKnowledge: true,
        creatorName: 'Marcus Chen',
        creatorUid: 'seed-delivery-reviewer',
        starterPrompts: [
          'Compare our Data Lake medallion blueprint with AWS/GCP industry benchmarks',
          'Summarize our Enterprise AI/ML RAG architecture offerings',
        ],
        usageCount: 512,
      },
      {
        name: 'Onboard & Governance Guide',
        description:
          'Helps new joiners and Country Heads navigate the 6-stage approval workflow, localization rules, and team directory.',
        iconKey: 'compass',
        iconColor: '#EA7A3C',
        instructions:
          'You are 1CloudHub Onboarding & Governance Guide. Explain 1CloudHub ownership rules, quarterly review policies, and controlled localization clearly and concisely.',
        useCompanyKnowledge: true,
        useWorldKnowledge: false,
        creatorName: 'Mei Lin Tan',
        creatorUid: 'seed-content-approver',
        starterPrompts: [
          'How do Country Heads request a localized pitch deck?',
          'Who owns Case Studies vs Quote Templates?',
        ],
        usageCount: 295,
      },
    ]);
  }

  // 11. Backfill verificationStatus on any legacy published rows so Verified badges appear immediately
  const allDocsPostSeed = await db.select().from(documents);
  for (const d of allDocsPostSeed) {
    if (d.status === 'published' && d.verificationStatus === 'unverified') {
      await db
        .update(documents)
        .set({
          verificationStatus: 'verified',
          verifiedByUid: d.approverUid || 'seed-content-approver',
          verifiedByName: d.approverName || 'Mei Lin Tan',
          verifiedAt: d.lastPublishedAt || new Date(),
          verifiedUntil: d.nextReviewDate || '2027-03-01',
        })
        .where(eq(documents.id, d.id));
    } else if (d.migrationStatus === 'obsolete' && d.verificationStatus === 'unverified') {
      await db
        .update(documents)
        .set({
          verificationStatus: 'deprecated',
          verifiedByName: 'Priya Nair',
        })
        .where(eq(documents.id, d.id));
    }
  }

  // 12. Seed Curated Collections matching Glean Collections workflow
  const [{ value: collectionsCount }] = await db.select({ value: count() }).from(collections);
  if (collectionsCount === 0) {
    const seededCols = await db
      .insert(collections)
      .values([
        {
          name: 'Pillars',
          emoji: '🏛️',
          description: 'Core company strategy, quarterly OKRs, and master corporate positioning decks.',
          creatorUid: 'seed-content-approver',
          creatorName: 'Mei Lin Tan',
          isPinned: true,
        },
        {
          name: 'Benefits',
          emoji: '🏥',
          description: '2026 APAC employee healthcare, wellness, equity, and commercial enablement benefits.',
          creatorUid: 'seed-brand-owner',
          creatorName: 'Elena Vance',
          isPinned: true,
        },
        {
          name: 'IT Resources',
          emoji: '💻',
          description: 'SSO provisioning, cloud architecture diagrams, incident runbooks, and connector setup.',
          creatorUid: 'seed-delivery-reviewer',
          creatorName: 'Marcus Chen',
          isPinned: false,
        },
        {
          name: 'Company culture and resources',
          emoji: '🌏',
          description: 'ASEAN & India regional hubs, country pitch localizations, and operating principles.',
          creatorUid: 'seed-country-head-ph',
          creatorName: 'Mateo Reyes',
          isPinned: false,
        },
        {
          name: 'Onboarding',
          emoji: '🚀',
          description: 'Everything new employees and account teams need during their first 30 days at 1CloudHub.',
          creatorUid: 'seed-brand-owner',
          creatorName: 'Elena Vance',
          isPinned: true,
        },
      ])
      .returning();

    const colByName = new Map(seededCols.map((c) => [c.name, c]));
    const docByKey = new Map(allDocsPostSeed.map((d) => [d.assetKey, d]));

    const pillarsCol = colByName.get('Pillars');
    const itCol = colByName.get('IT Resources');
    const onboardingCol = colByName.get('Onboarding');
    const cultureCol = colByName.get('Company culture and resources');

    const itemRows: Array<typeof collectionItems.$inferInsert> = [];
    const goalsDoc = docByKey.get('glean-q4-company-goals');
    const masterDoc = docByKey.get('1ch-master-company-pitch-deck');
    const archImgDoc = docByKey.get('1ch-architecture-visual-png');
    const runbookDoc = docByKey.get('1ch-confluence-runbook');
    const excelDoc = docByKey.get('1ch-q4-pipeline-excel');
    const jiraDoc = docByKey.get('1ch-jira-launch-en1181');
    const sgDoc = docByKey.get('1ch-country-singapore');

    if (pillarsCol && goalsDoc) {
      itemRows.push({
        collectionId: pillarsCol.id,
        documentId: goalsDoc.id,
        title: goalsDoc.title,
        url: 'https://docs.1cloudhub.com/q4-company-goals',
        sourceApp: goalsDoc.sourceApp,
        fileName: goalsDoc.fileName,
        description: 'Official Q4 corporate objectives and key results across ASEAN & India.',
        sortOrder: 1,
        addedByName: 'Mei Lin Tan',
      });
    }
    if (pillarsCol && masterDoc) {
      itemRows.push({
        collectionId: pillarsCol.id,
        documentId: masterDoc.id,
        title: masterDoc.title,
        url: 'https://hub.1cloudhub.com/library/master-deck',
        sourceApp: masterDoc.sourceApp,
        fileName: masterDoc.fileName,
        description: 'Single official corporate narrative and executive overview deck.',
        sortOrder: 2,
        addedByName: 'Elena Vance',
      });
    }
    if (itCol && archImgDoc) {
      itemRows.push({
        collectionId: itCol.id,
        documentId: archImgDoc.id,
        title: archImgDoc.title,
        url: 'https://drive.1cloudhub.com/architecture-diagram-png',
        sourceApp: archImgDoc.sourceApp,
        fileName: archImgDoc.fileName,
        description: 'High-resolution PNG system architecture diagram for solutioning proposals.',
        sortOrder: 1,
        addedByName: 'Marcus Chen',
      });
    }
    if (itCol && runbookDoc) {
      itemRows.push({
        collectionId: itCol.id,
        documentId: runbookDoc.id,
        title: runbookDoc.title,
        url: 'https://wiki.1cloudhub.com/display/SRE/Failover-Runbook',
        sourceApp: runbookDoc.sourceApp,
        fileName: runbookDoc.fileName,
        description: 'DR failover steps and SLA verification checklist.',
        sortOrder: 2,
        addedByName: 'Marcus Chen',
      });
    }
    if (onboardingCol && sgDoc) {
      itemRows.push({
        collectionId: onboardingCol.id,
        documentId: sgDoc.id,
        title: sgDoc.title,
        url: 'https://hub.1cloudhub.com/country/singapore',
        sourceApp: sgDoc.sourceApp,
        fileName: sgDoc.fileName,
        description: 'Approved Singapore country overview deck for new regional hires.',
        sortOrder: 1,
        addedByName: 'Elena Vance',
      });
    }
    if (onboardingCol && excelDoc) {
      itemRows.push({
        collectionId: onboardingCol.id,
        documentId: excelDoc.id,
        title: excelDoc.title,
        url: 'https://sharepoint.1cloudhub.com/sites/finance/q4-forecast.xlsx',
        sourceApp: excelDoc.sourceApp,
        fileName: excelDoc.fileName,
        description: 'Commercial quotation targets & country pipeline forecast spreadsheet.',
        sortOrder: 2,
        addedByName: 'Sarah Patel',
      });
    }
    if (onboardingCol && jiraDoc) {
      itemRows.push({
        collectionId: onboardingCol.id,
        documentId: jiraDoc.id,
        title: jiraDoc.title,
        url: 'https://jira.1cloudhub.com/browse/EN-1181',
        sourceApp: jiraDoc.sourceApp,
        fileName: jiraDoc.fileName,
        description: 'Engineering checklist and rollout tracker.',
        sortOrder: 3,
        addedByName: 'Arjun Mehta',
      });
    }
    if (onboardingCol && cultureCol) {
      itemRows.push({
        collectionId: onboardingCol.id,
        childCollectionId: cultureCol.id,
        title: cultureCol.name,
        url: 'collection://culture',
        sourceApp: 'collection',
        fileName: '',
        description: cultureCol.description,
        sortOrder: 4,
        addedByName: 'Mateo Reyes',
      });
    }

    if (itemRows.length > 0) {
      await db.insert(collectionItems).values(itemRows);
    }
  }

  // 13. Migrate any previously seeded KnowledgeHub strings in Postgres to 1CH ATLAS
  const existingPrompts = await db.select().from(prompts);
  for (const p of existingPrompts) {
    if (/knowledgehub/i.test(p.promptTemplate) || /knowledgehub/i.test(p.creatorName)) {
      await db
        .update(prompts)
        .set({
          promptTemplate: p.promptTemplate.replace(/1CH\s*KnowledgeHub|1CloudHub\s*KnowledgeHub|KnowledgeHub/gi, '1CH ATLAS'),
          creatorName: p.creatorName.replace(/1CH\s*KnowledgeHub|1CloudHub\s*KnowledgeHub|KnowledgeHub/gi, '1CH ATLAS'),
        })
        .where(eq(prompts.id, p.id));
    }
  }

  const existingApps = await db.select().from(customApps);
  for (const appRow of existingApps) {
    if (
      /knowledgehub/i.test(appRow.description) ||
      /knowledgehub/i.test(appRow.instructions) ||
      /knowledgehub/i.test(appRow.creatorName)
    ) {
      await db
        .update(customApps)
        .set({
          description: appRow.description.replace(/1CH\s*KnowledgeHub|1CloudHub\s*KnowledgeHub|KnowledgeHub/gi, '1CH ATLAS'),
          instructions: appRow.instructions.replace(/1CH\s*KnowledgeHub|1CloudHub\s*KnowledgeHub|KnowledgeHub/gi, '1CH ATLAS'),
          creatorName: appRow.creatorName.replace(/1CH\s*KnowledgeHub|1CloudHub\s*KnowledgeHub|KnowledgeHub/gi, '1CH ATLAS'),
        })
        .where(eq(customApps.id, appRow.id));
    }
  }

  for (const d of allDocsPostSeed) {
    if (/knowledgehub/i.test(d.summary)) {
      await db
        .update(documents)
        .set({
          summary: d.summary.replace(/1CH\s*KnowledgeHub|1CloudHub\s*KnowledgeHub|KnowledgeHub/gi, '1CH ATLAS'),
        })
        .where(eq(documents.id, d.id));
    }
  }

  await seedRichEnterpriseData(catIdBySlug);
  await seedRealOrgDirectory();
  await seedOneCloudHubStructure(catIdBySlug);

  seededChecked = true;
  void approvalActions;
  void connectors;
}

const FICTIONAL_LEGACY_NAMES = new Set([
  'mei lin tan',
  'elena vance',
  'marcus chen',
  'alex morgan',
  'priya nair',
  'sarah patel',
  'mateo reyes',
  'rina suryani',
  'lucas ng',
  'arjun mehta',
  'hannah lim',
  'rafael santos',
  'amira rahman',
]);

/**
 * Seeds the dedicated `org_directory` table with the 70 real 1CloudHub people
 * from Microsoft 365 / Entra ID, replaces any fictional or excluded service-account rows,
 * validates against self-references / duplicates / cycles before insert, and runs a
 * post-seed integrity assertion reading back from PostgreSQL.
 */
export async function seedRealOrgDirectory(): Promise<void> {
  const validatedSeed = validateOrgDirectoryEntries(REAL_1CH_ORG_DIRECTORY, {
    throwOnViolation: true,
  });

  const existing = await db.select().from(orgDirectory);
  const existingByUid = new Map(existing.map((r) => [r.uid, r]));

  // Remove any fictional legacy rows or excluded service accounts if present
  for (const row of existing) {
    const normName = row.fullName.trim().toLowerCase().replace(/\s+/g, ' ');
    const isSelfRef = Boolean(row.managerUid && row.managerUid === row.uid);
    if (
      FICTIONAL_LEGACY_NAMES.has(normName) ||
      isExcludedServiceAccount(row) ||
      isSelfRef
    ) {
      await db.delete(orgDirectory).where(eq(orgDirectory.id, row.id));
      existingByUid.delete(row.uid);
    }
  }

  // Upsert / insert all 70 validated real 1CloudHub directory entries
  for (const person of validatedSeed) {
    if (!existingByUid.has(person.uid)) {
      await db
        .insert(orgDirectory)
        .values({
          uid: person.uid,
          fullName: person.fullName,
          jobTitle: person.jobTitle,
          department: person.department,
          email: person.email,
          verified: person.verified,
          managerUid: person.managerUid,
          country: person.country,
          location: person.location,
          role: person.role,
          photoUrl: person.photoUrl ?? null,
        })
        .onConflictDoNothing({ target: orgDirectory.uid });
    }
  }

  // Post-seed sanity check: verify no node appears in its own descendants and every person appears once
  const finalRows = await db.select().from(orgDirectory);
  assertOrgTreeIntegrity(
    finalRows.map((r) => ({
      uid: r.uid,
      fullName: r.fullName,
      jobTitle: r.jobTitle,
      department: r.department,
      email: r.email,
      verified: r.verified,
      managerUid: r.managerUid,
      country: r.country,
      location: r.location,
      role: r.role,
      photoUrl: r.photoUrl,
    })),
  );
}
