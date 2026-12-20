import React, { useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Loader2,
  LogOut,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import type { HubUser } from '../types';
import {
  ROLE_METADATA,
  getAllowedCapabilitiesForRole,
  getRoleLabel,
  getRoleOnboardingSummary,
  normalizeRole,
} from '../../utils/rbac';
import { AtlasFullLogo, StarfieldOverlayLayer } from './GleanBrand';

interface PendingApprovalViewProps {
  user: HubUser;
  checking: boolean;
  statusMessage?: string | null;
  onRefreshStatus: () => void;
  onSignOut: () => void;
}

export const PendingApprovalView: React.FC<PendingApprovalViewProps> = ({
  user,
  checking,
  statusMessage,
  onRefreshStatus,
  onSignOut,
}) => {
  return (
    <div className="workspace-theme min-h-screen glean-starfield-bg text-slate-900 flex flex-col justify-between p-4 sm:p-6 relative">
      <StarfieldOverlayLayer />
      <div className="max-w-4xl w-full mx-auto flex items-center justify-between relative z-10">
        <AtlasFullLogo heightClass="h-9" surface="dark" alt="1CH ATLAS" />
        <button
          type="button"
          onClick={onSignOut}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/15 backdrop-blur-md border border-white/25 text-xs font-medium text-white hover:bg-white/25 cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Sign Out</span>
        </button>
      </div>

      <div className="my-8 flex items-center justify-center relative z-10">
        <div
          data-testid="pending-approval-screen"
          className="bg-white rounded-2xl shadow-[0_24px_64px_rgba(15,10,45,0.36)] border border-slate-200 max-w-lg w-full p-7 space-y-5"
        >
          <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600">
            <Clock className="w-6 h-6" />
          </div>

          <div className="space-y-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-0.5 rounded-full">
              Pending / No Role Assigned
            </span>
            <h1 className="workspace-heading text-xl font-semibold text-slate-900">
              Your account is awaiting admin approval
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              We created your 1CH ATLAS profile for{' '}
              <span className="font-semibold text-slate-900">{user.email}</span>, but you were not
              pre-invited with a workspace role. An administrator has been notified and will assign
              your role (<span className="font-medium">Admin</span>,{' '}
              <span className="font-medium">Presales</span>,{' '}
              <span className="font-medium">Sales</span>, or{' '}
              <span className="font-medium">Delivery</span>) shortly.
            </p>
          </div>

          <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5 text-xs space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500">Account Name</span>
              <span className="font-medium text-slate-900">{user.fullName}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500">Work Email</span>
              <span className="font-medium text-slate-900">{user.email}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500">Status</span>
              <span className="font-semibold text-amber-700">Awaiting Admin Approval</span>
            </div>
          </div>

          {statusMessage && (
            <div className="rounded-lg bg-[#EEF0FF] border border-[#5B5BF5]/25 px-3 py-2 text-xs text-[#4C4CDE]">
              {statusMessage}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              disabled={checking}
              onClick={onRefreshStatus}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#5B5BF5] hover:bg-[#4C4CDE] disabled:opacity-60 text-white text-xs font-semibold cursor-pointer transition-colors"
            >
              {checking ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>{checking ? 'Checking...' : 'Check Approval Status'}</span>
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium cursor-pointer"
            >
              Switch Account
            </button>
          </div>
        </div>
      </div>

      <div className="text-center text-[11px] text-white/75 relative z-10">
        1CH ATLAS Enterprise Governance · Access requires an administrator-assigned role
      </div>
    </div>
  );
};

interface AccountDeactivatedViewProps {
  message: string;
  onReturnToSignIn: () => void;
}

export const AccountDeactivatedView: React.FC<AccountDeactivatedViewProps> = ({
  message,
  onReturnToSignIn,
}) => {
  return (
    <div className="workspace-theme min-h-screen glean-starfield-bg text-slate-900 flex flex-col justify-between p-4 sm:p-6 relative">
      <StarfieldOverlayLayer />
      <div className="max-w-4xl w-full mx-auto flex items-center justify-between relative z-10">
        <AtlasFullLogo heightClass="h-9" surface="dark" alt="1CH ATLAS" />
      </div>

      <div className="my-8 flex items-center justify-center relative z-10">
        <div
          data-testid="account-deactivated-screen"
          className="bg-white rounded-2xl shadow-[0_24px_64px_rgba(15,10,45,0.36)] border border-slate-200 max-w-md w-full p-7 space-y-5"
        >
          <div className="w-12 h-12 rounded-2xl bg-red-50 border border-red-200 flex items-center justify-center text-red-600">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div className="space-y-2">
            <h1 className="workspace-heading text-xl font-semibold text-slate-900">
              Workspace access disabled
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">{message}</p>
          </div>
          <button
            type="button"
            onClick={onReturnToSignIn}
            className="w-full py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
          >
            Return to Sign In
          </button>
        </div>
      </div>

      <div className="text-center text-[11px] text-white/75 relative z-10">
        1CH ATLAS Enterprise Access Control
      </div>
    </div>
  );
};

interface FirstLoginWelcomeModalProps {
  user: HubUser;
  inviteActivated?: boolean;
  onComplete: () => Promise<void> | void;
}

export const FirstLoginWelcomeModal: React.FC<FirstLoginWelcomeModalProps> = ({
  user,
  inviteActivated = false,
  onComplete,
}) => {
  const [submitting, setSubmitting] = useState(false);
  const canonicalRole = normalizeRole(user.role);
  const roleMeta = ROLE_METADATA[canonicalRole];
  const summaryBlurb = getRoleOnboardingSummary(canonicalRole);
  const allowedCapabilities = getAllowedCapabilitiesForRole(canonicalRole);

  const handleGetStarted = async () => {
    setSubmitting(true);
    try {
      await onComplete();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Welcome to 1CH ATLAS"
      data-testid="first-login-welcome-modal"
    >
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-lg w-full atlas-modal-scroll glean-modal-enter my-auto">
        <div className="px-6 py-5 border-b border-slate-100 bg-gradient-to-r from-[#F5F6FF] via-white to-white">
          <div className="flex items-center justify-between gap-3">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#4C4CDE]">
              <Sparkles className="w-4 h-4" />
              <span>{inviteActivated ? 'Invitation Activated' : 'Welcome to 1CH ATLAS'}</span>
            </div>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${roleMeta.badgeClass}`}
            >
              {getRoleLabel(user.role)}
            </span>
          </div>
          <h2 className="workspace-heading text-xl font-semibold text-slate-900 mt-2">
            Welcome aboard, {user.fullName}
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            {user.email} · {user.department || 'Operations'}
          </p>
        </div>

        <div className="px-6 py-5 space-y-4">
          <div className="rounded-xl bg-[#F8F9FC] border border-slate-200/80 p-3.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 mb-1">
              <UserCheck className="w-4 h-4 text-[#5B5BF5] shrink-0" />
              <span>Your {roleMeta.label} Role Permissions</span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">{summaryBlurb}</p>
          </div>

          <div className="space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              What you can do in 1CH ATLAS ({allowedCapabilities.length} capabilities)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-48 overflow-y-auto pr-1">
              {allowedCapabilities.map((cap) => (
                <div
                  key={cap.key}
                  className="flex items-start gap-2 text-xs text-slate-700 py-1 px-2 rounded-lg bg-slate-50/80"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                  <span className="leading-snug">
                    {cap.label}
                    {cap.note ? (
                      <span className="text-[10px] text-[#4C4CDE] font-medium ml-1">
                        ({cap.note})
                      </span>
                    ) : null}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="pt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={handleGetStarted}
              data-testid="welcome-get-started-btn"
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#5B5BF5] hover:bg-[#4C4CDE] disabled:opacity-60 text-white text-xs font-semibold cursor-pointer shadow-xs transition-colors"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Entering Workspace...</span>
                </>
              ) : (
                <span>Get Started in 1CH ATLAS</span>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
