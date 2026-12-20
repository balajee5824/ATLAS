import { GoogleGenAI } from '@google/genai';
import {
  condenseWholeDocumentForSummary,
  extractRelevantExcerpt,
} from '../utils/knowledgeEngine';
import { ABOUT_1CH_ATLAS_DESCRIPTION } from '../utils/platformIntent';
import { MetaStreamSplitter } from '../utils/streamMetaSplitter';

export interface AiGenerationTimings {
  model: string;
  ttftMs: number;
  generationMs: number;
  contextChars: number;
}

let cachedAiClient: GoogleGenAI | null = null;
let cachedApiKey = '';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  if (cachedAiClient && cachedApiKey === apiKey) {
    return cachedAiClient;
  }
  cachedApiKey = apiKey;
  cachedAiClient = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  return cachedAiClient;
}

// Track models that recently hit 429 quota limits so we don't waste round-trips
const MODEL_COOLDOWN_MS = 5 * 60 * 1000;
const modelCooldownUntil = new Map<string, number>();

function isModelInCooldown(model: string): boolean {
  const until = modelCooldownUntil.get(model);
  if (!until) return false;
  if (Date.now() >= until) {
    modelCooldownUntil.delete(model);
    return false;
  }
  return true;
}

function markModelCooldown(model: string, err: unknown) {
  const parsed = parseGeminiError(err);
  if (parsed.status === 429 || parsed.code === 'RESOURCE_EXHAUSTED') {
    modelCooldownUntil.set(model, Date.now() + MODEL_COOLDOWN_MS);
  }
}

function isTransientOrTimeoutError(err: unknown): boolean {
  if (err instanceof Error && (err.message.includes('timed out') || err.name === 'AbortError')) {
    return true;
  }
  const parsed = parseGeminiError(err);
  return (
    parsed.status === 429 ||
    parsed.status === 503 ||
    parsed.status === 504 ||
    parsed.code === 'RESOURCE_EXHAUSTED'
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return new Promise<T>((resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    promise.then(
      (val) => {
        if (timer) clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        if (timer) clearTimeout(timer);
        reject(err);
      },
    );
  });
}

// In-memory LRU cache for query embeddings (eliminates ~450ms remote call on repeat searches)
const EMBEDDING_CACHE_MAX = 250;
const queryEmbeddingCache = new Map<string, number[]>();

export async function getCachedQueryEmbedding(query: string): Promise<number[]> {
  const normalized = query.trim().toLowerCase().slice(0, 512);
  if (!normalized || !process.env.GEMINI_API_KEY) return [];

  const cached = queryEmbeddingCache.get(normalized);
  if (cached) {
    queryEmbeddingCache.delete(normalized);
    queryEmbeddingCache.set(normalized, cached);
    return cached;
  }

  // Tight 900ms budget so cold embedding calls never stall interactive search/Q&A
  const emb = await generateEmbedding(normalized, 900);
  if (emb.length > 0) {
    queryEmbeddingCache.set(normalized, emb);
    if (queryEmbeddingCache.size > EMBEDDING_CACHE_MAX) {
      const oldestKey = queryEmbeddingCache.keys().next().value;
      if (oldestKey !== undefined) queryEmbeddingCache.delete(oldestKey);
    }
  }
  return emb;
}

interface ModelAttempt {
  model: string;
  thinking_level?: 'minimal' | 'low';
  timeoutMs: number;
}

function getDefaultModelAttempts(primaryTimeout: number): ModelAttempt[] {
  return [
    { model: 'gemini-3.5-flash-lite', thinking_level: 'minimal', timeoutMs: primaryTimeout },
    { model: 'gemini-3.5-flash-lite', thinking_level: 'minimal', timeoutMs: primaryTimeout },
    { model: 'gemini-4-hydrogen', thinking_level: 'low', timeoutMs: primaryTimeout },
  ];
}

// Disable hidden 32–40s SDK exponential backoff retries; use fast abortable attempts instead
const NO_SDK_RETRIES = { strategy: 'none' } as const;

async function createInteractionWithFallback(
  ai: GoogleGenAI,
  params: {
    input: Parameters<GoogleGenAI['interactions']['create']>[0]['input'];
    system_instruction?: string;
    response_format?: Parameters<GoogleGenAI['interactions']['create']>[0]['response_format'];
    timeoutMs?: number;
  },
): Promise<{ interaction: unknown; model: string; generationMs: number }> {
  const primaryTimeout = params.timeoutMs ?? 9000;
  const attempts = getDefaultModelAttempts(primaryTimeout);

  let lastErr: unknown;
  for (let i = 0; i < attempts.length; i++) {
    const { model, thinking_level, timeoutMs } = attempts[i];
    if (isModelInCooldown(model)) {
      continue;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error(`Gemini ${model} timed out after ${timeoutMs}ms`)), timeoutMs);
    const attemptStart = Date.now();
    try {
      const interaction = await ai.interactions.create(
        {
          model,
          input: params.input,
          store: false,
          ...(params.system_instruction ? { system_instruction: params.system_instruction } : {}),
          ...(thinking_level ? { generation_config: { thinking_level } } : {}),
          ...(params.response_format ? { response_format: params.response_format } : {}),
        },
        {
          signal: controller.signal,
          retries: NO_SDK_RETRIES,
        } as unknown as Parameters<GoogleGenAI['interactions']['create']>[1],
      );
      clearTimeout(timer);
      return { interaction, model, generationMs: Date.now() - attemptStart };
    } catch (err) {
      clearTimeout(timer);
      lastErr = controller.signal.aborted
        ? new Error(`Gemini ${model} timed out after ${timeoutMs}ms`)
        : err;
      markModelCooldown(model, lastErr);
      if (i < attempts.length - 1 && isTransientOrTimeoutError(lastErr)) {
        const parsed = parseGeminiError(lastErr);
        // Short jittered retry only on transient 503/504/timeout; skip delay on 429
        if (parsed.status !== 429) {
          await sleep(250 + Math.floor(Math.random() * 150));
        }
        continue;
      }
      throw lastErr;
    }
  }
  throw lastErr ?? new Error('All Gemini models are temporarily unavailable. Please retry shortly.');
}

