import { eq } from 'drizzle-orm';
import {
  categories,
  collectionItems,
  collections,
  documents,
} from './schema.ts';
import { db } from './index.ts';
import { ORG_UIDS } from '../data/orgDirectorySeed.ts';
import {
  INDUSTRY_CONFIRMATION_NOTE,
  normalizeServiceLine,
  ONE_CLOUD_HUB_TAXONOMY,
  SERVICE_LINES,
} from '../utils/taxonomy.ts';

interface PlaceholderDocDef {
  assetKey: string;
  title: string;
  fileName: string;
  mimeType: string;
  folder: string;
  categorySlug: string;
  subcategory: string;
  serviceLine: string;
  dealStage: string;
  sourceApp: string;
  country: string;
  industry: string;
  department: string;
  docType: string;
  ownerUid: string;
  ownerName: string;
  ownerTeam: string;
  reviewerName: string;
  reviewerTeam: string;
  approverName: string;
  tags: string[];
  summary: string;
  structureNotes: string;
  pairedAssetNote?: string;
}

const CONFIRMED_REAL_DOCUMENT_PLACEHOLDERS: PlaceholderDocDef[] = [
  {
    assetKey: '1ch-placeholder-enterprise-intro-v32',
    title: '1CloudHub Enterprise Introduction v32 (Placeholder — awaiting real upload)',
    fileName: '1CloudHub_Enterprise_Introduction_v32.pptx',
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    folder: '/Company Pitch Deck',
    categorySlug: 'company-pitch-deck',
    subcategory: 'Master Company Pitch Deck',
    serviceLine: 'Cloud Migration',
    dealStage: 'Awareness',
    sourceApp: 'sharepoint',
    country: 'Global',
    industry: 'Cross-Industry',
    department: 'Presales',
    docType: 'pitch_deck',
    ownerUid: ORG_UIDS.DEVIKA_VARGHESE,
    ownerName: 'Devika Varghese',
    ownerTeam: 'GTM & Strategic Alliances',
    reviewerName: 'Ajay Samuel A',
    reviewerTeam: 'Presales',
    approverName: 'Shankar VJ',
    tags: ['placeholder-record', 'awaiting-real-upload', 'company-overview', 'sharepoint', 'enterprise-intro'],
    summary:
      'Placeholder structure record (awaiting real upload) for the official 1CloudHub company overview deck discovered in SharePoint/Outlook.',
    structureNotes: [
      '# 1CloudHub_Enterprise_Introduction_v32.pptx — Placeholder Structure Record',
      '',
      '> **Status:** Placeholder — awaiting real upload via Governed Upload. No slide copy, financials, or proprietary claims have been fabricated.',
      '',
      '## Confirmed Deck Sections',
      '1. What enterprise leaders tell us',
      '2. Why 1CloudHub',
      '3. Customer journey with / without AI',
      '4. Cloud & platform partnerships',
      '5. How we engage',
      '6. Next steps',
      '',
      '## Governance Metadata',
      '- **Source discovered:** SharePoint / Outlook inventory',
      '- **Accountable owner:** Devika Varghese (VP – Platform GTM & Strategic Alliances)',
      '- **Reviewer:** Ajay Samuel A (Head of Presales)',
      '- **Next action:** Upload the official PPTX file to replace this placeholder and trigger verification review.',
    ].join('\n'),
  },
  {
    assetKey: '1ch-placeholder-success-stories-industry',
    title: '1CloudHub Success Stories by Industry (Placeholder — awaiting real upload)',
    fileName: '1CloudHub_Success_Stories_by_Industry.pptx',
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    folder: '/Case Studies/By Industry',
    categorySlug: 'case-studies',
    subcategory: 'Cloud Migration',
    serviceLine: 'Cloud Migration',
    dealStage: 'Solutioning',
    sourceApp: 'sharepoint',
    country: 'Global',
    industry: 'Cross-Industry',
    department: 'Strategy',
    docType: 'case_study',
    ownerUid: ORG_UIDS.GERALDINE_XAVIO,
    ownerName: 'Geraldine Viji Cruz Xavio',
    ownerTeam: 'Strategy',
    reviewerName: 'Ajay Samuel A',
    reviewerTeam: 'Presales',
    approverName: 'Shankar VJ',
    tags: ['placeholder-record', 'awaiting-real-upload', 'case-studies', 'by-industry', 'sharepoint'],
    summary:
      'Placeholder structure record (awaiting real upload) representing 42 customer stories across 8 industries. Confirm exact 8 industry tags with Geraldine Viji Cruz Xavio or Ajay Samuel A.',
    structureNotes: [
      '# 1CloudHub_Success_Stories_by_Industry.pptx — Placeholder Structure Record',
      '',
      '> **Status:** Placeholder — awaiting real upload via Governed Upload. No client outcomes or proprietary metrics have been fabricated.',
      '',
      '## Confirmed Deck Structure',
      '- **Volume:** 42 customer stories across 8 industries',
      '- **Navigation:** Clickable index slide + section divider slides per industry',
      '- **Per-story slide schema (one slide per story):**',
      '  - Client profile',
      '  - Business need',
      '  - Solution',
      '  - Tech stack',
      '  - Client benefit',
      '',
      `> **Industry Taxonomy Note:** ${INDUSTRY_CONFIRMATION_NOTE}`,
    ].join('\n'),
  },
  {
    assetKey: '1ch-placeholder-success-stories-offering',
    title: '1CloudHub Success Stories by Offering (Placeholder — awaiting real upload)',
    fileName: '1CloudHub_Success_Stories_by_Offering.pptx',
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    folder: '/Case Studies/By Offering',
    categorySlug: 'case-studies',
    subcategory: 'AI & GenAI',
    serviceLine: 'AI & GenAI',
    dealStage: 'Solutioning',
    sourceApp: 'sharepoint',
    country: 'Global',
    industry: 'Cross-Industry',
    department: 'Presales',
    docType: 'case_study',
    ownerUid: ORG_UIDS.AJAY_SAMUEL,
    ownerName: 'Ajay Samuel A',
    ownerTeam: 'Presales',
    reviewerName: 'Magesh Kumar Selvaraj',
    reviewerTeam: 'Delivery',
    approverName: 'Geraldine Viji Cruz Xavio',
    tags: ['placeholder-record', 'awaiting-real-upload', 'case-studies', 'by-offering', 'sharepoint'],
    summary:
      'Placeholder structure record (awaiting real upload) regrouping the same 42 customer stories by 1CloudHub’s 6 canonical service lines.',
    structureNotes: [
      '# 1CloudHub_Success_Stories_by_Offering.pptx — Placeholder Structure Record',
      '',
      '> **Status:** Placeholder — awaiting real upload via Governed Upload. No client outcomes or proprietary metrics have been fabricated.',
      '',
      '## Confirmed 6 Service-Line Grouping',
      ...SERVICE_LINES.map((s, idx) => `${idx + 1}. ${s}`),
      '',
      '## Deck Notes',
      '- Regroups the same 42 customer stories from the Industry deck without duplicating story content.',
      '- Upload the official PPTX file to enable slide-level search and Assemble Deck slide reuse.',
    ].join('\n'),
  },
  {
    assetKey: '1ch-placeholder-commercial-proposal-template',
    title: 'Commercial Proposal Template — Narrative Deck (Placeholder — awaiting real upload)',
    fileName: '1CloudHub_Commercial_Proposal_Template.pptx',
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    folder: '/Commercial Templates',
    categorySlug: 'ndas-quote-templates',
    subcategory: 'Commercial & Quotation Templates',
    serviceLine: 'Cloud Migration',
    dealStage: 'Proposal',
    sourceApp: 'sharepoint',
    country: 'Global',
    industry: 'Cross-Industry',
    department: 'Sales',
    docType: 'quotation_template',
    ownerUid: ORG_UIDS.RAMAKRISHNA_PHANI,
    ownerName: 'Ramakrishna Phani Jonnavittula',
    ownerTeam: 'Sales',
    reviewerName: 'Sivakumar Kalyanaraman',
    reviewerTeam: 'Finance',
    approverName: 'Sivakumar Kalyanaraman',
    tags: ['placeholder-record', 'awaiting-real-upload', 'commercial-proposal', 'pptx', 'paired-template'],
    summary:
      'Placeholder structure record (awaiting real upload) for the budgetary/commercial proposal narrative PPTX, paired with the Excel commercials workbook.',
    pairedAssetNote: 'Paired with 1CloudHub_Commercials_Workbook_Template.xlsx (Excel pricing workings).',
    structureNotes: [
      '# Commercial Proposal Template (PPTX) — Placeholder Structure Record',
      '',
      '> **Status:** Placeholder — awaiting real upload via Governed Upload. No pricing figures or commercial terms have been included.',
      '',
      '## Usage & Pairing',
      '- Used for budgetary and formal commercial proposals across Sales and Presales.',
      '- **Paired workbook:** `1CloudHub_Commercials_Workbook_Template.xlsx` (pricing workings & estimator).',
      '- Upload the real PPTX file and link/upload the matching Excel workbook under the same Governance owner.',
    ].join('\n'),
  },
  {
    assetKey: '1ch-placeholder-commercials-workbook',
    title: 'Commercials Workbook Template — Pricing Workings (Placeholder — awaiting real upload)',
    fileName: '1CloudHub_Commercials_Workbook_Template.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    folder: '/Commercial Templates',
    categorySlug: 'ndas-quote-templates',
    subcategory: 'Commercial & Quotation Templates',
    serviceLine: 'Managed Services & FinOps',
    dealStage: 'Proposal',
    sourceApp: 'sharepoint',
    country: 'Global',
    industry: 'Cross-Industry',
    department: 'Finance',
    docType: 'quotation_template',
    ownerUid: ORG_UIDS.SIVAKUMAR_K,
    ownerName: 'Sivakumar Kalyanaraman',
    ownerTeam: 'Finance',
    reviewerName: 'Ramakrishna Phani Jonnavittula',
    reviewerTeam: 'Sales',
    approverName: 'Sivakumar Kalyanaraman',
    tags: ['placeholder-record', 'awaiting-real-upload', 'commercials-workbook', 'xlsx', 'paired-template'],
    summary:
      'Placeholder structure record (awaiting real upload) for the paired Excel pricing workings workbook accompanying the Commercial Proposal PPTX.',
    pairedAssetNote: 'Paired with 1CloudHub_Commercial_Proposal_Template.pptx (narrative deck).',
    structureNotes: [
      '# Commercials Workbook Template (Excel) — Placeholder Structure Record',
      '',
      '> **Status:** Placeholder — awaiting real upload via Governed Upload. No rate cards, margins, or proprietary commercial terms are stored here.',
      '',
      '## Usage & Pairing',
      '- Paired with `1CloudHub_Commercial_Proposal_Template.pptx`.',
      '- Accountable Finance owner: Sivakumar Kalyanaraman (CFO).',
      '- Upload the official XLSX template through Governed Upload to enable field guidance and approval tracking.',
    ].join('\n'),
  },
  {
    assetKey: '1ch-placeholder-sow-templates',
    title: 'SOW (Statement of Work) Template Pack (Placeholder — awaiting real upload)',
    fileName: '1CloudHub_SOW_Templates_Pack.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    folder: '/Delivery Templates/SOWs',
    categorySlug: 'ndas-quote-templates',
    subcategory: 'SOW & Sign-Off Templates',
    serviceLine: 'Cloud Migration',
    dealStage: 'Negotiation',
    sourceApp: 'sharepoint',
    country: 'Global',
    industry: 'Cross-Industry',
    department: 'Delivery',
    docType: 'nda_template',
    ownerUid: ORG_UIDS.MAGESH_KUMAR,
    ownerName: 'Magesh Kumar Selvaraj',
    ownerTeam: 'Delivery',
    reviewerName: 'Sivakumar Kalyanaraman',
    reviewerTeam: 'Finance',
    approverName: 'Magesh Kumar Selvaraj',
    tags: ['placeholder-record', 'awaiting-real-upload', 'sow-template', 'delivery', 'landing-zone', 'aws-billing', 'genai-scoping'],
    summary:
      'Placeholder structure record (awaiting real upload) covering per-engagement SOW templates (landing zone deployment, AWS billing setup, GenAI opportunity scoping).',
    structureNotes: [
      '# SOW (Statement of Work) Template Pack — Placeholder Structure Record',
      '',
      '> **Status:** Placeholder — awaiting real upload via Governed Upload. No legal clauses or engagement commercials are fabricated.',
      '',
      '## Confirmed Engagement Template Variants',
      '1. Landing Zone Deployment SOW',
      '2. AWS Billing Setup SOW',
      '3. GenAI Opportunity Scoping SOW',
      '',
      '- Upload each approved SOW DOCX file to track engagement versions and sign-off status.',
    ].join('\n'),
  },
  {
    assetKey: '1ch-placeholder-project-signoff-template',
    title: 'Project Sign-Off & Deliverable Status Template (Placeholder — awaiting real upload)',
    fileName: '1CloudHub_Project_SignOff_Deliverable_Status.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    folder: '/Delivery Templates/Sign-Off',
    categorySlug: 'ndas-quote-templates',
    subcategory: 'SOW & Sign-Off Templates',
    serviceLine: 'Managed Services & FinOps',
    dealStage: 'Closed / Onboarding',
    sourceApp: 'sharepoint',
    country: 'Global',
    industry: 'Cross-Industry',
    department: 'Delivery',
    docType: 'nda_template',
    ownerUid: ORG_UIDS.MAGESH_KUMAR,
    ownerName: 'Magesh Kumar Selvaraj',
    ownerTeam: 'Delivery',
    reviewerName: 'Ajay Samuel A',
    reviewerTeam: 'Presales',
    approverName: 'Magesh Kumar Selvaraj',
    tags: ['placeholder-record', 'awaiting-real-upload', 'sign-off', 'deliverable-status', 'delivery'],
    summary:
      'Placeholder structure record (awaiting real upload) for the client deliverable confirmation and project sign-off template.',
    structureNotes: [
      '# Project Sign-Off / Deliverable Status Template — Placeholder Structure Record',
      '',
      '> **Status:** Placeholder — awaiting real upload via Governed Upload.',
      '',
      '## Purpose',
      '- Used by Delivery managers to confirm completed engagement deliverables and obtain formal client sign-off.',
      '- Upload the official DOCX/PDF template from SharePoint to replace this placeholder.',
    ].join('\n'),
  },
  {
    assetKey: '1ch-placeholder-quarterly-townhall',
    title: '1CloudHub Quarterly Townhall Deck (Placeholder — awaiting real upload)',
    fileName: '1CloudHub_Quarterly_Townhall_Deck.pptx',
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    folder: '/Company Pitch Deck/Townhalls',
    categorySlug: 'company-pitch-deck',
    subcategory: 'Quarterly Townhall Deck',
    serviceLine: 'AI & GenAI',
    dealStage: 'Awareness',
    sourceApp: 'sharepoint',
    country: 'Global',
    industry: 'Cross-Industry',
    department: 'Executive',
    docType: 'pitch_deck',
    ownerUid: ORG_UIDS.SHANKAR_VJ,
    ownerName: 'Shankar VJ',
    ownerTeam: 'Executive',
    reviewerName: 'Magesh Kumar Selvaraj',
    reviewerTeam: 'Delivery',
    approverName: 'Shankar VJ',
    tags: ['placeholder-record', 'awaiting-real-upload', 'townhall', 'playbook', 'internal'],
    summary:
      'Placeholder structure record (awaiting real upload) for the quarterly townhall deck including Presales wins, Delivery customer impact, and Cloud/AI/Platform Playbook.',
    structureNotes: [
      '# 1CloudHub Quarterly Townhall Deck — Placeholder Structure Record',
      '',
      '> **Status:** Placeholder — awaiting real upload via Governed Upload. No internal metrics or presentation copy have been fabricated.',
      '',
      '## Confirmed Deck Sections',
      '1. Presales – Solutions Behind the Wins',
      '2. Delivery – Customer Success & Impact',
      '3. Playbook – Cloud / AI / Platform Strategy',
    ].join('\n'),
  },
  {
    assetKey: '1ch-placeholder-security-compliance-trust-pack',
    title: 'Security & Compliance Trust Pack (Placeholder — awaiting real upload)',
    fileName: '1CloudHub_Security_Compliance_Trust_Pack.pptx',
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    folder: '/Presales Templates/Trust Pack',
    categorySlug: 'ndas-quote-templates',
    subcategory: 'Security & Compliance Trust Pack',
    serviceLine: 'Managed Services & FinOps',
    dealStage: 'Solutioning',
    sourceApp: 'sharepoint',
    country: 'Global',
    industry: 'Cross-Industry',
    department: 'Technology',
    docType: 'pitch_deck',
    ownerUid: ORG_UIDS.SRI_RAJALINGAM,
    ownerName: 'Sri Rajalingam',
    ownerTeam: 'Technology',
    reviewerName: 'Ajay Samuel A',
    reviewerTeam: 'Presales',
    approverName: 'Sri Rajalingam',
    tags: ['placeholder-record', 'awaiting-real-upload', 'security', 'compliance', 'trust-pack', 'technical-validation'],
    summary:
      'Placeholder structure record (awaiting real upload) aligned with the platform’s "Security & Compliance Trust Pack" Deal Kit for technical validation.',
    structureNotes: [
      '# Security & Compliance Trust Pack — Placeholder Structure Record',
      '',
      '> **Status:** Placeholder — awaiting real upload via Governed Upload. Aligned with the existing "Security & Compliance Trust Pack" Deal Kit.',
      '',
      '## Scope',
      '- Technical validation collateral, security posture briefs, and compliance attestation materials owned by Technology & Presales.',
      '- Upload the official PPTX/PDF trust pack to verify and publish for client validation calls.',
    ].join('\n'),
  },
];

