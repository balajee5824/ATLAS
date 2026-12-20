import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ROLE_PERMISSION_MATRIX,
  VALID_ROLES,
  canAccessScreen,
  canPerformBulkAction,
  canPerformGovernanceAction,
  getAllowedBulkStatuses,
  getRoleOnboardingSummary,
  hasPermission,
  normalizeRole,
} from './rbac';

test('RBAC defines exactly 4 canonical roles and Sales/Delivery share identical permission set reference', () => {
  assert.deepEqual([...VALID_ROLES], ['admin', 'sales', 'presales', 'delivery']);
  // Explicitly verify identical reference (not duplicated logic)
  assert.strictEqual(ROLE_PERMISSION_MATRIX.sales, ROLE_PERMISSION_MATRIX.delivery);
});

test('Exact capability matrix matches specification for all 4 roles', () => {
  // Base capabilities allowed for all 4 roles
  for (const role of VALID_ROLES) {
    assert.equal(hasPermission(role, 'view_documents'), true);
    assert.equal(hasPermission(role, 'download_documents'), true);
    assert.equal(hasPermission(role, 'search'), true);
    assert.equal(hasPermission(role, 'ai_assistant'), true);
    assert.equal(hasPermission(role, 'comment'), true);
  }

  // Sales and Delivery cannot upload, edit, localize, approve, verify, manage users/settings, or bulk act
  for (const role of ['sales', 'delivery'] as const) {
    assert.equal(hasPermission(role, 'upload_documents'), false);
    assert.equal(hasPermission(role, 'edit_documents'), false);
    assert.equal(hasPermission(role, 'request_localization'), false);
    assert.equal(hasPermission(role, 'approve_governance'), false);
    assert.equal(hasPermission(role, 'verify_content'), false);
    assert.equal(hasPermission(role, 'manage_users'), false);
    assert.equal(hasPermission(role, 'manage_settings'), false);
    assert.equal(hasPermission(role, 'bulk_actions'), false);
    assert.equal(hasPermission(role, 'bulk_actions_approve'), false);
  }

  // Presales = Sales/Delivery + upload, edit, localization, non-approve bulk actions; NO approve/verify/admin
  assert.equal(hasPermission('presales', 'upload_documents'), true);
  assert.equal(hasPermission('presales', 'edit_documents'), true);
  assert.equal(hasPermission('presales', 'request_localization'), true);
  assert.equal(hasPermission('presales', 'bulk_actions'), true);
  assert.equal(hasPermission('presales', 'bulk_actions_approve'), false);
  assert.equal(hasPermission('presales', 'approve_governance'), false);
  assert.equal(hasPermission('presales', 'verify_content'), false);
  assert.equal(hasPermission('presales', 'manage_users'), false);
  assert.equal(hasPermission('presales', 'manage_settings'), false);

  // Admin has every capability
  assert.equal(hasPermission('admin', 'upload_documents'), true);
  assert.equal(hasPermission('admin', 'edit_documents'), true);
  assert.equal(hasPermission('admin', 'request_localization'), true);
  assert.equal(hasPermission('admin', 'approve_governance'), true);
  assert.equal(hasPermission('admin', 'verify_content'), true);
  assert.equal(hasPermission('admin', 'manage_users'), true);
  assert.equal(hasPermission('admin', 'manage_settings'), true);
  assert.equal(hasPermission('admin', 'bulk_actions'), true);
  assert.equal(hasPermission('admin', 'bulk_actions_approve'), true);
});

test('Bulk action rules allow Presales non-approve actions while blocking approve-related status changes and Sales/Delivery entirely', () => {
  assert.equal(canPerformBulkAction('sales', 'move_collection').allowed, false);
  assert.equal(canPerformBulkAction('delivery', 'add_tag').allowed, false);
  assert.equal(canPerformBulkAction('sales', 'delete').allowed, false);

  assert.equal(canPerformBulkAction('presales', 'move_collection').allowed, true);
  assert.equal(canPerformBulkAction('presales', 'add_tag').allowed, true);
  assert.equal(canPerformBulkAction('presales', 'archive').allowed, true);
  assert.equal(canPerformBulkAction('presales', 'delete').allowed, true);
  assert.equal(canPerformBulkAction('presales', 'change_status', 'draft').allowed, true);
  assert.equal(canPerformBulkAction('presales', 'change_status', 'in_review').allowed, true);
  assert.equal(canPerformBulkAction('presales', 'change_status', 'archived').allowed, true);
  assert.equal(canPerformBulkAction('presales', 'change_status', 'approved').allowed, false);
  assert.equal(canPerformBulkAction('presales', 'change_status', 'published').allowed, false);
  assert.equal(canPerformBulkAction('presales', 'change_status', 'rejected').allowed, false);

  assert.equal(canPerformBulkAction('admin', 'change_status', 'approved').allowed, true);
  assert.equal(canPerformBulkAction('admin', 'change_status', 'published').allowed, true);

  assert.deepEqual([...getAllowedBulkStatuses('presales')], ['draft', 'in_review', 'archived']);
  assert.deepEqual([...getAllowedBulkStatuses('sales')], []);
  assert.deepEqual([...getAllowedBulkStatuses('delivery')], []);
});

