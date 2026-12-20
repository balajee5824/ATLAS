/**
 * Detects whether slides saved inside a deck draft have newer verified versions
 * or are no longer available in the current verified slide catalog.
 */

export interface DraftSlideRefLike {
  candidateId: string;
  documentId: number;
  title: string;
  fileName: string;
  sourceVersion?: number;
}

export interface CatalogSlideVersionLike {
  candidateId: string;
  version: number;
}

export type DraftSlideSyncStatus = 'current' | 'outdated' | 'missing';

export interface DraftSlideSyncDetail {
  candidateId: string;
  documentId: number;
  title: string;
  fileName: string;
  savedVersion: number | null;
  currentVersion: number | null;
  status: DraftSlideSyncStatus;
}

export interface DraftVersionDriftSummary {
  totalSlides: number;
  outdatedCount: number;
  missingCount: number;
  upToDateCount: number;
  hasDrift: boolean;
  details: DraftSlideSyncDetail[];
}

export function analyzeDraftVersionDrift(
  draftSlides: DraftSlideRefLike[],
  catalogSlides: CatalogSlideVersionLike[],
): DraftVersionDriftSummary {
  const catalogVersionMap = new Map<string, number>();
  for (const item of catalogSlides) {
    if (item.candidateId) {
      catalogVersionMap.set(item.candidateId, item.version);
    }
  }

  let outdatedCount = 0;
  let missingCount = 0;
  let upToDateCount = 0;
  const details: DraftSlideSyncDetail[] = [];

  for (const ref of draftSlides) {
    const currentVersion = catalogVersionMap.get(ref.candidateId);
    const savedVersion =
      typeof ref.sourceVersion === 'number' && Number.isFinite(ref.sourceVersion)
        ? ref.sourceVersion
        : null;

    if (currentVersion === undefined) {
      missingCount += 1;
      details.push({
        candidateId: ref.candidateId,
        documentId: ref.documentId,
        title: ref.title,
        fileName: ref.fileName,
        savedVersion,
        currentVersion: null,
        status: 'missing',
      });
    } else if (savedVersion !== null && currentVersion > savedVersion) {
      outdatedCount += 1;
      details.push({
        candidateId: ref.candidateId,
        documentId: ref.documentId,
        title: ref.title,
        fileName: ref.fileName,
        savedVersion,
        currentVersion,
        status: 'outdated',
      });
    } else {
      upToDateCount += 1;
      details.push({
        candidateId: ref.candidateId,
        documentId: ref.documentId,
        title: ref.title,
        fileName: ref.fileName,
        savedVersion,
        currentVersion,
        status: 'current',
      });
    }
  }

  return {
    totalSlides: draftSlides.length,
    outdatedCount,
    missingCount,
    upToDateCount,
    hasDrift: outdatedCount > 0 || missingCount > 0,
    details,
  };
}
