import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  FilePlus2,
  FileUp,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { hubApi, type UploadProgressEvent } from '../api';
import type { HubCategory, HubDocument } from '../types';
import { parseUploadedFileContent } from '../../utils/docParser';
import { saveDemoDocument, clearDemoDocuments } from '../lib/demoStorage';
import {
  ALL_COUNTRIES,
  DEAL_STAGES,
  INDUSTRIES,
  ONE_CLOUD_HUB_TAXONOMY,
  ORG_TEAMS,
  SERVICE_LINES,
  getRequiredOwnershipModel,
} from '../../utils/taxonomy';
import {
  type BatchUploadItemStatus,
  createUploadIdempotencyKey,
  deriveTitleFromFileName,
  inferDocTypeFromExtension,
  runWithConcurrency,
  summarizeBatchUpload,
  validateUploadFile,
} from '../../utils/uploadQueue';

interface DocumentUploadProps {
  categories: HubCategory[];
  previewMode: boolean;
  onRequireSignIn: () => void;
  onUploaded: (doc: HubDocument) => void;
  onClearDemoDocs?: () => void;
  onOpenDocument?: (docId: number, mode?: 'doc-preview' | 'doc-details') => void;
  onCancel: () => void;
}

interface BatchUploadItem {
  id: string;
  idempotencyKey: string;
  file: File;
  title: string;
  ext: string;
  valid: boolean;
  status: BatchUploadItemStatus;
  percent: number;
  loaded: number;
  total: number;
  errorMessage?: string;
  createdDoc?: HubDocument;
  duplicateWarning?: {
    duplicateOfId: number;
    duplicateTitle: string;
    similarity: number;
  } | null;
}

const UPLOAD_CONCURRENCY = 3;