test('Governance workflow actions restrict Approve/Reject/Request Changes/Publish strictly to Admin', () => {
  for (const action of ['approved', 'rejected', 'changes_requested', 'published', 'archived']) {
    assert.equal(canPerformGovernanceAction('admin', action).allowed, true);
    assert.equal(canPerformGovernanceAction('presales', action).allowed, false);
    assert.equal(canPerformGovernanceAction('sales', action).allowed, false);
    assert.equal(canPerformGovernanceAction('delivery', action).allowed, false);
  }

  // Presales and Admin can submit drafts for review; Sales and Delivery cannot
  assert.equal(canPerformGovernanceAction('admin', 'submitted').allowed, true);
  assert.equal(canPerformGovernanceAction('presales', 'submitted').allowed, true);
  assert.equal(canPerformGovernanceAction('sales', 'submitted').allowed, false);
  assert.equal(canPerformGovernanceAction('delivery', 'submitted').allowed, false);
});

test('Screen access control hides privileged modules per role and legacy role normalization stays least-privilege', () => {
  assert.equal(canAccessScreen('admin', 'admin'), true);
  assert.equal(canAccessScreen('admin', 'verification'), true);
  assert.equal(canAccessScreen('admin', 'approvals'), true);

  assert.equal(canAccessScreen('presales', 'upload'), true);
  assert.equal(canAccessScreen('presales', 'doc-details'), true);
  assert.equal(canAccessScreen('presales', 'localization'), true);
  assert.equal(canAccessScreen('presales', 'approvals'), false);
  assert.equal(canAccessScreen('presales', 'verification'), false);
  assert.equal(canAccessScreen('presales', 'admin'), false);

  for (const role of ['sales', 'delivery'] as const) {
    assert.equal(canAccessScreen(role, 'home'), true);
    assert.equal(canAccessScreen(role, 'library'), true);
    assert.equal(canAccessScreen(role, 'search'), true);
    assert.equal(canAccessScreen(role, 'assistant'), true);
    assert.equal(canAccessScreen(role, 'doc-preview'), true);
    assert.equal(canAccessScreen(role, 'upload'), false);
    assert.equal(canAccessScreen(role, 'doc-details'), false);
    assert.equal(canAccessScreen(role, 'approvals'), false);
    assert.equal(canAccessScreen(role, 'verification'), false);
    assert.equal(canAccessScreen(role, 'admin'), false);
  }

  // Legacy role strings never escalate to admin
  assert.equal(normalizeRole('approver'), 'presales');
  assert.equal(normalizeRole('reviewer', 'Delivery'), 'delivery');
  assert.equal(normalizeRole('country_head', 'Regional Sales'), 'sales');
  assert.equal(normalizeRole('unknown_role'), 'sales');
  assert.ok(getRoleOnboardingSummary('sales').includes('Sales'));
  assert.ok(getRoleOnboardingSummary('delivery').includes('Delivery'));
  assert.ok(getRoleOnboardingSummary('presales').includes('Presales'));
  assert.ok(getRoleOnboardingSummary('admin').includes('Admin'));
});

test('Pending / unassigned role has zero permissions and generates pending onboarding notice', async () => {
  const { getAllowedCapabilitiesForRole, getRoleLabel, parseBulkInviteInput } = await import('./rbac');
  assert.equal(getRoleLabel('pending'), 'Pending / No Role');
  assert.equal(hasPermission('pending', 'view_documents'), false);
  assert.equal(hasPermission('pending', 'search'), false);
  assert.equal(hasPermission('pending', 'ai_assistant'), false);
  assert.equal(hasPermission('pending', 'comment'), false);
  assert.equal(hasPermission('pending', 'manage_users'), false);
  assert.deepEqual(getAllowedCapabilitiesForRole('pending'), []);
  assert.equal(getAllowedCapabilitiesForRole('sales').length, 5);
  assert.equal(getAllowedCapabilitiesForRole('delivery').length, 5);
  assert.equal(getAllowedCapabilitiesForRole('presales').length, 9);
  assert.equal(getAllowedCapabilitiesForRole('admin').length, 13);

  const parsedCsv = parseBulkInviteInput(
    'email,name,department\nalice@1cloudhub.com,Alice Tan,Presales\nbob@1cloudhub.com,Bob Lim,Sales\nalice@1cloudhub.com,Duplicate,Sales\nnot-an-email\ncarol@1cloudhub.com, dave@1cloudhub.com',
  );
  assert.equal(parsedCsv.entries.length, 4);
  assert.equal(parsedCsv.entries[0].email, 'alice@1cloudhub.com');
  assert.equal(parsedCsv.entries[0].fullName, 'Alice Tan');
  assert.equal(parsedCsv.entries[0].department, 'Presales');
  assert.equal(parsedCsv.entries[2].email, 'carol@1cloudhub.com');
  assert.equal(parsedCsv.entries[3].email, 'dave@1cloudhub.com');
  assert.equal(parsedCsv.duplicateCount, 1);
  assert.deepEqual(parsedCsv.invalid, ['not-an-email']);
});
