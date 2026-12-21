import assert from 'node:assert/strict';
import test from 'node:test';
import { getApprovalQueueCounts, upsertDocumentById } from './approvalQueue';

test('getApprovalQueueCounts strictly counts in_review for the Approvals queue badge', () => {
  const docs = [
    { id: 1, status: 'in_review' },
    { id: 2, status: 'in_review' },
    { id: 3, status: 'approved' },
    { id: 4, status: 'rejected' },
    { id: 5, status: 'draft' },
    { id: 6, status: 'published' },
    { id: 7, status: 'archived' },
  ];

  const counts = getApprovalQueueCounts(docs);
  assert.equal(counts.inReview, 2);
  assert.equal(counts.approvedReadyToPublish, 1);
  assert.equal(counts.rejectedNeedsRevision, 1);
  assert.equal(counts.draft, 1);
});

test('Approving, requesting changes, rejecting, and resubmitting update counts cleanly', () => {
  const initial = [
    { id: 10, status: 'in_review' },
    { id: 11, status: 'in_review' },
    { id: 12, status: 'in_review' },
    { id: 13, status: 'draft' },
  ];
  assert.equal(getApprovalQueueCounts(initial).inReview, 3);

  // Approve doc 10 (in_review -> approved)
  const afterApprove = upsertDocumentById(initial, { id: 10, status: 'approved' });
  const cApprove = getApprovalQueueCounts(afterApprove);
  assert.equal(cApprove.inReview, 2);
  assert.equal(cApprove.approvedReadyToPublish, 1);
  assert.equal(cApprove.rejectedNeedsRevision, 0);

  // Request Changes on doc 11 (in_review -> draft)
  const afterChanges = upsertDocumentById(afterApprove, { id: 11, status: 'draft' });
  const cChanges = getApprovalQueueCounts(afterChanges);
  assert.equal(cChanges.inReview, 1);
  assert.equal(cChanges.draft, 2);

  // Reject doc 12 (in_review -> rejected) — distinct from approved
  const afterReject = upsertDocumentById(afterChanges, { id: 12, status: 'rejected' });
  const cReject = getApprovalQueueCounts(afterReject);
  assert.equal(cReject.inReview, 0);
  assert.equal(cReject.rejectedNeedsRevision, 1);
  assert.equal(cReject.approvedReadyToPublish, 1);

  // Resubmit rejected doc 12 (rejected -> in_review)
  const afterResubmit = upsertDocumentById(afterReject, { id: 12, status: 'in_review' });
  const cResubmit = getApprovalQueueCounts(afterResubmit);
  assert.equal(cResubmit.inReview, 1);
  assert.equal(cResubmit.rejectedNeedsRevision, 0);
});

test('upsertDocumentById inserts missing documents so counters stay accurate', () => {
  const existing = [{ id: 1, status: 'published' }];
  const updated = upsertDocumentById(existing, { id: 99, status: 'in_review' });
  assert.equal(updated.length, 2);
  assert.equal(getApprovalQueueCounts(updated).inReview, 1);
});

test('upsertDocumentById and getApprovalQueueCounts safely ignore undefined or malformed entries', () => {
  const dirtyList = [
    undefined as unknown as { id: number; status: string },
    { id: 1, status: 'in_review' },
    null as unknown as { id: number; status: string },
  ];
  const afterBadUpdate = upsertDocumentById(
    dirtyList,
    undefined as unknown as { id: number; status: string },
  );
  assert.equal(afterBadUpdate.length, 1);
  assert.equal(afterBadUpdate[0].id, 1);

  const afterGoodUpdate = upsertDocumentById(dirtyList, { id: 2, status: 'approved' });
  assert.equal(afterGoodUpdate.length, 2);
  assert.equal(getApprovalQueueCounts(dirtyList).inReview, 1);
});