async function streamInteractionWithFallback(
  ai: GoogleGenAI,
  params: {
    input: Parameters<GoogleGenAI['interactions']['create']>[0]['input'];
    system_instruction?: string;
    ttftTimeoutMs?: number;
    totalTimeoutMs?: number;
    abortSignal?: AbortSignal;
    onRawDelta: (chunk: string) => void;
  },
): Promise<{ fullText: string; model: string; ttftMs: number; generationMs: number }> {
  const ttftTimeoutMs = params.ttftTimeoutMs ?? 9000;
  const totalTimeoutMs = params.totalTimeoutMs ?? 35000;
  const attempts = getDefaultModelAttempts(ttftTimeoutMs);

  let lastErr: unknown;
  for (let i = 0; i < attempts.length; i++) {
    const { model, thinking_level } = attempts[i];
    if (isModelInCooldown(model)) {
      continue;
    }

    const controller = new AbortController();
    const onParentAbort = () => controller.abort(params.abortSignal?.reason);
    if (params.abortSignal) {
      if (params.abortSignal.aborted) {
        throw new Error('Request cancelled by client.');
      }
      params.abortSignal.addEventListener('abort', onParentAbort, { once: true });
    }

    let gotFirstToken = false;
    let firstTokenAt = 0;
    const attemptStart = Date.now();

    const ttftTimer = setTimeout(() => {
      if (!gotFirstToken) {
        controller.abort(new Error(`Gemini ${model} timed out waiting for first token (${ttftTimeoutMs}ms)`));
      }
    }, ttftTimeoutMs);
    const totalTimer = setTimeout(() => {
      controller.abort(new Error(`Gemini ${model} stream timed out after ${totalTimeoutMs}ms`));
    }, totalTimeoutMs);

    let fullText = '';
    try {
      const stream = (await ai.interactions.create(
        {
          model,
          input: params.input,
          stream: true,
          store: false,
          ...(params.system_instruction ? { system_instruction: params.system_instruction } : {}),
          ...(thinking_level ? { generation_config: { thinking_level } } : {}),
        },
        {
          signal: controller.signal,
          retries: NO_SDK_RETRIES,
        } as unknown as Parameters<GoogleGenAI['interactions']['create']>[1],
      )) as AsyncIterable<{
        event_type?: string;
        delta?: { type?: string; text?: string };
      }>;

      for await (const event of stream) {
        if (
          (event.event_type === 'step.delta' || event.event_type === 'content.delta') &&
          event.delta?.type === 'text' &&
          typeof event.delta.text === 'string' &&
          event.delta.text.length > 0
        ) {
          if (!gotFirstToken) {
            gotFirstToken = true;
            firstTokenAt = Date.now();
            clearTimeout(ttftTimer);
          }
          fullText += event.delta.text;
          params.onRawDelta(event.delta.text);
        }
      }

      clearTimeout(ttftTimer);
      clearTimeout(totalTimer);
      params.abortSignal?.removeEventListener('abort', onParentAbort);

      const totalMs = Date.now() - attemptStart;
      return {
        fullText,
        model,
        ttftMs: gotFirstToken ? firstTokenAt - attemptStart : totalMs,
        generationMs: totalMs,
      };
    } catch (err) {
      clearTimeout(ttftTimer);
      clearTimeout(totalTimer);
      params.abortSignal?.removeEventListener('abort', onParentAbort);

      if (params.abortSignal?.aborted) {
        throw new Error('Request cancelled by client.');
      }

      // Never retry after visible tokens have already streamed to the client
      if (gotFirstToken) {
        throw err;
      }

      lastErr = controller.signal.aborted
        ? new Error(`Gemini ${model} timed out waiting for first token (${ttftTimeoutMs}ms)`)
        : err;
      markModelCooldown(model, lastErr);

      if (i < attempts.length - 1 && isTransientOrTimeoutError(lastErr)) {
        const parsed = parseGeminiError(lastErr);
        if (parsed.status !== 429) {
          await sleep(250 + Math.floor(Math.random() * 150));
        }
        continue;
      }
      throw lastErr;
    }
  }
  throw lastErr ?? new Error('All Gemini models are temporarily unavailable. Please retry shortly.');
}

