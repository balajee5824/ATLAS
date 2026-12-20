export interface TaxonomyCategoryDef {
  code: 'A' | 'B' | 'C' | 'D' | 'E' | 'F';
  slug: string;
  name: string;
  description: string;
  subcategories: string[];
  defaultOwnerTeam: 'Brand/Marketing' | 'Legal' | 'Finance';
  defaultReviewerTeam: string;
  defaultApproverRole: string;
  color: string;
}

export const SERVICE_LINES = [
  'Cloud Migration',
  'Application Modernization',
  'ERP & CRM Transformation',
  'Data & Analytics',
  'AI & GenAI',
  'Managed Services & FinOps',
] as const;

export type ServiceLine = (typeof SERVICE_LINES)[number];

const LEGACY_SERVICE_LINE_MAP: Record<string, ServiceLine> = {
  discovery: 'Cloud Migration',
  migration: 'Cloud Migration',
  'cloud migration': 'Cloud Migration',
  modernization: 'Application Modernization',
  'app modernization': 'Application Modernization',
  'application modernization': 'Application Modernization',
  'erp & crm': 'ERP & CRM Transformation',
  'erp-crm': 'ERP & CRM Transformation',
  'erp & crm transformation': 'ERP & CRM Transformation',
  'sap & erp': 'ERP & CRM Transformation',
  'data lake': 'Data & Analytics',
  'data lakehouse': 'Data & Analytics',
  'data & analytics': 'Data & Analytics',
  'ai/ml': 'AI & GenAI',
  'gen ai': 'AI & GenAI',
  'ai & genai': 'AI & GenAI',
  'managed services': 'Managed Services & FinOps',
  finops: 'Managed Services & FinOps',
  'managed services & finops': 'Managed Services & FinOps',
};

export function normalizeServiceLine(raw?: string | null): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  const mapped = LEGACY_SERVICE_LINE_MAP[trimmed.toLowerCase()];
  return mapped ?? trimmed;
}

export const ONE_CLOUD_HUB_TAXONOMY: TaxonomyCategoryDef[] = [
  {
    code: 'A',
    slug: 'company-pitch-deck',
    name: 'Company Pitch Deck',
    description: 'Single official master 1CloudHub company overview pitch deck (1CloudHub_Enterprise_Introduction_v32.pptx).',
    subcategories: ['Master Company Pitch Deck', 'Quarterly Townhall Deck'],
    defaultOwnerTeam: 'Brand/Marketing',
    defaultReviewerTeam: 'Brand/Marketing',
    defaultApproverRole: 'Content Approver',
    color: '#141212',
  },
  {
    code: 'B',
    slug: 'solution-pitch-decks',
    name: 'Solution Pitch Decks',
    description: 'Approved capability and service-line pitch decks across 1CloudHub’s 6 core offerings.',
    subcategories: [...SERVICE_LINES],
    defaultOwnerTeam: 'Brand/Marketing',
    defaultReviewerTeam: 'Presales & Delivery',
    defaultApproverRole: 'Content Approver',
    color: '#ea7a3c',
  },
  {
    code: 'C',
    slug: 'industry-pitch-decks',
    name: 'Industry Pitch Decks',
    description: 'Vertical-specific enterprise pitch decks aligned to industry regulations and outcomes.',
    subcategories: [
      'Banking & Finance',
      'Healthcare',
      'Manufacturing',
      'Retail',
      'Insurance',
    ],
    defaultOwnerTeam: 'Brand/Marketing',
    defaultReviewerTeam: 'Brand/Marketing',
    defaultApproverRole: 'Content Approver',
    color: '#2563eb',
  },
  {
    code: 'D',
    slug: 'country-pitch-decks',
    name: 'Country Pitch Decks',
    description: 'Controlled, brand-reviewed localized country pitch decks linked to official masters.',
    subcategories: ['Singapore', 'Philippines', 'Malaysia', 'Indonesia', 'India'],
    defaultOwnerTeam: 'Brand/Marketing',
    defaultReviewerTeam: 'Brand/Marketing',
    defaultApproverRole: 'Content Approver',
    color: '#0f766e',
  },
  {
    code: 'E',
    slug: 'case-studies',
    name: 'Case Studies',
    description: 'Customer success stories (42 stories across 8 industries and 6 offerings) discoverable by both Service Line and Industry.',
    subcategories: [...SERVICE_LINES],
    defaultOwnerTeam: 'Brand/Marketing',
    defaultReviewerTeam: 'Delivery (Fact-Check) & Strategy',
    defaultApproverRole: 'Content Approver',
    color: '#7c3aed',
  },
  {
    code: 'F',
    slug: 'ndas-quote-templates',
    name: 'NDAs & Quote Templates',
    description: 'Commercial proposal templates (PPTX + Excel workbook), SOWs, Deliverable Sign-Off templates, Legal NDAs, and Trust Pack materials.',
    subcategories: [
      'NDA Templates',
      'Commercial & Quotation Templates',
      'SOW & Sign-Off Templates',
      'Security & Compliance Trust Pack',
    ],
    defaultOwnerTeam: 'Legal',
    defaultReviewerTeam: 'Legal / Finance / Delivery',
    defaultApproverRole: 'Content Approver',
    color: '#b45309',
  },
];

