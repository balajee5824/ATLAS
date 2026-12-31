import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  BookOpen,
  Bot,
  CheckCheck,
  Clock,
  Command,
  FileUp,
  HelpCircle,
  History,
  LayoutGrid,
  LogOut,
  Menu,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Presentation,
  Search,
  Settings,
  Share2,
  ShieldCheck,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import {
  clearPersonaSessionToken,
  isSessionExpiredError,
  logOut,
  onSessionExpired,
  restoreSessionOnBoot,
} from '../lib/firebase';
import { computeUserInitials } from '../utils/userInitials';
import { AccountBlockedError, hubApi, onAccountStatusBlocked } from './api';
import { loadDemoDocuments } from './lib/demoStorage';
import { clearPptxThumbnailCache } from './components/PptxSlideThumbnail';
import { formatDateTime } from './sourceMeta';
import { getApprovalQueueCounts, upsertDocumentById } from '../utils/approvalQueue';
import { getLiveVerificationTasksCount } from '../utils/knowledgeEngine';
import { canAccessScreen, getRoleLabel, hasPermission, isPendingRole } from '../utils/rbac';
import type {
  HubAnalytics,
  HubApprovalAction,
  HubAuditLog,
  HubCategory,
  HubCollection,
  HubConnector,
  HubCustomApp,
  HubDealKit,
  HubDocument,
  HubDocumentVersion,
  HubNotification,
  HubOrgPerson,
  HubOrgSettings,
  HubPrompt,
  HubRolloutMilestone,
  HubScreen,
  HubSyncLog,
  HubUser,
  SourceFreshnessItem,
} from './types';
import type { CitationTargetContext } from '../utils/citationMatch';
import {
  AtlasFullLogo,
  GleanLogoMark,
  GleanStarfieldSplash,
  GleanToastBanner,
} from './components/GleanBrand';
import { CommandPalette } from './components/CommandPalette';
import {
  IconCollections3D,
  IconDeckCompiler3D,
  IconHome3D,
  IconInsights3D,
  IconShield3D,
  IconUsers3D,
} from './components/Icons3D';
import { HomeDashboard } from './screens/HomeDashboard';
import { KnowledgeLibrary } from './screens/KnowledgeLibrary';
const DocumentUpload = lazy(() =>
  import('./screens/DocumentUpload').then((m) => ({ default: m.DocumentUpload })),
);
const DocumentView = lazy(() =>
  import('./screens/DocumentView').then((m) => ({ default: m.DocumentView })),
);
const EnterpriseSearch = lazy(() =>
  import('./screens/EnterpriseSearch').then((m) => ({ default: m.EnterpriseSearch })),
);
const AiAssistant = lazy(() =>
  import('./screens/AiAssistant').then((m) => ({ default: m.AiAssistant })),
);
const DeckCompiler = lazy(() =>
  import('./screens/DeckCompiler').then((m) => ({ default: m.DeckCompiler })),
);
const ConnectorsHub = lazy(() =>
  import('./screens/ConnectorsHub').then((m) => ({ default: m.ConnectorsHub })),
);
const GovernanceHub = lazy(() =>
  import('./screens/GovernanceHub').then((m) => ({ default: m.GovernanceHub })),
);
const AnalyticsDashboard = lazy(() =>
  import('./screens/AnalyticsDashboard').then((m) => ({ default: m.AnalyticsDashboard })),
);
const AdminHub = lazy(() =>
  import('./screens/AdminHub').then((m) => ({ default: m.AdminHub })),
);
const DirectoryHub = lazy(() =>
  import('./screens/DirectoryHub').then((m) => ({ default: m.DirectoryHub })),
);
const CollectionsHub = lazy(() =>
  import('./screens/CollectionsHub').then((m) => ({ default: m.CollectionsHub })),
);
const RealDocViewer = lazy(() =>
  import('./components/RealDocViewer').then((m) => ({ default: m.RealDocViewer })),
);
import { PersonaLoginView } from './components/PersonaLoginView';
import {
  AccountDeactivatedView,
  FirstLoginWelcomeModal,
  PendingApprovalView,
} from './components/OnboardingScreens';
import type { BulkActionPayload } from './components/BulkActionsBar';
import type { ReviewStalenessFilter } from '../utils/knowledgeEngine';

interface WorkspaceShellProps {
  initialScreen?: HubScreen;
  initialPreviewMode?: boolean;
  onExitToLanding: () => void;
}

const PRIMARY_RAIL_ITEMS: Array<{
  id: HubScreen;
  label: string;
  icon3D: React.ComponentType<{ className?: string; active?: boolean }>;
  matchScreens: HubScreen[];
}> = [
  { id: 'home', label: 'Home', icon3D: IconHome3D, matchScreens: ['home'] },
  { id: 'directory', label: 'People', icon3D: IconUsers3D, matchScreens: ['directory'] },
  {
    id: 'collections',
    label: 'Collections',
    icon3D: IconCollections3D,
    matchScreens: ['collections'],
  },
  {
    id: 'deck-compiler',
    label: 'Assemble Deck',
    icon3D: IconDeckCompiler3D,
    matchScreens: ['deck-compiler'],
  },
  {
    id: 'approvals',
    label: 'Reviews',
    icon3D: IconShield3D,
    matchScreens: ['governance', 'approvals', 'verification', 'calendar', 'localization', 'versions'],
  },
  { id: 'analytics', label: 'Insights', icon3D: IconInsights3D, matchScreens: ['analytics'] },
  {
    id: 'admin-users',
    label: 'User Management',
    icon3D: IconUsers3D,
    matchScreens: ['admin', 'admin-users', 'admin-taxonomy', 'admin-rollout'],
  },
];

const DRAWER_MODULE_ITEMS: Array<{
  id: HubScreen;
  label: string;
  sublabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'search', label: 'Enterprise Search', sublabel: 'Cross-app search & filters', icon: Search },
  { id: 'assistant', label: 'AI Assistant', sublabel: 'Grounded Q&A & Prompts', icon: Bot },
  { id: 'deck-compiler', label: 'Assemble Deck', sublabel: 'Standalone PowerPoint compiler', icon: Presentation },
  { id: 'library', label: 'Knowledge Library (A–F)', sublabel: '1CloudHub taxonomy & decks', icon: BookOpen },
  { id: 'connectors', label: 'Connectors & Apps', sublabel: 'SharePoint, Slack, Drive, Jira', icon: LayoutGrid },
  { id: 'approvals', label: 'Reviews & Governance', sublabel: 'Publish approvals, freshness & cycles', icon: ShieldCheck },
  { id: 'upload', label: 'Upload Knowledge Asset', sublabel: 'Classify & assign owners', icon: FileUp },
  { id: 'admin-users', label: 'User Management & Onboarding', sublabel: 'Invites, pending approvals & roles', icon: UserCheck },
  { id: 'admin', label: 'Administration & Settings', sublabel: 'Taxonomy, rollout & audit log', icon: Settings },
];

const KNOWLEDGE_SUBTABS: Array<{ id: HubScreen; label: string }> = [
  { id: 'library', label: 'Library (A–F)' },
  { id: 'approvals', label: 'Reviews & Governance' },
  { id: 'localization', label: 'Localization' },
  { id: 'upload', label: 'Upload Asset' },
];

function getInitials(name?: string | null): string {
  return computeUserInitials(name, '1C');
}

const SCREEN_PAGE_TITLES: Record<HubScreen, string> = {
  home: 'Home',
  library: 'Knowledge Library',
  upload: 'Upload Asset',
  'doc-preview': 'Document Preview',
  'doc-details': 'Governance Details',
  search: 'Enterprise Search',
  assistant: 'AI Assistant',
  connectors: 'Connectors & Integrations',
  'connector-config': 'Connector Configuration',
  'connector-logs': 'Connector Sync Logs',
  'connector-migration': 'Legacy Migration',
  governance: 'Reviews & Governance',
  approvals: 'Publish Approvals',
  calendar: 'Freshness & Verification',
  localization: 'Localization',
  versions: 'Version History',
  analytics: 'Insights & Analytics',
  admin: 'Administration',
  'admin-users': 'User & Role Management',
  'admin-taxonomy': 'Taxonomy Management',
  'admin-rollout': 'Rollout Tracker',
  directory: 'People Directory',
  verification: 'Freshness & Verification',
  collections: 'Collections',
  'deck-compiler': 'Assemble Deck',
};

function normalizePlatformName(name?: unknown): string {
  const raw = typeof name === 'string' ? name.trim() : '';
  if (!raw || /knowledgehub/i.test(raw)) return '1CH ATLAS';
  return raw;
}