function extractInteractionText(interaction: unknown): string {
  const rec = interaction as {
    output_text?: string;
    steps?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>;
    outputs?: Array<{ type?: string; text?: string }>;
    output?: { text?: string };
    text?: string;
  };
  if (typeof rec.output_text === 'string' && rec.output_text.trim()) {
    return rec.output_text;
  }
  if (Array.isArray(rec.steps)) {
    const stepText = rec.steps
      .filter((s) => s.type === 'model_output')
      .flatMap((s) => s.content ?? [])
      .filter((c) => c.type === 'text' && typeof c.text === 'string')
      .map((c) => c.text as string)
      .join('');
    if (stepText.trim()) return stepText;
  }
  const textPart = rec.outputs?.find((o) => o.type === 'text');
  return textPart?.text ?? rec.output?.text ?? rec.text ?? '';
}

function parseJsonResponse<T>(rawText: string): T {
  const trimmed = rawText.trim();
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  const candidate = fencedMatch ? fencedMatch[1].trim() : trimmed;
  try {
    return JSON.parse(candidate) as T;
  } catch {
    const objMatch = candidate.match(/\{[\s\S]*\}/);
    if (objMatch) {
      return JSON.parse(objMatch[0]) as T;
    }
    throw new Error('Model response did not contain valid JSON.');
  }
}

const META_DELIMITER = '---ATLAS_META---';
const META_DELIMITER_RE = /\n?\s*-{2,}\s*_?ATLAS[_\s-]*META_?\s*-{2,}\s*([\s\S]*)$/i;