export const INDUSTRIES = [
  'Banking & Finance',
  'Healthcare',
  'Manufacturing',
  'Retail',
  'Insurance',
  'Cross-Industry',
] as const;

export const INDUSTRY_CONFIRMATION_NOTE =
  '8 industries are represented in 1CloudHub_Success_Stories_by_Industry.pptx. Confirm the final 8-industry list with Geraldine Viji Cruz Xavio or Ajay Samuel A before locking industry tags.';

export const ANONYMIZED_CLIENT_CODENAMES = [
  'PMW',
  'Axxis',
  'Credesoft',
  'MagusGenie',
  'Concierto',
  'Astra Otoparts',
  'Century',
  'ATH System',
  'JCG',
] as const;

export function isPlaceholderDocument(doc?: {
  tags?: string[] | null;
  migrationStatus?: string | null;
  extractedMetadata?: Record<string, unknown> | null;
}): boolean {
  if (!doc) return false;
  if (doc.migrationStatus === 'placeholder_awaiting_upload') return true;
  if (doc.extractedMetadata?.awaitingRealUpload === true || doc.extractedMetadata?.isPlaceholder === true) {
    return true;
  }
  if (Array.isArray(doc.tags) && doc.tags.some((t) => t === 'awaiting-real-upload' || t === 'placeholder-record')) {
    return true;
  }
  return false;
}

export const PRIORITY_COUNTRIES = [
  'Singapore',
  'Philippines',
  'Malaysia',
  'Indonesia',
  'India',
] as const;

export const ALL_COUNTRIES = ['Global', ...PRIORITY_COUNTRIES] as const;

export const DEAL_STAGES = [
  'Awareness',
  'Discovery',
  'Solutioning',
  'Proposal',
  'Negotiation',
  'Closed / Onboarding',
] as const;

export const ORG_TEAMS = [
  'Brand/Marketing',
  'Delivery',
  'Legal',
  'Finance',
  'Sales',
  'Regional Sales',
  'Engineering',
  'Operations',
  'Executive Governance',
] as const;

export interface OwnershipRule {
  ownerTeam: string;
  reviewerTeam: string;
  approverTitle: string;
  reviewFrequency: 'quarterly';
}

export function getRequiredOwnershipModel(
  categorySlugOrName: string,
  subcategory = '',
): OwnershipRule {
  const cat = categorySlugOrName.toLowerCase();
  const sub = subcategory.toLowerCase();

  if (cat.includes('nda') || cat.includes('quote') || cat.includes('commercial')) {
    if (sub.includes('quote') || sub.includes('commercial') || sub.includes('pricing')) {
      return {
        ownerTeam: 'Finance',
        reviewerTeam: 'Finance Commercial Review',
        approverTitle: 'Content Approver',
        reviewFrequency: 'quarterly',
      };
    }
    return {
      ownerTeam: 'Legal',
      reviewerTeam: 'Legal Clause Review',
      approverTitle: 'Content Approver',
      reviewFrequency: 'quarterly',
    };
  }

  if (cat.includes('case')) {
    return {
      ownerTeam: 'Brand/Marketing',
      reviewerTeam: 'Delivery (Fact-Check) & Brand/Marketing',
      approverTitle: 'Content Approver',
      reviewFrequency: 'quarterly',
    };
  }

  return {
    ownerTeam: 'Brand/Marketing',
    reviewerTeam: 'Brand/Marketing',
    approverTitle: 'Content Approver',
    reviewFrequency: 'quarterly',
  };
}
