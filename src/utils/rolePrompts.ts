export interface SuggestedRolePrompt {
  id: string;
  roleGroup: 'sales' | 'presales' | 'delivery' | 'admin';
  text: string;
  /** Optional action route. When 'assemble-deck', clicking routes directly to Assemble Deck. */
  action?: 'prefill' | 'assemble-deck';
  /** Concise tag describing the workflow focus (e.g. "Case Studies", "Deck Builder"). */
  topic: string;
}

const SALES_PROMPTS: SuggestedRolePrompt[] = [
  {
    id: 'sales-win-summary',
    roleGroup: 'sales',
    text: 'Summarize our win in [industry] — pull the closest matching success story.',
    action: 'prefill',
    topic: 'Success Stories',
  },
  {
    id: 'sales-commercial-structure',
    roleGroup: 'sales',
    text: "What's our standard commercial proposal structure for a [cloud/ERP/data] engagement?",
    action: 'prefill',
    topic: 'Proposals',
  },
  {
    id: 'sales-case-studies',
    roleGroup: 'sales',
    text: 'Find case studies we can share with a [industry] prospect.',
    action: 'prefill',
    topic: 'Case Studies',
  },
  {
    id: 'sales-pricing-objections',
    roleGroup: 'sales',
    text: 'What objections have come up before around [AWS/Azure] migration pricing, and how did we respond?',
    action: 'prefill',
    topic: 'Pricing',
  },
  {
    id: 'sales-sow-template',
    roleGroup: 'sales',
    text: 'Pull the latest verified SOW template for a [fixed-bid/time-and-materials] engagement.',
    action: 'prefill',
    topic: 'Templates',
  },
  {
    id: 'sales-proposal-status',
    roleGroup: 'sales',
    text: "What's the status of the [client name] proposal — has it been approved?",
    action: 'prefill',
    topic: 'Governance',
  },
];

const PRESALES_PROMPTS: SuggestedRolePrompt[] = [
  {
    id: 'presales-assemble-deck',
    roleGroup: 'presales',
    text: 'Assemble a deck on [topic] for a [industry] prospect from verified slides.',
    action: 'assemble-deck',
    topic: 'Assemble Deck',
  },
  {
    id: 'presales-enterprise-intro-ai',
    roleGroup: 'presales',
    text: "What's in our Enterprise Introduction deck's AI/cloud partnership section?",
    action: 'prefill',
    topic: 'Pitch Decks',
  },
  {
    id: 'presales-service-line-stories',
    roleGroup: 'presales',
    text: 'Find our strongest success stories for [service line: cloud migration / app modernization / ERP-CRM / data & analytics / AI & GenAI / managed services].',
    action: 'prefill',
    topic: 'Success Stories',
  },
  {
    id: 'presales-security-pack',
    roleGroup: 'presales',
    text: "What's our standard technical validation / security & compliance pack?",
    action: 'prefill',
    topic: 'Trust Pack',
  },
  {
    id: 'presales-commercials-fields',
    roleGroup: 'presales',
    text: 'Summarize the commercials template fields I need to fill in for a new proposal.',
    action: 'prefill',
    topic: 'Commercials',
  },
  {
    id: 'presales-industry-case-studies',
    roleGroup: 'presales',
    text: 'What case studies exist for [industry], and which are most recently verified?',
    action: 'prefill',
    topic: 'Verification',
  },
];

const DELIVERY_PROMPTS: SuggestedRolePrompt[] = [
  {
    id: 'delivery-sow-signoff',
    roleGroup: 'delivery',
    text: 'Pull the latest SOW sign-off template.',
    action: 'prefill',
    topic: 'Templates',
  },
  {
    id: 'delivery-landing-zone-kickoff',
    roleGroup: 'delivery',
    text: "What's our standard kickoff checklist for a landing zone deployment?",
    action: 'prefill',
    topic: 'Checklists',
  },
  {
    id: 'delivery-playbook-section',
    roleGroup: 'delivery',
    text: 'Find the delivery playbook section on [cloud migration/FinOps/managed services].',
    action: 'prefill',
    topic: 'Playbook',
  },
  {
    id: 'delivery-client-verified-docs',
    roleGroup: 'delivery',
    text: 'What verified documents exist for the [client name] engagement?',
    action: 'prefill',
    topic: 'Engagements',
  },
  {
    id: 'delivery-townhall-stories',
    roleGroup: 'delivery',
    text: 'Summarize our customer success & impact stories from the latest townhall deck.',
    action: 'prefill',
    topic: 'Townhall',
  },
];

const ADMIN_PROMPTS: SuggestedRolePrompt[] = [
  {
    id: 'admin-pending-verification-30d',
    roleGroup: 'admin',
    text: 'Show documents pending verification older than 30 days.',
    action: 'prefill',
    topic: 'Governance',
  },
  {
    id: 'admin-lowest-verification-collections',
    roleGroup: 'admin',
    text: 'Which collections have the lowest verification coverage?',
    action: 'prefill',
    topic: 'Coverage',
  },
  {
    id: 'admin-zero-result-queries',
    roleGroup: 'admin',
    text: "Summarize this month's zero-result search queries — what content gaps do they point to?",
    action: 'prefill',
    topic: 'Content Gaps',
  },
];

export const ROLE_SUGGESTED_PROMPTS = {
  sales: SALES_PROMPTS,
  presales: PRESALES_PROMPTS,
  delivery: DELIVERY_PROMPTS,
  admin: ADMIN_PROMPTS,
} as const;

export function getSuggestedPromptsForRole(role: string): {
  label: string;
  prompts: SuggestedRolePrompt[];
} {
  const normalized = (role || '').trim().toLowerCase();
  if (normalized === 'admin') {
    return { label: 'Admin', prompts: [...ADMIN_PROMPTS] };
  }
  if (normalized === 'presales') {
    return { label: 'Presales', prompts: [...PRESALES_PROMPTS] };
  }
  if (normalized === 'delivery') {
    return { label: 'Delivery', prompts: [...DELIVERY_PROMPTS] };
  }
  return { label: 'Sales', prompts: [...SALES_PROMPTS] };
}