export function parseDelimitedAnswer(
  rawText: string,
  validSourceIds: Set<number>,
  defaultConfidence: 'verified' | 'partial' | 'insufficient' = 'verified',
): {
  answer: string;
  confidence: 'verified' | 'partial' | 'insufficient';
  citedSourceIds: number[];
  followUpSuggestions: string[];
} {
  const trimmed = rawText.trim();
  let answerPart = trimmed;
  let confidence: 'verified' | 'partial' | 'insufficient' = defaultConfidence;
  let followUpSuggestions: string[] = [];
  let metaCitedIds: number[] = [];

  const delimMatch = trimmed.match(META_DELIMITER_RE);
  if (delimMatch && delimMatch.index !== undefined) {
    answerPart = trimmed.slice(0, delimMatch.index).trim();
    const metaRaw = (delimMatch[1] || '').trim();
    try {
      const meta = parseJsonResponse<{
        confidence?: 'verified' | 'partial' | 'insufficient';
        citedSourceIds?: number[];
        followUpSuggestions?: string[];
      }>(metaRaw);
      if (meta.confidence === 'verified' || meta.confidence === 'partial' || meta.confidence === 'insufficient') {
        confidence = meta.confidence;
      }
      if (Array.isArray(meta.citedSourceIds)) {
        metaCitedIds = meta.citedSourceIds.map(Number).filter((n) => Number.isInteger(n));
      }
      if (Array.isArray(meta.followUpSuggestions)) {
        followUpSuggestions = meta.followUpSuggestions
          .map((s) => String(s || '').trim())
          .filter(Boolean)
          .slice(0, 3);
      }
    } catch {
      // Fall back to regex extraction below
    }
  } else {
    const trailingJsonMatch =
      answerPart.match(/\n?\s*```(?:json)?\s*(\{[\s\S]*"followUpSuggestions"[\s\S]*\})\s*```\s*$/i) ||
      answerPart.match(/\n?\s*(\{\s*"confidence"\s*:[\s\S]*"followUpSuggestions"[\s\S]*\})\s*$/i);
    if (trailingJsonMatch && trailingJsonMatch.index !== undefined) {
      answerPart = answerPart.slice(0, trailingJsonMatch.index).trim();
      try {
        const meta = parseJsonResponse<{
          confidence?: 'verified' | 'partial' | 'insufficient';
          citedSourceIds?: number[];
          followUpSuggestions?: string[];
        }>(trailingJsonMatch[1]);
        if (meta.confidence === 'verified' || meta.confidence === 'partial' || meta.confidence === 'insufficient') {
          confidence = meta.confidence;
        }
        if (Array.isArray(meta.citedSourceIds)) {
          metaCitedIds = meta.citedSourceIds.map(Number).filter((n) => Number.isInteger(n));
        }
        if (Array.isArray(meta.followUpSuggestions)) {
          followUpSuggestions = meta.followUpSuggestions
            .map((s) => String(s || '').trim())
            .filter(Boolean)
            .slice(0, 3);
        }
      } catch {
        // ignore
      }
    }
  }

  const inlineIds: number[] = [];
  const citeRe = /\[SOURCE\s*#(\d+)\]/gi;
  let match: RegExpExecArray | null;
  while ((match = citeRe.exec(answerPart)) !== null) {
    const id = Number(match[1]);
    if (validSourceIds.has(id) && !inlineIds.includes(id)) {
      inlineIds.push(id);
    }
  }

  const combinedCited = Array.from(
    new Set([...inlineIds, ...metaCitedIds.filter((id) => validSourceIds.has(id))]),
  );

  return {
    answer: answerPart || 'No verified information found in accessible company sources.',
    confidence,
    citedSourceIds: combinedCited,
    followUpSuggestions,
  };
}

export interface ParsedGeminiError {
  status: number;
  code: string;
  message: string;
}

export function parseGeminiError(err: unknown): ParsedGeminiError {
  const anyErr = err as {
    status?: number;
    statusCode?: number;
    message?: string;
    error?: { message?: string; code?: string; error?: { message?: string; code?: string } };
    data$?: {
      httpMeta?: { response?: { status?: number } };
      error?: { message?: string; code?: string };
    };
  };

  const status = Number(
    anyErr?.statusCode ||
      anyErr?.status ||
      anyErr?.data$?.httpMeta?.response?.status ||
      500,
  );
  const rawCode =
    anyErr?.error?.error?.code ||
    anyErr?.error?.code ||
    anyErr?.data$?.error?.code ||
    '';
  const rawMsg =
    anyErr?.error?.error?.message ||
    anyErr?.error?.message ||
    anyErr?.data$?.error?.message ||
    anyErr?.message ||
    'AI service request failed.';

  if (status === 429 || rawCode === 'too_many_requests' || rawCode === 'RESOURCE_EXHAUSTED') {
    return {
      status: 429,
      code: 'RESOURCE_EXHAUSTED',
      message:
        'Gemini API quota or rate limit exceeded on the current tier. Please retry later or select a billing-enabled key in Settings > Secrets.',
    };
  }
  if (status === 503 || rawMsg.toLowerCase().includes('high demand')) {
    return {
      status: 503,
      code: 'SERVICE_UNAVAILABLE',
      message:
        'Gemini API is temporarily experiencing high demand. Please retry in a moment.',
    };
  }
  if (
    status === 403 ||
    rawCode === 'PERMISSION_DENIED' ||
    rawMsg.includes('API_KEY_INVALID') ||
    rawMsg.includes('GEMINI_API_KEY is not configured')
  ) {
    return {
      status: status === 403 ? 403 : 400,
      code: 'API_KEY_ERROR',
      message:
        'Gemini API key is invalid or unauthorized. Please verify GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  return {
    status: status >= 400 && status < 600 ? status : 500,
    code: rawCode || 'GEMINI_ERROR',
    message: rawMsg,
  };
}

export async function generateEmbedding(text: string, timeoutMs = 2500): Promise<number[]> {
  if (!process.env.GEMINI_API_KEY || !text.trim()) return [];
  try {
    const ai = getAiClient();
    const res = await withTimeout(
      ai.models.embedContent({
        model: 'gemini-embedding-2',
        contents: text.slice(0, 4000),
      }),
      timeoutMs,
      'Gemini embedding',
    );
    return res.embeddings?.[0]?.values ?? [];
  } catch (err) {
    const parsed = parseGeminiError(err);
    console.warn('Embedding generation skipped:', parsed.status, parsed.message);
    return [];
  }
}

export interface ClassificationResult {
  summary: string;
  department: string;
  country: string;
  industry: string;
  docType: string;
  tags: string[];
  suggestedCategory: string;
  keyEntities: string[];
  extractedText?: string;
}

const SUPPORTED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

export async function classifyAndExtractDocument(params: {
  title: string;
  fileName: string;
  mimeType: string;
  textContent?: string;
  base64Data?: string;
  categories: string[];
}): Promise<ClassificationResult> {
  const ai = getAiClient();
  const promptText = `Analyze this enterprise knowledge document and return a structured JSON classification.
Document title: ${params.title}
File name: ${params.fileName}
Available categories: ${params.categories.join(', ')}

Extract:
- summary: concise 2-to-3 sentence executive summary capturing the real subject, key deliverables, and scope
- department: best matching department (Engineering, Legal & Compliance, Operations, Sales, HR, Security, Finance)
- country: country or region mentioned (or Global)
- industry: primary industry context (or Enterprise)
- docType: one of policy, guide, runbook, contract, report, proposal, email, conversation, wiki
- tags: 3-6 concise lowercase keyword tags
- suggestedCategory: best matching category from the available categories list
- keyEntities: up to 5 key systems, standards, or teams referenced
- extractedText: if an image or PDF was supplied without text, transcribe its readable text; otherwise return empty string.

${params.textContent ? `Document text:\n${condenseWholeDocumentForSummary(params.textContent, 8000)}` : ''}`;

  const canAttachMedia =
    Boolean(params.base64Data) &&
    (SUPPORTED_IMAGE_MIMES.has(params.mimeType) || params.mimeType === 'application/pdf');

  const input = canAttachMedia
    ? [
        { type: 'text' as const, text: promptText },
        SUPPORTED_IMAGE_MIMES.has(params.mimeType)
          ? { type: 'image' as const, data: params.base64Data!, mime_type: params.mimeType }
          : { type: 'document' as const, data: params.base64Data!, mime_type: params.mimeType },
      ]
    : promptText;

  const { interaction } = await createInteractionWithFallback(ai, {
    input,
    timeoutMs: 11000,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          summary: { type: 'string' },
          department: { type: 'string' },
          country: { type: 'string' },
          industry: { type: 'string' },
          docType: { type: 'string' },
          tags: { type: 'array', items: { type: 'string' } },
          suggestedCategory: { type: 'string' },
          keyEntities: { type: 'array', items: { type: 'string' } },
          extractedText: { type: 'string' },
        },
        required: [
          'summary',
          'department',
          'country',
          'industry',
          'docType',
          'tags',
          'suggestedCategory',
          'keyEntities',
        ],
      },
    },
  });

  const parsed = parseJsonResponse<Partial<ClassificationResult>>(
    extractInteractionText(interaction),
  );

  return {
    summary: parsed.summary || params.title,
    department: parsed.department || 'Operations',
    country: parsed.country || 'Global',
    industry: parsed.industry || 'Enterprise',
    docType: parsed.docType || 'guide',
    tags: Array.isArray(parsed.tags) ? parsed.tags : [],
    suggestedCategory: parsed.suggestedCategory || params.categories[0] || 'Policies & Compliance',
    keyEntities: Array.isArray(parsed.keyEntities) ? parsed.keyEntities : [],
    extractedText: parsed.extractedText || undefined,
  };
}

