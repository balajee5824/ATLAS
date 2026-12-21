import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  ArrowUp,
  AtSign,
  Bot,
  Briefcase,
  Building2,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Code2,
  Copy,
  ExternalLink,
  FileSpreadsheet,
  Globe,
  Heart,
  Layers,
  Loader2,
  MessageSquare,
  MessageSquarePlus,
  Network,
  Paperclip,
  Pencil,
  Play,
  Plus,
  Presentation,
  RotateCcw,
  Search,
  Share2,
  ShieldAlert,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { hubApi } from '../api';
import type {
  HubChatMessage,
  HubChatSession,
  HubChatStep,
  HubCustomApp,
  HubDocument,
  HubPrompt,
  HubUser,
} from '../types';
import { formatDateTime, getSourceMeta, isLiveExternalSourceUrl } from '../sourceMeta';
import { MarkdownRenderer } from '../components/MarkdownRenderer';
import { AssembleDeckModal } from '../components/AssembleDeckModal';
import { isPlatformIdentityQuestion } from '../../utils/platformIntent';
import { canAssembleDeck } from '../../utils/rbac';
import { getSuggestedPromptsForRole, type SuggestedRolePrompt } from '../../utils/rolePrompts';
import type { CitationTargetContext } from '../../utils/citationMatch';

interface AiAssistantProps {
  initialQuestion?: string;
  initialSubView?: 'chat' | 'prompts' | 'apps' | 'app-studio';
  documents: HubDocument[];
  users: HubUser[];
  prompts: HubPrompt[];
  customApps: HubCustomApp[];
  currentUser: HubUser;
  previewMode: boolean;
  onPromptsUpdated: (next: HubPrompt[]) => void;
  onAppsUpdated: (next: HubCustomApp[]) => void;
  onOpenDocument: (
    docId: number,
    mode: 'doc-preview' | 'doc-details',
    subTab?: 'content' | 'versions' | 'activity' | 'comments',
    citationContext?: CitationTargetContext | null,
  ) => void;
  onOpenDeckCompiler?: (initialRequest?: string) => void;
  onRequireSignIn: () => void;
}

const APP_ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  sparkles: Sparkles,
  shield: ShieldAlert,
  briefcase: Briefcase,
  chart: FileSpreadsheet,
  code: Code2,
  bot: Bot,
};

const APP_COLOR_SWATCHES = ['#2F55FA', '#0F766E', '#7C3AED', '#B45309', '#DC2626', '#0F172A'];

const ROTATING_CHAT_TOPICS = [
  'a company process',
  'an industry pitch deck',
  'a policy or NDA',
  'regional deal readiness',
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 0) return '1C';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function renderTemplateWithVarChips(text: string): React.ReactNode {
  const parts = text.split(/(\{\{[a-zA-Z0-9_]+\}\})/g);
  return parts.map((part, idx) =>
    /^\{\{[a-zA-Z0-9_]+\}\}$/.test(part) ? (
      <span
        key={idx}
        className="inline-block px-1.5 py-0.5 mx-0.5 rounded bg-[#EEF2FF] text-[#2F55FA] font-mono text-[11px] font-medium"
      >
        {part}
      </span>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    ),
  );
}

