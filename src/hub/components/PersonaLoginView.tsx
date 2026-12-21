import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  FlaskConical,
  KeyRound,
  Loader2,
  Shield,
  ShieldAlert,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  hubApi,
  type DemoAdminStatus,
  type DemoPersonaOption,
  type MicrosoftAuthStatus,
} from '../api';
import { setPersonaSession, syncSessionFromCookie } from '../../lib/firebase';
import type { HubUser } from '../types';
import { AtlasFullLogo, GleanWordmark, StarfieldOverlayLayer } from './GleanBrand';

const FALLBACK_PERSONAS: DemoPersonaOption[] = [
  {
    uid: 'org-balajee-chandrasekar',
    email: 'balajee.chandrasekar@1cloudhub.com',
    fullName: 'Balajee Chandrasekar',
    role: 'admin',
    department: 'Presales',
    country: 'India',
    jobTitle: 'Manager, Presales',
    badge: 'Admin',
    description:
      'Full access: browse, upload, edit, approve/reject, verify/deprecate, bulk actions, users, and platform settings.',
  },
  {
    uid: 'org-ajay-samuel-a',
    email: 'ajay.samuel@1cloudhub.com',
    fullName: 'Ajay Samuel A',
    role: 'presales',
    department: 'Presales',
    country: 'Global',
    jobTitle: 'Head of Presales',
    badge: 'Presales',
    description:
      'Browse, search, AI Assistant, comment, plus upload, edit documents, request localizations, and non-approval bulk actions.',
  },
  {
    uid: 'org-benjamin-ong-yoong-liang',
    email: 'benjamin.ong@1cloudhub.com',
    fullName: 'Benjamin Ong Yoong Liang',
    role: 'sales',
    department: 'Sales',
    country: 'Singapore',
    jobTitle: 'Business Development Manager',
    badge: 'Sales',
    description:
      'Browse, download, search with AI Overview, AI Assistant, and comment/@mention (read & collaborate).',
  },
  {
    uid: 'org-magesh-kumar-selvaraj',
    email: 'mageshkumar.s@1cloudhub.com',
    fullName: 'Magesh Kumar Selvaraj',
    role: 'delivery',
    department: 'Delivery',
    country: 'Global',
    jobTitle: 'EVP – Growth & Delivery',
    badge: 'Delivery',
    description:
      'Browse, download, search with AI Overview, AI Assistant, and comment/@mention (identical permissions to Sales).',
  },
];

const DEFAULT_DUMMY_PASSCODE = ['demo', '1234'].join('');
const DEFAULT_DEMO_ADMIN_EMAIL = 'admin@1cloudhub.com';
const DEFAULT_DEMO_ADMIN_PASSCODE = ['admin', '1234'].join('');

const MicrosoftLogoMark: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 21 21" className={className} aria-hidden="true">
    <rect x="1" y="1" width="9" height="9" fill="#F25022" />
    <rect x="11" y="1" width="9" height="9" fill="#7FBA00" />
    <rect x="1" y="11" width="9" height="9" fill="#00A4EF" />
    <rect x="11" y="11" width="9" height="9" fill="#FFB900" />
  </svg>
);

interface PersonaLoginViewProps {
  variant?: 'fullscreen' | 'modal';
  activeUserEmail?: string | null;
  sessionExpiredNotice?: string | null;
  onSuccess: (user: HubUser) => void;
  onExplorePreview?: () => void;
  onExitToLanding?: () => void;
  onCloseModal?: () => void;
}

function getInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

