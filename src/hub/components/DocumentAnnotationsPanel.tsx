import React, { useEffect, useMemo, useState } from 'react';
import {
  AtSign,
  CheckCircle2,
  Loader2,
  Lock,
  MessageSquarePlus,
  Quote,
  RotateCcw,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { hubApi } from '../api';
import type { HubDocument, HubDocumentComment } from '../types';
import { formatDateTime } from '../sourceMeta';

interface MentionCandidate {
  uid: string;
  fullName: string;
  email: string;
  department: string;
}

interface DocumentAnnotationsPanelProps {
  document: HubDocument;
  fileFormat: 'pdf' | 'ppt' | 'word' | 'excel' | 'image' | 'text';
  currentPage: number;
  totalPages: number;
  previewMode: boolean;
  currentUserUid?: string;
  currentUserRole?: string;
  onJumpToPage?: (pageNumber: number) => void;
  onRequireSignIn: () => void;
  onClose: () => void;
}

type FilterMode = 'open' | 'current' | 'resolved' | 'all';

export const DocumentAnnotationsPanel: React.FC<DocumentAnnotationsPanelProps> = ({
  document: doc,
  fileFormat,
  currentPage,
  totalPages,
  previewMode,
  currentUserUid,
  currentUserRole,
  onJumpToPage,
  onRequireSignIn,
  onClose,
}) => {
  const [comments, setComments] = useState<HubDocumentComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mentionPool, setMentionPool] = useState<MentionCandidate[]>([]);
  const [filterMode, setFilterMode] = useState<FilterMode>('open');

  // Composer state
  const [draftText, setDraftText] = useState('');
  const [anchorToPage, setAnchorToPage] = useState(true);
  const [quoteText, setQuoteText] = useState('');
  const [showQuoteInput, setShowQuoteInput] = useState(false);
  const [posting, setPosting] = useState(false);
  const [selectedMentionUids, setSelectedMentionUids] = useState<Set<string>>(() => new Set());

  // Reply state
  const [replyingToId, setReplyingToId] = useState<number | null>(null);
  const [replyText, setReplyText] = useState('');
  const [replyMentionUids, setReplyMentionUids] = useState<Set<string>>(() => new Set());

  // @mention dropdown state
  const [mentionTarget, setMentionTarget] = useState<'root' | 'reply' | null>(null);
  const [mentionQuery, setMentionQuery] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);

  const pageUnit = fileFormat === 'ppt' ? 'Slide' : fileFormat === 'excel' ? 'Sheet' : 'Page';
  const currentPageLabel = totalPages > 0 ? `${pageUnit} ${currentPage}` : null;

  useEffect(() => {
    if (previewMode) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);

    Promise.all([
      hubApi.getDocumentComments(doc.id),
      hubApi.getOrgDirectory().catch(() => ({ orgDirectory: [] })),
    ])
      .then(([commentsRes, dirRes]) => {
        if (cancelled) return;
        setComments(commentsRes.comments ?? []);
        const seen = new Set<string>();
        const pool: MentionCandidate[] = [];
        for (const p of dirRes.orgDirectory ?? []) {
          if (!p.uid || seen.has(p.uid)) continue;
          seen.add(p.uid);
          pool.push({
            uid: p.uid,
            fullName: p.fullName,
            email: p.email,
            department: p.department || '1CloudHub',
          });
        }
        setMentionPool(pool);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Unable to load annotations.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [doc.id, previewMode]);

  const effectiveUid = currentUserUid ?? '';
  const effectiveRole = currentUserRole ?? '';

  const mentionableUsers = useMemo(() => {
    const q = mentionQuery.trim().toLowerCase();
    const list = q
      ? mentionPool.filter(
          (u) =>
            u.fullName.toLowerCase().includes(q) ||
            u.email.toLowerCase().includes(q) ||
            u.department.toLowerCase().includes(q),
        )
      : mentionPool;
    return list.slice(0, 6);
  }, [mentionPool, mentionQuery]);

  const detectMention = (text: string, target: 'root' | 'reply') => {
    const match = text.match(/(?:^|\s)@([a-zA-Z0-9._\-\s]{0,24})$/);
    if (match) {
      setMentionTarget(target);
      setMentionQuery(match[1] ?? '');
    } else if (mentionTarget === target) {
      setMentionTarget(null);
      setMentionQuery('');
    }
  };

  const insertMention = (user: MentionCandidate, target: 'root' | 'reply') => {
    const current = target === 'root' ? draftText : replyText;
    const replaced = current.replace(/@([a-zA-Z0-9._\-\s]{0,24})$/, `@${user.fullName} `);
    if (target === 'root') {
      setDraftText(replaced);
      setSelectedMentionUids((prev) => new Set(prev).add(user.uid));
    } else {
      setReplyText(replaced);
      setReplyMentionUids((prev) => new Set(prev).add(user.uid));
    }
    setMentionTarget(null);
    setMentionQuery('');
  };

  const threads = useMemo(() => {
    const roots = comments.filter((c) => !c.parentCommentId);
    const repliesMap = new Map<number, HubDocumentComment[]>();
    for (const c of comments) {
      if (!c.parentCommentId) continue;
      const list = repliesMap.get(c.parentCommentId) ?? [];
      list.push(c);
      repliesMap.set(c.parentCommentId, list);
    }
    return roots.map((root) => ({
      root,
      replies: repliesMap.get(root.id) ?? [],
    }));
  }, [comments]);

  const filteredThreads = useMemo(() => {
    return threads.filter(({ root }) => {
      if (filterMode === 'open') return !root.resolved;
      if (filterMode === 'resolved') return Boolean(root.resolved);
      if (filterMode === 'current') return root.pageNumber === currentPage;
      return true;
    });
  }, [threads, filterMode, currentPage]);

  const openCount = threads.filter((t) => !t.root.resolved).length;
  const resolvedCount = threads.filter((t) => Boolean(t.root.resolved)).length;
  const currentPageCount = threads.filter((t) => t.root.pageNumber === currentPage).length;

  const renderCommentText = (comment: HubDocumentComment) => {
    const names = (comment.mentions ?? []).map((m) => m.fullName).filter(Boolean);
    if (names.length === 0) {
      return <span className="whitespace-pre-wrap break-words">{comment.content}</span>;
    }
    const escaped = names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const regex = new RegExp(`(@(?:${escaped.join('|')}))`, 'gi');
    const parts = comment.content.split(regex);
    return (
      <span className="whitespace-pre-wrap break-words">
        {parts.map((part, idx) =>
          names.some((n) => `@${n}`.toLowerCase() === part.toLowerCase()) ? (
            <span
              key={idx}
              className="px-1 py-0.5 rounded bg-[#EEF0FF] text-[#4C4CDE] font-medium"
            >
              {part}
            </span>
          ) : (
            <React.Fragment key={idx}>{part}</React.Fragment>
          ),
        )}
      </span>
    );
  };

  const handlePost = async (parentCommentId: number | null) => {
    const text = (parentCommentId ? replyText : draftText).trim();
    if (!text) return;
    setPosting(true);
    setError(null);
    try {
      const res = await hubApi.createDocumentComment(doc.id, {
        content: text,
        parentCommentId,
        mentionedUids: Array.from(parentCommentId ? replyMentionUids : selectedMentionUids),
        pageNumber: !parentCommentId && anchorToPage && totalPages > 0 ? currentPage : null,
        pageLabel: !parentCommentId && anchorToPage ? currentPageLabel : null,
        quoteText: !parentCommentId && quoteText.trim() ? quoteText.trim() : null,
      });
      setComments(res.comments);
      if (parentCommentId) {
        setReplyText('');
        setReplyMentionUids(new Set());
        setReplyingToId(null);
      } else {
        setDraftText('');
        setQuoteText('');
        setShowQuoteInput(false);
        setSelectedMentionUids(new Set());
      }
      setMentionTarget(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to post annotation.');
    } finally {
      setPosting(false);
    }
  };

  const handleToggleResolve = async (comment: HubDocumentComment) => {
    setBusyId(comment.id);
    setError(null);
    try {
      const res = await hubApi.updateDocumentComment(doc.id, comment.id, {
        resolved: !comment.resolved,
      });
      setComments(res.comments);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update annotation status.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (commentId: number) => {
    setBusyId(commentId);
    setError(null);
    try {
      await hubApi.deleteDocumentComment(doc.id, commentId);
      setComments((prev) =>
        prev.filter((c) => c.id !== commentId && c.parentCommentId !== commentId),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete annotation.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      className="h-full flex flex-col bg-white border-l border-slate-200 min-h-0"
      data-testid="viewer-annotations-panel"
    >
      {/* Header */}
      <div className="shrink-0 px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2 bg-white">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-[#EEF0FF] text-[#4C4CDE] flex items-center justify-center shrink-0">
            <MessageSquarePlus className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-xs font-semibold text-slate-900 truncate">
              Annotations &amp; @Mentions
            </h2>
            <p className="text-[11px] text-slate-500 tabular-nums">
              {openCount} open · {resolvedCount} resolved
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close annotations panel"
          className="min-w-[34px] min-h-[34px] rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {previewMode ? (
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-3">
          <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center">
            <Lock className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-semibold text-slate-900">Sign in to annotate</p>
            <p className="text-xs text-slate-500 leading-relaxed max-w-[240px]">
              Pin notes to specific slides or pages, @mention teammates, and resolve review threads directly inside the viewer.
            </p>
          </div>
          <button
            type="button"
            onClick={onRequireSignIn}
            className="px-4 py-2 rounded-lg bg-[#4C4CDE] hover:bg-[#3E3EC8] text-white text-xs font-semibold cursor-pointer"
          >
            Sign In
          </button>
        </div>
      ) : (
        <>
          {/* Filter Tabs */}
          <div className="shrink-0 px-3 py-2 border-b border-slate-100 bg-slate-50/70 flex items-center gap-1 overflow-x-auto">
            {(
              [
                { id: 'open', label: `Open (${openCount})` },
                { id: 'current', label: `${pageUnit} ${currentPage} (${currentPageCount})` },
                { id: 'resolved', label: `Resolved (${resolvedCount})` },
                { id: 'all', label: `All (${threads.length})` },
              ] as Array<{ id: FilterMode; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterMode(tab.id)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                  filterMode === tab.id
                    ? 'bg-white text-[#4C4CDE] shadow-xs border border-slate-200/80'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Composer */}
          <div className="shrink-0 p-3 border-b border-slate-200 bg-[#FAFBFD] space-y-2 relative">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <label className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={anchorToPage}
                  onChange={(e) => setAnchorToPage(e.target.checked)}
                  className="accent-[#4C4CDE]"
                />
                <span>
                  Pin to <span className="font-semibold text-slate-900">{currentPageLabel || 'document'}</span>
                </span>
              </label>
              <button
                type="button"
                onClick={() => setShowQuoteInput((s) => !s)}
                className="inline-flex items-center gap-1 text-[#4C4CDE] hover:underline font-medium cursor-pointer"
              >
                <Quote className="w-3 h-3" />
                <span>{showQuoteInput ? 'Hide quote' : 'Add quote'}</span>
              </button>
            </div>

            {showQuoteInput && (
              <input
                type="text"
                value={quoteText}
                onChange={(e) => setQuoteText(e.target.value)}
                placeholder={`Paste excerpt from ${currentPageLabel || 'this page'}...`}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-[11px] text-slate-700 placeholder:text-slate-400 focus:outline-none focus:border-[#4C4CDE]"
              />
            )}

            <div className="relative">
              <textarea
                rows={2}
                value={draftText}
                onChange={(e) => {
                  setDraftText(e.target.value);
                  detectMention(e.target.value, 'root');
                }}
                placeholder="Add an annotation... Type @ to mention a teammate."
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#4C4CDE] resize-none"
              />
              {mentionTarget === 'root' && mentionableUsers.length > 0 && (
                <div className="absolute left-0 right-0 top-full mt-1 rounded-xl border border-slate-200 bg-white shadow-xl z-40 overflow-hidden">
                  <div className="px-2.5 py-1 bg-slate-50 border-b border-slate-100 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    Notify teammate
                  </div>
                  <div className="max-h-40 overflow-y-auto divide-y divide-slate-100">
                    {mentionableUsers.map((u) => (
                      <button
                        key={u.uid}
                        type="button"
                        onClick={() => insertMention(u, 'root')}
                        className="w-full px-2.5 py-2 text-left hover:bg-[#EEF0FF]/70 flex items-center justify-between gap-2 text-xs cursor-pointer"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-slate-900 truncate">{u.fullName}</p>
                          <p className="text-[10px] text-slate-500 truncate">{u.department}</p>
                        </div>
                        <span className="text-[10px] text-[#4C4CDE] font-medium shrink-0">@</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  const next = draftText.endsWith('@')
                    ? draftText
                    : `${draftText}${draftText && !draftText.endsWith(' ') ? ' ' : ''}@`;
                  setDraftText(next);
                  setMentionTarget('root');
                  setMentionQuery('');
                }}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-medium text-slate-700 cursor-pointer"
              >
                <AtSign className="w-3 h-3 text-[#4C4CDE]" />
                <span>Mention</span>
              </button>
              <button
                type="button"
                disabled={posting || !draftText.trim()}
                onClick={() => void handlePost(null)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#4C4CDE] hover:bg-[#3E3EC8] disabled:opacity-45 text-white text-[11px] font-semibold cursor-pointer"
              >
                {posting ? <Loader2 className="w-3 h-3 animate-spin" /> : <Send className="w-3 h-3" />}
                <span>Pin Note</span>
              </button>
            </div>

            {error && <p className="text-[11px] text-red-600">{error}</p>}
          </div>

          {/* Threads List */}
          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {loading ? (
              <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-500">
                <Loader2 className="w-4 h-4 animate-spin text-[#4C4CDE]" />
                <span>Loading annotations...</span>
              </div>
            ) : filteredThreads.length === 0 ? (
              <div className="py-10 px-4 text-center space-y-1">
                <p className="text-xs font-semibold text-slate-700">
                  {filterMode === 'current'
                    ? `No annotations on ${currentPageLabel || 'this page'} yet.`
                    : filterMode === 'resolved'
                    ? 'No resolved threads yet.'
                    : 'No open annotations yet.'}
                </p>
                <p className="text-[11px] text-slate-500">
                  Pin feedback to a slide or page above and @mention an owner to trigger an instant notification.
                </p>
              </div>
            ) : (
              filteredThreads.map(({ root, replies }) => {
                const canDelete =
                  (effectiveUid && root.authorUid === effectiveUid) || effectiveRole === 'admin';
                const isReplying = replyingToId === root.id;
                return (
                  <div
                    key={root.id}
                    className={`p-3.5 space-y-2.5 ${root.resolved ? 'bg-slate-50/60 opacity-85' : 'bg-white'}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <span className="text-xs font-semibold text-slate-900 truncate">
                          {root.authorName}
                        </span>
                        {root.pageNumber && (
                          <button
                            type="button"
                            onClick={() => onJumpToPage?.(root.pageNumber!)}
                            className="px-1.5 py-0.5 rounded bg-[#EEF0FF] hover:bg-[#E1E5FF] text-[#4C4CDE] text-[10px] font-semibold cursor-pointer tabular-nums"
                          >
                            {root.pageLabel || `${pageUnit} ${root.pageNumber}`}
                          </button>
                        )}
                        {root.resolved && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-semibold">
                            Resolved
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={busyId === root.id}
                          onClick={() => void handleToggleResolve(root)}
                          title={root.resolved ? 'Reopen thread' : 'Mark resolved'}
                          className="p-1 rounded hover:bg-slate-100 text-slate-500 hover:text-emerald-700 cursor-pointer disabled:opacity-40"
                        >
                          {root.resolved ? (
                            <RotateCcw className="w-3.5 h-3.5" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          )}
                        </button>
                        {canDelete && (
                          <button
                            type="button"
                            disabled={busyId === root.id}
                            onClick={() => void handleDelete(root.id)}
                            title="Delete annotation"
                            className="p-1 rounded hover:bg-red-50 text-slate-400 hover:text-red-600 cursor-pointer disabled:opacity-40"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {root.quoteText && (
                      <blockquote className="border-l-2 border-[#4C4CDE]/45 pl-2.5 py-0.5 text-[11px] italic text-slate-600 bg-slate-50 rounded-r">
                        &ldquo;{root.quoteText}&rdquo;
                      </blockquote>
                    )}

                    <p className="text-xs text-slate-700 leading-relaxed">{renderCommentText(root)}</p>

                    <div className="flex items-center justify-between gap-2 text-[10px] text-slate-400">
                      <span className="tabular-nums">{formatDateTime(root.createdAt)}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setReplyingToId(isReplying ? null : root.id);
                          setReplyText('');
                          setReplyMentionUids(new Set());
                        }}
                        className="text-[#4C4CDE] hover:underline font-semibold cursor-pointer"
                      >
                        {isReplying ? 'Cancel' : `Reply${replies.length > 0 ? ` (${replies.length})` : ''}`}
                      </button>
                    </div>

                    {/* Replies */}
                    {replies.length > 0 && (
                      <div className="pl-3 border-l-2 border-slate-100 space-y-2 pt-1">
                        {replies.map((reply) => (
                          <div key={reply.id} className="space-y-0.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-semibold text-slate-800">
                                {reply.authorName}
                              </span>
                              <span className="text-[10px] text-slate-400 tabular-nums">
                                {formatDateTime(reply.createdAt)}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-700 leading-relaxed">
                              {renderCommentText(reply)}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Reply Composer */}
                    {isReplying && (
                      <div className="pl-3 border-l-2 border-[#4C4CDE]/30 space-y-1.5 relative pt-1">
                        <textarea
                          rows={2}
                          value={replyText}
                          onChange={(e) => {
                            setReplyText(e.target.value);
                            detectMention(e.target.value, 'reply');
                          }}
                          placeholder={`Reply to ${root.authorName}...`}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs focus:outline-none focus:border-[#4C4CDE] resize-none"
                        />
                        {mentionTarget === 'reply' && mentionableUsers.length > 0 && (
                          <div className="absolute left-3 right-0 top-full mt-1 rounded-lg border border-slate-200 bg-white shadow-xl z-40 divide-y divide-slate-100 max-h-36 overflow-y-auto">
                            {mentionableUsers.map((u) => (
                              <button
                                key={u.uid}
                                type="button"
                                onClick={() => insertMention(u, 'reply')}
                                className="w-full px-2.5 py-1.5 text-left hover:bg-[#EEF0FF]/70 text-xs flex items-center justify-between cursor-pointer"
                              >
                                <span className="font-medium text-slate-900 truncate">{u.fullName}</span>
                                <span className="text-[10px] text-[#4C4CDE]">@</span>
                              </button>
                            ))}
                          </div>
                        )}
                        <div className="flex justify-end">
                          <button
                            type="button"
                            disabled={posting || !replyText.trim()}
                            onClick={() => void handlePost(root.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#4C4CDE] hover:bg-[#3E3EC8] disabled:opacity-45 text-white text-[11px] font-semibold cursor-pointer"
                          >
                            <Send className="w-3 h-3" />
                            <span>Send Reply</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </>
      )}
    </div>
  );
};
