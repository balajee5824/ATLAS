import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  ArrowUp,
  Check,
  Copy,
  FileText,
  Loader2,
  Lock,
  MessageSquare,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import { hubApi } from '../api';
import type { HubDocument } from '../types';
import { MarkdownRenderer } from './MarkdownRenderer';

export interface DocChatMessage {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  confidence?: string;
  followUpSuggestions?: string[];
  referencedPages?: number[];
}

interface DocumentChatPanelProps {
  document: HubDocument;
  fileFormat: 'pdf' | 'ppt' | 'word' | 'excel';
  totalPages: number;
  extractedContext: string;
  extractingContext: boolean;
  documentReady?: boolean;
  autoSummarize?: boolean;
  previewMode: boolean;
  onRequireSignIn: () => void;
  onJumpToPage?: (pageNumber: number) => void;
  onClose: () => void;
}

function extractCitedPageNumbers(text: string, maxPages: number): number[] {
  const found = new Set<number>();
  const regex = /\b(?:Slide|Page|Sheet)\s*#?(\d+)\b/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const n = Number(match[1]);
    if (Number.isInteger(n) && n >= 1 && (maxPages === 0 || n <= maxPages)) {
      found.add(n);
    }
  }
  return Array.from(found).sort((a, b) => a - b);
}