export const DocumentUpload: React.FC<DocumentUploadProps> = ({
  categories,
  previewMode,
  onRequireSignIn,
  onUploaded,
  onClearDemoDocs,
  onOpenDocument,
  onCancel,
}) => {
  const defaultTax = ONE_CLOUD_HUB_TAXONOMY[0];
  const fileInputRef = useRef<HTMLInputElement>(null);
  const addMoreInputRef = useRef<HTMLInputElement>(null);

  const [batchItems, setBatchItems] = useState<BatchUploadItem[]>([]);
  const [dragActive, setDragActive] = useState(false);

  // Single-file or text-only metadata fields
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const contentEditedManuallyRef = useRef(false);
  const [taxonomySlug, setTaxonomySlug] = useState<string>(defaultTax.slug);
  const [subcategory, setSubcategory] = useState<string>(defaultTax.subcategories[0]);
  const [serviceLine, setServiceLine] = useState<string>('Migration');
  const [industry, setIndustry] = useState<string>('Cross-Industry');
  const [country, setCountry] = useState<string>('Global');
  const [dealStage, setDealStage] = useState<string>('Discovery');
  const [ownerName, setOwnerName] = useState<string>('Ajay Samuel A');
  const [approverName, setApproverName] = useState<string>('Geraldine Viji Cruz Xavio');
  const [accessLevel, setAccessLevel] = useState<'public' | 'department' | 'private' | 'restricted'>('public');
  const [allowedDepartments, setAllowedDepartments] = useState<string[]>([defaultTax.defaultOwnerTeam]);
  const [tags, setTags] = useState('');
  const [autoClassify, setAutoClassify] = useState(true);
  const [submitForReview, setSubmitForReview] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [clearNotice, setClearNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Text-only upload result state (when uploading pasted text without files)
  const [textIdempotencyKey, setTextIdempotencyKey] = useState<string>(() => createUploadIdempotencyKey());
  const [textOnlyDoc, setTextOnlyDoc] = useState<HubDocument | null>(null);
  const [textOnlyDuplicate, setTextOnlyDuplicate] = useState<{
    duplicateOfId: number;
    duplicateTitle: string;
    similarity: number;
  } | null>(null);
  const [textOnlyProgress, setTextOnlyProgress] = useState<{
    phase: 'idle' | 'uploading' | 'processing' | 'error';
    percent: number;
    errorMessage?: string;
  }>({ phase: 'idle', percent: 0 });

  const isMultiFile = batchItems.length > 1;
  const hasFiles = batchItems.length > 0;

  const batchSummary = useMemo(() => summarizeBatchUpload(batchItems), [batchItems]);
  const hasCompletedOrFailed = batchSummary.succeeded > 0 || batchSummary.failed > 0;
  const retryableFailedItems = useMemo(
    () => batchItems.filter((item) => item.status === 'failed' && item.valid),
    [batchItems],
  );
  const pendingQueuedItems = useMemo(
    () => batchItems.filter((item) => item.status === 'queued' && item.valid),
    [batchItems],
  );

  const formatUploadBytes = (bytes: number) => {
    if (!bytes || bytes <= 0) return '0 B';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const snapshotFileInMemory = async (raw: File): Promise<{ file: File; buffer: ArrayBuffer | null }> => {
    try {
      const buf = await raw.arrayBuffer();
      const memFile = new File([buf], raw.name, {
        type: raw.type || 'application/octet-stream',
        lastModified: raw.lastModified || Date.now(),
      });
      (memFile as unknown as { _freshBuffer?: ArrayBuffer })._freshBuffer = buf;
      return { file: memFile, buffer: buf };
    } catch {
      return { file: raw, buffer: null };
    }
  };

  const addFilesToBatch = async (incoming: FileList | File[]) => {
    const pickedList = Array.from(incoming);
    if (pickedList.length === 0) return;

    setError(null);
    setTextOnlyDoc(null);
    setTextOnlyDuplicate(null);

    const nextItems: BatchUploadItem[] = [];
    for (let i = 0; i < pickedList.length; i++) {
      const rawFile = pickedList[i];
      const validation = validateUploadFile({ name: rawFile.name, size: rawFile.size });
      const derivedTitle = deriveTitleFromFileName(rawFile.name);
      // Snapshot bytes into RAM immediately so OS/Word/OneDrive file locks or timestamps
      // never cause Chromium net::ERR_UPLOAD_FILE_CHANGED during initial upload or retry.
      const { file: stableFile } = validation.valid
        ? await snapshotFileInMemory(rawFile)
        : { file: rawFile };

      nextItems.push({
        id: `${Date.now()}-${i}-${Math.random().toString(36).slice(2, 8)}`,
        idempotencyKey: createUploadIdempotencyKey(),
        file: stableFile,
        title: derivedTitle,
        ext: validation.ext || 'file',
        valid: validation.valid,
        status: validation.valid ? 'queued' : 'failed',
        percent: 0,
        loaded: 0,
        total: stableFile.size,
        errorMessage: validation.error,
      });
    }

    const existingKeys = new Set(
      batchItems
        .filter((item) => item.status === 'queued')
        .map((item) => `${item.file.name}::${item.file.size}`),
    );
    const filteredNew = nextItems.filter(
      (item) => !existingKeys.has(`${item.file.name}::${item.file.size}`),
    );
    const predictedMergedLength = batchItems.length + filteredNew.length;
    if (predictedMergedLength === 1 && filteredNew[0]?.valid && !title) {
      setTitle(filteredNew[0].title);
    }

    setBatchItems((prev) => {
      const prevKeys = new Set(
        prev
          .filter((item) => item.status === 'queued')
          .map((item) => `${item.file.name}::${item.file.size}`),
      );
      const uniqueNew = nextItems.filter(
        (item) => !prevKeys.has(`${item.file.name}::${item.file.size}`),
      );
      return [...prev, ...uniqueNew];
    });

    // In local previewMode (no server extraction), pre-parse single files for browser preview.
    // In authenticated mode, the server performs authoritative full extraction on upload,
    // avoiding huge redundant text fields in multipart FormData.
    if (
      previewMode &&
      batchItems.length === 0 &&
      nextItems.length === 1 &&
      nextItems[0].valid
    ) {
      const single = nextItems[0].file;
      try {
        const parsed = await parseUploadedFileContent(single);
        if (parsed.content && !contentEditedManuallyRef.current) {
          setContent(parsed.content);
        }
        if (parsed.title) setTitle(parsed.title);
      } catch {
        // server-side or upload-time extraction will handle full text
      }
    }
  };

  const updateBatchItem = (id: string, patch: Partial<BatchUploadItem>) => {
    setBatchItems((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  };

  const removeBatchItem = (id: string) => {
    setBatchItems((prev) => prev.filter((item) => item.id !== id));
  };

  const clearQueue = () => {
    if (submitting) return;
    setBatchItems([]);
    setTitle('');
    setContent('');
    contentEditedManuallyRef.current = false;
    setError(null);
    setTextOnlyDoc(null);
    setTextOnlyDuplicate(null);
    setTextIdempotencyKey(createUploadIdempotencyKey());
  };

  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  const handleClearDemoFiles = async () => {
    setConfirmClearOpen(false);
    setClearing(true);
    try {
      await clearDemoDocuments();
      onClearDemoDocs?.();
      setClearNotice('All uploaded demo documents have been cleared from browser storage.');
      setTimeout(() => setClearNotice(null), 4000);
    } catch (err) {
      console.warn('Failed clearing demo docs:', err);
    } finally {
      setClearing(false);
    }
  };

  const activeTax = useMemo(
    () => ONE_CLOUD_HUB_TAXONOMY.find((t) => t.slug === taxonomySlug) ?? ONE_CLOUD_HUB_TAXONOMY[0],
    [taxonomySlug],
  );

  const ownershipRule = useMemo(
    () => getRequiredOwnershipModel(taxonomySlug, subcategory),
    [taxonomySlug, subcategory],
  );

  const handleTaxonomyChange = (nextSlug: string) => {
    setTaxonomySlug(nextSlug);
    const nextTax = ONE_CLOUD_HUB_TAXONOMY.find((t) => t.slug === nextSlug);
    const nextSub = nextTax?.subcategories[0] ?? '';
    setSubcategory(nextSub);
    const rule = getRequiredOwnershipModel(nextSlug, nextSub);
    if (rule.ownerTeam === 'Legal') setOwnerName('Iyda Mol');
    else if (rule.ownerTeam === 'Finance') setOwnerName('Sivakumar Kalyanaraman');
    else setOwnerName('Ajay Samuel A');
  };

  const handleSubcategoryChange = (nextSub: string) => {
    setSubcategory(nextSub);
    const rule = getRequiredOwnershipModel(taxonomySlug, nextSub);
    if (rule.ownerTeam === 'Legal') setOwnerName('Iyda Mol');
    else if (rule.ownerTeam === 'Finance') setOwnerName('Sivakumar Kalyanaraman');
    else setOwnerName('Ajay Samuel A');
  };

  const uploadSingleItem = async (item: BatchUploadItem, useSingleFormOverrides: boolean) => {
    const effectiveTitle = (useSingleFormOverrides && title.trim() ? title.trim() : item.title.trim()) || item.file.name;
    const inferredDocType = inferDocTypeFromExtension(item.ext);

    updateBatchItem(item.id, {
      status: 'uploading',
      percent: 0,
      loaded: 0,
      total: item.file.size,
      errorMessage: undefined,
    });

    try {
      let created: HubDocument;
      let duplicate: { duplicateOfId: number; duplicateTitle: string; similarity: number } | null = null;
      let parsedMeta: NonNullable<Parameters<typeof saveDemoDocument>[2]> = {};
      let fileBuffer: ArrayBuffer | null =
        (item.file as unknown as { _freshBuffer?: ArrayBuffer })._freshBuffer ?? null;

      if (previewMode) {
        updateBatchItem(item.id, {
          status: 'processing',
          percent: 100,
          loaded: item.file.size,
          total: item.file.size,
        });
        fileBuffer = fileBuffer || (await item.file.arrayBuffer().catch(() => null));
        let extractedBody = useSingleFormOverrides ? content.trim() : '';
        if (fileBuffer) {
          try {
            const parsed = await parseUploadedFileContent(
              new File([fileBuffer], item.file.name, { type: item.file.type }),
            );
            if (!extractedBody && parsed.content) extractedBody = parsed.content;
            parsedMeta = {
              sheets: parsed.sheets,
              htmlContent: parsed.htmlContent,
              slides: parsed.slides,
            };
          } catch {
            // ignore
          }
        }
        created = {
          id: Date.now() + Math.floor(Math.random() * 10000),
          title: effectiveTitle,
          fileName: item.file.name,
          mimeType: item.file.type || 'application/octet-stream',
          fileSize: item.file.size,
          folder: `/${activeTax.name}/${subcategory || 'General'}`,
          categoryId: null,
          subcategory,
          serviceLine,
          dealStage,
          sourceApp: 'Upload',
          sourceUrl: '',
          country,
          industry,
          department: ownershipRule.ownerTeam,
          docType: inferredDocType,
          ownerUid: 'guest-user',
          ownerName: ownerName.trim(),
          ownerTeam: ownershipRule.ownerTeam,
          reviewerName: ownershipRule.reviewerTeam,
          reviewerTeam: ownershipRule.reviewerTeam,
          approverName: approverName.trim() || 'Geraldine Viji Cruz Xavio',
          status: submitForReview ? 'in_review' : 'draft',
          accessLevel,
          allowedDepartments:
            accessLevel === 'department' && allowedDepartments.length > 0
              ? allowedDepartments
              : [ownershipRule.ownerTeam],
          summary: extractedBody
            ? extractedBody.slice(0, 240)
            : `Governed asset uploaded by ${ownerName.trim()}.`,
          content:
            extractedBody ||
            `# ${effectiveTitle}\n\nUploaded file content successfully parsed and indexed into 1CH ATLAS.`,
          currentVersion: 1,
          reviewFrequency: '90 days',
          lastPublishedAt: null,
          isOutdated: false,
          verificationStatus: 'unverified',
          verifiedAt: null,
          verifiedByName: undefined,
          nextReviewDate: new Date(Date.now() + 90 * 86400000).toISOString().split('T')[0],
          viewCount: 1,
          downloadCount: 0,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          tags: tags.trim()
            ? [
                ...tags.split(',').map((t) => t.trim()).filter(Boolean),
                'demo-upload',
                submitForReview ? 'in_review' : 'draft',
              ]
            : ['demo-upload', submitForReview ? 'in_review' : 'draft'],
          duplicateOfId: null,
          assetKey: `upload-${Date.now()}-${item.id}`,
          masterAssetId: null,
          isLocalized: false,
          isAuthorizedLocalization: true,
          migrationStatus: 'active',
        };
      } else {
        const matchedCat = categories.find((c) => c.slug === taxonomySlug);
        const cachedBuf = (item.file as unknown as { _freshBuffer?: ArrayBuffer })._freshBuffer;
        let uploadFile = item.file;
        if (!cachedBuf) {
          const snapped = await snapshotFileInMemory(item.file);
          uploadFile = snapped.file;
        }
        const fd = new FormData();
        fd.append('file', uploadFile);
        fd.append('title', effectiveTitle);
        if (useSingleFormOverrides && contentEditedManuallyRef.current && content.trim()) {
          fd.append('content', content.trim());
        }
        fd.append('folder', `/${activeTax.name}/${subcategory || 'General'}`);
        if (matchedCat) fd.append('categoryId', String(matchedCat.id));
        fd.append('subcategory', subcategory);
        fd.append('serviceLine', serviceLine);
        fd.append('dealStage', dealStage);
        fd.append('department', ownershipRule.ownerTeam);
        fd.append('country', country);
        fd.append('industry', industry);
        fd.append('docType', inferredDocType);
        fd.append('ownerName', ownerName.trim());
        fd.append('reviewerName', ownershipRule.reviewerTeam);
        fd.append('approverName', approverName.trim() || 'Geraldine Viji Cruz Xavio');
        fd.append('accessLevel', accessLevel);
        fd.append(
          'allowedDepartments',
          JSON.stringify(
            accessLevel === 'department' && allowedDepartments.length > 0
              ? allowedDepartments
              : [ownershipRule.ownerTeam],
          ),
        );
        if (tags.trim()) fd.append('tags', tags.trim());
        fd.append('autoClassify', String(autoClassify));
        fd.append('submitForReview', String(submitForReview));
        fd.append('idempotencyKey', item.idempotencyKey);

        const res = await hubApi.uploadDocument(fd, {
          onProgress: (evt: UploadProgressEvent) => {
            updateBatchItem(item.id, {
              status: evt.phase === 'processing' ? 'processing' : 'uploading',
              percent: evt.percent,
              loaded: evt.loaded,
              total: evt.total || item.file.size,
            });
          },
        });
        if (!res?.document || typeof res.document.id !== 'number') {
          throw new Error('Upload completed without a valid document record. Please retry.');
        }
        created = res.document;
        duplicate = res.duplicate;
      }

      if (previewMode) {
        await saveDemoDocument(created, fileBuffer ? fileBuffer.slice(0) : null, parsedMeta).catch(() => {});
      }
      if (created && typeof created.id === 'number') {
        onUploaded(created);
      }

      updateBatchItem(item.id, {
        status: 'done',
        percent: 100,
        loaded: item.file.size,
        total: item.file.size,
        createdDoc: created,
        duplicateWarning: duplicate,
        errorMessage: undefined,
      });
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Document upload failed. Please try again.';
      updateBatchItem(item.id, {
        status: 'failed',
        errorMessage: msg,
      });
      throw err;
    }
  };

  const executeBatchUpload = async (onlyIds?: Set<string>) => {
    if (!ownerName.trim()) {
      setError('An accountable Content Owner is mandatory for all governed assets.');
      return;
    }

    const targets = batchItems.filter((item) => {
      if (!item.valid) return false;
      if (onlyIds) return onlyIds.has(item.id);
      return item.status === 'queued' || item.status === 'failed';
    });

    if (targets.length === 0) {
      setError('No valid pending files to upload. Add supported files or remove failed items.');
      return;
    }

    setError(null);
    setSubmitting(true);
    const useSingleFormOverrides = batchItems.length === 1;

    try {
      await runWithConcurrency(targets, UPLOAD_CONCURRENCY, async (item) => {
        await uploadSingleItem(item, useSingleFormOverrides);
      });
    } finally {
      setSubmitting(false);
    }
  };

  const executeTextOnlyUpload = async () => {
    if (!content.trim()) {
      setError('Please attach one or more files, or enter document content before submitting.');
      return;
    }
    if (!title.trim()) {
      setError('Please enter an Asset Name for this governed asset.');
      return;
    }
    if (!ownerName.trim()) {
      setError('An accountable Content Owner is mandatory for all governed assets.');
      return;
    }

    setSubmitting(true);
    setError(null);
    setTextOnlyDoc(null);
    setTextOnlyDuplicate(null);
    setTextOnlyProgress({ phase: 'uploading', percent: 0 });

    try {
      let created: HubDocument;
      if (previewMode) {
        setTextOnlyProgress({ phase: 'processing', percent: 100 });
        created = {
          id: Date.now(),
          title: title.trim(),
          fileName: `${title.trim()}.md`,
          mimeType: 'text/markdown',
          fileSize: content.length,
          folder: `/${activeTax.name}/${subcategory || 'General'}`,
          categoryId: null,
          subcategory,
          serviceLine,
          dealStage,
          sourceApp: 'Upload',
          sourceUrl: '',
          country,
          industry,
          department: ownershipRule.ownerTeam,
          docType: 'document',
          ownerUid: 'guest-user',
          ownerName: ownerName.trim(),
          ownerTeam: ownershipRule.ownerTeam,
          reviewerName: ownershipRule.reviewerTeam,
          reviewerTeam: ownershipRule.reviewerTeam,
          approverName: approverName.trim() || 'Geraldine Viji Cruz Xavio',
          status: submitForReview ? 'in_review' : 'draft',
          accessLevel,
          allowedDepartments:
            accessLevel === 'department' && allowedDepartments.length > 0
              ? allowedDepartments
              : [ownershipRule.ownerTeam],
          summary: content.trim().slice(0, 240),
          content: content.trim(),
          currentVersion: 1,
          reviewFrequency: '90 days',
          lastPublishedAt: null,
          isOutdated: false,
          verificationStatus: 'unverified',
          verifiedAt: null,
          nextReviewDate: new Date(Date.now() + 90 * 86400000).toISOString().split('T')[0],
          viewCount: 1,
          downloadCount: 0,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          tags: tags.trim() ? [...tags.split(',').map((t) => t.trim()).filter(Boolean), 'demo-upload'] : ['demo-upload'],
          duplicateOfId: null,
          assetKey: `upload-${Date.now()}`,
          masterAssetId: null,
          isLocalized: false,
          isAuthorizedLocalization: true,
          migrationStatus: 'active',
        };
      } else {
        const matchedCat = categories.find((c) => c.slug === taxonomySlug);
        const fd = new FormData();
        fd.append('title', title.trim());
        fd.append('content', content.trim());
        fd.append('folder', `/${activeTax.name}/${subcategory || 'General'}`);
        if (matchedCat) fd.append('categoryId', String(matchedCat.id));
        fd.append('subcategory', subcategory);
        fd.append('serviceLine', serviceLine);
        fd.append('dealStage', dealStage);
        fd.append('department', ownershipRule.ownerTeam);
        fd.append('country', country);
        fd.append('industry', industry);
        fd.append('docType', 'document');
        fd.append('ownerName', ownerName.trim());
        fd.append('reviewerName', ownershipRule.reviewerTeam);
        fd.append('approverName', approverName.trim() || 'Geraldine Viji Cruz Xavio');
        fd.append('accessLevel', accessLevel);
        fd.append(
          'allowedDepartments',
          JSON.stringify(
            accessLevel === 'department' && allowedDepartments.length > 0
              ? allowedDepartments
              : [ownershipRule.ownerTeam],
          ),
        );
        if (tags.trim()) fd.append('tags', tags.trim());
        fd.append('autoClassify', String(autoClassify));
        fd.append('submitForReview', String(submitForReview));
        fd.append('idempotencyKey', textIdempotencyKey);

        const res = await hubApi.uploadDocument(fd, {
          onProgress: (evt) => {
            setTextOnlyProgress({
              phase: evt.phase === 'processing' ? 'processing' : 'uploading',
              percent: evt.percent,
            });
          },
        });
        if (!res?.document || typeof res.document.id !== 'number') {
          throw new Error('Upload completed without a valid document record. Please retry.');
        }
        created = res.document;
        if (res.duplicate) setTextOnlyDuplicate(res.duplicate);
      }

      setTextOnlyProgress({ phase: 'idle', percent: 100 });
      setTextOnlyDoc(created);
      setTextIdempotencyKey(createUploadIdempotencyKey());
      if (previewMode) {
        await saveDemoDocument(created, null, {}).catch(() => {});
      }
      if (created && typeof created.id === 'number') {
        onUploaded(created);
      }
    } catch (err) {
      const msg = err instanceof Error && err.message ? err.message : 'Document upload failed.';
      setTextOnlyProgress({ phase: 'error', percent: 0, errorMessage: msg });
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (hasFiles) {
      await executeBatchUpload();
    } else {
      await executeTextOnlyUpload();
    }
  };

  const handleRetryFailed = () => {
    const ids = new Set(retryableFailedItems.map((i) => i.id));
    if (ids.size > 0) {
      void executeBatchUpload(ids);
    }
  };

  const handleRetrySingle = (id: string) => {
    void executeBatchUpload(new Set([id]));
  };

  const uploadableCount = pendingQueuedItems.length + retryableFailedItems.length;

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-1.5 text-xs text-neutral-500 hover:text-black cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
            <span>Back to Knowledge Library</span>
          </button>
          {!confirmClearOpen ? (
            <button
              type="button"
              onClick={() => setConfirmClearOpen(true)}
              disabled={clearing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-neutral-200 bg-white hover:bg-red-50 hover:text-red-600 hover:border-red-200 text-xs text-neutral-600 font-medium transition-colors cursor-pointer whitespace-nowrap"
              title="Reset and clear all uploaded files from browser storage"
            >
              <Trash2 className="w-3.5 h-3.5 shrink-0" />
              <span>{clearing ? 'Clearing...' : 'Clear uploaded demo files'}</span>
            </button>
          ) : (
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800">
              <span className="font-medium">Clear browser demo uploads?</span>
              <button
                type="button"
                disabled={clearing}
                onClick={() => void handleClearDemoFiles()}
                className="px-2.5 py-1 rounded-md bg-red-600 hover:bg-red-700 text-white font-semibold cursor-pointer disabled:opacity-60"
              >
                {clearing ? 'Clearing...' : 'Confirm'}
              </button>
              <button
                type="button"
                disabled={clearing}
                onClick={() => setConfirmClearOpen(false)}
                className="px-2 py-1 rounded-md bg-white border border-red-200 hover:bg-red-100 text-red-700 font-medium cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
        <h1 className="text-2xl font-normal tracking-[-0.02em] text-black">
          Upload Governed Knowledge Assets
        </h1>
        <p className="text-xs text-neutral-500 mt-1.5 leading-relaxed">
          Upload one or multiple files at once (PPTX/PPT, DOCX/DOC, XLSX/XLS/CSV, PDF, Markdown, TXT, JSON, PNG/JPG/WEBP). New uploads enter as Draft or In Review — never published until formal approval completes, with a mandatory 90-day quarterly review cycle.
        </p>
        {previewMode && (
          <div className="mt-3 px-3.5 py-2.5 rounded-xl bg-[#EEF0FF] border border-[#5B5BF5]/25 flex flex-wrap items-center justify-between gap-2 text-xs text-[#3B3BC4]">
            <span>Preview mode stores uploaded files in browser storage only.</span>
            <button
              type="button"
              onClick={onRequireSignIn}
              className="px-3 py-1 rounded-lg bg-[#5B5BF5] hover:bg-[#4C4CDE] text-white font-medium cursor-pointer whitespace-nowrap"
            >
              Sign in for Governance Sync
            </button>
          </div>
        )}
      </div>

      {clearNotice && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start justify-between gap-3 leading-relaxed">
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <CheckCircle2 className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <span className="break-words">{clearNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setClearNotice(null)}
            aria-label="Dismiss notice"
            className="p-1 rounded-lg text-amber-700 hover:text-amber-900 hover:bg-amber-100 shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Batch Upload Completion Summary Banner */}
      {hasFiles && hasCompletedOrFailed && batchSummary.finished && (
        <div
          role="status"
          aria-live="polite"
          data-testid="batch-upload-summary"
          className={`rounded-2xl border p-5 space-y-3 ${
            batchSummary.failed === 0
              ? 'bg-emerald-50 border-emerald-600/30'
              : batchSummary.succeeded > 0
                ? 'bg-amber-50 border-amber-300'
                : 'bg-red-50 border-red-200'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3 min-w-0 flex-1">
              {batchSummary.failed === 0 ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle
                  className={`w-5 h-5 shrink-0 mt-0.5 ${
                    batchSummary.succeeded > 0 ? 'text-amber-600' : 'text-red-600'
                  }`}
                />
              )}
              <div className="min-w-0 flex-1 space-y-1">
                <p
                  className={`text-sm font-semibold leading-snug ${
                    batchSummary.failed === 0
                      ? 'text-emerald-900'
                      : batchSummary.succeeded > 0
                        ? 'text-amber-950'
                        : 'text-red-900'
                  }`}
                >
                  {batchSummary.label}
                </p>
                <p
                  className={`text-xs leading-relaxed ${
                    batchSummary.failed === 0
                      ? 'text-emerald-700'
                      : batchSummary.succeeded > 0
                        ? 'text-amber-800'
                        : 'text-red-700'
                  }`}
                >
                  {batchSummary.succeeded > 0
                    ? `Uploaded assets are saved under ${ownerName} (${ownershipRule.ownerTeam}) as ${submitForReview ? 'In Review' : 'Draft'}.`
                    : 'Resolve the file errors below or retry failed items.'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {retryableFailedItems.length > 0 && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleRetryFailed}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-medium cursor-pointer whitespace-nowrap disabled:opacity-50"
                >
                  <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                  <span>Retry Failed ({retryableFailedItems.length})</span>
                </button>
              )}
              <button
                type="button"
                onClick={onCancel}
                className="px-3.5 py-1.5 rounded-lg border border-black/15 bg-white hover:bg-slate-50 text-slate-900 text-xs font-medium cursor-pointer whitespace-nowrap"
              >
                Return to Library
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Text-only upload success banner */}
      {textOnlyDoc && (
        <div className="bg-emerald-50 rounded-2xl border border-emerald-600/30 p-5 space-y-3.5">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div className="flex items-start gap-3 min-w-0 flex-1">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-emerald-900 text-sm font-semibold leading-snug break-words">
                  {textOnlyDoc.title} uploaded successfully — now in {submitForReview ? 'In Review' : 'Draft'}.
                </p>
                <p className="text-xs text-emerald-700 leading-relaxed">
                  Owner: {textOnlyDoc.ownerName} ({textOnlyDoc.ownerTeam}) · Version v{textOnlyDoc.currentVersion}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0 sm:pt-0.5">
              {onOpenDocument && (
                <button
                  type="button"
                  onClick={() => onOpenDocument(textOnlyDoc.id, 'doc-preview')}
                  className="px-3.5 py-1.5 rounded-lg bg-[#5B5BF5] hover:bg-[#4C4CDE] text-white text-xs font-medium cursor-pointer shadow-xs whitespace-nowrap"
                >
                  Preview Document →
                </button>
              )}
              <button
                type="button"
                onClick={onCancel}
                className="px-3.5 py-1.5 rounded-lg border border-emerald-300 bg-white hover:bg-emerald-100 text-emerald-900 text-xs font-medium cursor-pointer whitespace-nowrap"
              >
                Return to Library
              </button>
            </div>
          </div>
          {textOnlyDuplicate && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2.5 leading-relaxed">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
              <span className="min-w-0 flex-1 break-words">
                Potential duplicate detected ({Math.round(textOnlyDuplicate.similarity * 100)}% overlap with &ldquo;
                {textOnlyDuplicate.duplicateTitle}&rdquo;). Reviewers have been flagged.
              </span>
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-start justify-between gap-3 leading-relaxed">
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            <span className="break-words">{error}</span>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Dismiss error"
            className="p-1 rounded-lg text-red-600 hover:text-red-800 hover:bg-red-100 shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <form onSubmit={handleSubmit} className="bg-white rounded-2xl border border-black/10 p-6 md:p-8 space-y-6">
        {/* Multi-File Dropzone & Per-File Queue */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="block text-xs font-medium text-neutral-700">
              Attach Files (PPTX/PPT, PDF, DOCX/DOC, XLSX/XLS/CSV, Markdown, TXT, JSON, Images — up to 25 MB each · Multi-file supported)
            </label>
            {hasFiles && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => addMoreInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-indigo-200 bg-indigo-50/50 hover:bg-indigo-100/70 text-[#4C4CDE] text-[11px] font-medium cursor-pointer disabled:opacity-50"
                >
                  <FilePlus2 className="w-3.5 h-3.5" />
                  <span>Add more files</span>
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={clearQueue}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 text-[11px] font-medium cursor-pointer disabled:opacity-50"
                >
                  <span>Clear list</span>
                </button>
                <input
                  ref={addMoreInputRef}
                  type="file"
                  multiple
                  accept=".docx,.doc,.pdf,.pptx,.ppt,.xlsx,.xls,.csv,.md,.txt,.json,.png,.jpg,.jpeg,.webp"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files) void addFilesToBatch(e.target.files);
                    e.target.value = '';
                  }}
                />
              </div>
            )}
          </div>

          {/* Drag-and-drop zone (always supports dropping multiple files) */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              if (e.dataTransfer.files?.length) {
                void addFilesToBatch(e.dataTransfer.files);
              }
            }}
            className={`flex flex-col items-center justify-center border-2 border-dashed rounded-xl transition-colors cursor-pointer relative ${
              hasFiles ? 'p-5' : 'p-8'
            } ${
              dragActive
                ? 'border-[#5B5BF5] bg-[#EEF0FF]/70'
                : 'border-indigo-300 bg-indigo-50/20 hover:bg-indigo-50/50'
            }`}
          >
            <Upload className={`${hasFiles ? 'w-5 h-5 mb-1.5' : 'w-6 h-6 mb-2'} text-[#5B5BF5]`} />
            <span className="text-xs font-semibold text-slate-900">
              {hasFiles
                ? 'Drop additional files here, or click to add more to this batch'
                : 'Drag and drop one or multiple files here, or click to browse'}
            </span>
            <span className="text-[11px] text-slate-500 mt-1">
              Supports .docx, .doc, .pdf, .pptx, .ppt, .xlsx, .xls, .csv, .md, .txt, .json &amp; images · Up to 25 MB per file · Uploads up to {UPLOAD_CONCURRENCY} files concurrently
            </span>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              aria-label="Select files to upload"
              accept=".docx,.doc,.pdf,.pptx,.ppt,.xlsx,.xls,.csv,.md,.txt,.json,.png,.jpg,.jpeg,.webp"
              className="absolute inset-0 opacity-0 cursor-pointer"
              onChange={(e) => {
                if (e.target.files) void addFilesToBatch(e.target.files);
                e.target.value = '';
              }}
            />
          </div>

          {/* Per-File Upload Queue & Real Progress Bars */}
          {hasFiles && (
            <div className="space-y-2.5 pt-1" data-testid="upload-file-queue">
              <div className="flex items-center justify-between text-[11px] text-slate-500 px-0.5">
                <span className="font-medium text-slate-700">
                  Selected files ({batchItems.length})
                  {submitting && ` · ${batchSummary.label}`}
                </span>
                <span className="tabular-nums">
                  {batchSummary.succeeded} uploaded · {batchSummary.inFlight} active · {batchSummary.queued} queued
                  {batchSummary.failed > 0 ? ` · ${batchSummary.failed} failed` : ''}
                </span>
              </div>

              {isMultiFile && pendingQueuedItems.length > 0 && (
                <div className="rounded-lg border border-indigo-200 bg-indigo-50/45 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-700">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#4C4CDE] shrink-0" />
                    <span className="font-semibold text-slate-900">
                      Applied to all {pendingQueuedItems.length} queued files:
                    </span>
                    <span>Owner: {ownerName}</span>
                    <span aria-hidden="true">·</span>
                    <span>Approver: {approverName}</span>
                    <span aria-hidden="true">·</span>
                    <span className="capitalize">Access: {accessLevel}</span>
                    <span aria-hidden="true">·</span>
                    <span>{submitForReview ? 'Submit for review' : 'Save as draft'}</span>
                  </div>
                </div>
              )}

              <div className="space-y-2">
                {batchItems.map((item) => {
                  const isBusy = item.status === 'uploading' || item.status === 'processing';
                  const badgeColors =
                    item.ext === 'pptx' || item.ext === 'ppt'
                      ? 'bg-orange-600'
                      : item.ext === 'xlsx' || item.ext === 'xls'
                        ? 'bg-emerald-600'
                        : item.ext === 'pdf'
                          ? 'bg-rose-600'
                          : 'bg-[#5B5BF5]';

                  return (
                    <div
                      key={item.id}
                      data-testid={`upload-item-${item.ext}`}
                      className={`p-3.5 rounded-xl border space-y-2 transition-colors ${
                        item.status === 'done'
                          ? 'border-emerald-200 bg-emerald-50/40'
                          : item.status === 'failed'
                            ? 'border-red-200 bg-red-50/50'
                            : isBusy
                              ? 'border-[#5B5BF5]/35 bg-[#EEF2FF]/45'
                              : 'border-slate-200 bg-[#FAFBFD]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0 flex-1">
                          <div
                            className={`w-9 h-9 rounded-lg ${badgeColors} text-white flex items-center justify-center font-bold text-[10px] uppercase shrink-0 mt-0.5`}
                          >
                            {item.ext.slice(0, 4)}
                          </div>
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="text-xs font-semibold text-slate-900 truncate max-w-full">
                                {item.file.name}
                              </p>
                              <span className="text-[10px] text-slate-500 tabular-nums shrink-0">
                                {formatUploadBytes(item.file.size)}
                              </span>
                            </div>

                            {isMultiFile && item.status === 'queued' && (
                              <input
                                type="text"
                                value={item.title}
                                onChange={(e) => updateBatchItem(item.id, { title: e.target.value })}
                                aria-label={`Asset name for ${item.file.name}`}
                                placeholder="Asset title"
                                className="w-full max-w-md px-2.5 py-1 rounded-md border border-slate-200 bg-white text-[11px] text-slate-800 focus:outline-none focus:border-[#5B5BF5]"
                              />
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {/* Per-file status badge */}
                          {item.status === 'queued' && (
                            <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[10px] font-semibold">
                              Queued
                            </span>
                          )}
                          {item.status === 'uploading' && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#EEF0FF] text-[#4C4CDE] text-[10px] font-semibold tabular-nums">
                              <Loader2 className="w-3 h-3 animate-spin" />
                              <span>Uploading {item.percent}%</span>
                            </span>
                          )}
                          {item.status === 'processing' && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#EEF0FF] text-[#4C4CDE] text-[10px] font-semibold">
                              <Loader2 className="w-3 h-3 animate-spin" />
                              <span>Processing...</span>
                            </span>
                          )}
                          {item.status === 'done' && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[10px] font-semibold">
                              <CheckCircle2 className="w-3 h-3" />
                              <span>Uploaded</span>
                            </span>
                          )}
                          {item.status === 'failed' && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-red-100 text-red-700 text-[10px] font-semibold">
                              <AlertTriangle className="w-3 h-3" />
                              <span>Failed</span>
                            </span>
                          )}

                          {item.status === 'done' && item.createdDoc && onOpenDocument && (
                            <button
                              type="button"
                              onClick={() => onOpenDocument(item.createdDoc!.id, 'doc-preview')}
                              className="px-2.5 py-1 rounded-lg bg-[#5B5BF5] hover:bg-[#4C4CDE] text-white text-[11px] font-medium cursor-pointer whitespace-nowrap"
                            >
                              Preview →
                            </button>
                          )}

                          {item.status === 'failed' && item.valid && (
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => handleRetrySingle(item.id)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[11px] font-medium cursor-pointer disabled:opacity-50"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Retry</span>
                            </button>
                          )}

                          {!isBusy && (
                            <button
                              type="button"
                              onClick={() => removeBatchItem(item.id)}
                              aria-label={`Remove ${item.file.name}`}
                              className="p-1 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Real per-file XHR progress bar */}
                      {(item.status === 'uploading' || item.status === 'processing' || item.status === 'done') && (
                        <div className="space-y-1">
                          <div
                            role="progressbar"
                            aria-label={`Upload progress for ${item.file.name}`}
                            aria-valuenow={item.percent}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            className="w-full h-1.5 rounded-full bg-white border border-slate-200/80 overflow-hidden"
                          >
                            <div
                              className={`h-full rounded-full transition-[width] duration-150 ease-out ${
                                item.status === 'done'
                                  ? 'bg-emerald-500'
                                  : item.status === 'processing'
                                    ? 'bg-[#5B5BF5] animate-pulse'
                                    : 'bg-[#5B5BF5]'
                              }`}
                              style={{ width: `${item.percent}%` }}
                            />
                          </div>
                          <div className="flex items-center justify-between text-[10px] text-slate-500 tabular-nums">
                            <span>
                              {item.status === 'uploading'
                                ? `Sending bytes (${formatUploadBytes(item.loaded)} / ${formatUploadBytes(item.total)})`
                                : item.status === 'processing'
                                  ? '100% uploaded · Extracting text, classifying & indexing on server...'
                                  : `Indexed as "${item.createdDoc?.title || item.title}" (v${item.createdDoc?.currentVersion ?? 1})`}
                            </span>
                            <span className="font-medium">{item.percent}%</span>
                          </div>
                        </div>
                      )}

                      {item.status === 'failed' && item.errorMessage && (
                        <p className="text-[11px] text-red-700 leading-snug break-words">
                          {item.errorMessage}
                        </p>
                      )}

                      {item.duplicateWarning && (
                        <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                          Potential duplicate ({Math.round(item.duplicateWarning.similarity * 100)}% overlap with &ldquo;
                          {item.duplicateWarning.duplicateTitle}&rdquo;).
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Single-File / Text-Only Title & Body Fields */}
        {!isMultiFile && (
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                Asset Name {!hasFiles ? '*' : '(optional override)'}
              </label>
              <input
                type="text"
                required={!hasFiles}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Data Lake Solution Pitch Deck — 2026 Q4"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#f4f2f1] border border-black/10 text-sm text-black focus:outline-none focus:bg-white focus:border-black"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                Document Content / Executive Talking Points
              </label>
              <textarea
                rows={4}
                value={content}
                onChange={(e) => {
                  contentEditedManuallyRef.current = e.target.value.trim().length > 0;
                  setContent(e.target.value);
                }}
                placeholder="Paste pitch deck overview, case study metrics, NDA clause summary, or leave blank when uploading files..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#f4f2f1] border border-black/10 text-sm text-black focus:outline-none focus:bg-white focus:border-black"
              />
            </div>
          </div>
        )}

        {/* Text-only progress indicator */}
        {!hasFiles &&
          (textOnlyProgress.phase === 'uploading' || textOnlyProgress.phase === 'processing') && (
            <div
              role="status"
              aria-live="polite"
              className="p-4 rounded-xl border bg-[#EEF2FF]/60 border-[#5B5BF5]/25 space-y-2"
            >
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-2 font-semibold text-slate-900">
                  <Loader2 className="w-4 h-4 text-[#5B5BF5] animate-spin" />
                  <span>
                    {textOnlyProgress.phase === 'processing'
                      ? 'Processing on server...'
                      : `Uploading document... ${textOnlyProgress.percent}%`}
                  </span>
                </span>
                <span className="tabular-nums text-[#4C4CDE] font-semibold">
                  {textOnlyProgress.percent}%
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-white overflow-hidden">
                <div
                  className="h-full bg-[#5B5BF5] transition-[width] duration-150"
                  style={{ width: `${textOnlyProgress.percent}%` }}
                />
              </div>
            </div>
          )}

        {/* 1CloudHub Taxonomy & Structured Metadata (applies to batch) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-5 border-t border-black/10">
          {isMultiFile && (
            <div className="sm:col-span-2 lg:col-span-3">
              <p className="text-[11px] text-slate-500">
                Shared governance metadata below will be applied to all files in this batch (each file keeps its own asset title and automatic format detection).
              </p>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-neutral-700 mb-1.5">
              Content Category (A–F)
            </label>
            <select
              value={taxonomySlug}
              onChange={(e) => handleTaxonomyChange(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-black/15 text-xs text-black bg-white"
            >
              {ONE_CLOUD_HUB_TAXONOMY.map((t) => (
                <option key={t.slug} value={t.slug}>
                  {t.code}. {t.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-700 mb-1.5">Subcategory</label>
            <select
              value={subcategory}
              onChange={(e) => handleSubcategoryChange(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-black/15 text-xs text-black bg-white"
            >
              {activeTax.subcategories.map((sub) => (
                <option key={sub} value={sub}>
                  {sub}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-700 mb-1.5">Service Line</label>
            <select
              value={serviceLine}
              onChange={(e) => setServiceLine(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-black/15 text-xs text-black bg-white"
            >
              {SERVICE_LINES.map((sl) => (
                <option key={sl} value={sl}>
                  {sl}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-700 mb-1.5">Industry</label>
            <select
              value={industry}
              onChange={(e) => setIndustry(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-black/15 text-xs text-black bg-white"
            >
              {INDUSTRIES.map((ind) => (
                <option key={ind} value={ind}>
                  {ind}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-700 mb-1.5">Country / Region</label>
            <select
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-black/15 text-xs text-black bg-white"
            >
              {ALL_COUNTRIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-700 mb-1.5">Deal Stage</label>
            <select
              value={dealStage}
              onChange={(e) => setDealStage(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-black/15 text-xs text-black bg-white"
            >
              {DEAL_STAGES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-700 mb-1.5">
              Accountable Owner *
            </label>
            <input
              type="text"
              required
              value={ownerName}
              onChange={(e) => setOwnerName(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-black/15 text-xs text-black bg-white"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-700 mb-1.5">
              Accountable Approver
            </label>
            <input
              type="text"
              value={approverName}
              onChange={(e) => setApproverName(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-black/15 text-xs text-black bg-white"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-700 mb-1.5">Access Permission</label>
            <select
              value={accessLevel}
              onChange={(e) => {
                const next = e.target.value as 'public' | 'department' | 'private' | 'restricted';
                setAccessLevel(next);
                if (next === 'department' && allowedDepartments.length === 0) {
                  setAllowedDepartments([ownershipRule.ownerTeam]);
                }
              }}
              aria-label="Access Permission"
              className="w-full px-3 py-2 rounded-lg border border-black/15 text-xs text-black bg-white"
            >
              <option value="public">Public to organization</option>
              <option value="department">Restricted to specific teams</option>
              <option value="private">Private to owner &amp; admins</option>
            </select>
          </div>

          {accessLevel === 'department' && (
            <div className="sm:col-span-2 lg:col-span-3 rounded-xl border border-indigo-200 bg-[#EEF2FF]/45 p-3.5 space-y-2">
              <p className="text-[11px] font-semibold text-slate-800">
                Allowed Teams (Restricted Visibility)
              </p>
              <div className="flex flex-wrap gap-2">
                {ORG_TEAMS.map((team) => {
                  const checked = allowedDepartments.includes(team);
                  return (
                    <label
                      key={team}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                        checked
                          ? 'bg-[#5B5BF5] border-[#5B5BF5] text-white'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setAllowedDepartments((prev) =>
                            prev.includes(team)
                              ? prev.filter((t) => t !== team)
                              : [...prev, team],
                          )
                        }
                        className="sr-only"
                      />
                      <span>{team}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <div className="sm:col-span-2 lg:col-span-3">
            <label className="block text-xs font-medium text-neutral-700 mb-1.5">
              Tags (comma-separated)
            </label>
            <input
              type="text"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              placeholder="pitch-deck, singapore, banking, official"
              className="w-full px-3 py-2 rounded-lg border border-black/15 text-xs text-black bg-white"
            />
          </div>
        </div>

        {/* Enforced Governance Policy Banner */}
        <div className="p-4 rounded-xl bg-[#f8f6f5] border border-black/10 flex items-start gap-3 text-xs">
          <ShieldCheck className="w-4 h-4 text-[#ea7a3c] shrink-0 mt-0.5" />
          <div className="text-neutral-700 space-y-1 min-w-0 flex-1 leading-relaxed">
            <p className="font-medium text-black">
              Auto-Assigned 1CloudHub Governance Model ({activeTax.name})
            </p>
            <p>
              Responsible Team: <strong>{ownershipRule.ownerTeam}</strong> · Required Reviewer:{' '}
              <strong>{ownershipRule.reviewerTeam}</strong> · Approver:{' '}
              <strong>{ownershipRule.approverTitle}</strong> · Review Cadence:{' '}
              <strong>Mandatory Quarterly (90 days)</strong>.
            </p>
          </div>
        </div>

        {/* AI & Governance Toggles + Submit Action */}
        <div className="pt-4 border-t border-black/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-2.5 min-w-0">
            <label className="flex items-start gap-2 text-xs text-neutral-800 cursor-pointer leading-snug">
              <input
                type="checkbox"
                checked={autoClassify}
                onChange={(e) => setAutoClassify(e.target.checked)}
                className="accent-black mt-0.5 shrink-0"
              />
              <Sparkles className="w-3.5 h-3.5 text-[#ea7a3c] mt-0.5 shrink-0" />
              <span>Run AI automatic summary &amp; entity extraction</span>
            </label>
            <label className="flex items-start gap-2 text-xs text-neutral-800 cursor-pointer leading-snug">
              <input
                type="checkbox"
                checked={submitForReview}
                onChange={(e) => setSubmitForReview(e.target.checked)}
                className="accent-black mt-0.5 shrink-0"
              />
              <span>Submit immediately for Review ({ownershipRule.reviewerTeam})</span>
            </label>
          </div>

          <button
            type="submit"
            disabled={submitting || (hasFiles && uploadableCount === 0)}
            className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-[10px] bg-[#5B5BF5] hover:bg-[#4C4CDE] text-white text-xs font-semibold disabled:opacity-50 transition-colors cursor-pointer shadow-md whitespace-nowrap shrink-0"
          >
            {submitting ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            ) : (
              <FileUp className="w-4 h-4 shrink-0" />
            )}
            <span>
              {submitting
                ? hasFiles
                  ? `Uploading (${batchSummary.succeeded}/${batchSummary.total})...`
                  : 'Uploading...'
                : hasFiles
                  ? uploadableCount > 1
                    ? `Upload ${uploadableCount} Governed Assets`
                    : uploadableCount === 1
                      ? 'Upload 1 Governed Asset'
                      : 'All Valid Files Uploaded'
                  : 'Upload as Governed Draft'}
            </span>
          </button>
        </div>
      </form>
    </div>
  );
};