export const AiAssistant: React.FC<AiAssistantProps> = ({
  initialQuestion = '',
  initialSubView = 'chat',
  documents,
  users,
  prompts,
  customApps,
  currentUser,
  previewMode,
  onPromptsUpdated,
  onAppsUpdated,
  onOpenDocument,
  onOpenDeckCompiler,
  onRequireSignIn,
}) => {
  const [subView, setSubView] = useState<'chat' | 'prompts' | 'apps' | 'app-studio'>(initialSubView);
  const [drawerOpen, setDrawerOpen] = useState<boolean>(() =>
    typeof window === 'undefined' ? true : window.innerWidth >= 1024,
  );
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = (e: MediaQueryListEvent) => {
      setDrawerOpen(e.matches);
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  const [topicIndex, setTopicIndex] = useState(0);

  // Chat state
  const [sessions, setSessions] = useState<HubChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<number | null>(null);
  const [messages, setMessages] = useState<HubChatMessage[]>([]);
  const [question, setQuestion] = useState('');
  const [mode, setMode] = useState<'qa' | 'summarize' | 'compare' | 'draft'>('qa');
  const [assembleDeckOpen, setAssembleDeckOpen] = useState(false);
  const showAssembleDeck = canAssembleDeck(currentUser.role);
  const [knowledgeScope, setKnowledgeScope] = useState<'company' | 'world'>('company');
  const [activeApp, setActiveApp] = useState<HubCustomApp | null>(null);
  const [sending, setSending] = useState(false);
  const [sendingElapsedSec, setSendingElapsedSec] = useState(0);
  const [sendingPlatformIntent, setSendingPlatformIntent] = useState(false);
  const [streamStatusText, setStreamStatusText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expandedStepsMsgIds, setExpandedStepsMsgIds] = useState<Record<number, boolean>>({});
  const [copiedMsgId, setCopiedMsgId] = useState<number | null>(null);
  const [feedbackMap, setFeedbackMap] = useState<Record<number, 'up' | 'down'>>({});

  // Composer menus & attachments
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [scopeMenuOpen, setScopeMenuOpen] = useState(false);
  const [mentionOpen, setMentionOpen] = useState(false);
  const [mentionQuery, setMentionQuery] = useState('');
  const [attachedFile, setAttachedFile] = useState<{ name: string; content: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const composerInputRef = useRef<HTMLInputElement>(null);
  const threadEndRef = useRef<HTMLDivElement>(null);

  const roleSuggested = useMemo(
    () => getSuggestedPromptsForRole(currentUser.role),
    [currentUser.role],
  );

  const handleSelectSuggestedPrompt = (prompt: SuggestedRolePrompt) => {
    if (prompt.action === 'assemble-deck') {
      if (onOpenDeckCompiler) {
        onOpenDeckCompiler(prompt.text);
      } else {
        setAssembleDeckOpen(true);
      }
      return;
    }
    setQuestion(prompt.text);
    setSubView('chat');
    window.setTimeout(() => {
      composerInputRef.current?.focus();
      composerInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 30);
  };

  // Chat thread rename / delete state
  const [editingSessionId, setEditingSessionId] = useState<number | null>(null);
  const [editingSessionTitle, setEditingSessionTitle] = useState('');
  const [busySessionId, setBusySessionId] = useState<number | null>(null);

  // Prompt Library & Right Parameter Runner state
  const [promptTab, setPromptTab] = useState<'recommended' | 'shared' | 'favorites' | 'mine'>(
    'recommended',
  );
  const [promptFilter, setPromptFilter] = useState('');
  const [promptDeptFilter, setPromptDeptFilter] = useState('all');
  const [promptTypeFilter, setPromptTypeFilter] = useState<'all' | 'advanced' | 'simple'>('all');
  const [promptSort, setPromptSort] = useState<'popular' | 'alpha'>('popular');
  const [runnerPrompt, setRunnerPrompt] = useState<HubPrompt | null>(null);
  const [runnerValues, setRunnerValues] = useState<Record<string, string>>({});
  const [createPromptOpen, setCreatePromptOpen] = useState(false);
  const [newPromptTitle, setNewPromptTitle] = useState('');
  const [newPromptDesc, setNewPromptDesc] = useState('');
  const [newPromptTemplate, setNewPromptTemplate] = useState('');
  const [newPromptDept, setNewPromptDept] = useState(currentUser.department || 'All Teams');
  const [newPromptShared, setNewPromptShared] = useState(true);
  const [savingPrompt, setSavingPrompt] = useState(false);

  // Custom App Studio state
  const [studioName, setStudioName] = useState('');
  const [studioDesc, setStudioDesc] = useState('');
  const [studioIconKey, setStudioIconKey] = useState('sparkles');
  const [studioColor, setStudioColor] = useState('#2F55FA');
  const [studioUseCompany, setStudioUseCompany] = useState(true);
  const [studioUseWorld, setStudioUseWorld] = useState(false);
  const [studioInstructions, setStudioInstructions] = useState('');
  const [studioStarter, setStudioStarter] = useState('');
  const [studioTestQuery, setStudioTestQuery] = useState('');
  const [studioTestAnswer, setStudioTestAnswer] = useState<string | null>(null);
  const [savingApp, setSavingApp] = useState(false);

  useEffect(() => {
    setSubView(initialSubView);
  }, [initialSubView]);

  useEffect(() => {
    const id = window.setInterval(() => {
      setTopicIndex((i) => (i + 1) % ROTATING_CHAT_TOPICS.length);
    }, 2800);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (previewMode) return;
    hubApi
      .getChatSessions()
      .then((res) => setSessions(res.sessions))
      .catch(() => {});
  }, [previewMode]);

  useEffect(() => {
    if (initialQuestion.trim()) {
      setQuestion(initialQuestion);
      setSubView('chat');
    }
  }, [initialQuestion]);

  useEffect(() => {
    if (!sending) {
      setSendingElapsedSec(0);
      return;
    }
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setSendingElapsedSec(Math.floor((Date.now() - startedAt) / 1000));
    }, 500);
    return () => window.clearInterval(timer);
  }, [sending]);

  useEffect(() => {
    if (subView === 'chat' && messages.length > 0) {
      threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages.length, sending, subView]);

  const loadSession = async (sessionId: number) => {
    setActiveSessionId(sessionId);
    setSubView('chat');
    setActiveApp(null);
    setError(null);
    try {
      const res = await hubApi.getChatMessages(sessionId);
      setMessages(res.messages);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load conversation.');
    }
  };

  const startNewChat = (app: HubCustomApp | null = null) => {
    setActiveSessionId(null);
    setMessages([]);
    setActiveApp(app);
    if (app) {
      setKnowledgeScope(app.useWorldKnowledge ? 'world' : 'company');
    }
    setSubView('chat');
    setError(null);
  };

  const handleFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setAttachedFile({ name: file.name, content: text.slice(0, 60000) });
      setError(null);
    } catch {
      setError('Unable to read selected file.');
    } finally {
      e.target.value = '';
    }
  };

  const handleSend = async (
    customPrompt?: string,
    customMode?: 'qa' | 'summarize' | 'compare' | 'draft',
    promptId?: number,
  ) => {
    const q = (customPrompt ?? question).trim();
    const activeMode = customMode ?? mode;
    if (!q) return;

    if (previewMode) {
      onRequireSignIn();
      return;
    }

    const currentAttachment = attachedFile;
    const isPlatform = !activeApp && !currentAttachment && isPlatformIdentityQuestion(q);
    setSendingPlatformIntent(isPlatform);
    setSubView('chat');
    setSending(true);
    setError(null);
    const optimisticUser: HubChatMessage = {
      id: Date.now(),
      sessionId: activeSessionId ?? 0,
      role: 'user',
      content: currentAttachment ? `[Attached: ${currentAttachment.name}]\n${q}` : q,
      citations: [],
      confidence: 'verified',
      knowledgeScope,
      latencyMs: 0,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticUser]);
    if (!customPrompt) setQuestion('');
    setAttachedFile(null);

    const streamingAssistantId = Date.now() + 1;
    let accumulatedContent = '';
    let currentSteps: HubChatStep[] = [];
    let currentGraphEntities: string[] = [];
    let currentConflictSummary = '';
    let currentSessionId = activeSessionId;

    try {
      setStreamStatusText(
        isPlatform
          ? 'Writing 1CH ATLAS platform overview...'
          : 'Searching enterprise repositories & Knowledge Graph...',
      );
      await hubApi.askAssistantStream(
        {
          question: q,
          sessionId: activeSessionId,
          mode: activeMode,
          knowledgeScope,
          appId: activeApp?.id ?? null,
          promptId: promptId ?? null,
          attachedFileName: currentAttachment?.name,
          attachedFileContent: currentAttachment?.content,
        },
        {
          onStatus: (st) => {
            if (st.label) setStreamStatusText(st.label);
          },
          onMeta: (meta) => {
            if (meta.sessionId) {
              currentSessionId = meta.sessionId;
              setActiveSessionId(meta.sessionId);
            }
            if (meta.steps && meta.steps.length > 0) {
              currentSteps = meta.steps;
            }
            if (meta.graphEntities && meta.graphEntities.length > 0) {
              currentGraphEntities = meta.graphEntities;
            }
            if (meta.conflictSummary) {
              currentConflictSummary = meta.conflictSummary;
            }
          },
          onDelta: (delta) => {
            accumulatedContent += delta;
            setMessages((prev) => {
              const existingIdx = prev.findIndex((m) => m.id === streamingAssistantId);
              if (existingIdx === -1) {
                return [
                  ...prev,
                  {
                    id: streamingAssistantId,
                    sessionId: currentSessionId ?? 0,
                    role: 'assistant',
                    content: accumulatedContent,
                    citations: [],
                    confidence: 'verified',
                    steps: currentSteps,
                    graphEntities: currentGraphEntities.length > 0 ? currentGraphEntities : undefined,
                    conflictSummary: currentConflictSummary || undefined,
                    knowledgeScope,
                    latencyMs: 0,
                    createdAt: new Date().toISOString(),
                  },
                ];
              }
              const clone = [...prev];
              clone[existingIdx] = {
                ...clone[existingIdx],
                content: accumulatedContent,
                steps: currentSteps.length > 0 ? currentSteps : clone[existingIdx].steps,
                graphEntities:
                  currentGraphEntities.length > 0
                    ? currentGraphEntities
                    : clone[existingIdx].graphEntities,
                conflictSummary: currentConflictSummary || clone[existingIdx].conflictSummary,
              };
              return clone;
            });
          },
          onDone: (res) => {
            setActiveSessionId(res.sessionId);
            setMessages((prev) => {
              const existingIdx = prev.findIndex((m) => m.id === streamingAssistantId);
              if (existingIdx === -1) {
                return [...prev, res.message];
              }
              const clone = [...prev];
              clone[existingIdx] = res.message;
              return clone;
            });
            if (res.session) {
              setSessions((prev) => [
                res.session!,
                ...prev.filter((s) => s.id !== res.session!.id),
              ]);
            } else {
              void hubApi
                .getChatSessions()
                .then((refreshed) => setSessions(refreshed.sessions))
                .catch(() => {});
            }
          },
          onError: (err) => {
            setError(err.message || 'AI Assistant failed to respond.');
          },
        },
      );
    } catch (err) {
      setMessages((prev) =>
        prev.filter((m) => m.id !== streamingAssistantId || m.content.trim().length > 0),
      );
      setError(err instanceof Error ? err.message : 'AI Assistant failed to respond.');
    } finally {
      setSending(false);
      setStreamStatusText(null);
    }
  };

  const openPromptRunner = (p: HubPrompt) => {
    setRunnerPrompt(p);
    const init: Record<string, string> = {};
    for (const f of p.inputFields ?? []) init[f.key] = '';
    setRunnerValues(init);
  };

  const runConfiguredPrompt = () => {
    if (!runnerPrompt) return;
    let compiled = runnerPrompt.promptTemplate;
    for (const f of runnerPrompt.inputFields ?? []) {
      const val = (runnerValues[f.key] || f.placeholder || f.label).trim();
      compiled = compiled.replaceAll(`{{${f.key}}}`, val);
    }
    const targetId = runnerPrompt.id;
    setRunnerPrompt(null);
    handleSend(compiled, 'qa', targetId);
  };

  const handleToggleFavorite = async (p: HubPrompt, e: React.MouseEvent) => {
    e.stopPropagation();
    if (previewMode) {
      onRequireSignIn();
      return;
    }
    try {
      const res = await hubApi.updatePrompt(p.id, { isFavorite: !p.isFavorite });
      onPromptsUpdated(prompts.map((item) => (item.id === p.id ? res.prompt : item)));
    } catch {
      // ignore non-fatal
    }
  };

  const handleToggleSharePrompt = async (p: HubPrompt, e: React.MouseEvent) => {
    e.stopPropagation();
    if (previewMode) {
      onRequireSignIn();
      return;
    }
    try {
      const res = await hubApi.updatePrompt(p.id, { isShared: !p.isShared });
      onPromptsUpdated(prompts.map((item) => (item.id === p.id ? res.prompt : item)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update prompt sharing.');
    }
  };

  const handleRenameSession = async (sessionId: number) => {
    const trimmed = editingSessionTitle.trim();
    if (!trimmed) {
      setEditingSessionId(null);
      return;
    }
    if (previewMode) {
      onRequireSignIn();
      return;
    }
    setBusySessionId(sessionId);
    try {
      const res = await hubApi.renameChatSession(sessionId, trimmed);
      setSessions((prev) => prev.map((s) => (s.id === sessionId ? res.session : s)));
      setEditingSessionId(null);
      setEditingSessionTitle('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to rename conversation.');
    } finally {
      setBusySessionId(null);
    }
  };

  const handleDeleteSession = async (sessionId: number, e: React.MouseEvent) => {
    e.stopPropagation();
    if (previewMode) {
      onRequireSignIn();
      return;
    }
    setBusySessionId(sessionId);
    try {
      await hubApi.deleteChatSession(sessionId);
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
      if (activeSessionId === sessionId) {
        setActiveSessionId(null);
        setMessages([]);
      }
      if (editingSessionId === sessionId) {
        setEditingSessionId(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete conversation.');
    } finally {
      setBusySessionId(null);
    }
  };

  const handleCreatePrompt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (previewMode) {
      onRequireSignIn();
      return;
    }
    if (!newPromptTitle.trim() || !newPromptTemplate.trim()) return;
    setSavingPrompt(true);
    try {
      const varMatches = Array.from(newPromptTemplate.matchAll(/\{\{([a-zA-Z0-9_]+)\}\}/g)).map(
        (m) => m[1],
      );
      const uniqueVars = Array.from(new Set(varMatches));
      const res = await hubApi.createPrompt({
        title: newPromptTitle.trim(),
        description: newPromptDesc.trim() || newPromptTitle.trim(),
        promptTemplate: newPromptTemplate.trim(),
        department: newPromptDept,
        isShared: newPromptShared,
        inputFields: uniqueVars.map((k) => ({
          key: k,
          label: k.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
          placeholder: `Enter ${k.replace(/_/g, ' ')}`,
        })),
      });
      onPromptsUpdated([res.prompt, ...prompts]);
      setCreatePromptOpen(false);
      setNewPromptTitle('');
      setNewPromptDesc('');
      setNewPromptTemplate('');
      setNewPromptShared(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save prompt.');
    } finally {
      setSavingPrompt(false);
    }
  };

  const handleSaveApp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (previewMode) {
      onRequireSignIn();
      return;
    }
    if (!studioName.trim() || !studioInstructions.trim()) return;
    setSavingApp(true);
    try {
      const res = await hubApi.createApp({
        name: studioName.trim(),
        description: studioDesc.trim() || studioName.trim(),
        iconKey: studioIconKey,
        iconColor: studioColor,
        instructions: studioInstructions.trim(),
        useCompanyKnowledge: studioUseCompany,
        useWorldKnowledge: studioUseWorld,
        starterPrompts: studioStarter.trim() ? [studioStarter.trim()] : [],
      });
      onAppsUpdated([res.customApp, ...customApps]);
      setStudioName('');
      setStudioDesc('');
      setStudioInstructions('');
      setStudioStarter('');
      startNewChat(res.customApp);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save custom AI app.');
    } finally {
      setSavingApp(false);
    }
  };

  const promptDepartmentCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of prompts) {
      counts.set(p.department, (counts.get(p.department) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [prompts]);

  const filteredPrompts = useMemo(() => {
    const q = promptFilter.trim().toLowerCase();
    const userOwnCount = prompts.filter((p) => p.creatorUid === currentUser.uid).length;
    const list = prompts.filter((p) => {
      if (promptTab === 'shared' && !p.isShared) return false;
      if (promptTab === 'favorites' && !p.isFavorite) return false;
      if (promptTab === 'mine') {
        const isMine =
          p.creatorUid === currentUser.uid ||
          (userOwnCount === 0 && p.creatorUid === 'preview-guest');
        if (!isMine) return false;
      }
      if (promptDeptFilter !== 'all' && p.department !== promptDeptFilter) return false;
      const isAdv = Boolean(p.inputFields && p.inputFields.length > 0);
      if (promptTypeFilter === 'advanced' && !isAdv) return false;
      if (promptTypeFilter === 'simple' && isAdv) return false;
      if (q) {
        return `${p.title} ${p.description} ${p.department} ${p.category}`
          .toLowerCase()
          .includes(q);
      }
      return true;
    });
    return promptSort === 'alpha'
      ? [...list].sort((a, b) => a.title.localeCompare(b.title))
      : [...list].sort((a, b) => b.usageCount - a.usageCount);
  }, [prompts, promptTab, promptFilter, promptDeptFilter, promptTypeFilter, promptSort, currentUser.uid]);

  const mentionCandidates = useMemo(() => {
    const q = mentionQuery.trim().toLowerCase();
    const docMatches = documents
      .filter((d) => !q || d.title.toLowerCase().includes(q))
      .slice(0, 4)
      .map((d) => ({ kind: 'doc' as const, label: d.title, tag: `@${d.title}` }));
    const userMatches = users
      .filter((u) => !q || u.fullName.toLowerCase().includes(q))
      .slice(0, 3)
      .map((u) => ({ kind: 'person' as const, label: u.fullName, tag: `@${u.fullName}` }));
    return [...docMatches, ...userMatches];
  }, [documents, users, mentionQuery]);

  const renderConfidenceBadge = (confidence: string, needsClarification?: boolean) => {
    if (needsClarification) {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] text-[#2F55FA] font-medium">
          <MessageSquare className="w-3.5 h-3.5" />
          <span>Clarifying scope to narrow search</span>
        </span>
      );
    }
    if (confidence === 'verified') {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 font-medium">
          <Check className="w-3.5 h-3.5" />
          <span>Verified against company sources</span>
        </span>
      );
    }
    if (confidence === 'partial') {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] text-amber-700 font-medium">
          <AlertCircle className="w-3.5 h-3.5" />
          <span>Partial coverage</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-[11px] text-amber-800 font-medium">
        <ShieldAlert className="w-3.5 h-3.5 text-amber-600" />
        <span>No matching company source found</span>
      </span>
    );
  };

  return (
    <div className="flex flex-col lg:flex-row min-h-[calc(100vh-3.75rem)] min-h-[calc(100dvh-3.75rem)] bg-white relative">
      {/* Compact Mobile/Tablet (<1024px) Assistant Toolbar */}
      <div className="lg:hidden px-3 py-2 bg-[#FAFAFB] border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          onClick={() => setDrawerOpen((o) => !o)}
          className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-medium cursor-pointer"
        >
          <MessageSquare className="w-3.5 h-3.5 text-[#2F55FA]" />
          <span>{drawerOpen ? 'Close Chats' : 'Chats & Prompts'}</span>
        </button>
        <button
          type="button"
          onClick={() => startNewChat(null)}
          className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg bg-[#2F55FA] text-white text-xs font-medium cursor-pointer"
        >
          <MessageSquarePlus className="w-3.5 h-3.5" />
          <span>New chat</span>
        </button>
      </div>

      {/* Mobile Backdrop when drawer is expanded on <1024px */}
      {drawerOpen && (
        <div
          className="lg:hidden fixed inset-0 z-40 atlas-glass-backdrop"
          onClick={() => setDrawerOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Collapsible Left Chat & Prompts/Apps Sidebar (Slide-over drawer on <1024px, static rail on ≥1024px) */}
      <aside
        className={`${
          drawerOpen
            ? 'fixed inset-y-0 left-0 z-50 w-[min(19rem,88vw)] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] shadow-2xl flex lg:static lg:z-auto lg:w-60 lg:p-0 lg:shadow-none'
            : 'hidden lg:flex lg:w-14'
        } shrink-0 bg-[#FAFAFB] border-r border-slate-200 flex-col transition-all overflow-hidden`}
      >
        <div className="p-3 flex items-center justify-between gap-2">
          {drawerOpen ? (
            <button
              type="button"
              onClick={() => startNewChat(null)}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:border-[#2F55FA]/50 text-slate-800 text-xs font-medium shadow-2xs whitespace-nowrap cursor-pointer"
            >
              <MessageSquarePlus className="w-3.5 h-3.5 text-[#2F55FA]" />
              <span>New chat</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => startNewChat(null)}
              aria-label="New chat"
              className="w-8 h-8 rounded-lg bg-[#2F55FA] text-white flex items-center justify-center mx-auto cursor-pointer"
            >
              <Plus className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setDrawerOpen(false)}
            aria-label="Close chat sidebar"
            className="lg:hidden min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200/60 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setDrawerOpen((o) => !o)}
            aria-label={drawerOpen ? 'Collapse chat sidebar' : 'Expand chat sidebar'}
            className="hidden lg:flex p-1.5 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-200/60 cursor-pointer"
          >
            {drawerOpen ? (
              <ChevronLeft className="w-4 h-4" />
            ) : (
              <ChevronRight className="w-4 h-4" />
            )}
          </button>
        </div>

        {drawerOpen && (
          <>
            <div className="px-2 pb-2 space-y-0.5 border-b border-slate-200/80">
              <button
                type="button"
                onClick={() => setSubView('prompts')}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                  subView === 'prompts'
                    ? 'bg-[#EEF2FF] text-[#2F55FA]'
                    : 'text-slate-700 hover:bg-slate-200/50'
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Prompts</span>
                </span>
                <span className="text-[11px] tabular-nums text-slate-400">{prompts.length}</span>
              </button>

              <button
                type="button"
                onClick={() => setSubView('apps')}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                  subView === 'apps' || subView === 'app-studio'
                    ? 'bg-[#EEF2FF] text-[#2F55FA]'
                    : 'text-slate-700 hover:bg-slate-200/50'
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <Layers className="w-3.5 h-3.5" />
                  <span>Apps</span>
                </span>
                <span className="text-[11px] tabular-nums text-slate-400">{customApps.length}</span>
              </button>

              {showAssembleDeck && (
                <button
                  type="button"
                  data-testid="assistant-assemble-deck-nav"
                  onClick={() => {
                    if (onOpenDeckCompiler) onOpenDeckCompiler(question);
                    else setAssembleDeckOpen(true);
                  }}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium text-[#2F55FA] bg-[#EEF2FF]/70 hover:bg-[#EEF2FF] cursor-pointer transition-colors"
                >
                  <span className="inline-flex items-center gap-2">
                    <Presentation className="w-3.5 h-3.5" />
                    <span>Assemble Deck</span>
                  </span>
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-[#2F55FA]/80">
                    PPTX
                  </span>
                </button>
              )}
            </div>

            <div className="flex-1 p-3 overflow-y-auto space-y-2">
              <p className="text-[11px] font-medium text-slate-400 px-1">Recent</p>
              {sessions.length > 0 ? (
                <div className="space-y-0.5">
                  {sessions.map((s) => {
                    const isEditing = editingSessionId === s.id;
                    const isActive = activeSessionId === s.id && subView === 'chat';
                    return (
                      <div
                        key={s.id}
                        className={`group rounded-lg transition-colors ${
                          isActive
                            ? 'bg-[#EEF2FF] text-[#2F55FA]'
                            : 'text-slate-700 hover:bg-slate-200/50'
                        }`}
                      >
                        {isEditing ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              void handleRenameSession(s.id);
                            }}
                            className="p-1.5 flex items-center gap-1"
                          >
                            <input
                              type="text"
                              autoFocus
                              maxLength={120}
                              value={editingSessionTitle}
                              onChange={(e) => setEditingSessionTitle(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Escape') setEditingSessionId(null);
                              }}
                              className="flex-1 min-w-0 px-2 py-1 text-xs bg-white border border-slate-300 rounded text-slate-900 focus:outline-none focus:border-[#2F55FA]"
                            />
                            <button
                              type="submit"
                              disabled={busySessionId === s.id}
                              aria-label="Save thread title"
                              className="p-1 rounded bg-[#2F55FA] text-white cursor-pointer disabled:opacity-50"
                            >
                              <Check className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingSessionId(null)}
                              aria-label="Cancel rename"
                              className="p-1 rounded text-slate-500 hover:bg-white cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </form>
                        ) : (
                          <div className="flex items-start justify-between gap-1 px-2.5 py-2">
                            <button
                              type="button"
                              onClick={() => loadSession(s.id)}
                              className="flex-1 min-w-0 text-left text-xs cursor-pointer"
                            >
                              <p className={`line-clamp-1 ${isActive ? 'font-medium' : ''}`}>
                                {s.title}
                              </p>
                              <p className="text-[10px] text-slate-400 tabular-nums mt-0.5">
                                {formatDateTime(s.updatedAt)}
                              </p>
                            </button>
                            {!previewMode && (
                              <div className="flex items-center gap-0.5 opacity-100 md:opacity-0 md:group-hover:opacity-100 focus-within:opacity-100 atlas-touch-reveal transition-opacity shrink-0">
                                <button
                                  type="button"
                                  title="Rename thread"
                                  aria-label={`Rename ${s.title}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setEditingSessionId(s.id);
                                    setEditingSessionTitle(s.title);
                                  }}
                                  className="p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-white/80 cursor-pointer"
                                >
                                  <Pencil className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  title="Delete thread"
                                  aria-label={`Delete ${s.title}`}
                                  disabled={busySessionId === s.id}
                                  onClick={(e) => void handleDeleteSession(s.id, e)}
                                  className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-white/80 cursor-pointer disabled:opacity-40"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-slate-400 px-1">
                  {previewMode
                    ? 'Sign in with a persona to save chat history.'
                    : 'Your grounded conversations appear here.'}
                </p>
              )}
            </div>
          </>
        )}
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 bg-white flex flex-col relative">
        {/* Clean Top Context Header */}
        <div className="px-6 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 bg-white">
          <div className="flex items-center gap-2.5 min-w-0">
            {activeApp && subView === 'chat' ? (
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className="w-7 h-7 rounded-lg text-white flex items-center justify-center shadow-xs shrink-0"
                  style={{ backgroundColor: activeApp.iconColor }}
                >
                  {React.createElement(APP_ICON_MAP[activeApp.iconKey] ?? Sparkles, {
                    className: 'w-3.5 h-3.5',
                  })}
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-900 truncate">{activeApp.name}</p>
                  <p className="text-[11px] text-slate-500">Custom AI App</p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveApp(null)}
                  className="ml-2 text-[11px] text-slate-400 hover:text-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Exit app
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2 min-w-0">
                <h1 className="workspace-heading text-base font-semibold text-slate-900 truncate">
                  {subView === 'prompts'
                    ? 'Prompt Library'
                    : subView === 'apps'
                      ? 'Apps'
                      : subView === 'app-studio'
                        ? 'Create App'
                        : 'Chat'}
                </h1>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {subView === 'chat' && (
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    { id: 'qa', label: 'Ask Q&A' },
                    { id: 'summarize', label: 'Summarize' },
                    { id: 'compare', label: 'Compare Docs' },
                    { id: 'draft', label: 'Draft Memo' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setMode(m.id)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                      mode === m.id
                        ? 'bg-[#EEF2FF] text-[#2F55FA]'
                        : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            )}

            {subView === 'chat' && showAssembleDeck && (
              <button
                type="button"
                data-testid="assistant-assemble-deck-btn"
                onClick={() => {
                  if (onOpenDeckCompiler) onOpenDeckCompiler(question);
                  else setAssembleDeckOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#2F55FA]/35 bg-[#EEF2FF] text-[#2F55FA] text-xs font-medium hover:bg-[#E0E7FF] whitespace-nowrap cursor-pointer transition-colors"
              >
                <Presentation className="w-3.5 h-3.5" />
                <span>Assemble Deck</span>
              </button>
            )}

            {(subView === 'chat' || subView === 'prompts') && (
              <button
                type="button"
                onClick={() => setCreatePromptOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2F55FA] text-white text-xs font-medium hover:bg-[#2344D8] whitespace-nowrap cursor-pointer shadow-2xs"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Create Prompt</span>
              </button>
            )}

            {subView === 'apps' && (
              <button
                type="button"
                onClick={() => {
                  setStudioTestAnswer(null);
                  setSubView('app-studio');
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#2F55FA] text-white text-xs font-medium hover:bg-[#2344D8] whitespace-nowrap cursor-pointer shadow-2xs"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Create App</span>
              </button>
            )}

            {subView === 'app-studio' && (
              <button
                type="button"
                onClick={() => setSubView('apps')}
                className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                ← Back to Apps
              </button>
            )}
          </div>
        </div>

        {/* SUB-VIEW 1: CHAT EMPTY STATE OR CONVERSATION */}
        {subView === 'chat' && (
          <>
            <div className="flex-1 px-5 md:px-10 py-6 overflow-y-auto">
              {messages.length === 0 ? (
                <div className="max-w-3xl mx-auto pt-4 pb-6 space-y-7">
                  {/* Rotating Cobalt Animated Prompt Heading (Matches Video 01:48) */}
                  <div className="text-center space-y-2">
                    <h2 className="workspace-heading text-2xl sm:text-[28px] font-semibold text-slate-900">
                      {activeApp ? (
                        activeApp.name
                      ) : (
                        <>
                          Ask Assistant about{' '}
                          <span
                            key={topicIndex}
                            className="text-[#2F55FA] inline-block transition-all duration-300"
                          >
                            {ROTATING_CHAT_TOPICS[topicIndex]}
                          </span>
                        </>
                      )}
                    </h2>
                    {activeApp && (
                      <p className="text-xs text-slate-500 max-w-lg mx-auto">
                        {activeApp.description}
                      </p>
                    )}
                  </div>

                  {activeApp && activeApp.starterPrompts?.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {activeApp.starterPrompts.map((sp) => (
                        <button
                          key={sp}
                          type="button"
                          onClick={() => handleSend(sp)}
                          className="card-3d-tilt text-left p-4 rounded-xl bg-[#F5F6F8] border border-slate-200 hover:border-[#2F55FA]/50 hover:bg-white text-xs font-medium text-slate-800 cursor-pointer"
                        >
                          {sp}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="space-y-6">
                      {/* Role-Specific Suggested Prompts */}
                      <section
                        data-testid="assistant-suggested-prompts"
                        aria-label={`Suggested prompts for ${roleSuggested.label}`}
                        className="space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                              Suggested prompts
                            </h3>
                            <span
                              data-testid="suggested-prompts-role-badge"
                              className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#EEF2FF] text-[#2F55FA] text-[10px] font-semibold"
                            >
                              {roleSuggested.label}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-400">
                            Click to pre-fill input — edit bracketed placeholders before sending
                          </p>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          {roleSuggested.prompts.map((sp) => {
                            const isDeckRoute = sp.action === 'assemble-deck';
                            return (
                              <button
                                key={sp.id}
                                type="button"
                                data-testid={`suggested-prompt-${sp.id}`}
                                onClick={() => handleSelectSuggestedPrompt(sp)}
                                className={`group text-left p-3.5 rounded-xl border transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                                  isDeckRoute
                                    ? 'bg-[#F5F7FF] border-[#2F55FA]/35 hover:border-[#2F55FA] hover:bg-[#EEF2FF]/70'
                                    : 'bg-white border-slate-200 hover:border-[#2F55FA]/50 hover:bg-[#FAFBFD]'
                                }`}
                              >
                                <p className="text-xs font-medium text-slate-800 leading-relaxed group-hover:text-slate-950">
                                  {sp.text}
                                </p>
                                <div className="flex items-center justify-between gap-2 text-[10px]">
                                  <span
                                    className={`inline-flex items-center gap-1 font-semibold uppercase tracking-wide ${
                                      isDeckRoute ? 'text-[#2F55FA]' : 'text-slate-400'
                                    }`}
                                  >
                                    {isDeckRoute && <Presentation className="w-3 h-3" />}
                                    <span>{isDeckRoute ? 'Opens Assemble Deck' : sp.topic}</span>
                                  </span>
                                  <ArrowRight
                                    className={`w-3 h-3 transition-transform group-hover:translate-x-0.5 ${
                                      isDeckRoute
                                        ? 'text-[#2F55FA]'
                                        : 'text-slate-300 group-hover:text-[#2F55FA]'
                                    }`}
                                  />
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </section>

                      <div className="space-y-4">
                        {/* Clean Underline Tabs (Video 01:48) */}
                        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-slate-200">
                        <div className="flex items-center gap-4 sm:gap-6 text-xs">
                          {(
                            [
                              { id: 'recommended', label: 'Recommended' },
                              { id: 'favorites', label: 'Favorites' },
                              { id: 'mine', label: 'Created by me' },
                            ] as const
                          ).map((t) => (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => setPromptTab(t.id)}
                              className={`pb-2.5 font-medium border-b-2 -mb-px transition-colors whitespace-nowrap cursor-pointer ${
                                promptTab === t.id
                                  ? 'border-[#2F55FA] text-slate-900'
                                  : 'border-transparent text-slate-500 hover:text-slate-900'
                              }`}
                            >
                              {t.label}
                            </button>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={() => setSubView('prompts')}
                          className="pb-2 text-xs font-medium text-[#2F55FA] hover:underline whitespace-nowrap cursor-pointer"
                        >
                          See more
                        </button>
                      </div>

                      {/* 3-Column 3D Prompt Showcase Cards */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                        {filteredPrompts.slice(0, 3).map((p) => {
                          const isAdv = Boolean(p.inputFields && p.inputFields.length > 0);
                          return (
                            <div
                              key={p.id}
                              onClick={() => openPromptRunner(p)}
                              role="button"
                              tabIndex={0}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') openPromptRunner(p);
                              }}
                              className="card-3d-tilt p-4 rounded-xl bg-[#F5F6F8] hover:bg-white border border-slate-200/80 hover:border-[#2F55FA]/50 cursor-pointer flex flex-col justify-between min-h-[144px]"
                            >
                              <div className="space-y-2">
                                <div className="flex items-start justify-between gap-2">
                                  <p className="text-[13px] font-semibold text-slate-900 leading-snug min-w-0 flex-1 break-words">
                                    {p.title}
                                  </p>
                                  <button
                                    type="button"
                                    onClick={(e) => handleToggleFavorite(p, e)}
                                    aria-label="Favorite prompt"
                                    className="text-slate-400 hover:text-rose-500 shrink-0 cursor-pointer"
                                  >
                                    <Heart
                                      className={`w-3.5 h-3.5 ${
                                        p.isFavorite ? 'fill-rose-500 text-rose-500' : ''
                                      }`}
                                    />
                                  </button>
                                </div>
                                {isAdv && (
                                  <span className="inline-block text-[9px] font-bold uppercase tracking-wider text-slate-500 bg-white px-1.5 py-0.5 rounded border border-slate-200">
                                    ADVANCED
                                  </span>
                                )}
                              </div>

                              <div className="pt-3 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                                <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                                  <span className="w-5 h-5 rounded-full bg-[#EEF2FF] text-[#2F55FA] text-[9px] font-semibold flex items-center justify-center shrink-0">
                                    {getInitials(p.creatorName)}
                                  </span>
                                  <span className="truncate">{p.creatorName}</span>
                                </span>
                                <span className="tabular-nums text-slate-400 shrink-0">
                                  ↗ {p.usageCount}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="max-w-3xl mx-auto space-y-6">
                  {/* Running Thread Context Indicator */}
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-[#F5F7FF] border border-[#2F55FA]/15 text-xs">
                    <div className="flex items-center gap-2 text-slate-700">
                      <span className="w-2 h-2 rounded-full bg-[#2F55FA]" />
                      <span className="font-medium">
                        Conversation thread active
                      </span>
                      <span className="text-slate-500">
                        · {messages.filter((m) => m.role === 'user').length}{' '}
                        {messages.filter((m) => m.role === 'user').length === 1 ? 'turn' : 'turns'} — follow-up questions continue this context
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => startNewChat(activeApp)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#2F55FA] hover:underline cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>New thread</span>
                    </button>
                  </div>

                  {messages.map((msg, msgIdx) => {
                    const stepsExpanded = Boolean(expandedStepsMsgIds[msg.id]);
                    const hasSteps = Boolean(msg.steps && msg.steps.length > 0);
                    const isNoAnswer = msg.confidence === 'insufficient';
                    const precedingUserMsg =
                      msgIdx > 0 && messages[msgIdx - 1]?.role === 'user'
                        ? messages[msgIdx - 1].content.replace(/^\[Attached:[^\]]+\]\s*/i, '')
                        : '';

                    if (msg.role === 'user') {
                      // Video-matched large clean display heading for user queries (NOT a chat bubble!)
                      return (
                        <div key={msg.id} className="pt-2">
                          <h2 className="workspace-heading text-lg sm:text-xl font-semibold text-slate-900 whitespace-pre-wrap leading-snug">
                            {msg.content}
                          </h2>
                        </div>
                      );
                    }

                    return (
                      <div key={msg.id} className="space-y-3.5 pb-4 border-b border-slate-100 last:border-0">
                        {/* Collapsible Steps Reasoning Trace (Video 02:06) */}
                        {hasSteps && (
                          <div className="rounded-xl bg-[#F5F6F8] border border-slate-200/80 overflow-hidden">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedStepsMsgIds((prev) => ({
                                  ...prev,
                                  [msg.id]: !prev[msg.id],
                                }))
                              }
                              className="w-full px-3.5 py-2 flex items-center justify-between text-xs font-medium text-slate-700 hover:bg-slate-200/40 cursor-pointer"
                            >
                              <span className="inline-flex items-center gap-1.5">
                                <Sparkles className="w-3.5 h-3.5 text-[#2F55FA]" />
                                <span>
                                  Steps ({msg.steps!.length} ·{' '}
                                  {msg.knowledgeScope === 'world'
                                    ? 'World + Company'
                                    : 'Company Knowledge'}
                                  )
                                </span>
                              </span>
                              <ChevronDown
                                className={`w-3.5 h-3.5 transition-transform ${
                                  stepsExpanded ? 'rotate-180' : ''
                                }`}
                              />
                            </button>
                            {stepsExpanded && (
                              <div className="px-4 py-2.5 bg-white border-t border-slate-200/80 space-y-2 text-xs">
                                {msg.steps!.map((st, idx) => (
                                  <div key={idx} className="flex items-start gap-2.5">
                                    <span className="text-[10px] font-semibold uppercase tracking-wider text-[#2F55FA] min-w-[68px] pt-0.5">
                                      {st.phase}:
                                    </span>
                                    <div>
                                      <span className="text-slate-800 font-medium">{st.label}</span>
                                      {st.detail && (
                                        <p className="text-[11px] text-slate-500">{st.detail}</p>
                                      )}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Assistant Badge + Clean Synthesis */}
                        <div className="space-y-2">
                          <div className="inline-flex items-center gap-2 text-xs font-semibold text-slate-900">
                            <span
                              className={`w-5 h-5 rounded-md flex items-center justify-center ${
                                isNoAnswer
                                  ? 'bg-amber-50 text-amber-600'
                                  : 'bg-[#EEF2FF] text-[#2F55FA]'
                              }`}
                            >
                              {isNoAnswer ? (
                                <ShieldAlert className="w-3.5 h-3.5" />
                              ) : (
                                <Sparkles className="w-3.5 h-3.5" />
                              )}
                            </span>
                            <span>Assistant</span>
                          </div>

                          {isNoAnswer ? (
                            <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 space-y-3">
                              <MarkdownRenderer
                                content={msg.content}
                                onClickSourceId={(docId) => {
                                  const citIdx = msg.citations?.findIndex((c) => c.documentId === docId);
                                  const matchedCit = msg.citations?.find((c) => c.documentId === docId);
                                  onOpenDocument(docId, 'doc-preview', 'content', {
                                    query: precedingUserMsg || undefined,
                                    excerpt: matchedCit?.excerpt || undefined,
                                    citationIndex: citIdx !== undefined && citIdx >= 0 ? citIdx + 1 : undefined,
                                  });
                                }}
                              />
                              {knowledgeScope === 'company' && precedingUserMsg && !sending && (
                                <div className="pt-1 flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setKnowledgeScope('world');
                                      setQuestion(precedingUserMsg);
                                    }}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-amber-300 text-xs font-medium text-amber-900 hover:bg-amber-50 cursor-pointer"
                                  >
                                    <Globe className="w-3.5 h-3.5 text-amber-700" />
                                    <span>Switch to Company + World Knowledge</span>
                                  </button>
                                </div>
                              )}
                            </div>
                          ) : (
                            <MarkdownRenderer
                              content={msg.content}
                              onClickSourceId={(docId) => {
                                const citIdx = msg.citations?.findIndex((c) => c.documentId === docId);
                                const matchedCit = msg.citations?.find((c) => c.documentId === docId);
                                onOpenDocument(docId, 'doc-preview', 'content', {
                                  query: precedingUserMsg || undefined,
                                  excerpt: matchedCit?.excerpt || undefined,
                                  citationIndex: citIdx !== undefined && citIdx >= 0 ? citIdx + 1 : undefined,
                                });
                              }}
                            />
                          )}
                          {msg.conflictSummary && !isNoAnswer && (
                            <div
                              data-testid="assistant-conflict-banner"
                              className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 flex items-start gap-2 text-xs text-amber-900"
                            >
                              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                              <div>
                                <span className="font-semibold">Source & version differences detected: </span>
                                <span className="text-amber-800">{msg.conflictSummary}</span>
                              </div>
                            </div>
                          )}

                          {msg.graphEntities && msg.graphEntities.length > 0 && !isNoAnswer && (
                            <div
                              data-testid="assistant-graph-entities"
                              className="flex items-center gap-1.5 text-[11px] text-slate-500 pt-0.5"
                            >
                              <Network className="w-3.5 h-3.5 text-[#2F55FA] shrink-0" />
                              <span>
                                Knowledge Graph connections explored:{' '}
                                <span className="font-medium text-slate-700">
                                  {msg.graphEntities.join(' · ')}
                                </span>
                              </span>
                            </div>
                          )}
                        </div>

                        {/* Actions & Confidence */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          {renderConfidenceBadge(msg.confidence, msg.needsClarification)}
                          <div className="flex items-center gap-1.5 text-slate-400">
                            {msg.latencyMs > 0 && (
                              <span className="font-mono text-[10px] tabular-nums mr-1">
                                {msg.latencyMs} ms
                              </span>
                            )}
                            <button
                              type="button"
                              aria-label="Helpful answer"
                              onClick={() =>
                                setFeedbackMap((prev) => ({ ...prev, [msg.id]: 'up' }))
                              }
                              className={`p-1 rounded hover:bg-slate-100 cursor-pointer ${
                                feedbackMap[msg.id] === 'up' ? 'text-[#2F55FA]' : ''
                              }`}
                            >
                              <ThumbsUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label="Needs improvement"
                              onClick={() =>
                                setFeedbackMap((prev) => ({ ...prev, [msg.id]: 'down' }))
                              }
                              className={`p-1 rounded hover:bg-slate-100 cursor-pointer ${
                                feedbackMap[msg.id] === 'down' ? 'text-red-500' : ''
                              }`}
                            >
                              <ThumbsDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label="Copy response"
                              onClick={() => {
                                navigator.clipboard?.writeText(msg.content);
                                setCopiedMsgId(msg.id);
                                setTimeout(() => setCopiedMsgId(null), 1500);
                              }}
                              className="p-1 rounded hover:bg-slate-100 cursor-pointer"
                            >
                              {copiedMsgId === msg.id ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        </div>

                        {/* Horizontal Cobalt Follow-up Pills with → (Video 02:11) */}
                        {msg.followUpSuggestions && msg.followUpSuggestions.length > 0 && (
                          <div className="flex flex-wrap gap-2 pt-1">
                            {msg.followUpSuggestions.map((f) => (
                              <button
                                key={f}
                                type="button"
                                onClick={() => handleSend(f)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#2F55FA]/35 bg-white hover:bg-[#EEF2FF]/60 text-xs font-medium text-[#2F55FA] transition-colors cursor-pointer"
                              >
                                <ArrowRight className="w-3 h-3 shrink-0" />
                                <span>{f}</span>
                              </button>
                            ))}
                          </div>
                        )}

                        {/* Numbered Horizontal Citation Source Chips (Video 02:11) */}
                        {msg.citations && msg.citations.length > 0 && (
                          <div className="flex flex-wrap gap-2 pt-1">
                            {msg.citations.map((cit, idx) => {
                              const src = getSourceMeta(cit.sourceApp);
                              const SrcIcon = src.icon;
                              return (
                                <div
                                  key={cit.documentId}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-[#F5F6F8] hover:bg-white text-xs transition-colors"
                                >
                                  <span className="font-mono text-[10px] font-semibold text-slate-500">
                                    {idx + 1}
                                  </span>
                                  <span
                                    className={`w-5 h-5 rounded ${src.badgeBg} flex items-center justify-center shrink-0`}
                                  >
                                    <SrcIcon className="w-3.5 h-3.5" />
                                  </span>
                                  <button
                                    type="button"
                                    title="Jump to cited passage in document"
                                    onClick={() =>
                                      onOpenDocument(cit.documentId, 'doc-preview', 'content', {
                                        query: precedingUserMsg || undefined,
                                        excerpt: cit.excerpt || undefined,
                                        citationIndex: idx + 1,
                                      })
                                    }
                                    className="font-medium text-slate-800 hover:text-[#2F55FA] truncate max-w-[180px] cursor-pointer"
                                  >
                                    {cit.title}
                                  </button>
                                  {isLiveExternalSourceUrl(cit.sourceUrl) && (
                                    <a
                                      href={cit.sourceUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      aria-label={`Open ${cit.title} source`}
                                      className="text-slate-400 hover:text-[#2F55FA]"
                                    >
                                      <ExternalLink className="w-3 h-3" />
                                    </a>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {sending && (
                <div
                  role="status"
                  aria-live="polite"
                  className="max-w-3xl mx-auto rounded-xl border border-slate-200 bg-[#FAFBFD] px-4 py-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-700">
                    <div className="flex items-center gap-2 min-w-0">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2F55FA] shrink-0" />
                      <span className="font-medium truncate">
                        {streamStatusText ||
                          (sendingPlatformIntent
                            ? sendingElapsedSec < 2
                              ? 'Recognizing 1CH ATLAS platform question...'
                              : 'Generating 1CH ATLAS platform overview...'
                            : sendingElapsedSec < 2
                              ? `Searching ${knowledgeScope === 'world' ? 'company & world' : 'company'} knowledge...`
                              : sendingElapsedSec < 4
                                ? 'Reading top matching sources...'
                                : 'Generating grounded answer...')}
                      </span>
                    </div>
                    {sendingElapsedSec >= 2 && (
                      <span className="font-mono text-[11px] text-slate-400 tabular-nums shrink-0">
                        {sendingElapsedSec}s
                      </span>
                    )}
                  </div>
                  {!sendingPlatformIntent && (
                    <div className="flex items-center gap-1.5 text-[11px]">
                      {[
                        { label: 'Searching', active: sendingElapsedSec < 2, done: sendingElapsedSec >= 2 },
                        { label: 'Reading sources', active: sendingElapsedSec >= 2 && sendingElapsedSec < 4, done: sendingElapsedSec >= 4 },
                        { label: 'Generating answer', active: sendingElapsedSec >= 4, done: false },
                      ].map((stage) => (
                        <span
                          key={stage.label}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-medium ${
                            stage.active
                              ? 'bg-[#EEF2FF] text-[#2F55FA]'
                              : stage.done
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-slate-100 text-slate-400'
                          }`}
                        >
                          {stage.done && <Check className="w-2.5 h-2.5" />}
                          <span>{stage.label}</span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div ref={threadEndRef} />
            </div>

            {error && (
              <div className="px-5 md:px-10 mb-2">
                <div className="max-w-3xl w-full mx-auto px-4 py-2.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    <p className="leading-relaxed break-words">{error}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setError(null)}
                    aria-label="Dismiss error"
                    className="p-0.5 rounded hover:bg-red-100/70 shrink-0 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* Video-Matched Composer: "+" Popover, "Company ▾ / World ▾" Descriptive Dropdown, Circular Blue Arrow */}
            <div className="px-5 md:px-10 pb-5 pt-2 bg-white relative">
              <div className="max-w-3xl mx-auto relative">
                {mentionOpen && (
                  <div className="absolute left-0 bottom-24 w-80 max-w-[calc(100vw-2.5rem)] bg-white rounded-xl border border-slate-200 shadow-2xl z-30 overflow-hidden">
                    <div className="px-3 py-2 border-b border-slate-100 flex items-center gap-2">
                      <Search className="w-3.5 h-3.5 text-slate-400" />
                      <input
                        type="text"
                        value={mentionQuery}
                        onChange={(e) => setMentionQuery(e.target.value)}
                        placeholder="Tag documents or teammates..."
                        className="flex-1 text-xs text-slate-800 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setMentionOpen(false)}
                        className="text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="max-h-48 overflow-y-auto divide-y divide-slate-100">
                      {mentionCandidates.map((cand) => (
                        <button
                          key={cand.tag}
                          type="button"
                          onClick={() => {
                            setQuestion((prev) => `${prev ? `${prev} ` : ''}${cand.tag} `);
                            setMentionOpen(false);
                            setMentionQuery('');
                          }}
                          className="w-full text-left px-3 py-2 hover:bg-[#F5F6F8] flex items-center gap-2 text-xs cursor-pointer"
                        >
                          {cand.kind === 'person' ? (
                            <UserCheck className="w-3.5 h-3.5 text-[#2F55FA]" />
                          ) : (
                            <FileSpreadsheet className="w-3.5 h-3.5 text-[#2F55FA]" />
                          )}
                          <span className="truncate text-slate-800">{cand.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.tsv,.txt,.md,.json"
                  onChange={handleFilePicked}
                  className="hidden"
                />

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSend();
                  }}
                  className="rounded-2xl border border-slate-200 bg-white shadow-sm px-4 py-3 space-y-2.5 focus-within:border-[#2F55FA] transition-colors"
                >
                  {attachedFile && (
                    <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[#EEF2FF] text-[#2F55FA] text-xs font-medium">
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      <span className="truncate max-w-[240px]">{attachedFile.name}</span>
                      <button
                        type="button"
                        onClick={() => setAttachedFile(null)}
                        aria-label="Remove attached file"
                        className="hover:text-slate-900 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  )}

                  <input
                    ref={composerInputRef}
                    type="text"
                    value={question}
                    onChange={(e) => {
                      const val = e.target.value;
                      setQuestion(val);
                      if (val.endsWith('@')) setMentionOpen(true);
                    }}
                    placeholder={
                      previewMode
                        ? 'Sign in with a persona to ask the AI Assistant...'
                        : 'Press @ to tag docs, people...'
                    }
                    className="w-full py-0.5 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
                  />

                  <div className="flex items-center justify-between gap-2 relative">
                    <div className="flex items-center gap-1.5">
                      {/* "+" Popover Menu (Video 02:00 / 03:02) */}
                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => {
                            setScopeMenuOpen(false);
                            setPlusMenuOpen((o) => !o);
                          }}
                          aria-label="Add context or file"
                          className="w-7 h-7 rounded-lg border border-slate-200 bg-[#F5F6F8] hover:bg-slate-200/70 text-slate-600 flex items-center justify-center cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>

                        {plusMenuOpen && (
                          <div className="absolute left-0 bottom-9 w-56 bg-white rounded-xl border border-slate-200 shadow-2xl py-1.5 text-xs z-30">
                            <button
                              type="button"
                              onClick={() => {
                                setPlusMenuOpen(false);
                                setMentionOpen(true);
                              }}
                              className="w-full px-3.5 py-2 text-left text-slate-700 hover:bg-[#F5F6F8] flex items-center gap-2.5 cursor-pointer"
                            >
                              <AtSign className="w-3.5 h-3.5 text-[#2F55FA]" />
                              <span>Tag people or docs</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setPlusMenuOpen(false);
                                fileInputRef.current?.click();
                              }}
                              className="w-full px-3.5 py-2 text-left text-slate-700 hover:bg-[#F5F6F8] flex items-center gap-2.5 cursor-pointer"
                            >
                              <Paperclip className="w-3.5 h-3.5 text-[#2F55FA]" />
                              <span>Attach CSV or file</span>
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Descriptive "Company ▾ / World ▾" Knowledge Scope Popover (Video 03:44) */}
                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => {
                            setPlusMenuOpen(false);
                            setScopeMenuOpen((o) => !o);
                          }}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 bg-[#F5F6F8] hover:bg-slate-200/60 text-xs font-medium text-slate-700 cursor-pointer"
                        >
                          {knowledgeScope === 'world' ? (
                            <Globe className="w-3.5 h-3.5 text-[#2F55FA]" />
                          ) : (
                            <Building2 className="w-3.5 h-3.5 text-[#2F55FA]" />
                          )}
                          <span>{knowledgeScope === 'world' ? 'World' : 'Company'}</span>
                          <ChevronDown className="w-3 h-3 text-slate-400" />
                        </button>

                        {scopeMenuOpen && (
                          <div className="absolute left-0 bottom-9 w-72 max-w-[calc(100vw-2.5rem)] bg-white rounded-xl border border-slate-200 shadow-2xl p-1.5 space-y-1 z-30">
                            <button
                              type="button"
                              onClick={() => {
                                setKnowledgeScope('company');
                                setScopeMenuOpen(false);
                              }}
                              className={`w-full text-left p-2.5 rounded-lg flex items-start gap-2.5 cursor-pointer ${
                                knowledgeScope === 'company' ? 'bg-[#EEF2FF]' : 'hover:bg-[#F5F6F8]'
                              }`}
                            >
                              <Building2 className="w-4 h-4 text-[#2F55FA] mt-0.5 shrink-0" />
                              <div>
                                <p className="text-xs font-semibold text-slate-900">
                                  Company Knowledge
                                </p>
                                <p className="text-[11px] text-slate-500 leading-snug">
                                  Only searches internal 1CH Taxonomy &amp; connected apps
                                </p>
                              </div>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setKnowledgeScope('world');
                                setScopeMenuOpen(false);
                              }}
                              className={`w-full text-left p-2.5 rounded-lg flex items-start gap-2.5 cursor-pointer ${
                                knowledgeScope === 'world' ? 'bg-[#EEF2FF]' : 'hover:bg-[#F5F6F8]'
                              }`}
                            >
                              <Globe className="w-4 h-4 text-[#2F55FA] mt-0.5 shrink-0" />
                              <div>
                                <p className="text-xs font-semibold text-slate-900">
                                  World Knowledge
                                </p>
                                <p className="text-[11px] text-slate-500 leading-snug">
                                  Combines broad industry context with company records
                                </p>
                              </div>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={sending}
                      aria-label="Send message"
                      className="w-8 h-8 rounded-full bg-[#2F55FA] text-white hover:bg-[#2344D8] disabled:opacity-50 flex items-center justify-center transition-colors shrink-0 cursor-pointer shadow-xs"
                    >
                      <ArrowUp className="w-4 h-4" />
                    </button>
                  </div>
                </form>
              </div>
            </div>
          </>
        )}

        {/* SUB-VIEW 2: PROMPTS LIBRARY (Matches Video 04:52–05:03) */}
        {subView === 'prompts' && (
          <div className="p-6 space-y-5 overflow-y-auto">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <select
                  value={promptSort}
                  onChange={(e) => setPromptSort(e.target.value as 'popular' | 'alpha')}
                  aria-label="Sort prompts"
                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white font-medium text-slate-700"
                >
                  <option value="popular">Popular</option>
                  <option value="alpha">A–Z</option>
                </select>

                <select
                  value={promptTypeFilter}
                  onChange={(e) =>
                    setPromptTypeFilter(e.target.value as 'all' | 'advanced' | 'simple')
                  }
                  aria-label="Filter prompt type"
                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white font-medium text-slate-700"
                >
                  <option value="all">Type: All</option>
                  <option value="advanced">Type: Advanced</option>
                  <option value="simple">Type: Quick</option>
                </select>

                <select
                  value={promptTab}
                  onChange={(e) =>
                    setPromptTab(
                      e.target.value as 'recommended' | 'shared' | 'favorites' | 'mine',
                    )
                  }
                  aria-label="Filter prompt owner"
                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white font-medium text-slate-700"
                >
                  <option value="recommended">Created by: Everyone</option>
                  <option value="shared">Team Shared</option>
                  <option value="favorites">Favorites Only</option>
                  <option value="mine">Created by me</option>
                </select>

                <select
                  value={promptDeptFilter}
                  onChange={(e) => setPromptDeptFilter(e.target.value)}
                  aria-label="Filter by creator department"
                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white font-medium text-slate-700"
                >
                  <option value="all">Creator department: All</option>
                  {promptDepartmentCounts.map(([dept, count]) => (
                    <option key={dept} value={dept}>
                      {dept} ({count})
                    </option>
                  ))}
                </select>
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={promptFilter}
                  onChange={(e) => setPromptFilter(e.target.value)}
                  placeholder="Search prompts..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#F5F6F8] border border-slate-200 text-xs text-slate-800 focus:outline-none focus:bg-white focus:border-[#2F55FA]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredPrompts.map((p) => {
                const isAdv = Boolean(p.inputFields && p.inputFields.length > 0);
                return (
                  <div
                    key={p.id}
                    onClick={() => openPromptRunner(p)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') openPromptRunner(p);
                    }}
                    className="card-3d-tilt p-5 rounded-xl border border-slate-200 bg-[#F5F6F8]/80 hover:bg-white hover:border-[#2F55FA]/50 cursor-pointer flex flex-col justify-between space-y-3"
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="space-y-1 min-w-0 flex-1">
                          <h3 className="text-sm font-semibold text-slate-900 leading-snug break-words">
                            {p.title}
                          </h3>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {isAdv && (
                              <span className="inline-block text-[9px] font-bold uppercase tracking-wider text-slate-500 bg-white px-1.5 py-0.5 rounded border border-slate-200">
                                ADVANCED
                              </span>
                            )}
                            {p.isShared && (
                              <span className="inline-flex items-center gap-0.5 text-[9px] font-bold uppercase tracking-wider text-[#2F55FA] bg-[#EEF2FF] px-1.5 py-0.5 rounded">
                                <Users className="w-2.5 h-2.5" />
                                TEAM
                              </span>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => handleToggleFavorite(p, e)}
                          aria-label="Toggle favorite"
                          className="text-slate-400 hover:text-rose-500 shrink-0 cursor-pointer"
                        >
                          <Heart
                            className={`w-4 h-4 ${p.isFavorite ? 'fill-rose-500 text-rose-500' : ''}`}
                          />
                        </button>
                      </div>
                      <p className="text-xs text-slate-600 leading-relaxed line-clamp-2">
                        {p.description}
                      </p>
                    </div>

                    <div className="pt-2.5 border-t border-slate-200/70 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                        <span className="w-5 h-5 rounded-full bg-[#EEF2FF] text-[#2F55FA] text-[9px] font-semibold flex items-center justify-center shrink-0">
                          {getInitials(p.creatorName)}
                        </span>
                        <span className="truncate">{p.creatorName}</span>
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        {(p.creatorUid === currentUser.uid || currentUser.role === 'admin') && (
                          <button
                            type="button"
                            onClick={(e) => void handleToggleSharePrompt(p, e)}
                            title={p.isShared ? 'Unshare from team' : 'Share with team'}
                            className={`inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded cursor-pointer transition-colors ${
                              p.isShared
                                ? 'text-[#2F55FA] bg-[#EEF2FF] hover:bg-[#E1E5FF]'
                                : 'text-slate-500 hover:text-[#2F55FA] hover:bg-slate-100'
                            }`}
                          >
                            <Share2 className="w-2.5 h-2.5" />
                            <span>{p.isShared ? 'Shared' : 'Share'}</span>
                          </button>
                        )}
                        <span className="tabular-nums text-slate-400">↗ {p.usageCount}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* SUB-VIEW 3: CUSTOM AI APPS GRID (Matches Video 05:35) */}
        {subView === 'apps' && (
          <div className="p-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 overflow-y-auto">
            {customApps.map((app) => {
              const AppIcon = APP_ICON_MAP[app.iconKey] ?? Sparkles;
              return (
                <button
                  key={app.id}
                  type="button"
                  onClick={() => startNewChat(app)}
                  className="card-3d-tilt text-left p-5 rounded-xl border border-slate-200 bg-white hover:border-[#2F55FA]/50 space-y-3 cursor-pointer flex flex-col justify-between"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div
                          className="w-10 h-10 rounded-xl text-white flex items-center justify-center shrink-0 shadow-xs"
                          style={{ backgroundColor: app.iconColor }}
                        >
                          <AppIcon className="w-5 h-5" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <h3 className="text-sm font-semibold text-slate-900 truncate">
                            {app.name}
                          </h3>
                          <p className="text-[11px] text-slate-500 truncate">
                            {app.useCompanyKnowledge ? 'Company Knowledge' : ''}
                            {app.useCompanyKnowledge && app.useWorldKnowledge ? ' + ' : ''}
                            {app.useWorldKnowledge ? 'World Knowledge' : ''}
                          </p>
                        </div>
                      </div>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed line-clamp-2">
                      {app.description}
                    </p>
                  </div>
                  <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                      <span className="w-5 h-5 rounded-full bg-[#EEF2FF] text-[#2F55FA] text-[9px] font-semibold flex items-center justify-center shrink-0">
                        {getInitials(app.creatorName)}
                      </span>
                      <span className="truncate">{app.creatorName}</span>
                    </span>
                    <span className="font-medium text-[#2F55FA] tabular-nums shrink-0">
                      ↗ {app.usageCount}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* SUB-VIEW 4: SPLIT-SCREEN CREATE APP STUDIO (Matches Video 05:45–06:26) */}
        {subView === 'app-studio' && (
          <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-[560px]">
            {/* Left Configuration Form */}
            <form
              onSubmit={handleSaveApp}
              className="lg:col-span-6 p-6 border-b lg:border-b-0 lg:border-r border-slate-200 space-y-4 overflow-y-auto bg-white"
            >
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700 block">Icon &amp; Accent</label>
                <div className="flex flex-wrap items-center gap-2">
                  {Object.entries(APP_ICON_MAP).map(([key, IconComp]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setStudioIconKey(key)}
                      className={`w-9 h-9 rounded-lg flex items-center justify-center border cursor-pointer ${
                        studioIconKey === key
                          ? 'border-[#2F55FA] bg-[#EEF2FF] text-[#2F55FA]'
                          : 'border-slate-200 text-slate-600'
                      }`}
                    >
                      <IconComp className="w-4 h-4" />
                    </button>
                  ))}
                  <div className="h-5 w-px bg-slate-200 mx-1" />
                  {APP_COLOR_SWATCHES.map((col) => (
                    <button
                      key={col}
                      type="button"
                      onClick={() => setStudioColor(col)}
                      aria-label={`Select color ${col}`}
                      className={`w-6 h-6 rounded-full border-2 cursor-pointer ${
                        studioColor === col ? 'border-slate-900 scale-110' : 'border-transparent'
                      }`}
                      style={{ backgroundColor: col }}
                    />
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-700 block">Name</label>
                <input
                  type="text"
                  required
                  value={studioName}
                  onChange={(e) => setStudioName(e.target.value)}
                  placeholder="e.g., APAC Deal Desk Advisor"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-[#2F55FA]"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-700 block">Description</label>
                <input
                  type="text"
                  value={studioDesc}
                  onChange={(e) => setStudioDesc(e.target.value)}
                  placeholder="Helps regional account teams verify pricing & NDA readiness"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-[#2F55FA]"
                />
              </div>

              {/* Segmented Knowledge Source Selection Cards (Matches Video 06:00) */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700 block">Knowledge</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setStudioUseCompany((v) => !v)}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      studioUseCompany
                        ? 'border-[#2F55FA] bg-[#EEF2FF]/60'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                      <Building2 className="w-3.5 h-3.5 text-[#2F55FA]" />
                      <span>Company knowledge</span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Search 1CH Taxonomy &amp; Connectors
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setStudioUseWorld((v) => !v)}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      studioUseWorld
                        ? 'border-[#2F55FA] bg-[#EEF2FF]/60'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                      <Globe className="w-3.5 h-3.5 text-[#2F55FA]" />
                      <span>Public knowledge</span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Combine broad industry reasoning
                    </p>
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-700 block">Instructions</label>
                <textarea
                  rows={4}
                  required
                  value={studioInstructions}
                  onChange={(e) => setStudioInstructions(e.target.value)}
                  placeholder="Define tone, evaluation rules, and required governance citations..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-[#2F55FA]"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-700 block">Starter prompt</label>
                <input
                  type="text"
                  value={studioStarter}
                  onChange={(e) => setStudioStarter(e.target.value)}
                  placeholder="Review my healthcare deal dossier before Finance sign-off"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-[#2F55FA]"
                />
              </div>

              <button
                type="submit"
                disabled={savingApp}
                className="w-full py-2.5 rounded-xl bg-[#2F55FA] text-white text-xs font-medium hover:bg-[#2344D8] disabled:opacity-50 cursor-pointer shadow-xs"
              >
                {savingApp ? 'Publishing App...' : 'Save'}
              </button>
            </form>

            {/* Right Live Preview: App chat page (Matches Video 05:56) */}
            <div className="lg:col-span-6 p-6 bg-[#F5F6F8] flex flex-col justify-between space-y-4">
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-slate-700">Preview: App chat page</p>
                  <button
                    type="button"
                    onClick={() => {
                      setStudioTestAnswer(null);
                      setStudioTestQuery('');
                    }}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset</span>
                  </button>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 workspace-window-3d p-6 space-y-4">
                  <div className="flex items-center gap-3">
                    <div
                      className="w-11 h-11 rounded-xl text-white flex items-center justify-center shrink-0 shadow-xs"
                      style={{ backgroundColor: studioColor }}
                    >
                      {React.createElement(APP_ICON_MAP[studioIconKey] ?? Sparkles, {
                        className: 'w-5 h-5',
                      })}
                    </div>
                    <div>
                      <h3 className="workspace-heading text-base font-semibold text-slate-900">
                        {studioName || 'Untitled Custom App'}
                      </h3>
                      <p className="text-xs text-slate-500">
                        {studioDesc || 'Your app description appears here'}
                      </p>
                    </div>
                  </div>

                  {studioStarter && (
                    <button
                      type="button"
                      onClick={() => setStudioTestQuery(studioStarter)}
                      className="w-full text-left p-3 rounded-xl bg-[#F5F6F8] border border-slate-200/80 text-xs text-slate-700 hover:border-[#2F55FA]/40 cursor-pointer"
                    >
                      “{studioStarter}”
                    </button>
                  )}

                  <div className="flex flex-wrap gap-3 text-[11px] text-slate-500 pt-2 border-t border-slate-100">
                    {studioUseCompany && (
                      <span className="inline-flex items-center gap-1">
                        <Building2 className="w-3 h-3 text-[#2F55FA]" />
                        <span>Company Knowledge</span>
                      </span>
                    )}
                    {studioUseWorld && (
                      <span className="inline-flex items-center gap-1">
                        <Globe className="w-3 h-3 text-[#2F55FA]" />
                        <span>Public Knowledge</span>
                      </span>
                    )}
                  </div>
                </div>

                {studioTestAnswer && (
                  <div className="bg-white rounded-xl border border-slate-200 p-4 text-xs text-slate-700 shadow-xs">
                    <MarkdownRenderer content={studioTestAnswer} />
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2 bg-white rounded-xl border border-slate-200 px-3 py-2 shadow-xs">
                <input
                  type="text"
                  value={studioTestQuery}
                  onChange={(e) => setStudioTestQuery(e.target.value)}
                  placeholder="Ask your preview app a question..."
                  className="flex-1 text-xs text-slate-800 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    const q = studioTestQuery.trim() || studioStarter.trim();
                    if (!q) return;
                    setStudioTestAnswer(
                      `**Simulated App Preview (${studioName || 'Custom App'})**\n\n- **Instructions applied**: ${studioInstructions || 'Standard 1CH grounded mode'}\n- **Scope**: ${studioUseCompany ? 'Company Knowledge' : ''}${studioUseWorld ? ' + Public World' : ''}\n- **Test query**: "${q}"\n\nSave the app to execute live Gemini synthesis against PostgreSQL records.`,
                    );
                  }}
                  aria-label="Test preview prompt"
                  className="w-7 h-7 rounded-full bg-[#2F55FA] text-white flex items-center justify-center hover:bg-[#2344D8] cursor-pointer"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* RIGHT SLIDE-OVER PARAMETER RUNNER DRAWER (Matches Video 05:04–05:12) */}
        {runnerPrompt && (
          <div className="fixed inset-0 sm:inset-y-0 sm:left-auto sm:right-0 sm:w-full sm:max-w-md pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] atlas-glass-overlay sm:border-l border-white/70 z-50 flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
              <div className="space-y-1.5">
                <h3 className="workspace-heading text-base font-semibold text-slate-900">
                  {runnerPrompt.title}
                </h3>
                <div className="flex items-center gap-3 text-[11px] text-slate-500">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-4 h-4 rounded-full bg-[#EEF2FF] text-[#2F55FA] text-[9px] font-semibold flex items-center justify-center">
                      {getInitials(runnerPrompt.creatorName)}
                    </span>
                    <span>{runnerPrompt.creatorName}</span>
                  </span>
                  <span className="tabular-nums">↗ {runnerPrompt.usageCount}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRunnerPrompt(null)}
                aria-label="Close prompt runner"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              {runnerPrompt.inputFields && runnerPrompt.inputFields.length > 0 && (
                <div className="rounded-xl bg-[#F5F6F8] border border-slate-200/80 p-4 space-y-3">
                  <p className="text-xs font-medium text-slate-800">
                    Enter a value for{' '}
                    <span className="px-1.5 py-0.5 rounded bg-[#EEF2FF] text-[#2F55FA] font-mono text-[11px]">
                      {`{{${runnerPrompt.inputFields[0].key}}}`}
                    </span>{' '}
                    to run Advanced Prompt
                  </p>
                  {runnerPrompt.inputFields.map((field) => (
                    <div key={field.key} className="space-y-1">
                      <label className="text-[11px] font-medium text-slate-600 block">
                        {field.label}
                      </label>
                      <input
                        type="text"
                        value={runnerValues[field.key] ?? ''}
                        onChange={(e) =>
                          setRunnerValues((prev) => ({ ...prev, [field.key]: e.target.value }))
                        }
                        placeholder={field.placeholder}
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-900 focus:outline-none focus:border-[#2F55FA]"
                      />
                    </div>
                  ))}
                  <div className="flex justify-end pt-1">
                    <button
                      type="button"
                      onClick={runConfiguredPrompt}
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#2F55FA] text-white text-xs font-medium hover:bg-[#2344D8] cursor-pointer shadow-xs"
                    >
                      <Play className="w-3 h-3" />
                      <span>Run</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-slate-900">Goal</p>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {runnerPrompt.goal || runnerPrompt.description}
                </p>
              </div>

              {runnerPrompt.steps && runnerPrompt.steps.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-slate-900">Steps</p>
                  <ol className="space-y-2 text-xs text-slate-700 list-decimal pl-4">
                    {runnerPrompt.steps.map((st, idx) => (
                      <li key={idx} className="leading-relaxed">
                        {renderTemplateWithVarChips(st)}
                      </li>
                    ))}
                  </ol>
                </div>
              )}

              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-slate-900">Prompt</p>
                <p className="text-xs text-slate-600 bg-[#F5F6F8] border border-slate-200 rounded-xl p-3.5 leading-relaxed">
                  {renderTemplateWithVarChips(runnerPrompt.promptTemplate)}
                </p>
              </div>
            </div>

            <div className="p-4 border-t border-slate-200 flex items-center justify-end gap-2 bg-white">
              <button
                type="button"
                onClick={() => setRunnerPrompt(null)}
                className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={runConfiguredPrompt}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2F55FA] text-white text-xs font-medium hover:bg-[#2344D8] cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Run in Chat</span>
              </button>
            </div>
          </div>
        )}

        {/* CREATE PROMPT MODAL */}
        {createPromptOpen && (
          <div className="fixed inset-0 z-50 atlas-glass-backdrop flex items-center justify-center p-4 overflow-y-auto">
            <form
              onSubmit={handleCreatePrompt}
              className="atlas-glass-modal rounded-2xl border border-slate-200/80 glean-modal-enter atlas-modal-scroll w-full max-w-lg my-auto p-5 sm:p-6 space-y-4"
            >
              <div className="flex items-center justify-between gap-3">
                <h3 className="workspace-heading text-base font-semibold text-slate-900">
                  Create Prompt
                </h3>
                <button
                  type="button"
                  onClick={() => setCreatePromptOpen(false)}
                  aria-label="Close create prompt dialog"
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100 shrink-0 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700 block">Prompt Title</label>
                <input
                  type="text"
                  required
                  value={newPromptTitle}
                  onChange={(e) => setNewPromptTitle(e.target.value)}
                  placeholder="e.g., Country Deck Gap Check"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs focus:outline-none focus:border-[#2F55FA]"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700 block">Department</label>
                <input
                  type="text"
                  value={newPromptDept}
                  onChange={(e) => setNewPromptDept(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs focus:outline-none focus:border-[#2F55FA]"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700 block">Description</label>
                <input
                  type="text"
                  value={newPromptDesc}
                  onChange={(e) => setNewPromptDesc(e.target.value)}
                  placeholder="Short explanation of what this prompt outputs"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs focus:outline-none focus:border-[#2F55FA]"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700 block">
                  Prompt Template (use {'{{parameter}}'} for dynamic runner fields)
                </label>
                <textarea
                  rows={4}
                  required
                  value={newPromptTemplate}
                  onChange={(e) => setNewPromptTemplate(e.target.value)}
                  placeholder="Compare {{country}} published sales decks against Global Master and flag outdated sections."
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs focus:outline-none focus:border-[#2F55FA]"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newPromptShared}
                  onChange={(e) => setNewPromptShared(e.target.checked)}
                  className="rounded border-slate-300 text-[#2F55FA] focus:ring-[#2F55FA]"
                />
                <span>Share this prompt with the whole team</span>
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreatePromptOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingPrompt}
                  className="px-4 py-2 rounded-lg bg-[#2F55FA] text-white text-xs font-medium hover:bg-[#2344D8] disabled:opacity-50 cursor-pointer"
                >
                  {savingPrompt ? 'Saving...' : 'Save Prompt'}
                </button>
              </div>
            </form>
          </div>
        )}

        {showAssembleDeck && (
          <AssembleDeckModal
            open={assembleDeckOpen}
            initialRequest={question}
            previewMode={previewMode}
            onClose={() => setAssembleDeckOpen(false)}
            onOpenDocument={(docId, docMode) => onOpenDocument(docId, docMode)}
            onDraftGapSeparately={(gapTopic, originalRequest) => {
              setSubView('chat');
              setMode('draft');
              setQuestion(
                `[Separate AI Draft — Not Verbatim Assembled Content] Draft new slide content for "${gapTopic}" to complement the deck request: "${originalRequest}". Clearly mark any assumptions requiring SME verification.`,
              );
            }}
            onRequireSignIn={onRequireSignIn}
          />
        )}
      </div>
    </div>
  );
};
