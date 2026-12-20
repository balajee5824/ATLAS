/**
 * Lightweight pre-retrieval intent classifier for direct "about this platform"
 * questions, plus the maintained canonical description of 1CH ATLAS.
 */

const PLATFORM_SUBJECT_RE =
  /\b(1ch\s*atlas|atlas\s+platform|this\s+(?:platform|tool|app|application|hub|system|portal|workspace)|the\s+(?:1ch\s*atlas|atlas)\s+(?:platform|hub|tool|app))\b/i;

const STANDALONE_ATLAS_RE = /\b(1ch\s*atlas|atlas)\b/i;

const DIRECT_IDENTITY_PATTERNS: RegExp[] = [
  // "What is 1CH ATLAS...", "What is this platform..."
  /^\s*(?:can you\s+(?:tell me|explain)\s+)?what\s+(?:is|are)\s+(?:the\s+)?(?:1ch\s*atlas|atlas\b(?!\s+(?:rollout|target|kpi|metric|budget|roadmap|adoption|migration|deck|document|report|policy|owner|schedule|timeline|error|bug|issue))|this\s+(?:platform|tool|app|application|hub|system|portal|workspace))/i,
  // "What does 1CH ATLAS / this platform do?", "What does 1CH ATLAS offer/provide/support?"
  /\bwhat\s+does\s+(?:1ch\s*atlas|atlas|this\s+(?:platform|tool|app|application|hub|system|portal|workspace))\s+(?:do|offer|provide|support|include|help\s+with|enable)\b/i,
  // "How does 1CH ATLAS / this platform work / help ...?"
  /\bhow\s+(?:does|can)\s+(?:1ch\s*atlas|atlas|this\s+(?:platform|tool|app|application|hub|system|portal|workspace))\s+(?:work|help|support|manage|govern|improve|handle|organize|streamline)\b/i,
  // "Tell me about 1CH ATLAS / this platform", "Explain 1CH ATLAS", "Overview of 1CH ATLAS"
  /^\s*(?:please\s+)?(?:tell\s+me\s+about|explain|describe|introduce|give\s+(?:me\s+)?an?\s+overview\s+of|overview\s+of)\s+(?:the\s+)?(?:1ch\s*atlas|atlas\b(?!\s+(?:rollout|target|kpi|metric|budget|roadmap|adoption|migration|deck|document|report|policy|owner))|this\s+(?:platform|tool|app|application|hub|system|portal|workspace))\b/i,
  // "What can I do here / in 1CH ATLAS / on this platform?"
  /\bwhat\s+can\s+(?:i|we|teams?|employees?|users?)\s+do\s+(?:here|in\s+(?:1ch\s*atlas|atlas)|on\s+this\s+(?:platform|hub|app|tool|portal)|with\s+(?:1ch\s*atlas|atlas|this\s+(?:platform|hub|app|tool)))\b/i,
  // "What features / capabilities does 1CH ATLAS have?"
  /\bwhat\s+(?:features|capabilities|modules|tools|functions)\s+(?:does|are\s+in)\s+(?:1ch\s*atlas|atlas|this\s+(?:platform|hub|app|tool))\b/i,
  // "Who is 1CH ATLAS for?" / "Why do we use 1CH ATLAS?"
  /\b(?:who\s+is|why\s+(?:do\s+we\s+use|use))\s+(?:1ch\s*atlas|this\s+(?:platform|hub|tool|app))\b/i,
];

const OPERATIONAL_DOC_QUERY_RE =
  /\b(find|search|pull\s+up|open|show\s+me|summarize|compare|draft|write\s+a\s+memo|who\s+owns|owner\s+of|q[1-4]\s+\d{4}|quarterly\s+goals|adoption\s+target|rollout\s+(?:plan|timeline|milestone|status|owner)|migration\s+(?:tracker|report|playbook|plan)|case\s+study|pitch\s+deck|nda\s+template|management\s+review|audit\s+log)\b/i;

/**
 * Returns true ONLY when the user is directly asking what 1CH ATLAS / this
 * platform is, what it does, how it works, or what they can do on it.
 * Regular company-knowledge questions (policies, playbooks, reports, metrics,
 * document summaries, drafts) return false so normal document retrieval runs.
 */