function buildWholeDocumentSummaryPrompt(params: {
  title: string;
  fileName?: string;
  mimeType?: string;
  fullText: string;
  base64Data?: string;
}) {
  const trimmedText = (params.fullText || '').trim();
  const canAttachPdf =
    Boolean(params.base64Data) &&
    (params.mimeType === 'application/pdf' || (params.fileName || '').toLowerCase().endsWith('.pdf'));

  // Balanced condensation across ALL slides/pages up to 18k chars (5x smaller than 90k raw dump while covering every slide)
  const docBody = trimmedText ? condenseWholeDocumentForSummary(trimmedText, 18000) : '';

  const systemInstruction = `You are an expert enterprise analyst writing a crisp executive summary of a complete document.
RULES:
1. Synthesize the ENTIRE document (all slides, speaker notes, pages, tables, or sheets) into ONE cohesive executive summary of 3 to 5 complete sentences in plain, authoritative prose.
2. Explicitly name the actual subject matter, organizations/clients, technologies/platforms, key deliverables or architecture highlights, concrete figures mentioned, and the main conclusion or recommendation.
3. Output ONLY the summary prose — NO bullet list, NO heading, NO JSON wrapper, NO citation tags like [SOURCE #1] or [Slide 1], and NO generic boilerplate.
4. Stay strictly faithful to the source content — never invent details, dates, or metrics not present in the document.`;

  const promptText = `Document Title: ${params.title}
${params.fileName ? `File Name: ${params.fileName}` : ''}

${docBody ? `DOCUMENT CONTENT:\n${docBody}` : 'Analyze the attached PDF document completely from first page to last page.'}`;

  const input = canAttachPdf
    ? [
        { type: 'text' as const, text: promptText },
        { type: 'document' as const, data: params.base64Data!, mime_type: 'application/pdf' },
      ]
    : promptText;

  return {
    hasContent: Boolean(trimmedText || canAttachPdf),
    systemInstruction,
    input,
    contextChars: docBody.length,
    confidence: (trimmedText.length >= 160 || canAttachPdf ? 'verified' : 'partial') as
      | 'verified'
      | 'partial'
      | 'insufficient',
  };
}