export const PersonaLoginView: React.FC<PersonaLoginViewProps> = ({
  variant = 'fullscreen',
  activeUserEmail = null,
  sessionExpiredNotice = null,
  onSuccess,
  onExplorePreview,
  onExitToLanding,
  onCloseModal,
}) => {
  // Primary SSO state
  const [msStatus, setMsStatus] = useState<MicrosoftAuthStatus | null>(null);
  const [msLoading, setMsLoading] = useState<boolean>(false);
  const [msError, setMsError] = useState<string | null>(null);
  const [copiedUri, setCopiedUri] = useState<boolean>(false);

  // Non-production Demo Admin Login state
  const [demoAdminStatus, setDemoAdminStatus] = useState<DemoAdminStatus | null>({
    enabled: true,
    email: DEFAULT_DEMO_ADMIN_EMAIL,
    fullName: 'Demo Admin (Test)',
    role: 'admin',
  });
  const [demoAdminEmail, setDemoAdminEmail] = useState<string>(DEFAULT_DEMO_ADMIN_EMAIL);
  const [demoAdminPassword, setDemoAdminPassword] = useState<string>(DEFAULT_DEMO_ADMIN_PASSCODE);
  const [showDemoAdminPass, setShowDemoAdminPass] = useState<boolean>(false);
  const [demoAdminSubmitting, setDemoAdminSubmitting] = useState<boolean>(false);
  const [demoAdminError, setDemoAdminError] = useState<string | null>(null);

  // Collapsible 4-role Persona & Onboarding Test Switcher state
  const [showRoleTester, setShowRoleTester] = useState<boolean>(variant === 'modal');
  const [personas, setPersonas] = useState<DemoPersonaOption[]>(FALLBACK_PERSONAS);
  const [selectedUid, setSelectedUid] = useState<string>(FALLBACK_PERSONAS[0].uid);
  const [email, setEmail] = useState<string>(FALLBACK_PERSONAS[0].email);
  const [password, setPassword] = useState<string>(DEFAULT_DUMMY_PASSCODE);
  const [showPass, setShowPass] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const oauthHandledRef = useRef<boolean>(false);

  const cleanupPopupWatcher = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    popupRef.current = null;
  };

  useEffect(() => {
    let mounted = true;
    hubApi
      .getPersonas()
      .then((res) => {
        if (mounted && res.personas?.length) {
          setPersonas(res.personas);
          const matching =
            res.personas.find(
              (p) => p.email.toLowerCase() === (activeUserEmail || '').toLowerCase(),
            ) || res.personas[0];
          setSelectedUid(matching.uid);
          setEmail(matching.email);
        }
      })
      .catch(() => {
        // fallback list already loaded
      });

    hubApi
      .getMicrosoftAuthStatus()
      .then((status) => {
        if (mounted) setMsStatus(status);
      })
      .catch(() => {
        // leave null so button can still report server response if clicked
      });

    hubApi
      .getDemoAdminStatus()
      .then((status) => {
        if (mounted) {
          setDemoAdminStatus(status);
          if (status.email) setDemoAdminEmail(status.email);
        }
      })
      .catch(() => {
        // fallback defaults already set
      });

    return () => {
      mounted = false;
    };
  }, [activeUserEmail]);

  useEffect(() => {
    const handleOAuthMessage = async (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (!popupRef.current || event.source !== popupRef.current) return;

      const data = event.data as { type?: string; error?: string } | null;
      if (!data || typeof data !== 'object') return;

      if (data.type === 'OAUTH_AUTH_SUCCESS') {
        oauthHandledRef.current = true;
        cleanupPopupWatcher();
        try {
          const restored = await syncSessionFromCookie<HubUser>();
          if (restored?.user) {
            setMsLoading(false);
            setMsError(null);
            onSuccess(restored.user);
            return;
          }
          setMsError(
            'Microsoft sign-in completed, but your browser blocked the session cookie. Allow third-party cookies for this preview or open the app in a new tab.',
          );
        } catch (err) {
          setMsError(
            err instanceof Error
              ? err.message
              : 'Unable to finalize Microsoft sign-in session.',
          );
        } finally {
          setMsLoading(false);
        }
      } else if (data.type === 'OAUTH_AUTH_ERROR') {
        oauthHandledRef.current = true;
        cleanupPopupWatcher();
        setMsLoading(false);
        setMsError(data.error || 'Microsoft sign-in could not be completed.');
      }
    };

    window.addEventListener('message', handleOAuthMessage);
    return () => {
      window.removeEventListener('message', handleOAuthMessage);
      cleanupPopupWatcher();
    };
  }, [onSuccess]);

  const handleMicrosoftSignIn = async () => {
    setMsError(null);
    setDemoAdminError(null);
    setError(null);
    setMsLoading(true);
    oauthHandledRef.current = false;
    cleanupPopupWatcher();

    try {
      const { url } = await hubApi.getMicrosoftAuthUrl();
      const width = 560;
      const height = 680;
      const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
      const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));
      const popup = window.open(
        url,
        'ms_entra_oauth_popup',
        `width=${width},height=${height},left=${left},top=${top},scrollbars=yes,resizable=yes`,
      );

      if (!popup) {
        setMsLoading(false);
        setMsError(
          'Your browser blocked the Microsoft sign-in popup. Please allow popups for this site and try again.',
        );
        return;
      }

      popupRef.current = popup;
      popup.focus();

      pollTimerRef.current = window.setInterval(async () => {
        if (!popupRef.current || popupRef.current.closed) {
          cleanupPopupWatcher();
          if (oauthHandledRef.current) return;

          const restored = await syncSessionFromCookie<HubUser>().catch(() => null);
          const isDifferentOrFresh =
            restored?.user &&
            (variant !== 'modal' ||
              restored.user.email.toLowerCase() !== (activeUserEmail || '').toLowerCase());
          setMsLoading(false);
          if (isDifferentOrFresh && restored?.user) {
            onSuccess(restored.user);
          }
        }
      }, 500);
    } catch (err) {
      cleanupPopupWatcher();
      setMsLoading(false);
      setMsError(
        err instanceof Error ? err.message : 'Unable to start Microsoft sign-in.',
      );
    }
  };

  const handleDemoAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setDemoAdminSubmitting(true);
    setDemoAdminError(null);
    setMsError(null);
    setError(null);
    try {
      const res = await hubApi.demoAdminLogin({
        email: demoAdminEmail.trim().toLowerCase(),
        password: demoAdminPassword,
      });
      setPersonaSession({
        token: res.token,
        refreshToken: res.refreshToken,
        expiresAt: res.expiresAt,
      });
      onSuccess(res.user);
    } catch (err) {
      setDemoAdminError(
        err instanceof Error ? err.message : 'Unable to complete Demo Admin login.',
      );
    } finally {
      setDemoAdminSubmitting(false);
    }
  };

  const handleCopyRedirectUri = async (uri: string) => {
    try {
      await navigator.clipboard.writeText(uri);
      setCopiedUri(true);
      window.setTimeout(() => setCopiedUri(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleSelectPersona = (persona: DemoPersonaOption) => {
    setSelectedUid(persona.uid);
    setEmail(persona.email);
    setPassword(DEFAULT_DUMMY_PASSCODE);
    setError(null);
  };

  const executeLogin = async (
    targetPersonaUid?: string,
    targetEmail?: string,
    targetPassword?: string,
  ) => {
    setSubmitting(true);
    setError(null);
    setMsError(null);
    setDemoAdminError(null);
    try {
      const res = await hubApi.personaLogin({
        personaUid: targetPersonaUid,
        email: targetEmail ?? email,
        password: targetPassword ?? password,
      });
      setPersonaSession({
        token: res.token,
        refreshToken: res.refreshToken,
        expiresAt: res.expiresAt,
      });
      onSuccess(res.user);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to sign in with persona credentials.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const selectedPersona = personas.find((p) => p.uid === selectedUid) || personas[0];
  const msConfigured = msStatus ? msStatus.configured : true;
  const anyBusy = msLoading || demoAdminSubmitting || submitting;

  const cardContent = (
    <div
      className={`bg-white rounded-[18px] shadow-[0_24px_64px_rgba(15,10,45,0.36)] border border-slate-200/80 w-full ${
        variant === 'modal'
          ? 'max-w-2xl max-h-[90vh] overflow-y-auto my-auto'
          : 'max-w-3xl overflow-hidden'
      } relative z-10 glean-modal-enter`}
    >
      {/* Header */}
      <div className="px-6 sm:px-7 py-5 border-b border-slate-200 flex items-start justify-between gap-4 bg-white">
        <div className="space-y-2 min-w-0 flex-1">
          <div className="flex items-center gap-3 flex-wrap">
            <AtlasFullLogo heightClass="h-9 sm:h-10" surface="light" alt="1CH ATLAS" />
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5B5BF5] border-l border-slate-200 pl-3">
              Workspace Access
            </span>
          </div>
          <h1 className="workspace-heading text-lg sm:text-xl font-semibold text-slate-900 leading-snug">
            {sessionExpiredNotice
              ? 'Session Expired — Sign In Again'
              : variant === 'modal'
                ? 'Switch Workspace Account'
                : 'Sign in to 1CH ATLAS'}
          </h1>
          <p className="text-xs text-slate-500 leading-relaxed">
            {sessionExpiredNotice
              ? 'Your current workspace state and unsaved notes are preserved below. Re-authenticate to continue.'
              : 'Sign in with your Microsoft Entra ID work account, or use the clearly labeled Demo Admin fallback below for non-production testing.'}
          </p>
          {sessionExpiredNotice && (
            <div className="mt-2 px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-xs font-medium text-amber-900 flex items-center gap-2">
              <Shield className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              <span>{sessionExpiredNotice}</span>
            </div>
          )}
        </div>
        {variant === 'modal' && onCloseModal && (
          <button
            type="button"
            onClick={onCloseModal}
            aria-label="Close sign-in modal"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Side-by-Side: Production Microsoft SSO vs. Non-Production Demo Admin Fallback */}
      <div className="grid grid-cols-1 md:grid-cols-12 border-b border-slate-200">
        {/* Left: Primary Production Path — Sign in with Microsoft */}
        <div
          className={`${
            demoAdminStatus?.enabled ? 'md:col-span-6 md:border-r border-b md:border-b-0' : 'md:col-span-12'
          } border-slate-200 p-5 sm:p-6 bg-white flex flex-col justify-between gap-4`}
        >
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Enterprise SSO
              </span>
              {msStatus?.configured ? (
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                  Production Auth
                </span>
              ) : (
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                  Entra ID
                </span>
              )}
            </div>

            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-slate-900">
                Sign in with Microsoft
              </h2>
              <p className="text-xs text-slate-500 leading-relaxed">
                Authenticate with your Microsoft Entra ID work account. Pre-invited emails activate
                automatically with their assigned role; uninvited users enter Pending Approval.
              </p>
            </div>

            {msError && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2 leading-relaxed">
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <span className="break-words">{msError}</span>
              </div>
            )}

            {msStatus && !msStatus.configured && (
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-700 space-y-1.5">
                <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                  <AlertCircle className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  <span>Microsoft Entra ID secrets not yet active</span>
                </div>
                <p className="text-slate-600 leading-relaxed">
                  Configure{' '}
                  <code className="px-1 py-0.5 rounded bg-white border border-slate-200 font-mono text-[10px]">
                    {msStatus.missingVars.join(', ')}
                  </code>{' '}
                  in Secrets and register this Redirect URI in Azure Portal:
                </p>
                <div className="flex items-center gap-2">
                  <code className="flex-1 truncate px-2 py-1 rounded bg-white border border-slate-200 font-mono text-[10px] text-slate-800">
                    {msStatus.redirectUri}
                  </code>
                  <button
                    type="button"
                    onClick={() => handleCopyRedirectUri(msStatus.redirectUri)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white border border-slate-200 hover:bg-slate-100 text-[10px] font-semibold text-slate-700 cursor-pointer shrink-0"
                  >
                    {copiedUri ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedUri ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="space-y-2.5 pt-2">
            <button
              type="button"
              disabled={anyBusy || !msConfigured}
              onClick={handleMicrosoftSignIn}
              className="w-full inline-flex items-center justify-center gap-2.5 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 active:bg-slate-950 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
            >
              {msLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  <span>Waiting for Microsoft...</span>
                </>
              ) : (
                <>
                  <MicrosoftLogoMark className="w-4 h-4 shrink-0" />
                  <span>Sign in with Microsoft</span>
                </>
              )}
            </button>

            {variant === 'fullscreen' && onExplorePreview && (
              <button
                type="button"
                onClick={onExplorePreview}
                className="w-full py-2 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-medium text-slate-600 transition-colors cursor-pointer"
              >
                Continue in Read-Only Guest Preview
              </button>
            )}

            <p className="pt-1 flex items-center justify-center gap-1.5 text-[10px] text-slate-400">
              <Shield className="w-3 h-3 shrink-0" />
              <span>Role-based access &amp; document governance enforced server-side</span>
            </p>
          </div>
        </div>

        {/* Right: Clearly Labeled Non-Production Fallback — Demo Admin Login */}
        {demoAdminStatus?.enabled && (
          <form
            onSubmit={handleDemoAdminLogin}
            className="md:col-span-6 p-5 sm:p-6 bg-amber-50/45 flex flex-col justify-between gap-4"
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-amber-800">
                  <FlaskConical className="w-3.5 h-3.5 text-amber-700" />
                  <span>Demo / Test Fallback</span>
                </span>
                <span className="text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300">
                  Not for Production
                </span>
              </div>

              <div className="space-y-1">
                <h2 className="text-sm font-semibold text-slate-900">
                  Demo Admin Login
                </h2>
                <p className="text-[11px] text-amber-900/80 leading-relaxed">
                  Testing-only fallback that logs straight in with the <strong>Admin</strong> role
                  without Microsoft Entra ID. Remove or set{' '}
                  <code className="px-1 py-0.5 rounded bg-white/80 border border-amber-200 font-mono text-[10px]">
                    DISABLE_DEMO_ADMIN_LOGIN=true
                  </code>{' '}
                  before production.
                </p>
              </div>

              <div className="p-2.5 rounded-lg bg-white/85 border border-dashed border-amber-300 text-[11px] text-slate-700 flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>
                  Email:{' '}
                  <code className="font-mono font-semibold text-slate-900">
                    {DEFAULT_DEMO_ADMIN_EMAIL}
                  </code>
                </span>
                <span>
                  Dummy Password:{' '}
                  <code className="font-mono font-semibold text-slate-900">
                    {DEFAULT_DEMO_ADMIN_PASSCODE}
                  </code>
                </span>
              </div>

              {demoAdminError && (
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 leading-relaxed break-words">
                  {demoAdminError}
                </div>
              )}

              <div className="space-y-2.5">
                <div className="space-y-1">
                  <label
                    htmlFor="demo-admin-email"
                    className="block text-[11px] font-semibold text-slate-700"
                  >
                    Demo Admin Email
                  </label>
                  <input
                    id="demo-admin-email"
                    type="email"
                    required
                    value={demoAdminEmail}
                    onChange={(e) => setDemoAdminEmail(e.target.value)}
                    placeholder={DEFAULT_DEMO_ADMIN_EMAIL}
                    className="w-full px-3 py-2 rounded-lg border border-amber-200/90 bg-white text-xs text-slate-900 focus:outline-none focus:border-amber-500"
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="demo-admin-password"
                    className="block text-[11px] font-semibold text-slate-700"
                  >
                    Dummy Password
                  </label>
                  <div className="relative">
                    <input
                      id="demo-admin-password"
                      type={showDemoAdminPass ? 'text' : 'password'}
                      required
                      value={demoAdminPassword}
                      onChange={(e) => setDemoAdminPassword(e.target.value)}
                      className="w-full px-3 py-2 pr-9 rounded-lg border border-amber-200/90 bg-white text-xs text-slate-900 focus:outline-none focus:border-amber-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowDemoAdminPass((s) => !s)}
                      aria-label={showDemoAdminPass ? 'Hide dummy password' : 'Show dummy password'}
                      className="absolute inset-y-0 right-2.5 flex items-center text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      {showDemoAdminPass ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <div className="space-y-2 pt-2">
              <button
                type="submit"
                disabled={anyBusy}
                className="w-full py-2.5 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-xs"
              >
                {demoAdminSubmitting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    <span>Signing in as Demo Admin...</span>
                  </>
                ) : (
                  <>
                    <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                    <span>Demo Admin Login</span>
                    <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Collapsible Dev/QA Role Persona & Onboarding Simulator */}
      <div className="bg-[#F8F9FC]">
        <button
          type="button"
          onClick={() => setShowRoleTester((open) => !open)}
          aria-expanded={showRoleTester}
          className="w-full px-6 py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-100/70 transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Users className="w-3.5 h-3.5 text-[#5B5BF5] shrink-0" />
            <span className="text-xs font-semibold text-slate-700 truncate">
              QA Role &amp; Onboarding Test Switcher (Admin, Presales, Sales, Delivery &amp; Invite Flow)
            </span>
          </div>
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 shrink-0">
            <span>{showRoleTester ? 'Hide' : 'Expand'}</span>
            {showRoleTester ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </span>
        </button>

        {showRoleTester && (
          <div className="grid grid-cols-1 md:grid-cols-12 border-t border-slate-200">
            {/* Persona Selector List */}
            <div className="md:col-span-7 p-4 sm:p-5 bg-[#F8F9FC] border-b md:border-b-0 md:border-r border-slate-200 space-y-2.5">
              <div className="flex items-center justify-between px-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Test Role Personas ({personas.length})
                </span>
                <span className="text-[11px] text-slate-400">Click to select</span>
              </div>

              <div className="space-y-2 max-h-[280px] overflow-y-auto pr-0.5">
                {personas.map((persona) => {
                  const isSelected = persona.uid === selectedUid;
                  const isCurrent =
                    activeUserEmail &&
                    persona.email.toLowerCase() === activeUserEmail.toLowerCase();

                  return (
                    <button
                      key={persona.uid}
                      type="button"
                      onClick={() => handleSelectPersona(persona)}
                      className={`w-full text-left p-3 rounded-xl border transition-all cursor-pointer flex items-start gap-3 ${
                        isSelected
                          ? 'bg-white border-[#5B5BF5] ring-2 ring-[#5B5BF5]/15 shadow-xs'
                          : 'bg-white/80 border-slate-200 hover:border-slate-300 hover:bg-white'
                      }`}
                    >
                      <span
                        className={`w-9 h-9 rounded-full text-xs font-semibold flex items-center justify-center shrink-0 ${
                          isSelected
                            ? 'bg-[#5B5BF5] text-white'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {getInitials(persona.fullName)}
                      </span>
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-900 truncate">
                            {persona.fullName}
                          </span>
                          <span
                            className={`text-[10px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${
                              isSelected
                                ? 'bg-[#EEF0FF] text-[#4C4CDE]'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {persona.badge}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 truncate">
                          {persona.email} · {persona.department}
                        </p>
                        <p className="text-[11px] text-slate-600 line-clamp-1 pt-0.5">
                          {persona.description}
                        </p>
                      </div>
                      {isCurrent && (
                        <span
                          title="Currently signed in"
                          className="text-emerald-600 shrink-0 mt-1"
                        >
                          <Check className="w-4 h-4" />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Role / Onboarding Test Form */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const normalizedInput = email.trim().toLowerCase();
                const matchedByEmail = personas.find(
                  (p) => p.email.toLowerCase() === normalizedInput,
                );
                executeLogin(matchedByEmail?.uid, normalizedInput, password);
              }}
              className="md:col-span-5 p-5 flex flex-col justify-between gap-4 bg-white"
            >
              <div className="space-y-3.5">
                <div className="p-2.5 rounded-xl bg-[#EEF0FF]/70 border border-[#5B5BF5]/20 space-y-1">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#4C4CDE]">
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>Role &amp; Invite Simulator</span>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-relaxed">
                    Passcode:{' '}
                    <code className="px-1.5 py-0.5 rounded bg-white border border-slate-200 font-mono text-slate-900 font-semibold">
                      {DEFAULT_DUMMY_PASSCODE}
                    </code>{' '}
                    — test any role persona, invited email, or new uninvited user.
                  </p>
                </div>

                {error && (
                  <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 leading-relaxed break-words">
                    {error}
                  </div>
                )}

                <div className="space-y-1">
                  <label
                    htmlFor="persona-email"
                    className="block text-[11px] font-semibold text-slate-700"
                  >
                    Work or Persona Email
                  </label>
                  <input
                    id="persona-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => {
                      const val = e.target.value;
                      setEmail(val);
                      const matched = personas.find(
                        (p) => p.email.toLowerCase() === val.trim().toLowerCase(),
                      );
                      if (matched) setSelectedUid(matched.uid);
                    }}
                    placeholder="balajee.chandrasekar@1cloudhub.com"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-xs text-slate-900 focus:outline-none focus:border-[#5B5BF5]"
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="persona-password"
                    className="block text-[11px] font-semibold text-slate-700"
                  >
                    Test Passcode
                  </label>
                  <div className="relative">
                    <input
                      id="persona-password"
                      type={showPass ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full px-3 py-2 pr-9 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-xs text-slate-900 focus:outline-none focus:border-[#5B5BF5]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((s) => !s)}
                      aria-label={showPass ? 'Hide passcode' : 'Show passcode'}
                      className="absolute inset-y-0 right-2.5 flex items-center text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>

              <div className="space-y-2 pt-1">
                <button
                  type="submit"
                  disabled={anyBusy}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#5B5BF5] hover:bg-[#4C4CDE] disabled:opacity-60 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-xs"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      <span>Signing in...</span>
                    </>
                  ) : (
                    <>
                      <UserCheck className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate min-w-0">
                        {personas.some(
                          (p) => p.email.toLowerCase() === email.trim().toLowerCase(),
                        )
                          ? `Sign in as ${selectedPersona?.fullName || 'Persona'}`
                          : `Sign in as ${email.trim() || 'User'}`}
                      </span>
                      <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                    </>
                  )}
                </button>

                <p className="text-[10px] text-slate-400 flex items-center gap-1.5">
                  <Shield className="w-3 h-3 shrink-0" />
                  <span>Role-scoped session verified on server</span>
                </p>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );

  if (variant === 'modal') {
    return (
      <div
        className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
        role="dialog"
        aria-modal="true"
        aria-label="Switch workspace account"
      >
        {cardContent}
      </div>
    );
  }

  return (
    <div className="workspace-theme atlas-min-dvh-screen glean-starfield-bg text-slate-900 flex flex-col justify-between p-3 sm:p-6 relative">
      <StarfieldOverlayLayer />
      <div className="max-w-5xl w-full mx-auto flex items-center justify-between relative z-10">
        {onExitToLanding ? (
          <button
            type="button"
            onClick={onExitToLanding}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/15 backdrop-blur-md border border-white/25 text-xs font-medium text-white hover:bg-white/25 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to 1CH ATLAS</span>
          </button>
        ) : (
          <div />
        )}
        <div className="glean-wordmark-glow">
          <GleanWordmark color="#FFFFFF" sizeClass="text-2xl" />
        </div>
      </div>

      <div className="my-8 flex items-center justify-center">{cardContent}</div>

      <div className="text-center text-[11px] text-white/75 relative z-10">
        One source of truth. Intelligence across everything.
      </div>
    </div>
  );
};