export function isPlatformIdentityQuestion(question: string): boolean {
  const cleaned = question.trim();
  if (!cleaned || cleaned.length > 260) return false;

  // Never hijack explicit document search/summarize/draft/operational queries
  if (OPERATIONAL_DOC_QUERY_RE.test(cleaned)) {
    return false;
  }

  for (const pattern of DIRECT_IDENTITY_PATTERNS) {
    if (pattern.test(cleaned)) {
      return true;
    }
  }

  // Catch compound questions like "1CH ATLAS — what is it and what does it do?"
  if (
    PLATFORM_SUBJECT_RE.test(cleaned) &&
    /\b(what\s+is\s+it|what\s+does\s+it\s+do|how\s+does\s+it\s+(?:work|help)|purpose\s+of)\b/i.test(
      cleaned,
    )
  ) {
    return true;
  }

  // Short bare "1CH ATLAS?" or "about 1CH ATLAS"
  if (
    STANDALONE_ATLAS_RE.test(cleaned) &&
    /^\s*(?:about\s+)?(?:1ch\s*atlas)\s*\??\s*$/i.test(cleaned)
  ) {
    return true;
  }

  return false;
}

export const ABOUT_1CH_ATLAS_DESCRIPTION = `
1CH ATLAS (1CloudHub Unified Knowledge & Content Governance Platform) is 1CloudHub's internal enterprise knowledge hub and content governance platform. Its mission is "One Source of Truth. Knowledge You Can Trust."

1. WHAT 1CH ATLAS IS
- An internal, governed knowledge platform built for 1CloudHub teams across all offices and regions (including Singapore, Malaysia, Philippines, India, Indonesia, Australia, and Global teams).
- Brings approved company content, policies, pitch decks, case studies, NDA/commercial templates, runbooks, and technical playbooks from across 1CloudHub's tools (Google Drive, SharePoint, OneDrive, Confluence, Slack, Gmail, Outlook, Jira, Figma, and direct Knowledge Library uploads) into a single searchable, permission-aware source of truth.

2. HOW 1CH ATLAS HELPS WITH CONTENT GOVERNANCE
- Structured Governance Lifecycle: Every newly uploaded or revised asset enters as a Draft (never silently published) and follows a formal workflow: Draft -> In Review -> Approved -> Published (with Reject / Revision and Archive states).
- Mandatory Accountable Ownership: Every governed asset requires an assigned Accountable Owner, Responsible Team (mapped automatically from 1CloudHub's A–F taxonomy), Reviewer Team, and Accountable Approver.
- Edit Lock on Published Content: Official Published documents cannot be silently overwritten in place; updates require a new versioned review and approval cycle, keeping one official latest version per canonical asset.
- Mandatory 90-Day Quarterly Review Cadence: Published documents are assigned a 90-day next review date; approaching and overdue reviews are flagged automatically so outdated content is refreshed or deprecated rather than left stale.
- Verification & Deprecation Badges: Content owners and reviewers can explicitly mark documents as Verified (with a scheduled expiration reminder from 1 week to 1 year) or Deprecated so employees immediately know which version to trust.
- Controlled Regional Localization: Country Heads can request and prepare localized regional variants (e.g., Singapore, Malaysia, Philippines) linked to a global master asset without overwriting master content; unauthorized local variants are tracked and flagged.
- Permission-Aware Access & Full Audit Trail: Enforces Organization-wide, Department-Restricted, and Confidential access controls alongside source-system permissions, and logs every upload, edit, approval, publication, verification, and AI query in the Governance Audit Log.

3. KEY CAPABILITIES & WORKSPACES IN 1CH ATLAS
- Unified Enterprise Search & AI Overview: Hybrid lexical + semantic search across all connected sources and taxonomy facets (Category A–F, Service Line, Industry, Country, Deal Stage, Status, Owner), inline document peek previews, and on-demand AI Overview synthesis with source citations.
- AI Assistant (Ask Q&A, Summarize, Compare, Draft): Grounded conversational assistant with Company Knowledge and Company + World Knowledge scopes, reusable Prompt Library, and Custom AI Apps.
- Knowledge Library & Multi-File Upload: Centralized repository supporting PPTX, DOCX, XLSX, PDF, Markdown, and TXT uploads with real-time progress tracking, automatic text extraction, duplicate detection, and AI-assisted metadata classification.
- Collections: Curated, shareable playlists of verified documents and links organized by team, onboarding track, or initiative.
- Governance & Verification Console: Review queues, version history & rollback, localization tracking, and verification task management.
- Analytics & Admin Controls: Adoption and governance KPIs (owner coverage, review readiness, single-official-version compliance, search latency), connector sync management, and role-based access administration.
`.trim();