// Observed internal engagement codenames — anonymized placeholder records ONLY (no email bodies or financials).
const ENGAGEMENT_CODENAME_PLACEHOLDERS: Array<{
  codename: string;
  docLabel: string;
  serviceLine: string;
  dealStage: string;
  docType: string;
  categorySlug: string;
  subcategory: string;
  ownerUid: string;
  ownerName: string;
  ownerTeam: string;
  fileExt: string;
}> = [
  {
    codename: 'PMW',
    docLabel: 'Proposal & Scoping Record',
    serviceLine: 'Cloud Migration',
    dealStage: 'Proposal',
    docType: 'quotation_template',
    categorySlug: 'ndas-quote-templates',
    subcategory: 'Commercial & Quotation Templates',
    ownerUid: ORG_UIDS.RAMAKRISHNA_PHANI,
    ownerName: 'Ramakrishna Phani Jonnavittula',
    ownerTeam: 'Sales',
    fileExt: 'pptx',
  },
  {
    codename: 'Axxis',
    docLabel: 'Commercial Proposal Reference',
    serviceLine: 'ERP & CRM Transformation',
    dealStage: 'Proposal',
    docType: 'quotation_template',
    categorySlug: 'ndas-quote-templates',
    subcategory: 'Commercial & Quotation Templates',
    ownerUid: ORG_UIDS.RAMAKRISHNA_PHANI,
    ownerName: 'Ramakrishna Phani Jonnavittula',
    ownerTeam: 'Sales',
    fileExt: 'pptx',
  },
  {
    codename: 'Credesoft',
    docLabel: 'Engagement SOW Placeholder',
    serviceLine: 'Application Modernization',
    dealStage: 'Negotiation',
    docType: 'nda_template',
    categorySlug: 'ndas-quote-templates',
    subcategory: 'SOW & Sign-Off Templates',
    ownerUid: ORG_UIDS.MAGESH_KUMAR,
    ownerName: 'Magesh Kumar Selvaraj',
    ownerTeam: 'Delivery',
    fileExt: 'docx',
  },
  {
    codename: 'MagusGenie',
    docLabel: 'GenAI Opportunity Scoping Placeholder',
    serviceLine: 'AI & GenAI',
    dealStage: 'Discovery',
    docType: 'pitch_deck',
    categorySlug: 'solution-pitch-decks',
    subcategory: 'AI & GenAI',
    ownerUid: ORG_UIDS.AJAY_SAMUEL,
    ownerName: 'Ajay Samuel A',
    ownerTeam: 'Presales',
    fileExt: 'pptx',
  },
  {
    codename: 'Concierto',
    docLabel: 'Data & Analytics Brief Placeholder',
    serviceLine: 'Data & Analytics',
    dealStage: 'Solutioning',
    docType: 'pitch_deck',
    categorySlug: 'solution-pitch-decks',
    subcategory: 'Data & Analytics',
    ownerUid: ORG_UIDS.AJAY_SAMUEL,
    ownerName: 'Ajay Samuel A',
    ownerTeam: 'Presales',
    fileExt: 'pptx',
  },
  {
    codename: 'Astra Otoparts',
    docLabel: 'Deliverable Sign-Off Placeholder',
    serviceLine: 'Managed Services & FinOps',
    dealStage: 'Closed / Onboarding',
    docType: 'nda_template',
    categorySlug: 'ndas-quote-templates',
    subcategory: 'SOW & Sign-Off Templates',
    ownerUid: ORG_UIDS.MAGESH_KUMAR,
    ownerName: 'Magesh Kumar Selvaraj',
    ownerTeam: 'Delivery',
    fileExt: 'docx',
  },
  {
    codename: 'Century',
    docLabel: 'AWS Billing & Landing Zone Placeholder',
    serviceLine: 'Cloud Migration',
    dealStage: 'Negotiation',
    docType: 'nda_template',
    categorySlug: 'ndas-quote-templates',
    subcategory: 'SOW & Sign-Off Templates',
    ownerUid: ORG_UIDS.MAGESH_KUMAR,
    ownerName: 'Magesh Kumar Selvaraj',
    ownerTeam: 'Delivery',
    fileExt: 'docx',
  },
  {
    codename: 'ATH System',
    docLabel: 'Technical Validation Placeholder',
    serviceLine: 'Application Modernization',
    dealStage: 'Solutioning',
    docType: 'pitch_deck',
    categorySlug: 'ndas-quote-templates',
    subcategory: 'Security & Compliance Trust Pack',
    ownerUid: ORG_UIDS.SRI_RAJALINGAM,
    ownerName: 'Sri Rajalingam',
    ownerTeam: 'Technology',
    fileExt: 'pptx',
  },
  {
    codename: 'JCG',
    docLabel: 'Commercials & Proposal History Placeholder',
    serviceLine: 'ERP & CRM Transformation',
    dealStage: 'Proposal',
    docType: 'quotation_template',
    categorySlug: 'ndas-quote-templates',
    subcategory: 'Commercial & Quotation Templates',
    ownerUid: ORG_UIDS.SIVAKUMAR_K,
    ownerName: 'Sivakumar Kalyanaraman',
    ownerTeam: 'Finance',
    fileExt: 'xlsx',
  },
];

