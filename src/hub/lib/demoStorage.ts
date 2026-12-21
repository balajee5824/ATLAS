import type { HubDocument } from '../types';

export interface StoredSlide {
  slideNumber: number;
  title: string;
  subtitle?: string;
  bullets: string[];
  elements?: Array<{
    type: 'title' | 'subtitle' | 'text' | 'image' | 'table' | 'box';
    x: number;
    y: number;
    cx: number;
    cy: number;
    text?: string;
    bullets?: string[];
    imageUrl?: string;
    table?: { headers: string[]; rows: string[][] };
  }>;
  tables?: Array<{ headers: string[]; rows: string[][] }>;
  images?: string[];
}

const DB_NAME = '1ch_atlas_demo_db';
const DB_VERSION = 1;
const STORE_NAME = 'demo_files';
const STORAGE_KEY = '1ch_atlas_demo_docs_meta';

export interface StoredDemoItem {
  id: number;
  document: HubDocument;
  fileBuffer?: ArrayBuffer;
  fileName?: string;
  mimeType?: string;
  sheets?: Array<{ name: string; headers: string[]; rows: string[][] }>;
  htmlContent?: string;
  slides?: StoredSlide[];
  createdAt: number;
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB not available in current environment.'));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveDemoDocument(
  doc: HubDocument,
  file?: File | ArrayBuffer | null,
  extraMeta?: {
    sheets?: Array<{ name: string; headers: string[]; rows: string[][] }>;
    htmlContent?: string;
    slides?: StoredSlide[];
  },
): Promise<void> {
  if (!doc || typeof doc.id !== 'number') return;
  let fileBuffer: ArrayBuffer | undefined;
  if (file instanceof File) {
    fileBuffer = await file.arrayBuffer();
  } else if (file instanceof ArrayBuffer) {
    fileBuffer = file;
  }

  // 1. Save in IndexedDB (handles large binary files gracefully)
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const item: StoredDemoItem = {
        id: doc.id,
        document: doc,
        fileBuffer,
        fileName: doc.fileName,
        mimeType: doc.mimeType,
        sheets: extraMeta?.sheets,
        htmlContent: extraMeta?.htmlContent,
        slides: extraMeta?.slides,
        createdAt: Date.now(),
      };
      const putReq = store.put(item);
      putReq.onsuccess = () => resolve();
      putReq.onerror = () => reject(putReq.error);
    });
  } catch (err) {
    console.warn('Could not save to IndexedDB, fallback to localStorage only:', err);
  }

  // 2. Save metadata in localStorage for synchronous restoration
  try {
    const existing = getStoredDemoDocsMeta();
    const updated = [doc, ...existing.filter((d) => d && typeof d.id === 'number' && d.id !== doc.id)];
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch (e) {
    console.warn('localStorage save failed:', e);
  }
}

export function getStoredDemoDocsMeta(): HubDocument[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((d): d is HubDocument => Boolean(d && typeof d.id === 'number'))
      : [];
  } catch {
    return [];
  }
}

export async function loadDemoDocuments(): Promise<HubDocument[]> {
  try {
    const db = await openDB();
    return await new Promise<HubDocument[]>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const getAllReq = store.getAll();
      getAllReq.onsuccess = () => {
        const items = getAllReq.result as StoredDemoItem[];
        if (items && items.length > 0) {
          const docs = items
            .map((i) => i?.document)
            .filter((d): d is HubDocument => Boolean(d && typeof d.id === 'number'))
            .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
          resolve(docs);
          return;
        }
        resolve(getStoredDemoDocsMeta());
      };
      getAllReq.onerror = () => resolve(getStoredDemoDocsMeta());
    });
  } catch {
    return getStoredDemoDocsMeta();
  }
}

export async function getDemoFileData(docId: number): Promise<StoredDemoItem | null> {
  try {
    const db = await openDB();
    return await new Promise<StoredDemoItem | null>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(docId);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function clearDemoDocuments(): Promise<void> {
  try {
    localStorage.removeItem(STORAGE_KEY);
    const db = await openDB();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.clear();
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
    });
  } catch (err) {
    console.warn('Failed clearing IndexedDB demo docs:', err);
  }
}