export const DocumentChatPanel: React.FC<DocumentChatPanelProps> = ({
  document: doc,
  fileFormat,
  totalPages,
  extractedContext,
  extractingContext,
  documentReady = true,
  autoSummarize = false,
  previewMode,
  onRequireSignIn,
  onJumpToPage,
  onClose,
}) => {
  const [messages, setMessages] = useState<DocChatMessage[]>([]);
  const [question, setQuestion] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const autoSummarizedDocRef = useRef<number | null>(null);

  const pageUnit: 'Slide' | 'Page' | 'Sheet' =
    fileFormat === 'ppt' ? 'Slide' : fileFormat === 'excel' ? 'Sheet' : 'Page';

  // Reset conversation when switching documents
  useEffect(() => {
    setMessages([]);
    setQuestion('');
    setError(null);
    autoSummarizedDocRef.current = null;
  }, [doc.id]);

  // Auto-scroll to newest message
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, sending]);

  const starterQuestions = useMemo(() => {
    if (fileFormat === 'ppt') {
      return [
        'Summarize the key takeaways from this deck',
        'What are the key numbers and metrics in this presentation?',
        'What architecture, methodology, or timeline is mentioned here?',
      ];
    }
    if (fileFormat === 'excel') {
      return [
        'Summarize the main numbers and sheets in this workbook',
        'What are the highest-value items or rates listed here?',
        'What approval thresholds or governance rules are specified?',
      ];
    }
    return [
      'Summarize this document',
      'What are the key numbers, dates, or deliverables mentioned?',
      'What key terms, obligations, or next steps should I know?',
    ];
  }, [fileFormat]);

  const handleSend = async (customPrompt?: string) => {
    const q = (customPrompt ?? question).trim();
    if (!q || sending) return;

    if (previewMode) {
      onRequireSignIn();
      return;
    }

    const userMsg: DocChatMessage = {
      id: Date.now(),
      role: 'user',
      content: q,
    };

    const nextHistory = [...messages, userMsg].slice(-6).map((m) => ({
      role: m.role,
      content: m.content,
    }));

    setMessages((prev) => [...prev, userMsg]);
    if (!customPrompt) setQuestion('');
    setSending(true);
    setError(null);

    const streamingAssistantId = Date.now() + 1;
    let accumulated = '';

    try {
      await hubApi.askDocumentStream(
        doc.id,
        {
          question: q,
          history: nextHistory.slice(0, -1),
          documentContext: extractedContext || doc.content,
          documentTitle: doc.title,
          pageUnit,
        },
        {
          onDelta: (delta) => {
            accumulated += delta;
            setMessages((prev) => {
              const existingIdx = prev.findIndex((m) => m.id === streamingAssistantId);
              if (existingIdx === -1) {
                return [
                  ...prev,
                  {
                    id: streamingAssistantId,
                    role: 'assistant',
                    content: accumulated,
                    confidence: 'verified',
                  },
                ];
              }
              const clone = [...prev];
              clone[existingIdx] = { ...clone[existingIdx], content: accumulated };
              return clone;
            });
          },
          onDone: (res) => {
            const citedPages = extractCitedPageNumbers(res.answer || '', totalPages);
            const assistantMsg: DocChatMessage = {
              id: streamingAssistantId,
              role: 'assistant',
              content: res.answer,
              confidence: res.confidence,
              followUpSuggestions: res.followUpSuggestions,
              referencedPages: citedPages,
            };
            setMessages((prev) => {
              const existingIdx = prev.findIndex((m) => m.id === streamingAssistantId);
              if (existingIdx === -1) {
                return [...prev, assistantMsg];
              }
              const clone = [...prev];
              clone[existingIdx] = assistantMsg;
              return clone;
            });
          },
          onError: (err) => {
            setError(err.message || 'Unable to answer question about this document.');
          },
        },
      );
    } catch (err) {
      setMessages((prev) =>
        prev.filter((m) => m.id !== streamingAssistantId || m.content.trim().length > 0),
      );
      setError(err instanceof Error ? err.message : 'Unable to answer question about this document.');
    } finally {
      setSending(false);
    }
  };

  // Automatically run a cohesive whole-document executive summary when opened from a Summarize button
  useEffect(() => {
    if (!autoSummarize || previewMode || !documentReady || extractingContext || sending) return;
    if (messages.length > 0 || autoSummarizedDocRef.current === doc.id) return;
    autoSummarizedDocRef.current = doc.id;

    const runWholeDocSummary = async () => {
      const userMsg: DocChatMessage = {
        id: Date.now(),
        role: 'user',
        content: `Generate an executive summary of this ${fileFormat === 'ppt' ? 'presentation' : 'document'}.`,
      };
      setMessages([userMsg]);
      setSending(true);
      setError(null);
      const streamingAssistantId = Date.now() + 1;
      let accumulated = '';
      try {
        await hubApi.summarizeDocumentStream(
          doc.id,
          {
            documentContext: extractedContext || doc.content,
            documentTitle: doc.title,
            fileName: doc.fileName,
            pageUnit,
          },
          {
            onDelta: (delta) => {
              accumulated += delta;
              setMessages((prev) => {
                const existingIdx = prev.findIndex((m) => m.id === streamingAssistantId);
                if (existingIdx === -1) {
                  return [
                    ...prev,
                    {
                      id: streamingAssistantId,
                      role: 'assistant',
                      content: accumulated,
                      confidence: 'verified',
                    },
                  ];
                }
                const clone = [...prev];
                clone[existingIdx] = { ...clone[existingIdx], content: accumulated };
                return clone;
              });
            },
            onDone: (res) => {
              const citedPages = extractCitedPageNumbers(res.summary || '', totalPages);
              const assistantMsg: DocChatMessage = {
                id: streamingAssistantId,
                role: 'assistant',
                content: res.summary,
                confidence: res.confidence,
                followUpSuggestions: starterQuestions.slice(1),
                referencedPages: citedPages,
              };
              setMessages((prev) => {
                const existingIdx = prev.findIndex((m) => m.id === streamingAssistantId);
                if (existingIdx === -1) {
                  return [...prev, assistantMsg];
                }
                const clone = [...prev];
                clone[existingIdx] = assistantMsg;
                return clone;
              });
            },
            onError: (err) => {
              setError(err.message || 'Unable to summarize this document.');
            },
          },
        );
      } catch (err) {
        setMessages((prev) =>
          prev.filter((m) => m.id !== streamingAssistantId || m.content.trim().length > 0),
        );
        setError(err instanceof Error ? err.message : 'Unable to summarize this document.');
      } finally {
        setSending(false);
      }
    };

    void runWholeDocSummary();
  }, [
    autoSummarize,
    previewMode,
    documentReady,
    extractingContext,
    sending,
    messages.length,
    doc.id,
    doc.content,
    doc.title,
    doc.fileName,
    extractedContext,
    fileFormat,
    pageUnit,
    starterQuestions,
  ]);

  const renderConfidence = (confidence?: string) => {
    if (confidence === 'verified') {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 font-medium">
          <Check className="w-3.5 h-3.5" />
          <span>Grounded in this document</span>
        </span>
      );
    }
    if (confidence === 'partial') {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] text-amber-700 font-medium">
          <AlertCircle className="w-3.5 h-3.5" />
          <span>Partial match in document</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 font-medium">
        <ShieldAlert className="w-3.5 h-3.5" />
        <span>Not found in this document</span>
      </span>
    );
  };

  return (
    <aside
      aria-label="Chat with this document"
      className="w-full sm:w-[390px] xl:w-[420px] shrink-0 bg-white border-l border-slate-200 flex flex-col h-full text-slate-900 shadow-2xl"
    >
      {/* Header matching AI Assistant aesthetic */}
      <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0 bg-white">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-7 h-7 rounded-lg bg-[#EEF2FF] text-[#2F55FA] flex items-center justify-center shrink-0">
            <MessageSquare className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <h2 className="text-xs font-semibold text-slate-900 truncate">
              Chat with this document
            </h2>
            <p className="text-[11px] text-slate-500 truncate">
              Scoped to this file
              {totalPages > 0 ? ` · ${totalPages} ${pageUnit.toLowerCase()}${totalPages === 1 ? '' : 's'}` : ''}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {messages.length > 0 && !previewMode && (
            <button
              type="button"
              onClick={() => {
                setMessages([]);
                setError(null);
              }}
              title="Reset conversation"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close document chat"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Scoped Document Strip */}
      <div className="px-4 py-2 bg-[#F8F9FB] border-b border-slate-200/80 flex items-center gap-2 text-[11px] text-slate-600 shrink-0">
        <FileText className="w-3.5 h-3.5 text-[#2F55FA] shrink-0" />
        <span className="truncate font-medium text-slate-700">{doc.fileName || doc.title}</span>
        {extractingContext && (
          <span className="ml-auto inline-flex items-center gap-1 text-[10px] text-slate-400 shrink-0">
            <Loader2 className="w-3 h-3 animate-spin" />
            Indexing text
          </span>
        )}
      </div>

      {/* Main Chat Content or Sign-in Gate */}
      {previewMode ? (
        <div className="flex-1 overflow-y-auto p-5 flex flex-col justify-between gap-6">
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-[#F8F9FB] p-4 space-y-3">
              <div className="w-9 h-9 rounded-lg bg-[#EEF2FF] text-[#2F55FA] flex items-center justify-center">
                <Lock className="w-4 h-4" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-slate-900">
                  Sign in to chat with this document
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Ask questions grounded strictly in this document&apos;s content with exact{' '}
                  {pageUnit.toLowerCase()} citations. Document AI chat is available for signed-in workspace members.
                </p>
              </div>
              <button
                type="button"
                onClick={onRequireSignIn}
                className="w-full px-4 py-2 rounded-lg bg-[#2F55FA] hover:bg-[#2344D8] text-white text-xs font-medium transition-colors cursor-pointer shadow-2xs"
              >
                Sign in to unlock Document Chat
              </button>
            </div>

            <div className="space-y-2">
              <p className="text-[11px] font-medium text-slate-500">
                Example questions once signed in
              </p>
              <div className="space-y-1.5">
                {starterQuestions.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={onRequireSignIn}
                    className="w-full text-left px-3 py-2.5 rounded-lg border border-slate-200 bg-white hover:border-[#2F55FA]/40 text-xs text-slate-700 flex items-center justify-between gap-2 transition-colors cursor-pointer"
                  >
                    <span>{q}</span>
                    <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          </div>

          <p className="text-[11px] text-slate-400 leading-relaxed">
            You&apos;re currently viewing in read-only demo / guest mode. Sign in with your workspace account to ask AI questions.
          </p>
        </div>
      ) : (
        <>
          {/* Conversation Scroll Area */}
          <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-4 space-y-5">
            {messages.length === 0 ? (
              <div className="space-y-5 pt-2">
                <div className="space-y-1.5">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Ask anything about this {fileFormat === 'ppt' ? 'presentation' : 'document'}
                  </h3>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    Answers are grounded strictly in this file and cite the exact{' '}
                    {pageUnit.toLowerCase()} number where details appear.
                  </p>
                </div>

                <div className="space-y-2">
                  <p className="text-[11px] font-medium text-slate-500">Suggested questions</p>
                  <div className="space-y-2">
                    {starterQuestions.map((q) => (
                      <button
                        key={q}
                        type="button"
                        disabled={sending}
                        onClick={() => handleSend(q)}
                        className="w-full text-left p-3 rounded-xl bg-[#F5F6F8] hover:bg-white border border-slate-200/90 hover:border-[#2F55FA]/50 text-xs font-medium text-slate-800 transition-colors cursor-pointer flex items-center justify-between gap-2"
                      >
                        <span>{q}</span>
                        <ArrowRight className="w-3.5 h-3.5 text-[#2F55FA] shrink-0" />
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              messages.map((msg) => {
                if (msg.role === 'user') {
                  return (
                    <div key={msg.id} className="pt-1">
                      <p className="text-sm font-semibold text-slate-900 leading-snug">
                        {msg.content}
                      </p>
                    </div>
                  );
                }

                return (
                  <div
                    key={msg.id}
                    className="space-y-3 pb-4 border-b border-slate-100 last:border-0"
                  >
                    <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                      <span className="w-5 h-5 rounded-md bg-[#EEF2FF] text-[#2F55FA] flex items-center justify-center">
                        <Sparkles className="w-3 h-3" />
                      </span>
                      <span>Assistant</span>
                    </div>

                    <div className="text-xs leading-relaxed">
                      <MarkdownRenderer content={msg.content} />
                    </div>

                    {/* Direct jump buttons to cited slides/pages */}
                    {msg.referencedPages && msg.referencedPages.length > 0 && onJumpToPage && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <span className="text-[11px] text-slate-500 mr-1">Cited:</span>
                        {msg.referencedPages.map((pNum) => (
                          <button
                            key={pNum}
                            type="button"
                            onClick={() => onJumpToPage(pNum)}
                            className="px-2 py-1 rounded-md border border-[#2F55FA]/30 bg-[#EEF2FF]/70 hover:bg-[#2F55FA] text-[#2F55FA] hover:text-white text-[11px] font-medium tabular-nums transition-colors cursor-pointer"
                          >
                            {pageUnit} {pNum}
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Confidence + Copy */}
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      {renderConfidence(msg.confidence)}
                      <button
                        type="button"
                        aria-label="Copy answer"
                        onClick={() => {
                          navigator.clipboard?.writeText(msg.content);
                          setCopiedId(msg.id);
                          setTimeout(() => setCopiedId(null), 1500);
                        }}
                        className="p-1 rounded hover:bg-slate-100 text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        {copiedId === msg.id ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>

                    {/* Follow-up suggestions */}
                    {msg.followUpSuggestions && msg.followUpSuggestions.length > 0 && (
                      <div className="flex flex-col gap-1.5 pt-1">
                        {msg.followUpSuggestions.map((f) => (
                          <button
                            key={f}
                            type="button"
                            onClick={() => handleSend(f)}
                            className="text-left inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#2F55FA]/30 bg-white hover:bg-[#EEF2FF]/60 text-[11px] font-medium text-[#2F55FA] transition-colors cursor-pointer"
                          >
                            <ArrowRight className="w-3 h-3 shrink-0" />
                            <span>{f}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}

            {sending && (
              <div className="flex items-center gap-2 text-xs text-slate-500 py-1 min-w-0">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2F55FA] shrink-0" />
                <span className="min-w-0 truncate">
                  Analyzing {doc.fileName || doc.title}...
                </span>
              </div>
            )}
          </div>

          {error && (
            <div className="mx-4 mb-2 px-3 py-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-start justify-between gap-2.5">
              <div className="flex items-start gap-2 min-w-0 flex-1">
                <AlertCircle className="w-3.5 h-3.5 text-red-600 shrink-0 mt-0.5" />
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
          )}

          {/* Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
            className="p-3 border-t border-slate-200 bg-white shrink-0"
          >
            <div className="flex items-end gap-2 rounded-xl border border-slate-200 bg-[#F8F9FB] focus-within:bg-white focus-within:border-[#2F55FA] px-3 py-2 transition-colors">
              <textarea
                rows={2}
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSend();
                  }
                }}
                placeholder={`Ask a question about this ${fileFormat === 'ppt' ? 'deck' : 'document'}...`}
                className="flex-1 resize-none bg-transparent text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none leading-relaxed"
              />
              <button
                type="submit"
                disabled={!question.trim() || sending}
                aria-label="Send question"
                className="w-7 h-7 rounded-full bg-[#2F55FA] hover:bg-[#2344D8] disabled:bg-slate-300 text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
            </div>
          </form>
        </>
      )}
    </aside>
  );
};
