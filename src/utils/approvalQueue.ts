import type { HubDocument } from '../hub/types';

export interface ApprovalQueueCounts {
  /** Documents currently in_review and awaiting an Approve / Request Changes / Reject decision. */
  inReview: number;
  /** Documents already approved and awaiting final official publish. */
  approvedReadyToPublish: number;
  /** Documents explicitly rejected by an approver (distinct from approved; requires revision). */
  rejectedNeedsRevision: number;
  /** Draft documents (including documents returned via Request Changes). */
  draft: number;
}

/**
 * Computes governance queue counts from active (non-archived) documents.
 *
 * The top-bar `Approvals (N)` badge strictly counts `inReview` documents —
 * i.e. items actively waiting in the "In Review" approval queue.
 * - Approve (in_review -> approved): decrements `inReview`, increments `approvedReadyToPublish`
 * - Request Changes (in_review -> draft): decrements `inReview`, increments `draft`
 * - Reject (in_review -> rejected): decrements `inReview`, increments `rejectedNeedsRevision`
 * - Submit for Review (draft/rejected -> in_review): increments `inReview`
 */
export function getApprovalQueueCounts(
  documents: ReadonlyArray<Pick<HubDocument, 'status'>>,
): ApprovalQueueCounts {
  let inReview = 0;
  let approvedReadyToPublish = 0;
  let rejectedNeedsRevision = 0;
  let draft = 0;

  for (const doc of documents || []) {
    if (!doc) continue;
    if (doc.status === 'in_review') {
      inReview += 1;
    } else if (doc.status === 'approved') {
      approvedReadyToPublish += 1;
    } else if (doc.status === 'rejected') {
      rejectedNeedsRevision += 1;
    } else if (doc.status === 'draft') {
      draft += 1;
    }
  }

  return {
    inReview,
    approvedReadyToPublish,
    rejectedNeedsRevision,
    draft,
  };
}

/**
 * Replaces an existing document by `id`, or prepends it if not yet present in state.
 * Prevents stale client counters if a document is updated before being in the local list.
 */
export function upsertDocumentById<T extends { id: number }>(
  list: ReadonlyArray<T>,
  updated: T,
): T[] {
  const safeList = Array.isArray(list)
    ? list.filter((item): item is T => Boolean(item && typeof item.id === 'number'))
    : [];
  if (!updated || typeof updated.id !== 'number') {
    return safeList;
  }
  const exists = safeList.some((item) => item.id === updated.id);
  if (exists) {
    return safeList.map((item) => (item.id === updated.id ? updated : item));
  }
  return [updated, ...safeList];
}