const ONE_CLOUD_HUB_COLLECTIONS: Array<{
  name: string;
  emoji: string;
  description: string;
  creatorUid: string;
  creatorName: string;
  isPinned: boolean;
  assetKeys: string[];
}> = [
  {
    name: 'Company Pitch & Brand',
    emoji: '🏛️',
    description:
      'Master 1CloudHub company overview deck (v32) and official corporate positioning assets.',
    creatorUid: ORG_UIDS.DEVIKA_VARGHESE,
    creatorName: 'Devika Varghese',
    isPinned: true,
    assetKeys: ['1ch-placeholder-enterprise-intro-v32', '1ch-placeholder-quarterly-townhall'],
  },
  {
    name: 'Success Stories & Case Studies',
    emoji: '🏆',
    description:
      '42 customer success stories indexed by 8 industries (confirm list with Geraldine / Ajay) and 6 canonical service lines.',
    creatorUid: ORG_UIDS.GERALDINE_XAVIO,
    creatorName: 'Geraldine Viji Cruz Xavio',
    isPinned: true,
    assetKeys: [
      '1ch-placeholder-success-stories-industry',
      '1ch-placeholder-success-stories-offering',
    ],
  },
  {
    name: 'Solution & Service Line Playbooks',
    emoji: '⚡',
    description:
      'Canonical offerings: Cloud Migration, Application Modernization, ERP & CRM Transformation, Data & Analytics, AI & GenAI, and Managed Services & FinOps.',
    creatorUid: ORG_UIDS.AJAY_SAMUEL,
    creatorName: 'Ajay Samuel A',
    isPinned: true,
    assetKeys: [
      '1ch-placeholder-success-stories-offering',
      '1ch-placeholder-codename-magusgenie',
      '1ch-placeholder-codename-concierto',
    ],
  },
  {
    name: 'Commercial Proposals & Deal Templates',
    emoji: '💼',
    description:
      'Paired Commercial Proposal PPTX narrative and Finance-stewarded Excel commercials workbook templates.',
    creatorUid: ORG_UIDS.RAMAKRISHNA_PHANI,
    creatorName: 'Ramakrishna Phani Jonnavittula',
    isPinned: true,
    assetKeys: [
      '1ch-placeholder-commercial-proposal-template',
      '1ch-placeholder-commercials-workbook',
      '1ch-placeholder-codename-pmw',
      '1ch-placeholder-codename-axxis',
      '1ch-placeholder-codename-jcg',
    ],
  },
  {
    name: 'Delivery SOWs & Sign-Off Packs',
    emoji: '📋',
    description:
      'Statement of Work templates (landing zone, AWS billing, GenAI scoping) and client deliverable sign-off templates.',
    creatorUid: ORG_UIDS.MAGESH_KUMAR,
    creatorName: 'Magesh Kumar Selvaraj',
    isPinned: true,
    assetKeys: [
      '1ch-placeholder-sow-templates',
      '1ch-placeholder-project-signoff-template',
      '1ch-placeholder-codename-credesoft',
      '1ch-placeholder-codename-astra-otoparts',
      '1ch-placeholder-codename-century',
    ],
  },
  {
    name: 'Security & Compliance Trust Pack',
    emoji: '🛡️',
    description:
      'Technical validation and security/compliance pack aligned with the platform Deal Kit naming.',
    creatorUid: ORG_UIDS.SRI_RAJALINGAM,
    creatorName: 'Sri Rajalingam',
    isPinned: false,
    assetKeys: [
      '1ch-placeholder-security-compliance-trust-pack',
      '1ch-placeholder-codename-ath-system',
    ],
  },
  {
    name: 'Townhalls & Operating Strategy',
    emoji: '🧭',
    description:
      'Quarterly townhall decks featuring Presales wins, Delivery customer impact, and the Cloud/AI/Platform Playbook.',
    creatorUid: ORG_UIDS.SHANKAR_VJ,
    creatorName: 'Shankar VJ',
    isPinned: false,
    assetKeys: ['1ch-placeholder-quarterly-townhall'],
  },
  {
    name: 'Client Engagement Workspaces (Sample)',
    emoji: '📁',
    description:
      'Anonymized placeholder records anchored on observed internal codenames (PMW, Axxis, Credesoft, MagusGenie, Concierto, Astra Otoparts, Century, ATH System, JCG) — awaiting real file uploads.',
    creatorUid: 'org-sudha-kannan',
    creatorName: 'Sudha Kannan',
    isPinned: false,
    assetKeys: ENGAGEMENT_CODENAME_PLACEHOLDERS.map(
      (e) => `1ch-placeholder-codename-${e.codename.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    ),
  },
];

// Map legacy fictional collection owners to real 1CloudHub leaders when migrating existing collections
const LEGACY_COLLECTION_OWNER_UPGRADE: Record<string, { uid: string; name: string }> = {
  'company pitch deck': { uid: ORG_UIDS.DEVIKA_VARGHESE, name: 'Devika Varghese' },
  'solution pitch decks': { uid: ORG_UIDS.AJAY_SAMUEL, name: 'Ajay Samuel A' },
  'industry pitch decks': { uid: ORG_UIDS.GERALDINE_XAVIO, name: 'Geraldine Viji Cruz Xavio' },
  'country pitch decks': { uid: ORG_UIDS.RAMAKRISHNA_PHANI, name: 'Ramakrishna Phani Jonnavittula' },
  'case studies': { uid: ORG_UIDS.GERALDINE_XAVIO, name: 'Geraldine Viji Cruz Xavio' },
  'ndas & quote templates': { uid: ORG_UIDS.SIVAKUMAR_K, name: 'Sivakumar Kalyanaraman' },
  pillars: { uid: ORG_UIDS.SHANKAR_VJ, name: 'Shankar VJ' },
  benefits: { uid: ORG_UIDS.SRIDHAR_MANI_RAO, name: 'Sridhar Mani Rao' },
  'it resources': { uid: ORG_UIDS.SRI_RAJALINGAM, name: 'Sri Rajalingam' },
  'company culture and resources': { uid: ORG_UIDS.SHANKAR_VJ, name: 'Shankar VJ' },
  onboarding: { uid: ORG_UIDS.SRIDHAR_MANI_RAO, name: 'Sridhar Mani Rao' },
};

export async function seedOneCloudHubStructure(catIdBySlug: Map<string, number>): Promise<void> {
  // 1. Update taxonomy category descriptions in Postgres to stay aligned with canonical 6 service lines
  for (const def of ONE_CLOUD_HUB_TAXONOMY) {
    await db
      .update(categories)
      .set({ description: def.description })
      .where(eq(categories.slug, def.slug));
  }

  // 2. Migrate any existing document serviceLine values to the canonical 6 1CloudHub offerings
  const existingDocs = await db.select().from(documents);
  const existingByKey = new Map<string, typeof documents.$inferSelect>();
  const nonPlaceholderFileNames = new Set<string>();
  for (const d of existingDocs) {
    if (d.assetKey) existingByKey.set(d.assetKey, d);
    if (d.fileName && d.migrationStatus !== 'placeholder_awaiting_upload') {
      nonPlaceholderFileNames.add(d.fileName.toLowerCase());
    }
    if (d.serviceLine) {
      const normalized = normalizeServiceLine(d.serviceLine);
      if (normalized !== d.serviceLine) {
        await db
          .update(documents)
          .set({ serviceLine: normalized })
          .where(eq(documents.id, d.id));
      }
    }
  }

  // 3. Idempotently insert confirmed real-document placeholders (skip if already uploaded or seeded)
  for (const item of CONFIRMED_REAL_DOCUMENT_PLACEHOLDERS) {
    if (existingByKey.has(item.assetKey)) continue;
    // Do not insert a placeholder if a real file with the same fileName already exists
    if (nonPlaceholderFileNames.has(item.fileName.toLowerCase())) continue;

    const catId = catIdBySlug.get(item.categorySlug) ?? null;
    const [inserted] = await db
      .insert(documents)
      .values({
        title: item.title,
        fileName: item.fileName,
        mimeType: item.mimeType,
        fileSize: Buffer.byteLength(item.structureNotes, 'utf8'),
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
        status: 'draft',
        accessLevel: 'public',
        allowedDepartments: [item.department, 'Sales', 'Presales', 'Delivery'],
        tags: item.tags,
        summary: item.summary,
        content: item.structureNotes,
        extractedMetadata: {
          isPlaceholder: true,
          awaitingRealUpload: true,
          sourceDiscovery: 'Outlook & SharePoint structure inventory',
          pairedAssetNote: item.pairedAssetNote || '',
          industryConfirmationNote: item.assetKey.includes('industry') ? INDUSTRY_CONFIRMATION_NOTE : '',
        },
        currentVersion: 1,
        reviewFrequency: 'quarterly',
        verificationStatus: 'unverified',
        verificationReason: 'Placeholder record — awaiting real file upload from SharePoint / Outlook',
        assetKey: item.assetKey,
        migrationStatus: 'placeholder_awaiting_upload',
        viewCount: 0,
        downloadCount: 0,
      })
      .returning();
    if (inserted) {
      existingByKey.set(item.assetKey, inserted);
    }
  }

  // 4. Idempotently insert anonymized engagement codename placeholders (NO client financials or email bodies)
  for (const entry of ENGAGEMENT_CODENAME_PLACEHOLDERS) {
    const slug = entry.codename.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const assetKey = `1ch-placeholder-codename-${slug}`;
    if (existingByKey.has(assetKey)) continue;

    const fileName = `${entry.codename.replace(/\s+/g, '_')}_${entry.docLabel.replace(/[^A-Za-z0-9]+/g, '_')}.${entry.fileExt}`;
    const content = [
      `# ${entry.codename} — ${entry.docLabel} (Placeholder)`,
      '',
      '> **Status:** Anonymized sample placeholder — awaiting real upload. Do not rely on this record for commercial terms, financials, or legal commitments.',
      '',
      `- **Engagement codename:** ${entry.codename} (observed in internal correspondence)`,
      `- **Service line:** ${entry.serviceLine}`,
      `- **Deal stage:** ${entry.dealStage}`,
      `- **Accountable owner:** ${entry.ownerName} (${entry.ownerTeam})`,
      '- **Next step:** Upload the actual document through Governed Upload to replace this placeholder and request verification.',
    ].join('\n');

    const [inserted] = await db
      .insert(documents)
      .values({
        title: `[Sample] ${entry.codename} — ${entry.docLabel} (awaiting real upload)`,
        fileName,
        mimeType:
          entry.fileExt === 'xlsx'
            ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
            : entry.fileExt === 'docx'
              ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
              : 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        fileSize: Buffer.byteLength(content, 'utf8'),
        folder: '/Client Engagements (Sample)',
        categoryId: catIdBySlug.get(entry.categorySlug) ?? null,
        subcategory: entry.subcategory,
        serviceLine: entry.serviceLine,
        dealStage: entry.dealStage,
        sourceApp: 'sharepoint',
        sourceUrl: '',
        country: 'Global',
        industry: 'Cross-Industry',
        department: entry.ownerTeam,
        docType: entry.docType,
        ownerUid: entry.ownerUid,
        ownerName: entry.ownerName,
        ownerTeam: entry.ownerTeam,
        reviewerName: 'Ajay Samuel A',
        reviewerTeam: 'Presales',
        approverName: 'Ramakrishna Phani Jonnavittula',
        status: 'draft',
        accessLevel: 'public',
        allowedDepartments: ['Sales', 'Presales', 'Delivery'],
        tags: ['placeholder-record', 'awaiting-real-upload', 'sample-engagement', slug],
        summary: `Anonymized placeholder record for engagement codename ${entry.codename} (${entry.serviceLine}). Awaiting real file upload.`,
        content,
        extractedMetadata: {
          isPlaceholder: true,
          awaitingRealUpload: true,
          anonymizedCodename: entry.codename,
          sourceDiscovery: 'Observed internal engagement codename (no email bodies or financials seeded)',
        },
        currentVersion: 1,
        reviewFrequency: 'quarterly',
        verificationStatus: 'unverified',
        verificationReason: 'Anonymized sample record — awaiting real file upload',
        assetKey,
        migrationStatus: 'placeholder_awaiting_upload',
        viewCount: 0,
        downloadCount: 0,
      })
      .returning();
    if (inserted) {
      existingByKey.set(assetKey, inserted);
    }
  }

  // 5. Upgrade legacy fictional collection owners to real 1CloudHub leaders & seed 1CloudHub-specific collections
  const existingCols = await db.select().from(collections);
  const colByLowerName = new Map(existingCols.map((c) => [c.name.toLowerCase(), c]));
  const existingItems = await db.select().from(collectionItems);
  const linkedDocIdsByCol = new Map<number, Set<number>>();
  for (const ci of existingItems) {
    if (!ci.documentId) continue;
    const set = linkedDocIdsByCol.get(ci.collectionId) ?? new Set<number>();
    set.add(ci.documentId);
    linkedDocIdsByCol.set(ci.collectionId, set);
  }

  // Reassign any legacy fictional `seed-*` owners on existing collections to real 1CloudHub leaders
  for (const col of existingCols) {
    const upgrade = LEGACY_COLLECTION_OWNER_UPGRADE[col.name.toLowerCase()];
    if (upgrade && col.creatorUid.startsWith('seed-')) {
      await db
        .update(collections)
        .set({
          creatorUid: upgrade.uid,
          creatorName: upgrade.name,
          updatedAt: new Date(),
        })
        .where(eq(collections.id, col.id));
    }
  }

  // Ensure every 1CloudHub-specific collection exists and links its matching placeholder/real documents
  for (const def of ONE_CLOUD_HUB_COLLECTIONS) {
    let col = colByLowerName.get(def.name.toLowerCase());
    if (!col) {
      const [inserted] = await db
        .insert(collections)
        .values({
          name: def.name,
          emoji: def.emoji,
          description: def.description,
          creatorUid: def.creatorUid,
          creatorName: def.creatorName,
          isPinned: def.isPinned,
        })
        .returning();
      col = inserted;
      colByLowerName.set(def.name.toLowerCase(), col);
    }

    const linkedSet = linkedDocIdsByCol.get(col.id) ?? new Set<number>();
    let sortOrder = linkedSet.size + 1;
    const toInsert: Array<typeof collectionItems.$inferInsert> = [];
    for (const key of def.assetKeys) {
      const doc = existingByKey.get(key);
      if (!doc || linkedSet.has(doc.id)) continue;
      linkedSet.add(doc.id);
      toInsert.push({
        collectionId: col.id,
        documentId: doc.id,
        title: doc.title,
        url: doc.sourceUrl || '',
        sourceApp: doc.sourceApp,
        fileName: doc.fileName,
        description: doc.summary.slice(0, 160),
        sortOrder: sortOrder++,
        addedByName: def.creatorName,
      });
    }
    if (toInsert.length > 0) {
      await db.insert(collectionItems).values(toInsert);
    }
  }
}