export async function summarizeWholeDocument(params: {
  title: string;
  fileName?: string;
  mimeType?: string;
  fullText: string;
  base64Data?: string;
}): Promise<{
  summary: string;
  confidence: 'verified' | 'partial' | 'insufficient';
  timings: AiGenerationTimings;
}> {
  const ai = getAiClient();
  const built = buildWholeDocumentSummaryPrompt(params);
  if (!built.hasContent) {
    return {
      summary: 'Unable to generate a summary because no readable text content could be extracted from this document.',
      confidence: 'insufficient',
      timings: { model: 'none', ttftMs: 0, generationMs: 0, contextChars: 0 },
    };
  }

  const { interaction, model, generationMs } = await createInteractionWithFallback(ai, {
    input: built.input,
    system_instruction: built.systemInstruction,
    timeoutMs: 12000,
  });

  const cleanSummary = extractInteractionText(interaction)
    .replace(/\[SOURCE\s*#\d+\]/gi, '')
    .trim();
  if (!cleanSummary) {
    throw new Error('Failed to generate document summary.');
  }

  return {
    summary: cleanSummary,
    confidence: built.confidence,
    timings: {
      model,
      ttftMs: generationMs,
      generationMs,
      contextChars: built.contextChars,
    },
  };
}

export async function streamSummarizeWholeDocument(
  params: {
    title: string;
    fileName?: string;
    mimeType?: string;
    fullText: string;
    base64Data?: string;
    abortSignal?: AbortSignal;
  },
  onDelta: (delta: string) => void,
): Promise<{
  summary: string;
  confidence: 'verified' | 'partial' | 'insufficient';
  timings: AiGenerationTimings;
}> {
  const ai = getAiClient();
  const built = buildWholeDocumentSummaryPrompt(params);
  if (!built.hasContent) {
    const msg = 'Unable to generate a summary because no readable text content could be extracted from this document.';
    onDelta(msg);
    return {
      summary: msg,
      confidence: 'insufficient',
      timings: { model: 'none', ttftMs: 0, generationMs: 0, contextChars: 0 },
    };
  }

  const streamed = await streamInteractionWithFallback(ai, {
    input: built.input,
    system_instruction: built.systemInstruction,
    ttftTimeoutMs: 10000,
    totalTimeoutMs: 35000,
    abortSignal: params.abortSignal,
    onRawDelta: (chunk) => {
      onDelta(chunk);
    },
  });

  const cleanSummary = streamed.fullText.replace(/\[SOURCE\s*#\d+\]/gi, '').trim();
  if (!cleanSummary) {
    throw new Error('Failed to generate document summary.');
  }

  return {
    summary: cleanSummary,
    confidence: built.confidence,
    timings: {
      model: streamed.model,
      ttftMs: streamed.ttftMs,
      generationMs: streamed.generationMs,
      contextChars: built.contextChars,
    },
  };
}

function buildPlatformAboutPrompt(params: {
  question: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
}) {
  const historyBlock = params.history
    .slice(-4)
    .map((h) => `${h.role === 'user' ? 'User' : 'Assistant'}: ${h.content.slice(0, 400)}`)
    .join('\n');

  const systemInstruction = `You are the 1CH ATLAS AI Knowledge Assistant.
The user is asking directly about 1CH ATLAS itself (what the platform is, what it does, or how it supports content governance).
Answer clearly, accurately, and concisely using ONLY the canonical 1CH ATLAS Platform Description below.
- Do NOT cite random company documents or output [SOURCE #ID] tags.
- Format your answer with clean Markdown (a concise intro paragraph + crisp scannable bullet points).
- After your answer, append a single line "${META_DELIMITER}" followed by a compact JSON object:
{"confidence":"verified","followUpSuggestions":["short follow-up 1","short follow-up 2"]}

CANONICAL 1CH ATLAS PLATFORM DESCRIPTION:
${ABOUT_1CH_ATLAS_DESCRIPTION}`;

  const prompt = `${historyBlock ? `Recent conversation:\n${historyBlock}\n\n` : ''}User question: ${params.question}`;
  return { systemInstruction, prompt, contextChars: prompt.length + systemInstruction.length };
}

const DEFAULT_PLATFORM_FOLLOWUPS = [
  'How does the Draft-to-Publish approval workflow work?',
  'What document types can I upload to 1CH ATLAS?',
];

export async function generatePlatformAboutAnswer(params: {
  question: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  mode: 'qa' | 'summarize' | 'compare' | 'draft';
}): Promise<{
  answer: string;
  confidence: 'verified';
  citedSourceIds: number[];
  followUpSuggestions: string[];
  timings: AiGenerationTimings;
}> {
  const ai = getAiClient();
  const { systemInstruction, prompt, contextChars } = buildPlatformAboutPrompt(params);

  const { interaction, model, generationMs } = await createInteractionWithFallback(ai, {
    input: prompt,
    system_instruction: systemInstruction,
    timeoutMs: 9000,
  });

  const parsed = parseDelimitedAnswer(extractInteractionText(interaction), new Set<number>(), 'verified');
  return {
    answer: parsed.answer,
    confidence: 'verified',
    citedSourceIds: [],
    followUpSuggestions:
      parsed.followUpSuggestions.length > 0 ? parsed.followUpSuggestions : DEFAULT_PLATFORM_FOLLOWUPS,
    timings: { model, ttftMs: generationMs, generationMs, contextChars },
  };
}

export async function streamPlatformAboutAnswer(
  params: {
    question: string;
    history: Array<{ role: 'user' | 'assistant'; content: string }>;
    mode: 'qa' | 'summarize' | 'compare' | 'draft';
    abortSignal?: AbortSignal;
  },
  onDelta: (delta: string) => void,
): Promise<{
  answer: string;
  confidence: 'verified';
  citedSourceIds: number[];
  followUpSuggestions: string[];
  timings: AiGenerationTimings;
}> {
  const ai = getAiClient();
  const { systemInstruction, prompt, contextChars } = buildPlatformAboutPrompt(params);
  const splitter = new MetaStreamSplitter();

  const streamed = await streamInteractionWithFallback(ai, {
    input: prompt,
    system_instruction: systemInstruction,
    ttftTimeoutMs: 9000,
    totalTimeoutMs: 30000,
    abortSignal: params.abortSignal,
    onRawDelta: (chunk) => splitter.push(chunk, onDelta),
  });
  splitter.finish(onDelta);

  const parsed = parseDelimitedAnswer(streamed.fullText, new Set<number>(), 'verified');
  return {
    answer: parsed.answer,
    confidence: 'verified',
    citedSourceIds: [],
    followUpSuggestions:
      parsed.followUpSuggestions.length > 0 ? parsed.followUpSuggestions : DEFAULT_PLATFORM_FOLLOWUPS,
    timings: {
      model: streamed.model,
      ttftMs: streamed.ttftMs,
      generationMs: streamed.generationMs,
      contextChars,
    },
  };
}

export interface GroundedAnswerParams {
  question: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  sources: Array<{
    id: number;
    title: string;
    sourceApp: string;
    status: string;
    department: string;
    ownerName: string;
    content: string;
    summary: string;
  }>;
  mode: 'qa' | 'summarize' | 'compare' | 'draft';
  knowledgeScope?: 'company' | 'world';
  customInstructions?: string;
  attachedDataset?: {
    fileName: string;
    summaryText: string;
    tableMarkdown: string;
  };
  abortSignal?: AbortSignal;
}

function buildGroundedPrompt(params: GroundedAnswerParams) {
  const perSourceCharLimit =
    params.sources.length === 1
      ? 6500
      : params.mode === 'summarize' || params.mode === 'compare'
        ? 1600
        : 1200;

  const sourceBlock = params.sources
    .map((s) => {
      const rawBody = (s.content || s.summary || '').trim();
      let focusedContent: string;
      if (params.sources.length === 1) {
        if (rawBody.length <= perSourceCharLimit) {
          focusedContent = rawBody;
        } else {
          // Include compact opening overview + query-matched slide/page excerpts so both Slide 1 & Slide 24 are reachable fast
          const overview = condenseWholeDocumentForSummary(rawBody, 1400);
          const relevant = extractRelevantExcerpt(rawBody, params.question, 5000);
          focusedContent = `Document Overview:\n${overview}\n\nMost Relevant Sections:\n${relevant}`;
        }
      } else {
        focusedContent = extractRelevantExcerpt(rawBody, params.question, perSourceCharLimit);
      }
      return `[SOURCE #${s.id}] Title: ${s.title} | App: ${s.sourceApp} | Status: ${s.status} | Dept: ${s.department} | Owner: ${s.ownerName}\nContent:\n${focusedContent}`;
    })
    .join('\n\n---\n\n');

  const historyBlock = params.history
    .slice(-8)
    .map((h) => `${h.role === 'user' ? 'User' : 'Assistant'}: ${h.content.slice(0, 600)}`)
    .join('\n');

  const modeInstruction: Record<typeof params.mode, string> = {
    qa: 'Answer concisely and accurately. Cite internal company sources inline as [SOURCE #ID] wherever applicable. Use clean Markdown (short paragraphs, crisp bullets, or a compact table if comparing metrics).',
    summarize: 'Produce a crisp structured summary highlighting key facts, decisions, owners, and open actions from the sources using clean Markdown bullets. Cite sources inline as [SOURCE #ID].',
    compare: 'Compare the relevant enterprise sources side by side using a clean Markdown table, calling out alignments, differences, and governance status. Cite sources inline as [SOURCE #ID].',
    draft: 'Draft a clear, ready-to-send internal enterprise communication or memo strictly grounded in the company policies from the sources. Cite sources inline as [SOURCE #ID].',
  };

  const scopeRule =
    params.knowledgeScope === 'world'
      ? 'SCOPE: Company + World Knowledge. Prioritize internal company sources [SOURCE #ID] first, and supplement with reliable general industry/cloud knowledge where internal records do not cover external topics, clearly labeling external context.'
      : 'SCOPE: Company Knowledge Only. Use ONLY the verified enterprise sources and attached user files below. If the provided company sources do not genuinely answer the user request (even if they share a tangential keyword), say plainly: "I couldn\'t find a company source that answers this." followed by a brief note on what was missing, set confidence to "insufficient", and return citedSourceIds: []. NEVER extrapolate or bluff from loosely related documents.';

  const datasetBlock = params.attachedDataset
    ? `\nATTACHED FILE FOR ANALYSIS (${params.attachedDataset.fileName}):\n${params.attachedDataset.summaryText}\n\nData Sample:\n${params.attachedDataset.tableMarkdown}\n`
    : '';

  const systemInstruction = `You are the 1CH ATLAS AI Knowledge Assistant.
${params.customInstructions ? `CUSTOM APP INSTRUCTIONS:\n${params.customInstructions}\n` : ''}
CRITICAL GROUNDING RULES:
1. Distinguish clearly between Verified Company Source Information and Missing or External Information.
2. NEVER invent internal policies, internal dates, owners, or unpublished company numbers.
3. ${scopeRule}
4. CONVERSATION CONTINUITY: When recent conversation history is present, interpret the user's latest message as a direct follow-up to the ongoing thread (resolve references such as "what about for the EU region?", "that policy", "it", or "they" using the prior turns).
5. ${modeInstruction[params.mode]}
6. Keep your response focused, well-structured, and scannable (avoid unnecessary fluff).
7. At the very end of your response, output a single line containing ONLY "${META_DELIMITER}" followed by a compact JSON object on the next line:
{"confidence":"verified"|"partial"|"insufficient","citedSourceIds":[<integer source IDs used>],"followUpSuggestions":["short follow-up 1","short follow-up 2"]}`;

  const prompt = `${historyBlock ? `Recent conversation:\n${historyBlock}\n\n` : ''}${datasetBlock}Available verified enterprise sources:
${sourceBlock || 'NO ACCESSIBLE SOURCES FOUND.'}

User request: ${params.question}`;

  return {
    systemInstruction,
    prompt,
    contextChars: sourceBlock.length,
    validIds: new Set(params.sources.map((s) => s.id)),
    defaultConfidence: (params.sources.length > 0 ? 'verified' : 'insufficient') as
      | 'verified'
      | 'partial'
      | 'insufficient',
  };
}

export async function generateGroundedAnswer(params: GroundedAnswerParams): Promise<{
  answer: string;
  confidence: 'verified' | 'partial' | 'insufficient';
  citedSourceIds: number[];
  followUpSuggestions: string[];
  timings: AiGenerationTimings;
}> {
  const ai = getAiClient();
  const built = buildGroundedPrompt(params);

  const { interaction, model, generationMs } = await createInteractionWithFallback(ai, {
    input: built.prompt,
    system_instruction: built.systemInstruction,
    timeoutMs: 9500,
  });

  const parsed = parseDelimitedAnswer(
    extractInteractionText(interaction),
    built.validIds,
    built.defaultConfidence,
  );
  return {
    ...parsed,
    timings: {
      model,
      ttftMs: generationMs,
      generationMs,
      contextChars: built.contextChars,
    },
  };
}

export async function streamGroundedAnswer(
  params: GroundedAnswerParams,
  onDelta: (delta: string) => void,
): Promise<{
  answer: string;
  confidence: 'verified' | 'partial' | 'insufficient';
  citedSourceIds: number[];
  followUpSuggestions: string[];
  timings: AiGenerationTimings;
}> {
  const ai = getAiClient();
  const built = buildGroundedPrompt(params);
  const splitter = new MetaStreamSplitter();

  const streamed = await streamInteractionWithFallback(ai, {
    input: built.prompt,
    system_instruction: built.systemInstruction,
    ttftTimeoutMs: 9500,
    totalTimeoutMs: 35000,
    abortSignal: params.abortSignal,
    onRawDelta: (chunk) => splitter.push(chunk, onDelta),
  });
  splitter.finish(onDelta);

  const parsed = parseDelimitedAnswer(
    streamed.fullText,
    built.validIds,
    built.defaultConfidence,
  );
  return {
    ...parsed,
    timings: {
      model: streamed.model,
      ttftMs: streamed.ttftMs,
      generationMs: streamed.generationMs,
      contextChars: built.contextChars,
    },
  };
}