export const WorkspaceShell: React.FC<WorkspaceShellProps> = ({
  initialScreen = 'home',
  initialPreviewMode = false,
  onExitToLanding,
}) => {
  const [sessionActive, setSessionActive] = useState(false);
  const [authChecking, setAuthChecking] = useState(!initialPreviewMode);
  const [sessionVersion, setSessionVersion] = useState(0);
  const bootSessionCheckedRef = useRef(false);
  const [previewMode, setPreviewMode] = useState(initialPreviewMode);
  const [personaModalOpen, setPersonaModalOpen] = useState(false);
  const [sessionExpiredNotice, setSessionExpiredNotice] = useState<string | null>(null);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [reviewAlertDismissed, setReviewAlertDismissed] = useState(false);

  // Collapsible sidebar state persisted in localStorage
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return localStorage.getItem('1ch_sidebar_collapsed') === 'true';
  });

  useEffect(() => {
    localStorage.setItem('1ch_sidebar_collapsed', String(sidebarCollapsed));
  }, [sidebarCollapsed]);

  // Page transition animation state
  const [isTransitioning, setIsTransitioning] = useState(false);

  const [showSplash, setShowSplash] = useState(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('autostart') !== '1';
  });

  const [screen, setScreen] = useState<HubScreen>(initialScreen);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifFilter, setNotifFilter] = useState<'all' | 'approvals' | 'versions' | 'comments' | 'reviews'>('all');
  const [helpOpen, setHelpOpen] = useState(false);
  const [globalQuery, setGlobalQuery] = useState('');
  const globalSearchInputRef = useRef<HTMLInputElement>(null);

  const [selectedDocId, setSelectedDocId] = useState<number | null>(null);
  const [docInitialSubTab, setDocInitialSubTab] = useState<'content' | 'versions' | 'activity' | 'comments'>('content');
  const [docInitialSubTabKey, setDocInitialSubTabKey] = useState(0);
  const [docCitationContext, setDocCitationContext] = useState<CitationTargetContext | null>(null);
  const [selectedConnectorId, setSelectedConnectorId] = useState<number | null>(null);
  const [searchSeedQuery, setSearchSeedQuery] = useState('');
  const [searchSeedSource, setSearchSeedSource] = useState('all');
  const [chatSeedQuestion, setChatSeedQuestion] = useState('');
  const [deckCompilerSeedRequest, setDeckCompilerSeedRequest] = useState('');
  const [assistantInitialView, setAssistantInitialView] = useState<
    'chat' | 'prompts' | 'apps' | 'app-studio'
  >('chat');
  const [summarizeModalDoc, setSummarizeModalDoc] = useState<HubDocument | null>(null);
  const [libraryStalenessSeed, setLibraryStalenessSeed] = useState<ReviewStalenessFilter>('all');
  const [bulkBusy, setBulkBusy] = useState(false);

  const [toast, setToast] = useState<{
    message: string;
    tone: 'success' | 'error' | 'info';
  } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const [hubUser, setHubUser] = useState<HubUser | null>(null);
  const [categories, setCategories] = useState<HubCategory[]>([]);
  const [documents, setDocuments] = useState<HubDocument[]>([]);
  const [collections, setCollections] = useState<HubCollection[]>([]);
  const [dealKits, setDealKits] = useState<HubDealKit[]>([]);
  const [documentVersions, setDocumentVersions] = useState<HubDocumentVersion[]>([]);
  const [connectors, setConnectors] = useState<HubConnector[]>([]);
  const [syncLogs, setSyncLogs] = useState<HubSyncLog[]>([]);
  const [sourceFreshness, setSourceFreshness] = useState<SourceFreshnessItem[]>([]);
  const [searchSyncVersion, setSearchSyncVersion] = useState(0);
  const [approvalActions, setApprovalActions] = useState<HubApprovalAction[]>([]);
  const [notifications, setNotifications] = useState<HubNotification[]>([]);
  const [rolloutMilestones, setRolloutMilestones] = useState<HubRolloutMilestone[]>([]);
  const [users, setUsers] = useState<HubUser[]>([]);
  const [orgDirectory, setOrgDirectory] = useState<HubOrgPerson[]>([]);
  const [prompts, setPrompts] = useState<HubPrompt[]>([]);
  const [customApps, setCustomApps] = useState<HubCustomApp[]>([]);
  const [auditLogs, setAuditLogs] = useState<HubAuditLog[]>([]);
  const [settings, setSettings] = useState<HubOrgSettings>({});
  const [analytics, setAnalytics] = useState<HubAnalytics | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const [accountDeactivatedMsg, setAccountDeactivatedMsg] = useState<string | null>(null);
  const [pendingCheckBusy, setPendingCheckBusy] = useState(false);
  const [pendingStatusNote, setPendingStatusNote] = useState<string | null>(null);
  const [inviteActivatedBanner, setInviteActivatedBanner] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);

  const showToast = (message: string, tone: 'success' | 'error' | 'info' = 'success') => {
    setToast({ message, tone });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 4200);
  };

  useEffect(() => {
    if (!showSplash) return;
    const t = window.setTimeout(() => setShowSplash(false), 680);
    return () => window.clearTimeout(t);
  }, [showSplash]);

  useEffect(() => {
    let active = true;
    if (previewMode || sessionActive || bootSessionCheckedRef.current) {
      setAuthChecking(false);
      return;
    }
    bootSessionCheckedRef.current = true;
    setAuthChecking(true);
    restoreSessionOnBoot<HubUser>()
      .then((restored) => {
        if (!active) return;
        if (restored?.user) {
          setHubUser(restored.user);
          setSessionActive(true);
          setSessionExpiredNotice(null);
        }
      })
      .finally(() => {
        if (active) setAuthChecking(false);
      });
    return () => {
      active = false;
    };
  }, [previewMode, sessionActive]);

  useEffect(() => {
    return onSessionExpired(() => {
      if (previewMode && !sessionActive) return;
      setSessionExpiredNotice('Your session expired, please sign in again.');
      setPersonaModalOpen(true);
      setDataError(null);
    });
  }, [previewMode, sessionActive]);

  useEffect(() => {
    return onAccountStatusBlocked((code, message) => {
      if (code === 'ACCOUNT_DEACTIVATED' || code === 'ACCOUNT_REMOVED') {
        setSessionActive(false);
        setHubUser(null);
        setPersonaModalOpen(false);
        setAccountDeactivatedMsg(message);
      } else if (code === 'ACCOUNT_PENDING') {
        setHubUser((prev) => (prev ? { ...prev, status: 'pending', role: 'pending' } : prev));
      }
    });
  }, []);

  useEffect(() => {
    const label =
      !previewMode && !sessionActive
        ? 'Persona Sign In'
        : SCREEN_PAGE_TITLES[screen] || 'Workspace';
    document.title = `${label} — ${normalizePlatformName(settings.organizationName)}`;
    return () => {
      document.title = '1CH ATLAS | One source of truth. Intelligence across everything.';
    };
  }, [screen, previewMode, sessionActive, settings.organizationName]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        globalSearchInputRef.current?.focus();
      } else if (e.key === 'Escape') {
        setCommandPaletteOpen(false);
        setDrawerOpen(false);
        setNotifOpen(false);
        setHelpOpen(false);
        setPersonaModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Lock background scroll when slide-out navigation drawer is open
  useEffect(() => {
    if (!drawerOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [drawerOpen]);

  // Automatically close the slide-out drawer when rotating tablet/resizing back to desktop sidebar breakpoint
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = (e: MediaQueryListEvent) => {
      if (e.matches) setDrawerOpen(false);
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (!previewMode && !sessionActive) return;
    let active = true;
    setLoadingData(true);
    setDataError(null);

    const isPendingUser =
      sessionActive &&
      hubUser &&
      (String(hubUser.status || '').toLowerCase() === 'pending' || isPendingRole(hubUser.role));
    if (isPendingUser) {
      setLoadingData(false);
      return;
    }

    const load = async () => {
      try {
        if (previewMode && !sessionActive) {
          const snap = await hubApi.getPreviewSnapshot();
          if (!active) return;
          setHubUser({ ...snap.user });
          setCategories(snap.categories);
          const demoDocs = (await loadDemoDocuments()).filter(
            (dd): dd is HubDocument => Boolean(dd && typeof dd.id === 'number'),
          );
          const snapDocs = Array.isArray(snap.documents)
            ? snap.documents.filter((sd): sd is HubDocument => Boolean(sd && typeof sd.id === 'number'))
            : [];
          const mergedDocs = [
            ...demoDocs,
            ...snapDocs.filter((sd) => !demoDocs.some((dd) => dd.id === sd.id)),
          ];
          setDocuments(mergedDocs);
          setCollections(snap.collections ?? []);
          setDealKits(snap.dealKits ?? []);
          setDocumentVersions(snap.documentVersions);
          setConnectors(snap.connectors);
          setSyncLogs(snap.syncLogs);
          setApprovalActions(snap.approvalActions);
          setNotifications(snap.notifications ?? []);
          setRolloutMilestones(snap.rolloutMilestones ?? []);
          setUsers(snap.users);
          setOrgDirectory(snap.orgDirectory ?? []);
          setPrompts(snap.prompts ?? []);
          setCustomApps(snap.customApps ?? []);
          setAuditLogs(snap.auditLogs);
          setSettings(snap.settings);
          setAnalytics(snap.analytics);
          if (mergedDocs[0]) setSelectedDocId((prev) => prev ?? mergedDocs[0].id);
          if (snap.connectors[0]) setSelectedConnectorId((prev) => prev ?? snap.connectors[0].id);
        } else if (sessionActive) {
          const boot = await hubApi.bootstrap();
          if (!active) return;
          const canFetchAdmin = hasPermission(boot.user.role, 'manage_settings');
          const canFetchGovernance =
            hasPermission(boot.user.role, 'approve_governance') ||
            hasPermission(boot.user.role, 'request_localization');
          const canFetchInsights =
            boot.user.role === 'admin' || boot.user.permissions?.canAccessInsights !== false;
          const [connRes, govRes, analyticsRes, adminRes, colRes, freshRes] = await Promise.all([
            canFetchAdmin
              ? hubApi.getConnectors().catch(() => ({ connectors: [] as HubConnector[], syncLogs: [] as HubSyncLog[] }))
              : Promise.resolve({ connectors: [] as HubConnector[], syncLogs: [] as HubSyncLog[] }),
            canFetchGovernance
              ? hubApi.getGovernance().catch(() => ({
                  approvalActions: [] as HubApprovalAction[],
                  documentVersions: [] as HubDocumentVersion[],
                  notifications: boot.notifications ?? ([] as HubNotification[]),
                }))
              : Promise.resolve({
                  approvalActions: [] as HubApprovalAction[],
                  documentVersions: [] as HubDocumentVersion[],
                  notifications: boot.notifications ?? ([] as HubNotification[]),
                }),
            canFetchInsights ? hubApi.getAnalytics().catch(() => null) : Promise.resolve(null),
            canFetchAdmin ? hubApi.getAdmin().catch(() => null) : Promise.resolve(null),
            hubApi.getCollections().catch(() => ({ collections: [] as HubCollection[] })),
            hubApi.getSyncFreshness().catch(() => ({ sources: [] as SourceFreshnessItem[] })),
          ]);
          if (!active) return;
          if (freshRes.sources.length > 0) setSourceFreshness(freshRes.sources);
          setHubUser(boot.user);
          setCategories(
            adminRes?.categories?.length ? adminRes.categories : boot.categories,
          );
          setDocuments(
            Array.isArray(boot.documents)
              ? boot.documents.filter((d): d is HubDocument => Boolean(d && typeof d.id === 'number'))
              : [],
          );
          setCollections(
            colRes.collections.length ? colRes.collections : boot.collections ?? [],
          );
          setDealKits(boot.dealKits ?? []);
          setDocumentVersions(govRes.documentVersions ?? []);
          setConnectors(connRes.connectors);
          setSyncLogs(connRes.syncLogs);
          setApprovalActions(govRes.approvalActions);
          setNotifications(govRes.notifications ?? boot.notifications ?? []);
          setRolloutMilestones(adminRes?.rolloutMilestones ?? boot.rolloutMilestones ?? []);
          setUsers(adminRes?.users?.length ? adminRes.users : boot.users ?? []);
          setOrgDirectory(boot.orgDirectory ?? []);
          setPrompts(boot.prompts ?? []);
          setCustomApps(boot.customApps ?? []);
          setAuditLogs(adminRes?.auditLogs ?? []);
          setSettings(adminRes?.settings ?? {});
          setAnalytics(analyticsRes);
          setSelectedDocId((prev) =>
            prev && boot.documents.some((d) => d.id === prev)
              ? prev
              : boot.documents[0]?.id ?? null,
          );
          if (connRes.connectors[0]) {
            setSelectedConnectorId((prev) => prev ?? connRes.connectors[0].id);
          }
        }
      } catch (err) {
        if (active) {
          if (isSessionExpiredError(err) || err instanceof AccountBlockedError) {
            setDataError(null);
          } else {
            setDataError(err instanceof Error ? err.message : 'Unable to load workspace.');
          }
        }
      } finally {
        if (active) setLoadingData(false);
      }
    };

    load();
    return () => {
      active = false;
    };
  }, [sessionActive, sessionVersion, previewMode, hubUser?.status, hubUser?.role]);

  // Live SSE real-time sync listener (updates docs, active search, & freshness indicators instantly)
  useEffect(() => {
    if (!sessionActive || previewMode || !hubUser) return;
    if (String(hubUser.status || '').toLowerCase() === 'pending' || isPendingRole(hubUser.role)) {
      return;
    }

    let cancelled = false;
    let attempt = 0;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let controller: AbortController | null = null;

    const connect = async () => {
      if (cancelled) return;
      controller = new AbortController();
      try {
        await hubApi.subscribeSyncStream(
          {
            onConnected: () => {
              attempt = 0;
              void hubApi
                .getSyncFreshness()
                .then((res) => {
                  if (!cancelled && res.sources) setSourceFreshness(res.sources);
                })
                .catch(() => {});
            },
            onStatus: (payload) => {
              if (cancelled) return;
              setConnectors((prev) =>
                prev.map((c) =>
                  c.id === payload.connectorId || c.provider === payload.provider
                    ? {
                        ...c,
                        status: payload.status,
                        lastSyncAt: payload.lastSyncAt,
                        indexedItemsCount: payload.indexedItemsCount,
                        realtime: payload.realtime ?? c.realtime,
                      }
                    : c,
                ),
              );
              setSourceFreshness((prev) =>
                prev.map((s) =>
                  s.provider === payload.provider
                    ? {
                        ...s,
                        status: payload.status,
                        lastSyncAt: payload.lastSyncAt,
                        indexedItemsCount: payload.indexedItemsCount,
                        mode: payload.realtime?.mode ?? s.mode,
                        subscriptionStatus:
                          payload.realtime?.subscriptionStatus ?? s.subscriptionStatus,
                        pendingChanges: payload.realtime?.pendingChanges ?? s.pendingChanges,
                        lastWebhookAt: payload.realtime?.lastWebhookAt ?? s.lastWebhookAt,
                        hasError: Boolean(payload.realtime?.lastError),
                      }
                    : s,
                ),
              );
            },
            onDocumentUpserted: (payload) => {
              if (cancelled || !payload?.document?.id) return;
              setDocuments((prev) => upsertDocumentById(prev, payload.document));
              setSearchSyncVersion((v) => v + 1);
            },
            onDocumentRemoved: (payload) => {
              if (cancelled || typeof payload?.documentId !== 'number') return;
              setDocuments((prev) => prev.filter((d) => d.id !== payload.documentId));
              setSearchSyncVersion((v) => v + 1);
            },
          },
          controller.signal,
        );
      } catch {
        // Reconnect below unless unmounted
      }
      if (!cancelled) {
        const delayMs = Math.min(30_000, 1_500 * Math.pow(2, attempt));
        attempt += 1;
        reconnectTimer = setTimeout(() => {
          void connect();
        }, delayMs);
      }
    };

    void connect();

    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      controller?.abort();
    };
  }, [sessionActive, previewMode, hubUser?.uid, hubUser?.status, hubUser?.role]);

  useEffect(() => {
    if (!hubUser) return;
    if (String(hubUser.status || '').toLowerCase() === 'pending' || isPendingRole(hubUser.role)) {
      return;
    }
    if (!canAccessScreen(hubUser.role, screen, hubUser.permissions)) {
      setScreen(screen === 'doc-details' ? 'doc-preview' : 'home');
    }
  }, [hubUser, screen]);

  const handleOpenPersonaLogin = () => {
    setSessionExpiredNotice(null);
    setPersonaModalOpen(true);
  };

  const handlePersonaAuthenticated = (signedInUser: HubUser) => {
    const isPending =
      String(signedInUser.status || '').toLowerCase() === 'pending' ||
      isPendingRole(signedInUser.role);
    const isDifferentUser = !hubUser || hubUser.uid !== signedInUser.uid;
    if (isDifferentUser) {
      clearPptxThumbnailCache();
    }
    setAccountDeactivatedMsg(null);
    setPendingStatusNote(null);
    setInviteActivatedBanner(Boolean(signedInUser.invitedAt && !signedInUser.onboardingCompletedAt));
    setHubUser(signedInUser);
    setPreviewMode(false);
    setSessionActive(true);
    setSessionVersion((v) => v + 1);
    setSessionExpiredNotice(null);
    setDataError(null);
    setPersonaModalOpen(false);
    if (!isPending) {
      showToast(
        `Signed in as ${signedInUser.fullName} (${getRoleLabel(signedInUser.role)})`,
        'success',
      );
    }
  };

  const handleRefreshPendingStatus = async () => {
    setPendingCheckBusy(true);
    setPendingStatusNote(null);
    try {
      const res = await hubApi.getOnboardingStatus();
      if (res.status === 'active' && !isPendingRole(res.user.role)) {
        setHubUser(res.user);
        setSessionVersion((v) => v + 1);
        showToast(
          `Your account has been approved as ${getRoleLabel(res.user.role)}!`,
          'success',
        );
      } else {
        setPendingStatusNote('Still awaiting administrator review. Please check again shortly.');
      }
    } catch (err) {
      if (!(err instanceof AccountBlockedError)) {
        setPendingStatusNote(
          err instanceof Error ? err.message : 'Unable to check status right now.',
        );
      }
    } finally {
      setPendingCheckBusy(false);
    }
  };

  const handleCompleteOnboarding = async () => {
    try {
      const res = await hubApi.completeOnboarding();
      setHubUser(res.user);
      setInviteActivatedBanner(false);
    } catch {
      // Optimistically dismiss in UI if already persisted or transient failure
      setHubUser((prev) =>
        prev ? { ...prev, onboardingCompletedAt: new Date().toISOString() } : prev,
      );
      setInviteActivatedBanner(false);
    }
  };

  const handleSignOut = async () => {
    clearPptxThumbnailCache();
    await logOut();
    clearPersonaSessionToken();
    setSessionActive(false);
    setHubUser(null);
    setPreviewMode(false);
    setSessionExpiredNotice(null);
    setAccountDeactivatedMsg(null);
    setPendingStatusNote(null);
    setInviteActivatedBanner(false);
    setPersonaModalOpen(false);
    setDataError(null);
    setDocuments([]);
    setCollections([]);
    setDealKits([]);
    setDocumentVersions([]);
    setApprovalActions([]);
    setNotifications([]);
    setUsers([]);
    setConnectors([]);
    setSyncLogs([]);
    setAuditLogs([]);
    setAnalytics(null);
    setSelectedDocId(null);
    setSelectedConnectorId(null);
    setDocCitationContext(null);
    setSummarizeModalDoc(null);
    setScreen('home');
  };

  // Smooth content transition on route change (180ms ease-out)
  const handleNavigate = (
    next: HubScreen,
    assistantView: 'chat' | 'prompts' | 'apps' | 'app-studio' = 'chat',
    stalenessSeed: ReviewStalenessFilter = 'all',
  ) => {
    const resolvedNext: HubScreen =
      hubUser && !canAccessScreen(hubUser.role, next, hubUser.permissions)
        ? next === 'doc-details'
          ? 'doc-preview'
          : 'home'
        : next;
    if (resolvedNext === 'library') {
      setLibraryStalenessSeed(stalenessSeed);
    }
    if (resolvedNext === screen) {
      setDrawerOpen(false);
      setNotifOpen(false);
      setHelpOpen(false);
      return;
    }
    setIsTransitioning(true);
    if (resolvedNext === 'assistant') {
      setAssistantInitialView(assistantView);
    }
    window.setTimeout(() => {
      setScreen(resolvedNext);
      setIsTransitioning(false);
      setDrawerOpen(false);
      setNotifOpen(false);
      setHelpOpen(false);
    }, 160);
  };

  const handleBulkDocumentAction = async (payload: BulkActionPayload) => {
    if (previewMode && !sessionActive) {
      handleOpenPersonaLogin();
      return;
    }
    setBulkBusy(true);
    try {
      const res = await hubApi.bulkDocumentAction(payload);
      const updatedMap = new Map(
        (res.updatedDocuments || [])
          .filter((d): d is HubDocument => Boolean(d && typeof d.id === 'number'))
          .map((d) => [d.id, d]),
      );
      const deletedSet = new Set(res.deletedIds || []);

      setDocuments((prev) =>
        (Array.isArray(prev) ? prev : [])
          .filter((d): d is HubDocument => Boolean(d && typeof d.id === 'number') && !deletedSet.has(d.id))
          .map((d) => updatedMap.get(d.id) ?? d),
      );
      if (res.collections) {
        setCollections(res.collections);
      } else if (deletedSet.size > 0) {
        setCollections((prev) =>
          prev.map((c) => ({
            ...c,
            items: c.items.filter((i) => !i.documentId || !deletedSet.has(i.documentId)),
          })),
        );
      }
      if (selectedDocId && deletedSet.has(selectedDocId)) {
        setSelectedDocId(null);
      }

      const verb =
        payload.action === 'delete'
          ? 'Deleted'
          : payload.action === 'archive'
            ? 'Archived'
            : payload.action === 'move_collection'
              ? 'Moved'
              : payload.action === 'add_tag'
                ? 'Tagged'
                : 'Updated status for';
      const skipText =
        res.skipped && res.skipped.length > 0
          ? ` (${res.skipped.length} skipped: ${res.skipped[0].reason})`
          : '';
      showToast(
        `${verb} ${res.updatedCount} ${res.updatedCount === 1 ? 'document' : 'documents'}${skipText}`,
        res.updatedCount > 0 ? 'success' : 'info',
      );
    } catch (err) {
      if (!isSessionExpiredError(err)) {
        showToast(err instanceof Error ? err.message : 'Bulk action failed.', 'error');
      }
    } finally {
      setBulkBusy(false);
    }
  };

  const handleOpenDocument = (
    docId: number,
    mode: 'doc-preview' | 'doc-details' = 'doc-preview',
    subTab: 'content' | 'versions' | 'activity' | 'comments' = 'content',
    citationContext: CitationTargetContext | null = null,
  ) => {
    const safeMode: 'doc-preview' | 'doc-details' =
      mode === 'doc-details' && hubUser && !canAccessScreen(hubUser.role, 'doc-details')
        ? 'doc-preview'
        : mode;
    setIsTransitioning(true);
    setSelectedDocId(docId);
    setDocInitialSubTab(subTab);
    setDocInitialSubTabKey((k) => k + 1);
    setDocCitationContext(citationContext ?? null);
    window.setTimeout(() => {
      setScreen(safeMode);
      setIsTransitioning(false);
      setDrawerOpen(false);
      setNotifOpen(false);
    }, 140);
  };

  const handleDownloadDocument = async (doc: HubDocument) => {
    if (previewMode && !sessionActive) {
      handleOpenPersonaLogin();
      return;
    }
    try {
      await hubApi.downloadDocument(doc.id, doc.fileName || `${doc.title}.txt`);
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Download failed.');
    }
  };

  const handleMarkNotifRead = async (notif: HubNotification) => {
    if (previewMode && !sessionActive) {
      setNotifications((prev) => prev.map((n) => (n.id === notif.id ? { ...n, isRead: true } : n)));
      return;
    }
    if (notif.isRead) return;
    setNotifications((prev) => prev.map((n) => (n.id === notif.id ? { ...n, isRead: true } : n)));
    try {
      const res = await hubApi.markNotificationRead(notif.id);
      setNotifications((prev) => prev.map((n) => (n.id === notif.id ? res.notification : n)));
    } catch {
      // non-fatal
    }
  };

  const handleMarkAllNotifsRead = async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    if (previewMode && !sessionActive) return;
    try {
      const res = await hubApi.markAllNotificationsRead();
      setNotifications(res.notifications);
    } catch {
      // non-fatal
    }
  };

  const handleDismissNotif = async (notif: HubNotification, e: React.MouseEvent) => {
    e.stopPropagation();
    setNotifications((prev) => prev.filter((n) => n.id !== notif.id));
    if (previewMode && !sessionActive) return;
    try {
      await hubApi.dismissNotification(notif.id);
    } catch {
      // non-fatal
    }
  };

  const getNotifCategory = (n: HubNotification): 'approvals' | 'versions' | 'comments' | 'reviews' => {
    const et = (n.eventType || '').toLowerCase();
    if (et.includes('approval')) return 'approvals';
    if (et.includes('comment') || et.includes('mention')) return 'comments';
    if (et.includes('version') || et.includes('collection')) return 'versions';
    return 'reviews';
  };

  const handleOpenNotifTarget = (n: HubNotification) => {
    void handleMarkNotifRead(n);
    setNotifOpen(false);
    const target = n.targetScreen || '';
    const et = (n.eventType || '').toLowerCase();
    const canApprove = hasPermission(hubUser?.role, 'approve_governance');
    const canManageUsers = hasPermission(hubUser?.role, 'manage_users');

    if ((target === 'admin-users' || et === 'user_pending_approval') && canManageUsers) {
      handleNavigate('admin-users');
      return;
    }

    if (target === 'approvals' || et === 'approval_assigned' || et === 'approval_requested') {
      if (canApprove) {
        handleNavigate('approvals');
      } else if (n.documentId) {
        handleOpenDocument(n.documentId, 'doc-preview', 'content');
      } else {
        handleNavigate('library');
      }
      return;
    }
    if (n.documentId) {
      if (target === 'doc-comments' || et.includes('comment') || et.includes('mention')) {
        handleOpenDocument(n.documentId, 'doc-preview', 'comments');
        return;
      }
      if (target === 'doc-versions' || et.includes('version')) {
        handleOpenDocument(n.documentId, 'doc-preview', 'versions');
        return;
      }
      if (target === 'doc-details' || et.includes('review')) {
        handleOpenDocument(n.documentId, 'doc-details', 'content');
        return;
      }
      handleOpenDocument(n.documentId, 'doc-preview', 'content');
      return;
    }
    handleNavigate(canApprove ? 'verification' : 'library');
  };

  const handleGlobalSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSearchSeedQuery(globalQuery.trim());
    setSearchSeedSource('all');
    handleNavigate('search');
  };

  // Immediate Deactivation Gate
  if (accountDeactivatedMsg) {
    return (
      <AccountDeactivatedView
        message={accountDeactivatedMsg}
        onReturnToSignIn={() => {
          setAccountDeactivatedMsg(null);
          setSessionActive(false);
          setHubUser(null);
        }}
      />
    );
  }

  // Persona Login Gate (waits for silent session restoration first so valid reloads skip login screen)
  if (!previewMode && !sessionActive) {
    if (authChecking) {
      return (
        <div className="workspace-theme atlas-min-dvh-screen bg-[#F8F9FA] flex items-center justify-center p-6">
          <div className="flex flex-col items-center gap-3">
            <AtlasFullLogo heightClass="h-10" surface="light" alt="ATLAS" />
            <p className="text-xs text-slate-500 font-medium">Restoring workspace session...</p>
          </div>
        </div>
      );
    }
    return (
      <PersonaLoginView
        variant="fullscreen"
        onSuccess={handlePersonaAuthenticated}
        onExplorePreview={() => setPreviewMode(true)}
        onExitToLanding={onExitToLanding}
      />
    );
  }

  // Pending / Uninvited Account Gate (no role assigned yet)
  if (
    sessionActive &&
    hubUser &&
    (String(hubUser.status || '').toLowerCase() === 'pending' || isPendingRole(hubUser.role))
  ) {
    return (
      <PendingApprovalView
        user={hubUser}
        checking={pendingCheckBusy}
        statusMessage={pendingStatusNote}
        onRefreshStatus={() => void handleRefreshPendingStatus()}
        onSignOut={() => void handleSignOut()}
      />
    );
  }

  const approvalCounts = getApprovalQueueCounts(documents);
  const pendingApprovalsCount = approvalCounts.inReview;
  const readyToPublishCount = approvalCounts.approvedReadyToPublish;
  const rejectedDocsCount = approvalCounts.rejectedNeedsRevision;
  const unverifiedTasksCount = getLiveVerificationTasksCount(documents);
  const totalReviewAttentionCount = pendingApprovalsCount + unverifiedTasksCount;
  const pendingUsersCount = users.filter(
    (u) =>
      String(u.status || '').toLowerCase() === 'pending' || isPendingRole(u.role),
  ).length;
  const unreadNotifCount = notifications.filter((n) => !n.isRead).length;
  const isInitialLoading = (!hubUser && !dataError) || (loadingData && documents.length === 0);

  const canApproveGov = hasPermission(hubUser?.role, 'approve_governance');
  const visiblePrimaryRailItems = PRIMARY_RAIL_ITEMS.filter(
    (item) => !hubUser || canAccessScreen(hubUser.role, item.id, hubUser.permissions),
  );
  const visibleDrawerModuleItems = DRAWER_MODULE_ITEMS.filter(
    (mod) => !hubUser || canAccessScreen(hubUser.role, mod.id, hubUser.permissions),
  );
  const visibleKnowledgeSubtabs = KNOWLEDGE_SUBTABS.filter((tab) => {
    if (hubUser && !canAccessScreen(hubUser.role, tab.id, hubUser.permissions)) return false;
    if (canApproveGov && tab.id === 'localization') return false;
    return true;
  });

  const inKnowledgeZone = [
    'library',
    'upload',
    'doc-preview',
    'doc-details',
    'governance',
    'approvals',
    'verification',
    'calendar',
    'localization',
    'versions',
  ].includes(screen);

  const isEdgeToEdgeScreen =
    screen === 'home' ||
    screen === 'search' ||
    screen === 'assistant' ||
    screen === 'directory' ||
    screen === 'collections';

  return (
    <div className="workspace-theme atlas-app-shell atlas-min-dvh-screen bg-[#F8F9FA] text-slate-900 flex overflow-x-clip">
      {showSplash && <GleanStarfieldSplash onDismiss={() => setShowSplash(false)} />}

      <GleanToastBanner
        message={toast?.message ?? null}
        tone={toast?.tone ?? 'success'}
        onDismiss={() => setToast(null)}
      />

      {/* COLLAPSIBLE 3D SIDEBAR RAIL (Desktop ≥1024px) */}
      <aside
        className={`hidden lg:flex lg:flex-col shrink-0 bg-white atlas-sidebar-depth border-r border-slate-200/70 sticky top-0 atlas-dvh-screen z-30 transition-[width] duration-200 ease-out ${
          sidebarCollapsed ? 'w-[68px]' : 'w-[220px]'
        }`}
      >
        {/* Top Header / Logo / Collapse Toggle */}
        <div
          className={`py-3.5 flex items-center border-b border-slate-100 ${
            sidebarCollapsed ? 'px-2 justify-center' : 'px-3.5 justify-between gap-2'
          }`}
        >
          <button
            type="button"
            onClick={() => handleNavigate('home')}
            aria-label="ATLAS home"
            className="flex items-center text-left group cursor-pointer min-w-0"
          >
            {sidebarCollapsed ? (
              <div className="w-10 h-10 rounded-xl hover:bg-[#EEF0FF] flex items-center justify-center transition-colors shrink-0">
                <GleanLogoMark className="w-7 h-7" />
              </div>
            ) : (
              <AtlasFullLogo heightClass="h-9" surface="light" alt="ATLAS" />
            )}
          </button>

          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(true)}
              title="Collapse sidebar"
              aria-label="Collapse sidebar"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Expand toggle when collapsed */}
        {sidebarCollapsed && (
          <div className="pt-2 flex justify-center">
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              title="Expand sidebar"
              aria-label="Expand sidebar"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* 5 Signature Navigation Items with 3D Icons & Animated Sliding Pill Indicator */}
        <nav
          className="flex-1 py-3 px-2 space-y-1.5 flex flex-col overflow-y-auto"
          aria-label="Workspace navigation"
        >
          {visiblePrimaryRailItems.map((item) => {
            const Icon3D = item.icon3D;
            const active = item.matchScreens.includes(screen);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                title={sidebarCollapsed ? item.label : undefined}
                aria-label={item.label}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all duration-150 relative group cursor-pointer ${
                  active
                    ? 'atlas-nav-active text-[#4C4CDE]'
                    : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 hover:translate-x-[1px]'
                }`}
              >
                {sidebarCollapsed && (
                  <div className="absolute left-full ml-3 px-2.5 py-1 bg-slate-900 text-white text-xs font-medium rounded-md shadow-xl opacity-0 group-hover:opacity-100 transition-opacity duration-200 delay-300 pointer-events-none whitespace-nowrap z-50">
                    {item.label}
                  </div>
                )}
                {/* Smooth sliding left accent bar / indicator */}
                {active && (
                  <span
                    className="absolute left-0 top-1.5 bottom-1.5 w-[3.5px] rounded-r-full bg-[#5B5BF5] transition-all duration-200 ease-in-out"
                    aria-hidden="true"
                  />
                )}
                <span className="w-6 h-6 flex items-center justify-center shrink-0">
                  <Icon3D className="w-5 h-5" active={active} />
                </span>
                {!sidebarCollapsed && (
                  <span className="text-xs font-semibold tracking-tight truncate flex-1 text-left">
                    {item.label}
                  </span>
                )}
                {item.id === 'approvals' && totalReviewAttentionCount > 0 && (
                  <span
                    title={`${pendingApprovalsCount} awaiting approval · ${unverifiedTasksCount} live freshness item(s)`}
                    className={`${
                      sidebarCollapsed ? 'absolute top-1.5 right-1.5' : 'ml-auto shrink-0'
                    } min-w-[18px] h-4 px-1 rounded-full bg-[#5B5BF5] text-white text-[9px] font-semibold flex items-center justify-center tabular-nums shadow-xs`}
                  >
                    {totalReviewAttentionCount}
                  </span>
                )}
                {item.id === 'admin-users' && pendingUsersCount > 0 && (
                  <span
                    data-testid="sidebar-pending-users-badge"
                    title={`${pendingUsersCount} pending user approval(s)`}
                    className={`${
                      sidebarCollapsed ? 'absolute top-1.5 right-1.5' : 'ml-auto shrink-0'
                    } min-w-[18px] h-4 px-1.5 rounded-full bg-amber-500 text-white text-[9px] font-semibold flex items-center justify-center tabular-nums shadow-xs`}
                  >
                    {pendingUsersCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Bottom Share, Avatar, and small branding */}
        <div className="py-3 px-3 border-t border-slate-100 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(window.location.href).catch(() => null);
              showToast('Workspace link copied to clipboard', 'info');
            }}
            title={sidebarCollapsed ? 'Share workspace link' : undefined}
            aria-label="Share workspace"
            className="w-full flex items-center gap-3 px-3 py-2 rounded-xl text-slate-600 hover:text-[#4C4CDE] hover:bg-[#EEF0FF] transition-all cursor-pointer"
          >
            <Share2 className="w-5 h-5 shrink-0 stroke-[1.6] text-slate-500" />
            {!sidebarCollapsed && <span className="text-xs font-medium">Share Link</span>}
          </button>

          {hubUser && (
            <button
              type="button"
              onClick={handleOpenPersonaLogin}
              title={sidebarCollapsed ? `${hubUser.fullName} — Switch Persona` : 'Switch workspace persona'}
              className="w-full flex items-center gap-2.5 px-2 py-1.5 rounded-xl hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <span className="w-7 h-7 rounded-full bg-gradient-to-br from-[#5B5BF5] to-[#8B3F9E] text-white text-[11px] font-semibold flex items-center justify-center atlas-avatar-3d shrink-0">
                {getInitials(hubUser.fullName)}
              </span>
              {!sidebarCollapsed && (
                <div className="min-w-0 text-left">
                  <span className="text-xs font-semibold text-slate-800 block truncate">
                    {hubUser.fullName}
                  </span>
                  <span className="text-[10px] text-slate-400 block truncate">
                    {getRoleLabel(hubUser.role)} · Switch persona
                  </span>
                </div>
              )}
            </button>
          )}

          {!sidebarCollapsed && (
            <span
              className="text-[9px] font-semibold tracking-tight text-slate-400 select-none text-center pt-1"
              style={{ fontFamily: "'Plus Jakarta Sans', 'Inter', sans-serif" }}
            >
              1CH ATLAS v2.6
            </span>
          )}
        </div>
      </aside>

      {/* SLIDE-OUT MODULES DRAWER (Triggered from Top-Left Hamburger ≡ or Mobile More tab) */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 flex"
          role="dialog"
          aria-modal="true"
          aria-label="Workspace navigation menu"
        >
          <div className="w-[min(18rem,86vw)] atlas-glass-overlay atlas-dvh-screen pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] border-r border-white/70 flex flex-col">
            <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-slate-100 flex items-center justify-between gap-2">
              <AtlasFullLogo heightClass="h-8 sm:h-9" surface="light" alt="ATLAS" />
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close workspace drawer"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 p-3 space-y-4 overflow-y-auto">
              <div className="space-y-1">
                <p className="px-3 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Core Navigation
                </p>
                {visiblePrimaryRailItems.map((item) => {
                  const Icon3D = item.icon3D;
                  const active = item.matchScreens.includes(screen);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleNavigate(item.id)}
                      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium cursor-pointer ${
                        active
                          ? 'bg-[#EEF0FF] text-[#4C4CDE]'
                          : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <Icon3D className="w-4 h-4" active={active} />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="space-y-1 pt-2 border-t border-slate-100">
                <p className="px-3 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  All 1CloudHub Modules
                </p>
                {visibleDrawerModuleItems.map((mod) => {
                  const Icon = mod.icon;
                  const active = screen === mod.id;
                  return (
                    <button
                      key={mod.id}
                      type="button"
                      onClick={() => handleNavigate(mod.id)}
                      className={`w-full flex items-start gap-2.5 px-3 py-2 rounded-xl text-left transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#EEF0FF] text-[#4C4CDE]'
                          : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <Icon className="w-4 h-4 mt-0.5 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="block text-xs font-medium truncate leading-snug">{mod.label}</span>
                          {mod.id === 'admin-users' && pendingUsersCount > 0 && (
                            <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-white text-[9px] font-semibold tabular-nums shrink-0">
                              {pendingUsersCount} pending
                            </span>
                          )}
                        </div>
                        <span className="block text-[10px] text-slate-400 truncate mt-0.5">
                          {mod.sublabel}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="p-4 border-t border-slate-100 flex items-center justify-between text-xs">
              <button
                type="button"
                onClick={onExitToLanding}
                className="text-slate-500 hover:text-slate-900 inline-flex items-center gap-1 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Landing Site</span>
              </button>
              {sessionActive ? (
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="text-slate-700 hover:text-slate-900 inline-flex items-center gap-1 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign out</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleOpenPersonaLogin}
                  className="text-[#4C4CDE] font-medium cursor-pointer"
                >
                  Persona Sign in
                </button>
              )}
            </div>
          </div>
          <div
            className="flex-1 atlas-glass-backdrop"
            onClick={() => setDrawerOpen(false)}
            aria-hidden="true"
          />
        </div>
      )}

      {/* MAIN WORKSPACE COLUMN */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Global Top Header (Hamburger Drawer + Centered Pill Search + Approvals/Alerts/Sign-in) */}
        <header className="sticky top-0 z-20 atlas-topbar-glass pt-[env(safe-area-inset-top)] border-b border-slate-200/70 px-2.5 sm:px-4 md:px-6 py-2 sm:py-2.5 flex items-center justify-between gap-2 sm:gap-3 md:gap-4">
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open all modules menu"
              className="min-w-[40px] min-h-[40px] md:min-w-0 md:min-h-0 p-2 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
            >
              <Menu className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('library')}
              className="hidden sm:inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 hover:text-[#4C4CDE] cursor-pointer whitespace-nowrap"
            >
              <span>{normalizePlatformName(settings.organizationName)}</span>
            </button>
          </div>

          {/* Centered Global Search Pill */}
          {screen !== 'home' ? (
            <form
              onSubmit={handleGlobalSearchSubmit}
              className="flex-1 max-w-[480px] focus-within:max-w-[540px] transition-all"
            >
              <div className="flex items-center gap-2 rounded-full bg-[#F3F4F6] focus-within:bg-white border border-transparent focus-within:border-[#5B5BF5] atlas-input-shell px-3.5 py-1.5 transition-all">
                <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <input
                  ref={globalSearchInputRef}
                  type="text"
                  value={globalQuery}
                  onChange={(e) => setGlobalQuery(e.target.value)}
                  placeholder="Search for anything at 1CloudHub"
                  className="flex-1 min-w-0 bg-transparent text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none"
                />
                <kbd className="hidden md:inline-block px-1.5 py-0.5 rounded bg-white border border-slate-200 font-mono text-[10px] text-slate-400">
                  ⌘J
                </kbd>
              </div>
            </form>
          ) : (
            <div className="flex-1" />
          )}

          {/* Right Action Strip */}
          <div className="flex items-center gap-2 shrink-0 relative">
            <button
              type="button"
              data-testid="command-palette-trigger"
              onClick={() => setCommandPaletteOpen(true)}
              title="Open Command Palette (⌘K)"
              aria-label="Open Command Palette"
              className="inline-flex items-center gap-1.5 min-w-[36px] min-h-[36px] sm:min-w-0 sm:min-h-0 px-2 sm:px-2.5 py-1.5 rounded-full border border-slate-200/90 atlas-btn-secondary hover:bg-slate-50 text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap justify-center cursor-pointer"
            >
              <Command className="w-3.5 h-3.5 shrink-0 text-slate-500" />
              <span className="hidden lg:inline">Commands</span>
              <kbd className="hidden md:inline-block px-1 py-0.2 rounded bg-slate-100 border border-slate-200 font-mono text-[10px] text-slate-500">
                ⌘K
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => handleNavigate('assistant', 'chat')}
              className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border border-slate-200/90 atlas-btn-secondary hover:bg-[#EEF0FF] text-xs font-medium text-[#4C4CDE] whitespace-nowrap cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>AI Assistant</span>
            </button>

            {canApproveGov && (
              <button
                type="button"
                data-testid="header-approvals-badge"
                onClick={() => handleNavigate('approvals')}
                title={`${pendingApprovalsCount} awaiting approval (In Review)${
                  readyToPublishCount > 0 ? ` · ${readyToPublishCount} approved & ready to publish` : ''
                }${rejectedDocsCount > 0 ? ` · ${rejectedDocsCount} rejected` : ''}`}
                className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border border-slate-200/90 atlas-btn-secondary text-xs font-medium text-slate-700 whitespace-nowrap cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-[#5B5BF5] shrink-0" />
                <span className="tabular-nums">Approvals ({pendingApprovalsCount})</span>
              </button>
            )}

            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  const nextOpen = !notifOpen;
                  setNotifOpen(nextOpen);
                  if (nextOpen && sessionActive) {
                    hubApi
                      .getNotifications()
                      .then((res) => setNotifications(res.notifications))
                      .catch(() => {});
                  }
                }}
                aria-label="Notifications"
                className="relative p-2 rounded-full border border-slate-200/90 atlas-btn-secondary text-slate-700 cursor-pointer"
              >
                <Bell className="w-4 h-4" />
                {unreadNotifCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#5B5BF5] text-white text-[10px] font-semibold flex items-center justify-center tabular-nums">
                    {unreadNotifCount > 99 ? '99+' : unreadNotifCount}
                  </span>
                )}
              </button>

              {notifOpen && (() => {
                const filteredNotifs = notifications.filter((n) =>
                  notifFilter === 'all' ? true : getNotifCategory(n) === notifFilter,
                );
                return (
                  <div
                    data-testid="notifications-popover"
                    className="fixed inset-x-3 top-[calc(3.75rem+env(safe-area-inset-top))] sm:absolute sm:inset-x-auto sm:top-auto sm:right-0 sm:mt-2 w-auto sm:w-[420px] max-w-[calc(100vw-1.5rem)] atlas-glass-overlay rounded-xl border border-slate-200/80 overflow-hidden z-40 glean-modal-enter"
                  >
                    <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-xs font-semibold text-slate-900 truncate">
                          Notifications
                        </span>
                        {unreadNotifCount > 0 && (
                          <span className="px-1.5 py-0.5 rounded-full bg-[#EEF0FF] text-[#4C4CDE] text-[10px] font-semibold tabular-nums">
                            {unreadNotifCount} unread
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0">
                        {unreadNotifCount > 0 && (
                          <button
                            type="button"
                            onClick={() => void handleMarkAllNotifsRead()}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-[#4C4CDE] cursor-pointer"
                          >
                            <CheckCheck className="w-3.5 h-3.5" />
                            <span>Mark all read</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setNotifOpen(false)}
                          aria-label="Close notifications"
                          className="text-slate-400 hover:text-slate-700 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Category Filter Bar */}
                    <div className="px-3 py-2 border-b border-slate-100 bg-[#FAFBFD] flex items-center gap-1 overflow-x-auto text-[11px]">
                      {(
                        [
                          { id: 'all', label: 'All' },
                          { id: 'approvals', label: 'Approvals' },
                          { id: 'versions', label: 'Versions' },
                          { id: 'comments', label: 'Comments' },
                          { id: 'reviews', label: 'Review Due' },
                        ] as const
                      ).map((tab) => {
                        const count =
                          tab.id === 'all'
                            ? notifications.length
                            : notifications.filter((n) => getNotifCategory(n) === tab.id).length;
                        return (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => setNotifFilter(tab.id)}
                            className={`px-2.5 py-1 rounded-lg font-medium whitespace-nowrap cursor-pointer transition-colors ${
                              notifFilter === tab.id
                                ? 'bg-[#5B5BF5] text-white'
                                : 'text-slate-600 hover:bg-slate-200/60'
                            }`}
                          >
                            {tab.label} ({count})
                          </button>
                        );
                      })}
                    </div>

                    <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
                      {filteredNotifs.slice(0, 25).map((n) => {
                        const cat = getNotifCategory(n);
                        const actionLabel =
                          cat === 'approvals'
                            ? 'Open Approval Queue →'
                            : cat === 'comments'
                              ? 'Open Comments →'
                              : cat === 'versions'
                                ? 'View Version History →'
                                  : n.documentId
                                    ? 'Review Document →'
                                    : 'Freshness & Verify →';

                        return (
                          <div
                            key={n.id}
                            onClick={() => handleOpenNotifTarget(n)}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleOpenNotifTarget(n);
                            }}
                            className={`px-4 py-3 text-xs flex items-start gap-3 transition-colors cursor-pointer hover:bg-slate-50 ${
                              n.isRead ? 'bg-white' : 'bg-[#EEF0FF]/45'
                            }`}
                          >
                            <div
                              className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                                cat === 'approvals'
                                  ? 'bg-indigo-50 text-indigo-600'
                                  : cat === 'versions'
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : cat === 'comments'
                                      ? 'bg-sky-50 text-sky-700'
                                      : 'bg-amber-50 text-amber-700'
                              }`}
                            >
                              {cat === 'approvals' ? (
                                <ShieldCheck className="w-3.5 h-3.5" />
                              ) : cat === 'versions' ? (
                                <History className="w-3.5 h-3.5" />
                              ) : cat === 'comments' ? (
                                <MessageSquare className="w-3.5 h-3.5" />
                              ) : (
                                <Clock className="w-3.5 h-3.5" />
                              )}
                            </div>

                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex items-start justify-between gap-2">
                                <span className="font-medium text-slate-900 leading-snug break-words flex items-center gap-1.5">
                                  {!n.isRead && (
                                    <span className="w-1.5 h-1.5 rounded-full bg-[#5B5BF5] shrink-0" />
                                  )}
                                  <span>{n.title}</span>
                                </span>
                                <button
                                  type="button"
                                  onClick={(e) => void handleDismissNotif(n, e)}
                                  aria-label={`Dismiss notification: ${n.title}`}
                                  title="Dismiss"
                                  className="p-0.5 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 shrink-0 cursor-pointer"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                              <p className="text-slate-600 line-clamp-2 leading-relaxed">{n.message}</p>
                              <div className="flex items-center justify-between gap-2 text-[10px] pt-0.5">
                                <span className="text-slate-400 tabular-nums">
                                  {formatDateTime(n.createdAt)}
                                </span>
                                <span className="font-medium text-[#4C4CDE]">
                                  {actionLabel}
                                </span>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                      {filteredNotifs.length === 0 && (
                        <div className="px-4 py-8 text-center text-xs text-slate-500">
                          No notifications in this category.
                        </div>
                      )}
                    </div>

                    {canApproveGov && (
                      <div className="px-4 py-2 border-t border-slate-100 bg-[#FAFBFD] flex items-center justify-between text-[11px]">
                        <button
                          type="button"
                          onClick={() => handleNavigate('approvals')}
                          className="font-medium text-slate-600 hover:text-[#4C4CDE] cursor-pointer"
                        >
                          Publish Approvals ({pendingApprovalsCount})
                        </button>
                        <button
                          type="button"
                          onClick={() => handleNavigate('verification')}
                          className="font-medium text-[#4C4CDE] hover:underline cursor-pointer"
                        >
                          Freshness &amp; Verify →
                        </button>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>

            {sessionActive ? (
              <>
                <button
                  type="button"
                  onClick={handleOpenPersonaLogin}
                  className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-slate-200/90 atlas-btn-secondary hover:bg-[#EEF0FF] text-xs font-medium text-slate-700 hover:text-[#4C4CDE] whitespace-nowrap cursor-pointer"
                  title="Switch active persona"
                >
                  <UserCheck className="w-3.5 h-3.5 text-[#5B5BF5]" />
                  <span>{hubUser?.fullName?.split(' ')[0] || 'Persona'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleOpenPersonaLogin}
                  aria-label="Switch active persona"
                  className="sm:hidden w-9 h-9 rounded-full bg-gradient-to-br from-[#5B5BF5] to-[#8B3F9E] text-white text-[11px] font-semibold flex items-center justify-center atlas-avatar-3d shrink-0 cursor-pointer"
                >
                  {getInitials(hubUser?.fullName)}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={handleOpenPersonaLogin}
                className="px-3 sm:px-3.5 py-1.5 rounded-full bg-[#5B5BF5] hover:bg-[#4C4CDE] text-white text-xs font-medium whitespace-nowrap cursor-pointer"
              >
                Sign in
              </button>
            )}
          </div>
        </header>

        {/* Sub-navigation bar inside Knowledge & Governance zone */}
        {inKnowledgeZone && visibleKnowledgeSubtabs.length > 1 && (
          <div className="bg-white border-b border-slate-200 px-4 md:px-6 py-2 flex items-center gap-1.5 overflow-x-auto">
            {visibleKnowledgeSubtabs.map((tab) => {
              const active =
                tab.id === 'approvals'
                  ? [
                      'governance',
                      'approvals',
                      'verification',
                      'calendar',
                      'localization',
                      'versions',
                    ].includes(screen)
                  : screen === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleNavigate(tab.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#EEF0FF] text-[#4C4CDE]'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        )}

        {previewMode && !sessionActive && !bannerDismissed && (
          <div className="bg-[#EEF0FF] border-b border-[#5B5BF5]/20 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-[#4C4CDE]">
            <div className="flex items-start sm:items-center gap-2 mx-auto min-w-0 leading-snug">
              <Sparkles className="w-3.5 h-3.5 shrink-0 text-[#5B5BF5] mt-0.5 sm:mt-0" />
              <span className="font-medium break-words">
                You&apos;re viewing a read-only demo — sign in with a persona to summarize, upload, and chat with documents.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setBannerDismissed(true)}
              aria-label="Dismiss banner"
              className="p-1 rounded hover:bg-[#5B5BF5]/10 text-[#4C4CDE] shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {sessionActive &&
          !reviewAlertDismissed &&
          (() => {
            const unreadReviewAlerts = notifications.filter(
              (n) =>
                !n.isRead &&
                (n.eventType === 'verification_reminder' ||
                  n.eventType === 'review_overdue' ||
                  n.eventType === 'review_reminder' ||
                  n.eventType === 'review_escalation'),
            );
            if (unreadReviewAlerts.length === 0) return null;
            const firstAlert = unreadReviewAlerts[0];
            return (
              <div
                data-testid="owner-review-reminder-strip"
                className="bg-amber-50 border-b border-amber-200/80 px-4 md:px-6 py-2 flex items-center justify-between gap-3 text-xs text-amber-900"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  <span className="font-medium truncate">
                    {unreadReviewAlerts.length === 1
                      ? firstAlert.title
                      : `${unreadReviewAlerts.length} content review reminders require attention`}
                  </span>
                  <span className="hidden md:inline text-amber-800/80 truncate">
                    — {firstAlert.message}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleOpenNotifTarget(firstAlert)}
                    className="px-2.5 py-1 rounded-lg bg-amber-900 text-white text-[11px] font-medium hover:bg-amber-950 whitespace-nowrap cursor-pointer"
                  >
                    {firstAlert.documentId ? 'Review Asset' : 'View Reminders'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setReviewAlertDismissed(true)}
                    aria-label="Dismiss review reminder"
                    className="p-1 rounded hover:bg-amber-200/60 text-amber-700 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })()}

        {/* Active Screen Viewport with Smooth Fade & Slide Transition (180ms ease-out) */}
        <main
          className={`flex-1 w-full min-w-0 transition-all duration-180 ease-out pb-[calc(4.75rem+env(safe-area-inset-bottom))] md:pb-0 ${
            isTransitioning ? 'opacity-0 translate-y-1' : 'opacity-100'
          } ${
            isEdgeToEdgeScreen
              ? 'p-0'
              : 'px-3 sm:px-4 md:px-6 lg:px-7 py-4 sm:py-6 max-w-[1400px] 2xl:max-w-[1680px] mx-auto'
          }`}
        >
          {dataError && (
            <div
              className={`${
                isEdgeToEdgeScreen ? 'mx-4 md:mx-7 mt-4' : 'mb-5'
              } p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-start justify-between gap-3 leading-relaxed`}
            >
              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <span className="break-words">{dataError}</span>
              </div>
              <button
                type="button"
                onClick={() => setDataError(null)}
                aria-label="Dismiss error"
                className="p-1 rounded-lg text-red-600 hover:text-red-800 hover:bg-red-100 shrink-0 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {isInitialLoading ? (
            <div className="p-6 space-y-5 max-w-6xl mx-auto">
              <div className="h-64 rounded-2xl bg-white border border-slate-200 animate-pulse" />
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="h-28 rounded-xl bg-white border border-slate-200 animate-pulse" />
                ))}
              </div>
            </div>
          ) : hubUser ? (
            <Suspense
              fallback={
                <div className="p-8 text-sm text-slate-500 flex items-center gap-2.5">
                  <span className="w-4 h-4 rounded-full border-2 border-[#5B5BF5] border-t-transparent animate-spin" />
                  <span>Loading workspace view...</span>
                </div>
              }
            >
              {screen === 'home' && (
                <HomeDashboard
                  user={hubUser}
                  documents={documents}
                  collections={collections}
                  dealKits={dealKits}
                  connectors={connectors}
                  pendingApprovalsCount={pendingApprovalsCount}
                  previewMode={previewMode && !sessionActive}
                  onDealKitsChange={setDealKits}
                  onDownloadDocument={handleDownloadDocument}
                  onShowToast={showToast}
                  onRequireSignIn={handleOpenPersonaLogin}
                  onNavigate={handleNavigate}
                  onOpenDocument={handleOpenDocument}
                  onSummarizeDocument={(doc) => setSummarizeModalDoc(doc)}
                  onQuickSearch={(q, source) => {
                    setSearchSeedQuery(q);
                    setSearchSeedSource(source || 'all');
                    handleNavigate('search');
                  }}
                  onQuickChat={(q) => {
                    setChatSeedQuestion(q);
                    setAssistantInitialView('chat');
                    handleNavigate('assistant');
                  }}
                  onViewOverdueReviews={() => handleNavigate('library', 'chat', 'overdue')}
                  onOpenDeckCompiler={(seedQuery) => {
                    setDeckCompilerSeedRequest(seedQuery || '');
                    handleNavigate('deck-compiler');
                  }}
                />
              )}

              {screen === 'collections' && (
                <CollectionsHub
                  user={hubUser}
                  users={users}
                  orgPeople={orgDirectory}
                  collections={collections}
                  documents={documents}
                  previewMode={previewMode && !sessionActive}
                  onCollectionsChange={(next) => setCollections(next)}
                  onOpenDocument={handleOpenDocument}
                  onNavigate={handleNavigate}
                  onShowToast={showToast}
                />
              )}

              {screen === 'library' && (
                <KnowledgeLibrary
                  documents={documents}
                  categories={categories}
                  collections={collections}
                  dealKits={dealKits}
                  userRole={hubUser.role}
                  previewMode={previewMode && !sessionActive}
                  initialStalenessFilter={libraryStalenessSeed}
                  bulkBusy={bulkBusy}
                  onBulkAction={handleBulkDocumentAction}
                  onOpenDocument={handleOpenDocument}
                  onSummarizeDocument={(doc) => setSummarizeModalDoc(doc)}
                  onDownloadDocument={handleDownloadDocument}
                  onNavigateUpload={() => handleNavigate('upload')}
                  onAskAi={(prompt) => {
                    setChatSeedQuestion(prompt);
                    setAssistantInitialView('chat');
                    handleNavigate('assistant');
                  }}
                />
              )}

              {screen === 'upload' && (
                <DocumentUpload
                  categories={categories}
                  previewMode={previewMode && !sessionActive}
                  onRequireSignIn={handleOpenPersonaLogin}
                  onUploaded={(doc) => {
                    if (!doc || typeof doc.id !== 'number') return;
                    const isLocalPreview = previewMode && !sessionActive;
                    const nextDoc = isLocalPreview
                      ? { ...doc, tags: Array.from(new Set([...(doc.tags || []), 'demo-upload'])) }
                      : doc;
                    setDocuments((prev) => upsertDocumentById(prev, nextDoc));
                  }}
                  onClearDemoDocs={() => {
                    setDocuments((prev) =>
                      (Array.isArray(prev) ? prev : []).filter(
                        (d): d is HubDocument =>
                          Boolean(d && typeof d.id === 'number') &&
                          !d.tags?.includes('demo-upload') &&
                          d.id < 1000000000,
                      ),
                    );
                    showToast('Cleared all uploaded demo files.', 'info');
                  }}
                  onOpenDocument={handleOpenDocument}
                  onCancel={() => handleNavigate('library')}
                />
              )}

              {(screen === 'doc-preview' || screen === 'doc-details') && (
                <DocumentView
                  documentId={selectedDocId ?? documents[0]?.id ?? null}
                  mode={screen}
                  initialSubTab={docInitialSubTab}
                  initialSubTabKey={docInitialSubTabKey}
                  citationContext={docCitationContext}
                  onClearCitation={() => setDocCitationContext(null)}
                  user={hubUser}
                  users={users}
                  categories={categories}
                  collections={collections}
                  allDocuments={documents}
                  previewVersions={documentVersions}
                  previewApprovals={approvalActions}
                  previewMode={previewMode && !sessionActive}
                  sessionVersion={sessionVersion}
                  onSwitchMode={(nextMode) => setScreen(nextMode)}
                  onOpenDocument={handleOpenDocument}
                  onDownloadDocument={handleDownloadDocument}
                  onDocumentUpdated={(updated) => {
                    setDocuments((prev) => upsertDocumentById(prev, updated));
                  }}
                  onApprovalLogged={(act) => {
                    setApprovalActions((prev) => [act, ...prev]);
                  }}
                  onVersionAdded={(ver) => {
                    setDocumentVersions((prev) => [
                      ver,
                      ...prev.map((existing) =>
                        existing.documentId === ver.documentId
                          ? { ...existing, isOfficialLatest: false }
                          : existing,
                      ),
                    ]);
                  }}
                  onDocumentCreated={(created) => {
                    if (!created || typeof created.id !== 'number') return;
                    setDocuments((prev) => upsertDocumentById(prev, created));
                  }}
                  onNotificationAdded={(notif) => {
                    setNotifications((prev) => [notif, ...prev]);
                  }}
                  onShowToast={showToast}
                  onRequireSignIn={handleOpenPersonaLogin}
                  onBack={() => handleNavigate('library')}
                />
              )}

              {screen === 'search' && (
                <EnterpriseSearch
                  initialQuery={searchSeedQuery}
                  initialSourceApp={searchSeedSource}
                  user={hubUser}
                  allDocuments={documents}
                  categories={categories}
                  collections={collections}
                  sourceFreshness={sourceFreshness}
                  syncVersion={searchSyncVersion}
                  previewMode={previewMode && !sessionActive}
                  bulkBusy={bulkBusy}
                  onBulkAction={handleBulkDocumentAction}
                  onOpenDocument={handleOpenDocument}
                  onSummarizeDocument={(doc) => setSummarizeModalDoc(doc)}
                  onDocumentUpdated={(updated) => {
                    setDocuments((prev) => upsertDocumentById(prev, updated));
                  }}
                  onNavigate={handleNavigate}
                  onOpenDeckCompiler={(seedQuery) => {
                    setDeckCompilerSeedRequest(seedQuery || '');
                    handleNavigate('deck-compiler');
                  }}
                  onDraftGapInAssistant={(draftPrompt) => {
                    setChatSeedQuestion(draftPrompt);
                    setAssistantInitialView('chat');
                    handleNavigate('assistant');
                  }}
                  onShowToast={showToast}
                  onRequireSignIn={handleOpenPersonaLogin}
                />
              )}

              {screen === 'assistant' && (
                <AiAssistant
                  initialQuestion={chatSeedQuestion}
                  initialSubView={assistantInitialView}
                  documents={documents}
                  users={users}
                  prompts={prompts}
                  customApps={customApps}
                  currentUser={hubUser}
                  previewMode={previewMode && !sessionActive}
                  onPromptsUpdated={(next) => setPrompts(next)}
                  onAppsUpdated={(next) => setCustomApps(next)}
                  onOpenDocument={handleOpenDocument}
                  onOpenDeckCompiler={(seedQuery) => {
                    setDeckCompilerSeedRequest(seedQuery || '');
                    handleNavigate('deck-compiler');
                  }}
                  onRequireSignIn={handleOpenPersonaLogin}
                />
              )}

              {screen === 'deck-compiler' && (
                <DeckCompiler
                  user={hubUser}
                  initialRequest={deckCompilerSeedRequest}
                  previewMode={previewMode && !sessionActive}
                  onOpenDocument={handleOpenDocument}
                  onDraftGapInAssistant={(draftPrompt) => {
                    setChatSeedQuestion(draftPrompt);
                    setAssistantInitialView('chat');
                    handleNavigate('assistant');
                  }}
                  onShowToast={showToast}
                  onRequireSignIn={handleOpenPersonaLogin}
                />
              )}

              {screen === 'directory' && (
                <DirectoryHub
                  orgPeople={orgDirectory}
                  documents={documents}
                  currentUser={hubUser}
                  isAdmin={hasPermission(hubUser.role, 'manage_users')}
                  previewMode={previewMode && !sessionActive}
                  onOpenDocument={handleOpenDocument}
                  onOrgDirectoryChange={(nextOrg, nextUsers) => {
                    setOrgDirectory(nextOrg);
                    if (nextUsers) setUsers(nextUsers);
                  }}
                  onUserInvited={(newUser) => {
                    setUsers((prev) => [newUser, ...prev.filter((u) => u.id !== newUser.id)]);
                  }}
                  onShowToast={showToast}
                  onRequireSignIn={handleOpenPersonaLogin}
                />
              )}

              {(screen === 'connectors' ||
                screen === 'connector-config' ||
                screen === 'connector-logs' ||
                screen === 'connector-migration') && (
                <ConnectorsHub
                  screen={screen}
                  connectors={connectors}
                  syncLogs={syncLogs}
                  documents={documents}
                  categories={categories}
                  selectedConnectorId={selectedConnectorId}
                  previewMode={previewMode && !sessionActive}
                  onSelectConnector={(id) => setSelectedConnectorId(id)}
                  onNavigate={handleNavigate}
                  onConnectorsUpdated={(nextConns, nextLogs) => {
                    setConnectors(nextConns);
                    setSyncLogs(nextLogs);
                  }}
                  onDocumentUpdated={(updated) => {
                    setDocuments((prev) => upsertDocumentById(prev, updated));
                  }}
                  onShowToast={showToast}
                  onOpenDocument={handleOpenDocument}
                  onRequireSignIn={handleOpenPersonaLogin}
                />
              )}

              {(screen === 'governance' ||
                screen === 'approvals' ||
                screen === 'verification' ||
                screen === 'calendar' ||
                screen === 'localization' ||
                screen === 'versions') && (
                <GovernanceHub
                  screen={screen}
                  user={hubUser}
                  users={users}
                  collections={collections}
                  documents={documents}
                  approvalActions={approvalActions}
                  documentVersions={documentVersions}
                  notifications={notifications}
                  previewMode={previewMode && !sessionActive}
                  onNavigate={handleNavigate}
                  onOpenDocument={handleOpenDocument}
                  onCollectionsChange={(next) => setCollections(next)}
                  onShowToast={showToast}
                  onDocumentUpdated={(updated) => {
                    setDocuments((prev) => upsertDocumentById(prev, updated));
                  }}
                  onDocumentsBulkUpdated={(updatedList) => {
                    setDocuments((prev) =>
                      (Array.isArray(updatedList) ? updatedList : [])
                        .filter((item): item is HubDocument => Boolean(item && typeof item.id === 'number'))
                        .reduce((acc, item) => upsertDocumentById(acc, item), prev),
                    );
                  }}
                  onDocumentCreated={(created) => {
                    if (!created || typeof created.id !== 'number') return;
                    setDocuments((prev) => upsertDocumentById(prev, created));
                  }}
                  onApprovalLogged={(act) => {
                    setApprovalActions((prev) => [act, ...prev]);
                  }}
                  onNotificationsUpdated={(next) => setNotifications(next)}
                  onRequireSignIn={handleOpenPersonaLogin}
                />
              )}

              {screen === 'analytics' && (
                <AnalyticsDashboard
                  analytics={analytics}
                  accessDenied={!canAccessScreen(hubUser.role, 'analytics', hubUser.permissions)}
                  onOpenDocument={handleOpenDocument}
                  onOpenDeckCompiler={(seedQuery) => {
                    setDeckCompilerSeedRequest(seedQuery || '');
                    handleNavigate('deck-compiler');
                  }}
                />
              )}

              {(screen === 'admin' ||
                screen === 'admin-users' ||
                screen === 'admin-taxonomy' ||
                screen === 'admin-rollout') && (
                <AdminHub
                  screen={screen}
                  currentUser={hubUser}
                  users={users}
                  orgDirectory={orgDirectory}
                  categories={categories}
                  auditLogs={auditLogs}
                  rolloutMilestones={rolloutMilestones}
                  settings={settings}
                  previewMode={previewMode && !sessionActive}
                  onNavigate={handleNavigate}
                  onAdminUpdated={(patch) => {
                    if (patch.users) setUsers(patch.users);
                    if (patch.orgDirectory) setOrgDirectory(patch.orgDirectory);
                    if (patch.categories) setCategories(patch.categories);
                    if (patch.settings) setSettings(patch.settings);
                    if (patch.rolloutMilestones) setRolloutMilestones(patch.rolloutMilestones);
                  }}
                  onShowToast={showToast}
                  onRequireSignIn={handleOpenPersonaLogin}
                />
              )}
            </Suspense>
          ) : null}
        </main>
      </div>

      {/* Mobile Bottom Tab Bar (<768px) — one-handed navigation with >=44px touch targets */}
      <nav
        aria-label="Mobile quick navigation"
        className="md:hidden fixed inset-x-0 bottom-0 z-30 atlas-topbar-glass border-t border-slate-200/80 pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-5 h-14">
          {([
            { id: 'home' as HubScreen, label: 'Home', Icon3D: IconHome3D, match: ['home'] as HubScreen[] },
            { id: 'collections' as HubScreen, label: 'Library', Icon3D: IconCollections3D, match: ['collections', 'library', 'doc-preview', 'doc-details'] as HubScreen[] },
            { id: 'deck-compiler' as HubScreen, label: 'Decks', Icon3D: IconDeckCompiler3D, match: ['deck-compiler'] as HubScreen[] },
            { id: 'assistant' as HubScreen, label: 'AI', Icon3D: null, match: ['assistant'] as HubScreen[] },
          ] as const).map((tab) => {
            const allowed = !hubUser || canAccessScreen(hubUser.role, tab.id, hubUser.permissions);
            const active = tab.match.includes(screen);
            const TabIcon = tab.Icon3D;
            return (
              <button
                key={tab.id}
                type="button"
                disabled={!allowed}
                onClick={() => handleNavigate(tab.id, 'chat')}
                className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] text-[10px] font-medium transition-colors cursor-pointer disabled:opacity-40 ${
                  active ? 'text-[#4C4CDE]' : 'text-slate-600'
                }`}
              >
                {TabIcon ? (
                  <TabIcon className="w-5 h-5" active={active} />
                ) : (
                  <Sparkles className={`w-5 h-5 ${active ? 'text-[#5B5BF5]' : 'text-slate-500'}`} />
                )}
                <span className="truncate max-w-full px-0.5">{tab.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="flex flex-col items-center justify-center gap-0.5 min-h-[44px] text-[10px] font-medium text-slate-600 cursor-pointer"
            aria-label="Open all modules menu"
          >
            <Menu className="w-5 h-5 text-slate-600" />
            <span>More</span>
          </button>
        </div>
      </nav>

      {/* Floating Bottom-Right Quick Help Button & Menu */}
      <div className="fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] right-3.5 md:bottom-5 md:right-5 z-40">
        {helpOpen && (
          <div className="mb-2 w-72 max-w-[calc(100vw-2rem)] atlas-glass-overlay rounded-xl border border-slate-200/80 p-4 space-y-3 text-xs glean-modal-enter">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
              <span className="font-semibold text-slate-900">Workspace Shortcuts</span>
              <button
                type="button"
                onClick={() => setHelpOpen(false)}
                aria-label="Close shortcuts"
                className="p-0.5 rounded text-slate-400 hover:text-slate-700 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="space-y-2 text-slate-600">
              <div className="flex items-center justify-between gap-3">
                <span>Command palette</span>
                <kbd className="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-mono text-slate-700 shrink-0">
                  ⌘K
                </kbd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span>Focus search bar</span>
                <kbd className="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-mono text-slate-700 shrink-0">
                  ⌘J
                </kbd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span>Switch Search to Chat</span>
                <kbd className="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-mono text-slate-700 shrink-0">
                  Shift + Enter
                </kbd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span>Shortlink format</span>
                <kbd className="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-mono text-slate-700 shrink-0">
                  go/asset
                </kbd>
              </div>
            </div>
            <div className="pt-2 border-t border-slate-100 flex items-center justify-between">
              <button
                type="button"
                onClick={onExitToLanding}
                className="text-[#4C4CDE] font-medium hover:underline cursor-pointer"
              >
                ← Overview Site
              </button>
              {canApproveGov && (
                <button
                  type="button"
                  onClick={() => handleNavigate('governance')}
                  className="text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  Governance Docs
                </button>
              )}
            </div>
          </div>
        )}
        <button
          type="button"
          onClick={() => setHelpOpen((o) => !o)}
          aria-label="Workspace help and shortcuts"
          className="w-11 h-11 md:w-9 md:h-9 rounded-full atlas-btn-secondary border border-slate-200/90 text-slate-600 hover:text-[#4C4CDE] hover:border-[#5B5BF5]/40 flex items-center justify-center cursor-pointer"
        >
          <HelpCircle className="w-4 h-4" />
        </button>
      </div>

      {/* Real CloudConvert Document Viewer + Auto-Summary Drawer when clicking Summarize */}
      {summarizeModalDoc && (
        <Suspense fallback={null}>
          <RealDocViewer
            document={summarizeModalDoc}
            previewMode={previewMode && !sessionActive}
            initialChatOpen
            autoSummarize
            onRequireSignIn={handleOpenPersonaLogin}
            onClose={() => setSummarizeModalDoc(null)}
            onDownload={() => handleDownloadDocument(summarizeModalDoc)}
          />
        </Suspense>
      )}

      {/* First-Login Welcome Modal (shown once for newly activated/approved users) */}
      {sessionActive &&
        hubUser &&
        String(hubUser.status || '').toLowerCase() === 'active' &&
        !isPendingRole(hubUser.role) &&
        !hubUser.onboardingCompletedAt && (
          <FirstLoginWelcomeModal
            user={hubUser}
            inviteActivated={inviteActivatedBanner}
            onComplete={handleCompleteOnboarding}
          />
        )}

      {/* Persona Switcher / Re-Auth Modal */}
      {personaModalOpen && (
        <PersonaLoginView
          variant="modal"
          activeUserEmail={hubUser?.email ?? null}
          sessionExpiredNotice={sessionExpiredNotice}
          onSuccess={handlePersonaAuthenticated}
          onCloseModal={() => {
            setSessionExpiredNotice(null);
            setPersonaModalOpen(false);
          }}
        />
      )}
      {/* Global Command Palette (⌘K / Ctrl+K) */}
      <CommandPalette
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        user={hubUser}
        documents={documents}
        collections={collections}
        orgDirectory={orgDirectory}
        pendingApprovalsCount={pendingApprovalsCount}
        onNavigate={(target, mode) =>
          handleNavigate(target, mode as 'chat' | 'prompts' | 'apps' | 'app-studio' | undefined)
        }
        onOpenDocument={(docId, mode) => handleOpenDocument(docId, mode, 'content')}
        onOpenSearchQuery={(q) => {
          setGlobalQuery(q);
          setSearchSeedQuery(q);
          setSearchSeedSource('all');
          handleNavigate('search');
        }}
        onOpenPersonaModal={() => handleOpenPersonaLogin()}
        onOpenSummarize={(doc) => setSummarizeModalDoc(doc)}
      />
    </div>
  );
};
