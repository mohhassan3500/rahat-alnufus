import {
  Category,
  CategoryColorKey,
  DEFAULT_CATEGORIES,
  isLegacyGriefCategory,
  MediaItem,
  MediaType,
  StoredMediaRecord,
} from '../types/media';

const DB_NAME = 'raha_spiritual_media_db';
const DB_VERSION = 5;
const STORE_CATEGORIES = 'categories';
const STORE_MEDIA = 'media';
const STORE_ARCHIVE = 'archive';
const STORE_META = 'meta';

function stripBinary(record: StoredMediaRecord): StoredMediaRecord {
  const { data: _data, blob: _blob, ...metaOnly } = record;
  return {
    ...metaOnly,
    size: record.size || (record.data instanceof ArrayBuffer ? record.data.byteLength : 0),
  };
}

function hasBinaryData(record?: StoredMediaRecord): boolean {
  if (!record) return false;
  if (record.data instanceof ArrayBuffer && record.data.byteLength > 32) return true;
  if (record.data && ArrayBuffer.isView(record.data) && record.data.byteLength > 32) return true;
  if (record.blob instanceof Blob && record.blob.size > 32) return true;
  return false;
}

const QURAN_SEED_FLAG_KEY = 'raha_quran_remembrances_seeded_v1';
const BACKUP_CATEGORIES_KEY = 'raha_backup_categories_v1';
const BACKUP_LINK_MEDIA_KEY = 'raha_backup_link_media_v1';
const USER_DELETED_IDS_KEY = 'raha_user_deleted_ids_v1';
const USER_DELETED_PERMANENT_KEY = 'raha_user_deleted_permanent_ids_v1';
const DELETED_DEFAULT_CATEGORY_IDS = new Set([
  'general_inbox',
  'favorites',
  'grief_remembrance',
  'archive',
  'supplications',
  'quran_verses',
  'remembrances',
]);

// In-memory fallback only when IndexedDB itself is completely unavailable
let memoryCategories: Category[] = [];
let memoryMedia: MediaItem[] = [];
let memoryArchive: MediaItem[] = [];
let useMemoryFallback = false;
let dbPromise: Promise<IDBDatabase> | null = null;

// Track in-flight IndexedDB writes so the app can warn before exit
let activeWriteCount = 0;
const pendingWriteListeners = new Set<(count: number) => void>();

function notifyPendingWrites(): void {
  for (const listener of pendingWriteListeners) {
    try {
      listener(activeWriteCount);
    } catch {
      // Ignore listener errors
    }
  }
}

export function hasPendingWrites(): boolean {
  return activeWriteCount > 0;
}

export function subscribePendingWrites(listener: (count: number) => void): () => void {
  pendingWriteListeners.add(listener);
  listener(activeWriteCount);
  return () => {
    pendingWriteListeners.delete(listener);
  };
}

function beginTrackedWrite(): () => void {
  activeWriteCount += 1;
  notifyPendingWrites();
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    activeWriteCount = Math.max(0, activeWriteCount - 1);
    notifyPendingWrites();
  };
}

function createWriteTx(db: IDBDatabase, storeNames: string | string[]): IDBTransaction {
  try {
    return db.transaction(storeNames, 'readwrite', { durability: 'strict' });
  } catch {
    return db.transaction(storeNames, 'readwrite');
  }
}

let cachedCustomCategories: Category[] = [];
let cachedLinkRecords: MirroredLinkRecord[] = [];

export function flushMirrorBackupNow(): void {
  if (typeof window === 'undefined') return;
  try {
    if (cachedCustomCategories.length > 0) {
      localStorage.setItem(BACKUP_CATEGORIES_KEY, JSON.stringify(cachedCustomCategories));
    }
    if (cachedLinkRecords.length > 0) {
      localStorage.setItem(BACKUP_LINK_MEDIA_KEY, JSON.stringify(cachedLinkRecords));
    }
  } catch {
    // Ignore quota errors on exit flush
  }
}

function readStringSet(key: string): Set<string> {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return new Set(Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

function writeStringSet(key: string, set: Set<string>): void {
  try {
    localStorage.setItem(key, JSON.stringify(Array.from(set)));
  } catch {
    // Ignore storage quota errors
  }
}

function markUserDeletedId(id: string): void {
  const s = readStringSet(USER_DELETED_IDS_KEY);
  s.add(id);
  writeStringSet(USER_DELETED_IDS_KEY, s);
}

function unmarkUserDeletedId(id: string): void {
  const s = readStringSet(USER_DELETED_IDS_KEY);
  if (s.delete(id)) writeStringSet(USER_DELETED_IDS_KEY, s);
}

function markPermanentlyDeletedId(id: string): void {
  const s = readStringSet(USER_DELETED_PERMANENT_KEY);
  s.add(id);
  writeStringSet(USER_DELETED_PERMANENT_KEY, s);
}

function unmarkPermanentlyDeletedId(id: string): void {
  const s = readStringSet(USER_DELETED_PERMANENT_KEY);
  if (s.delete(id)) writeStringSet(USER_DELETED_PERMANENT_KEY, s);
}

interface MirroredLinkRecord {
  id: string;
  categoryId: string;
  originalCategoryId?: string;
  originalCategoryName?: string;
  mediaType: MediaType;
  title: string;
  description?: string;
  fileName: string;
  mimeType: string;
  duration?: number;
  externalUrl: string;
  sourcePlatform?: string;
  createdAt: number;
  isFavorite?: boolean;
}

function mirrorCategoriesToLocalStorage(customCats: Category[]): void {
  try {
    const safe = customCats.filter((c) => !c.isDefault && !DELETED_DEFAULT_CATEGORY_IDS.has(c.id));
    cachedCustomCategories = safe;
    localStorage.setItem(BACKUP_CATEGORIES_KEY, JSON.stringify(safe));
  } catch {
    // Ignore storage errors
  }
}

function mirrorLinkMediaToLocalStorage(records: Array<StoredMediaRecord | MediaItem>): void {
  try {
    const map = new Map<string, MirroredLinkRecord>();
    for (const r of records) {
      if (!r.externalUrl || !r.externalUrl.trim()) continue;
      if (DELETED_DEFAULT_CATEGORY_IDS.has(r.categoryId) && !r.originalCategoryId) continue;
      map.set(r.id, {
        id: r.id,
        categoryId: r.categoryId,
        originalCategoryId: r.originalCategoryId || r.categoryId,
        originalCategoryName: r.originalCategoryName,
        mediaType: r.mediaType,
        title: r.title,
        description: r.description,
        fileName: r.fileName || 'link_media',
        mimeType: r.mimeType || 'audio/mpeg',
        duration: r.duration,
        externalUrl: r.externalUrl.trim(),
        sourcePlatform: r.sourcePlatform,
        createdAt: r.createdAt || Date.now(),
        isFavorite: Boolean(r.isFavorite),
      });
    }
    const list = Array.from(map.values());
    cachedLinkRecords = list;
    localStorage.setItem(BACKUP_LINK_MEDIA_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage quota errors
  }
}

function readMirroredCategories(): Category[] {
  try {
    const raw = localStorage.getItem(BACKUP_CATEGORIES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (c): c is Category =>
        Boolean(
          c &&
            typeof c.id === 'string' &&
            typeof c.name === 'string' &&
            !DELETED_DEFAULT_CATEGORY_IDS.has(c.id) &&
            !isLegacyGriefCategory(c),
        ),
    );
  } catch {
    return [];
  }
}

function readMirroredLinkMedia(): MirroredLinkRecord[] {
  try {
    const raw = localStorage.getItem(BACKUP_LINK_MEDIA_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (r): r is MirroredLinkRecord =>
        Boolean(r && typeof r.id === 'string' && typeof r.externalUrl === 'string' && r.externalUrl.trim()),
    );
  } catch {
    return [];
  }
}

function isIndexedDbUnavailableError(err: unknown): boolean {
  return err instanceof Error && err.message === 'INDEXEDDB_UNAVAILABLE';
}

function resolveCategoryNameFromList(categories: Category[], categoryId?: string): string {
  if (!categoryId) return 'الأرشيف';
  const match = categories.find((c) => c.id === categoryId);
  if (match) return match.name;
  if (categoryId === 'archive') return 'الأرشيف';
  return 'قسم محفوظ';
}

function getSafeRestoreTargetId(record: StoredMediaRecord): string {
  const candidate =
    record.categoryId && record.categoryId !== 'archive'
      ? record.categoryId
      : record.originalCategoryId && record.originalCategoryId !== 'archive'
        ? record.originalCategoryId
        : 'archive';
  if (candidate === 'grief_remembrance') {
    return 'sad_peaceful_audio';
  }
  if (DELETED_DEFAULT_CATEGORY_IDS.has(candidate)) {
    return 'archive';
  }
  return candidate;
}

function attachDbHandlers(db: IDBDatabase): void {
  db.onversionchange = () => {
    db.close();
    dbPromise = null;
  };
  db.onclose = () => {
    dbPromise = null;
  };
}

function getDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !('indexedDB' in window) || !window.indexedDB) {
      reject(new Error('INDEXEDDB_UNAVAILABLE'));
      return;
    }

    try {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_CATEGORIES)) {
          db.createObjectStore(STORE_CATEGORIES, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_MEDIA)) {
          const mediaStore = db.createObjectStore(STORE_MEDIA, { keyPath: 'id' });
          mediaStore.createIndex('categoryId', 'categoryId', { unique: false });
          mediaStore.createIndex('createdAt', 'createdAt', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_ARCHIVE)) {
          db.createObjectStore(STORE_ARCHIVE, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_META)) {
          const metaStore = db.createObjectStore(STORE_META, { keyPath: 'id' });
          metaStore.createIndex('categoryId', 'categoryId', { unique: false });
          metaStore.createIndex('createdAt', 'createdAt', { unique: false });
        }
      };

      request.onsuccess = () => {
        const db = request.result;
        attachDbHandlers(db);
        resolve(db);
      };

      request.onerror = () => {
        const err = request.error;
        if (err && err.name === 'VersionError') {
          try {
            const fallbackReq = window.indexedDB.open(DB_NAME);
            fallbackReq.onsuccess = () => {
              const db = fallbackReq.result;
              attachDbHandlers(db);
              resolve(db);
            };
            fallbackReq.onerror = () => {
              dbPromise = null;
              reject(fallbackReq.error ?? new Error('INDEXEDDB_OPEN_FAILED'));
            };
            return;
          } catch (fallbackErr) {
            dbPromise = null;
            reject(fallbackErr);
            return;
          }
        }
        dbPromise = null;
        reject(err ?? new Error('INDEXEDDB_OPEN_FAILED'));
      };

      request.onblocked = () => {
        dbPromise = null;
        reject(new Error('INDEXEDDB_BLOCKED'));
      };
    } catch (err) {
      dbPromise = null;
      reject(err);
    }
  });

  return dbPromise;
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage) {
      if (typeof navigator.storage.persisted === 'function') {
        const alreadyPersisted = await navigator.storage.persisted();
        if (alreadyPersisted) return true;
      }
      if (typeof navigator.storage.persist === 'function') {
        return await navigator.storage.persist();
      }
    }
  } catch {
    // Ignore unsupported browsers
  }
  return false;
}

const AUDIO_EXTENSIONS: Record<string, string> = {
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/opus',
  flac: 'audio/flac',
  webm: 'audio/webm',
  amr: 'audio/amr',
  '3gp': 'audio/3gpp',
};

const VIDEO_EXTENSIONS: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  ogv: 'video/ogg',
  '3gp': 'video/3gpp',
  avi: 'video/x-msvideo',
};

const IMAGE_EXTENSIONS: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
  heic: 'image/heic',
  heif: 'image/heif',
  avif: 'image/avif',
};

function getExtension(fileName: string): string {
  const parts = fileName.toLowerCase().split('.');
  return parts.length > 1 ? parts[parts.length - 1] : '';
}

export function inferMimeType(fileName: string, rawType: string, mediaType: MediaType): string {
  const normalized = (rawType || '').trim().toLowerCase();
  if (
    normalized &&
    normalized !== 'application/octet-stream' &&
    normalized !== 'binary/octet-stream'
  ) {
    return normalized;
  }

  const ext = getExtension(fileName);
  if (mediaType === 'audio' && AUDIO_EXTENSIONS[ext]) return AUDIO_EXTENSIONS[ext];
  if (mediaType === 'video' && VIDEO_EXTENSIONS[ext]) return VIDEO_EXTENSIONS[ext];
  if (mediaType === 'image' && IMAGE_EXTENSIONS[ext]) return IMAGE_EXTENSIONS[ext];

  switch (mediaType) {
    case 'audio':
      return 'audio/mpeg';
    case 'video':
      return 'video/mp4';
    case 'image':
      return 'image/jpeg';
  }
}

export function validatePickedFile(
  file: File,
  _expectedMediaType: MediaType,
): { valid: true } | { valid: false; reason: string } {
  if (!file) {
    return { valid: false, reason: 'الملف غير موجود.' };
  }
  return { valid: true };
}

function recordToMediaItem(record: StoredMediaRecord): MediaItem {
  const mimeType = inferMimeType(record.fileName || '', record.mimeType || '', record.mediaType);
  let blob: Blob;

  try {
    if (record.data instanceof ArrayBuffer && record.data.byteLength > 0) {
      blob = new Blob([record.data], { type: mimeType });
    } else if (record.data && ArrayBuffer.isView(record.data)) {
      blob = new Blob([record.data.buffer as ArrayBuffer], { type: mimeType });
    } else if (record.blob instanceof Blob && record.blob.size > 0) {
      blob = record.blob.type === mimeType ? record.blob : new Blob([record.blob], { type: mimeType });
    } else if (record.data && typeof (record.data as any).size === 'number' && (record.data as any).size > 0) {
      blob = new Blob([record.data as any], { type: mimeType });
    } else {
      blob = new Blob([], { type: mimeType });
    }
  } catch {
    blob = new Blob([], { type: mimeType });
  }

  return {
    id: record.id,
    categoryId: record.categoryId,
    originalCategoryId: record.originalCategoryId || record.categoryId,
    originalCategoryName: record.originalCategoryName,
    mediaType: record.mediaType,
    title: record.title || record.fileName || 'ملف روحاني',
    description: record.description,
    fileName: record.fileName || 'file',
    mimeType,
    size: record.size || blob.size || 0,
    duration: record.duration,
    thumbnailDataUrl: record.thumbnailDataUrl,
    externalUrl: record.externalUrl,
    sourcePlatform: record.sourcePlatform,
    blob,
    createdAt: record.createdAt || Date.now(),
    isFavorite: Boolean(record.isFavorite),
  };
}

export async function getAllCategories(): Promise<Category[]> {
  const defaultIds = new Set(DEFAULT_CATEGORIES.map((c) => c.id));
  const filterCustom = (list: Category[]) =>
    list.filter(
      (c) =>
        Boolean(c && typeof c.id === 'string') &&
        !defaultIds.has(c.id) &&
        !DELETED_DEFAULT_CATEGORY_IDS.has(c.id) &&
        !isLegacyGriefCategory(c),
    );

  if (useMemoryFallback) {
    return [...DEFAULT_CATEGORIES, ...filterCustom(memoryCategories)];
  }

  try {
    const db = await getDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_CATEGORIES, 'readonly');
      const req = tx.objectStore(STORE_CATEGORIES).getAll();

      req.onsuccess = () => {
        const custom = filterCustom((req.result as Category[]) || []);
        custom.sort((a, b) => a.createdAt - b.createdAt);
        resolve([...DEFAULT_CATEGORIES, ...custom]);
      };
      req.onerror = () => resolve([...DEFAULT_CATEGORIES, ...filterCustom(memoryCategories)]);
    });
  } catch (err) {
    if (isIndexedDbUnavailableError(err)) {
      useMemoryFallback = true;
    }
    return [...DEFAULT_CATEGORIES, ...filterCustom(memoryCategories)];
  }
}

export async function createCustomCategory(
  name: string,
  subtitle: string,
  color: CategoryColorKey,
): Promise<Category> {
  const category: Category = {
    id: `custom_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: name.trim(),
    subtitle: subtitle.trim() || 'مجموعة روحانية مخصصة',
    color,
    iconKey: 'custom',
    isDefault: false,
    createdAt: Date.now(),
  };

  if (useMemoryFallback) {
    memoryCategories = [...memoryCategories, category];
    mirrorCategoriesToLocalStorage(memoryCategories);
    return category;
  }

  const finishWrite = beginTrackedWrite();
  try {
    const db = await getDb();
    return await new Promise((resolve, reject) => {
      const tx = createWriteTx(db, STORE_CATEGORIES);
      tx.objectStore(STORE_CATEGORIES).put(category);
      tx.oncomplete = () => {
        const existingMirror = readMirroredCategories().filter((c) => c.id !== category.id);
        mirrorCategoriesToLocalStorage([...existingMirror, category]);
        resolve(category);
      };
      tx.onerror = () => reject(tx.error ?? new Error('تعذر حفظ التصنيف الجديد'));
      tx.onabort = () => reject(tx.error ?? new Error('تعذر حفظ التصنيف الجديد'));
    });
  } catch (err) {
    if (isIndexedDbUnavailableError(err)) {
      useMemoryFallback = true;
    }
    memoryCategories = [...memoryCategories, category];
    mirrorCategoriesToLocalStorage(memoryCategories);
    return category;
  } finally {
    finishWrite();
  }
}

export async function deleteCustomCategoryAndMedia(categoryId: string): Promise<void> {
  if (useMemoryFallback) {
    const cat = memoryCategories.find((c) => c.id === categoryId);
    memoryCategories = memoryCategories.filter((c) => c.id !== categoryId);
    memoryArchive = memoryArchive.map((m) =>
      m.categoryId === categoryId
        ? {
            ...m,
            originalCategoryId: categoryId,
            originalCategoryName: m.originalCategoryName || cat?.name,
          }
        : m,
    );
    memoryMedia = memoryMedia.filter((m) => m.categoryId !== categoryId);
    return;
  }

  try {
    const db = await getDb();
    await new Promise<void>((resolve, reject) => {
      const hasMeta = db.objectStoreNames.contains(STORE_META);
      const stores = hasMeta
        ? [STORE_CATEGORIES, STORE_MEDIA, STORE_ARCHIVE, STORE_META]
        : [STORE_CATEGORIES, STORE_MEDIA, STORE_ARCHIVE];
      const tx = createWriteTx(db, stores);
      const catStore = tx.objectStore(STORE_CATEGORIES);
      const mediaStore = tx.objectStore(STORE_MEDIA);
      const archiveStore = tx.objectStore(STORE_ARCHIVE);
      const metaStore = hasMeta ? tx.objectStore(STORE_META) : null;

      const catGet = catStore.get(categoryId);
      let catName: string | undefined;
      catGet.onsuccess = () => {
        const cat = catGet.result as Category | undefined;
        catName = cat?.name;
        catStore.delete(categoryId);
      };

      const cursorReq = mediaStore.openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (!cursor) return;
        const rec = cursor.value as StoredMediaRecord;
        if (rec && rec.categoryId === categoryId) {
          const archivedCopy: StoredMediaRecord = {
            ...rec,
            originalCategoryId: rec.originalCategoryId || rec.categoryId,
            originalCategoryName: rec.originalCategoryName || catName,
          };
          archiveStore.put(archivedCopy);
          mediaStore.delete(rec.id);
          if (metaStore) metaStore.delete(rec.id);
        }
        cursor.continue();
      };

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('تعذر حذف التصنيف'));
    });
  } catch (err) {
    if (isIndexedDbUnavailableError(err)) {
      useMemoryFallback = true;
    }
    memoryCategories = memoryCategories.filter((c) => c.id !== categoryId);
    memoryMedia = memoryMedia.filter((m) => m.categoryId !== categoryId);
  }
}

export async function getMediaByCategory(categoryId: string): Promise<MediaItem[]> {
  if (categoryId === 'archive') {
    if (useMemoryFallback) {
      return [...memoryArchive].sort((a, b) => b.createdAt - a.createdAt);
    }
    try {
      const db = await getDb();
      return await new Promise((resolve) => {
        const tx = db.transaction([STORE_ARCHIVE, STORE_MEDIA], 'readonly');
        const archiveStore = tx.objectStore(STORE_ARCHIVE);
        const mediaStore = tx.objectStore(STORE_MEDIA);
        const req = archiveStore.getAll();
        const items: MediaItem[] = [];

        req.onsuccess = () => {
          const records = (req.result as StoredMediaRecord[]) || [];
          if (records.length === 0) return;

          for (const rec of records) {
            if (hasBinaryData(rec) || rec.externalUrl) {
              items.push(recordToMediaItem(rec));
            } else {
              const mReq = mediaStore.get(rec.id);
              mReq.onsuccess = () => {
                const mediaRec = mReq.result as StoredMediaRecord | undefined;
                if (mediaRec && hasBinaryData(mediaRec)) {
                  items.push(recordToMediaItem({ ...rec, data: mediaRec.data, blob: mediaRec.blob }));
                } else {
                  items.push(recordToMediaItem(rec));
                }
              };
              mReq.onerror = () => {
                items.push(recordToMediaItem(rec));
              };
            }
          }
        };
        tx.oncomplete = () => {
          items.sort((a: MediaItem, b: MediaItem) => b.createdAt - a.createdAt);
          resolve(items);
        };
        tx.onerror = () => resolve([]);
      });
    } catch {
      return getAllMediaItems();
    }
  }

  if (useMemoryFallback) {
    return memoryMedia
      .filter((m) => m.categoryId === categoryId)
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  try {
    const db = await getDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_MEDIA, 'readonly');
      const store = tx.objectStore(STORE_MEDIA);

      const fallbackCursorScan = () => {
        const matched: MediaItem[] = [];
        const cReq = store.openCursor();
        cReq.onsuccess = () => {
          const cursor = cReq.result;
          if (!cursor) {
            matched.sort((a, b) => b.createdAt - a.createdAt);
            resolve(matched);
            return;
          }
          const rec = cursor.value as StoredMediaRecord;
          if (rec && rec.categoryId === categoryId) {
            matched.push(recordToMediaItem(rec));
          }
          cursor.continue();
        };
        cReq.onerror = () => resolve([]);
      };

      if (store.indexNames.contains('categoryId')) {
        try {
          const req = store.index('categoryId').getAll(categoryId);
          req.onsuccess = () => {
            const records = (req.result as StoredMediaRecord[]) || [];
            const items = records.map(recordToMediaItem);
            items.sort((a: MediaItem, b: MediaItem) => b.createdAt - a.createdAt);
            resolve(items);
          };
          req.onerror = () => fallbackCursorScan();
        } catch {
          fallbackCursorScan();
        }
      } else {
        fallbackCursorScan();
      }
    });
  } catch {
    return memoryMedia
      .filter((m) => m.categoryId === categoryId)
      .sort((a, b) => b.createdAt - a.createdAt);
  }
}

export async function getAllArchiveItems(): Promise<MediaItem[]> {
  if (useMemoryFallback) {
    return [...memoryArchive].sort((a, b) => b.createdAt - a.createdAt);
  }

  try {
    const db = await getDb();
    return await new Promise((resolve) => {
      const tx = db.transaction([STORE_ARCHIVE, STORE_MEDIA], 'readonly');
      const archiveStore = tx.objectStore(STORE_ARCHIVE);
      const mediaStore = tx.objectStore(STORE_MEDIA);
      const req = archiveStore.getAll();
      const items: MediaItem[] = [];

      req.onsuccess = () => {
        const records = (req.result as StoredMediaRecord[]) || [];
        for (const rec of records) {
          if (hasBinaryData(rec) || rec.externalUrl) {
            items.push(recordToMediaItem(rec));
          } else {
            const mReq = mediaStore.get(rec.id);
            mReq.onsuccess = () => {
              const mediaRec = mReq.result as StoredMediaRecord | undefined;
              if (mediaRec && hasBinaryData(mediaRec)) {
                items.push(recordToMediaItem({ ...rec, data: mediaRec.data, blob: mediaRec.blob }));
              } else {
                items.push(recordToMediaItem(rec));
              }
            };
            mReq.onerror = () => {
              items.push(recordToMediaItem(rec));
            };
          }
        }
      };
      tx.oncomplete = () => {
        items.sort((a: MediaItem, b: MediaItem) => b.createdAt - a.createdAt);
        resolve(items);
      };
      tx.onerror = () => resolve([]);
    });
  } catch {
    return [...memoryArchive].sort((a, b) => b.createdAt - a.createdAt);
  }
}

export async function getAllMediaMetadata(): Promise<MediaItem[]> {
  if (useMemoryFallback) {
    return [...memoryMedia].sort((a, b) => b.createdAt - a.createdAt);
  }

  try {
    const db = await getDb();
    if (db.objectStoreNames.contains(STORE_META)) {
      const metaItems = await new Promise<MediaItem[]>((resolve, reject) => {
        const tx = db.transaction(STORE_META, 'readonly');
        const req = tx.objectStore(STORE_META).getAll();
        req.onsuccess = () => {
          const records = (req.result as StoredMediaRecord[]) || [];
          const items = records.map(recordToMediaItem);
          items.sort((a, b) => b.createdAt - a.createdAt);
          resolve(items);
        };
        req.onerror = () => reject(req.error);
      });
      if (metaItems.length > 0) return metaItems;
    }

    // Fallback: iterate STORE_MEDIA one record at a time and strip binary bytes immediately
    return await new Promise<MediaItem[]>((resolve) => {
      const tx = db.transaction(STORE_MEDIA, 'readonly');
      const items: MediaItem[] = [];
      const cReq = tx.objectStore(STORE_MEDIA).openCursor();
      cReq.onsuccess = () => {
        const cursor = cReq.result;
        if (!cursor) {
          items.sort((a, b) => b.createdAt - a.createdAt);
          resolve(items);
          return;
        }
        const rec = cursor.value as StoredMediaRecord;
        if (rec) items.push(recordToMediaItem(stripBinary(rec)));
        cursor.continue();
      };
      cReq.onerror = () => resolve([]);
    });
  } catch {
    return [...memoryMedia].sort((a, b) => b.createdAt - a.createdAt);
  }
}

export async function getMediaBlobById(id: string): Promise<Blob | null> {
  if (useMemoryFallback) {
    const found =
      memoryMedia.find((m) => m.id === id) || memoryArchive.find((a) => a.id === id);
    return found?.blob && found.blob.size > 32 ? found.blob : null;
  }

  try {
    const db = await getDb();
    return await new Promise<Blob | null>((resolve) => {
      const tx = db.transaction([STORE_MEDIA, STORE_ARCHIVE], 'readonly');
      const mReq = tx.objectStore(STORE_MEDIA).get(id);
      let resolved = false;

      mReq.onsuccess = () => {
        const rec = mReq.result as StoredMediaRecord | undefined;
        if (rec && hasBinaryData(rec)) {
          resolved = true;
          resolve(recordToMediaItem(rec).blob);
        } else {
          const aReq = tx.objectStore(STORE_ARCHIVE).get(id);
          aReq.onsuccess = () => {
            const arch = aReq.result as StoredMediaRecord | undefined;
            if (!resolved && arch && hasBinaryData(arch)) {
              resolved = true;
              resolve(recordToMediaItem(arch).blob);
            } else if (!resolved) {
              resolve(null);
            }
          };
          aReq.onerror = () => {
            if (!resolved) resolve(null);
          };
        }
      };
      mReq.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function getAllMediaItems(): Promise<MediaItem[]> {
  if (useMemoryFallback) {
    return [...memoryMedia].sort((a, b) => b.createdAt - a.createdAt);
  }

  try {
    const db = await getDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_MEDIA, 'readonly');
      const req = tx.objectStore(STORE_MEDIA).getAll();

      req.onsuccess = () => {
        const records = (req.result as StoredMediaRecord[]) || [];
        const items = records.map(recordToMediaItem);
        items.sort((a: MediaItem, b: MediaItem) => b.createdAt - a.createdAt);
        resolve(items);
      };
      req.onerror = () => resolve([]);
    });
  } catch {
    return [...memoryMedia].sort((a, b) => b.createdAt - a.createdAt);
  }
}

export async function getCategoryMediaCounts(): Promise<Record<string, number>> {
  if (useMemoryFallback) {
    const counts: Record<string, number> = {};
    for (const item of memoryMedia) {
      counts[item.categoryId] = (counts[item.categoryId] || 0) + 1;
    }
    counts['archive'] = memoryArchive.length;
    return counts;
  }

  const db = await getDb();
  return await new Promise((resolve, reject) => {
    const hasMeta = db.objectStoreNames.contains(STORE_META);
    const tx = db.transaction(
      hasMeta ? [STORE_META, STORE_MEDIA, STORE_ARCHIVE] : [STORE_MEDIA, STORE_ARCHIVE],
      'readonly',
    );
    const archiveStore = tx.objectStore(STORE_ARCHIVE);
    const counts: Record<string, number> = {};

    const countArchiveReq = archiveStore.count();
    countArchiveReq.onsuccess = () => {
      counts['archive'] = countArchiveReq.result || 0;
    };

    const metaStore = hasMeta ? tx.objectStore(STORE_META) : null;
    const mediaStore = tx.objectStore(STORE_MEDIA);

    const runMediaCountFallback = () => {
      const cReq = mediaStore.openCursor();
      cReq.onsuccess = () => {
        const cursor = cReq.result;
        if (!cursor) return;
        const rec = cursor.value as StoredMediaRecord;
        if (rec && rec.categoryId) {
          counts[rec.categoryId] = (counts[rec.categoryId] || 0) + 1;
        }
        cursor.continue();
      };
    };

    if (metaStore) {
      const metaCountReq = metaStore.count();
      metaCountReq.onsuccess = () => {
        if ((metaCountReq.result || 0) === 0) {
          // STORE_META not yet backfilled — fall back to STORE_MEDIA cursor
          runMediaCountFallback();
        } else {
          const cReq = metaStore.openCursor();
          cReq.onsuccess = () => {
            const cursor = cReq.result;
            if (!cursor) return;
            const rec = cursor.value as StoredMediaRecord;
            if (rec && rec.categoryId) {
              counts[rec.categoryId] = (counts[rec.categoryId] || 0) + 1;
            }
            cursor.continue();
          };
        }
      };
      metaCountReq.onerror = () => runMediaCountFallback();
    } else {
      runMediaCountFallback();
    }

    tx.oncomplete = () => resolve(counts);
    tx.onerror = () => reject(tx.error ?? new Error('COUNTS_READ_FAILED'));
  });
}

export async function toggleFavorite(id: string): Promise<boolean> {
  if (useMemoryFallback) {
    let newFav = false;
    memoryMedia = memoryMedia.map((m) => {
      if (m.id === id) {
        newFav = !m.isFavorite;
        return { ...m, isFavorite: newFav };
      }
      return m;
    });
    return newFav;
  }

  try {
    const db = await getDb();
    return await new Promise<boolean>((resolve, reject) => {
      const hasMeta = db.objectStoreNames.contains(STORE_META);
      const stores = hasMeta
        ? [STORE_MEDIA, STORE_ARCHIVE, STORE_META]
        : [STORE_MEDIA, STORE_ARCHIVE];
      const tx = createWriteTx(db, stores);
      const store = tx.objectStore(STORE_MEDIA);
      const archiveStore = tx.objectStore(STORE_ARCHIVE);
      const metaStore = hasMeta ? tx.objectStore(STORE_META) : null;
      const getReq = store.get(id);

      let updatedFav = false;
      getReq.onsuccess = () => {
        const record = getReq.result as StoredMediaRecord | undefined;
        if (!record) {
          resolve(false);
          return;
        }
        updatedFav = !record.isFavorite;
        record.isFavorite = updatedFav;
        store.put(record);
        if (metaStore) metaStore.put(stripBinary(record));
        const aReq = archiveStore.get(id);
        aReq.onsuccess = () => {
          const arch = aReq.result as StoredMediaRecord | undefined;
          if (arch) {
            archiveStore.put({ ...arch, isFavorite: updatedFav });
          } else {
            archiveStore.put(stripBinary(record));
          }
        };
      };
      getReq.onerror = () => resolve(false);
      tx.oncomplete = () => resolve(updatedFav);
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    return false;
  }
}

export async function syncMediaToArchive(): Promise<number> {
  if (useMemoryFallback) {
    const archiveIds = new Set(memoryArchive.map((m) => m.id));
    let added = 0;
    for (const item of memoryMedia) {
      if (!archiveIds.has(item.id)) {
        memoryArchive = [
          {
            ...item,
            originalCategoryId: item.originalCategoryId || item.categoryId,
          },
          ...memoryArchive,
        ];
        added++;
      }
    }
    return added;
  }

  try {
    const db = await getDb();
    return await new Promise<number>((resolve) => {
      const hasMeta = db.objectStoreNames.contains(STORE_META);
      const stores = hasMeta
        ? [STORE_CATEGORIES, STORE_MEDIA, STORE_ARCHIVE, STORE_META]
        : [STORE_CATEGORIES, STORE_MEDIA, STORE_ARCHIVE];
      const tx = createWriteTx(db, stores);
      const catStore = tx.objectStore(STORE_CATEGORIES);
      const mediaStore = tx.objectStore(STORE_MEDIA);
      const archiveStore = tx.objectStore(STORE_ARCHIVE);
      const metaStore = hasMeta ? tx.objectStore(STORE_META) : null;

      let customCats: Category[] = [];
      let mediaKeys = new Set<string>();
      const linkRecords: StoredMediaRecord[] = [];
      let addedCount = 0;

      const catReq = catStore.getAll();
      const keysReq = mediaStore.getAllKeys();
      let ready = 2;

      const startCursors = () => {
        ready -= 1;
        if (ready !== 0) return;
        const allCats = [...DEFAULT_CATEGORIES, ...customCats];

        // Pass 1: iterate STORE_MEDIA one record at a time (tiny RAM footprint)
        const mCursorReq = mediaStore.openCursor();
        mCursorReq.onsuccess = () => {
          const cursor = mCursorReq.result;
          if (!cursor) {
            // Pass 2: reclaim 2x duplicate binaries inside STORE_ARCHIVE for items already safely in STORE_MEDIA
            const aCursorReq = archiveStore.openCursor();
            aCursorReq.onsuccess = () => {
              const aCursor = aCursorReq.result;
              if (!aCursor) return;
              const arch = aCursor.value as StoredMediaRecord;
              if (arch) {
                const origId = arch.originalCategoryId || arch.categoryId;
                const origName =
                  arch.originalCategoryName || resolveCategoryNameFromList(allCats, origId);
                if (arch.externalUrl) linkRecords.push(stripBinary(arch));
                const needsMetaFix = !arch.originalCategoryId || !arch.originalCategoryName;
                const isDuplicateBinary = mediaKeys.has(arch.id) && hasBinaryData(arch);
                if (isDuplicateBinary) {
                  aCursor.update(
                    stripBinary({
                      ...arch,
                      originalCategoryId: origId,
                      originalCategoryName: origName,
                    }),
                  );
                } else if (needsMetaFix) {
                  aCursor.update({
                    ...arch,
                    originalCategoryId: origId,
                    originalCategoryName: origName,
                  });
                }
              }
              aCursor.continue();
            };
            return;
          }

          const rec = cursor.value as StoredMediaRecord;
          if (rec) {
            const origId = rec.originalCategoryId || rec.categoryId;
            const origName =
              rec.originalCategoryName || resolveCategoryNameFromList(allCats, origId);
            const metaCopy = stripBinary({
              ...rec,
              originalCategoryId: origId,
              originalCategoryName: origName,
            });
            if (rec.externalUrl) linkRecords.push(metaCopy);
            if (metaStore) metaStore.put(metaCopy);

            if (!rec.originalCategoryId || !rec.originalCategoryName) {
              cursor.update({
                ...rec,
                originalCategoryId: origId,
                originalCategoryName: origName,
              });
            }

            const aGet = archiveStore.getKey(rec.id);
            aGet.onsuccess = () => {
              if (aGet.result === undefined) {
                archiveStore.put(metaCopy);
                addedCount++;
              }
            };
          }
          cursor.continue();
        };
      };

      catReq.onsuccess = () => {
        customCats = (catReq.result as Category[]) || [];
        startCursors();
      };
      keysReq.onsuccess = () => {
        const rawKeys = (keysReq.result as IDBValidKey[]) || [];
        mediaKeys = new Set(rawKeys.map((k) => String(k)));
        startCursors();
      };

      tx.oncomplete = () => {
        mirrorCategoriesToLocalStorage(customCats);
        if (linkRecords.length > 0) {
          mirrorLinkMediaToLocalStorage(linkRecords);
        }
        resolve(addedCount);
      };
      tx.onerror = () => resolve(0);
      tx.onabort = () => resolve(0);
    });
  } catch {
    return 0;
  }
}

export interface LocalRecoveryResult {
  recoveredFromArchive: number;
  recoveredFromMirror: number;
  recoveredFromOtherDbs: number;
  recoveredCategories: number;
}

export async function recoverAllLocalData(): Promise<LocalRecoveryResult> {
  const result: LocalRecoveryResult = {
    recoveredFromArchive: 0,
    recoveredFromMirror: 0,
    recoveredFromOtherDbs: 0,
    recoveredCategories: 0,
  };

  if (typeof window === 'undefined') return result;

  const userDeletedIds = readStringSet(USER_DELETED_IDS_KEY);
  const permanentlyDeletedIds = readStringSet(USER_DELETED_PERMANENT_KEY);

  // 1) Scan any legacy/matching IndexedDB databases on the same origin
  if (!useMemoryFallback && typeof window.indexedDB?.databases === 'function') {
    try {
      const dbInfos = await window.indexedDB.databases();
      const candidateNames = dbInfos
        .map((info) => info.name)
        .filter(
          (name): name is string =>
            Boolean(
              name &&
                name !== DB_NAME &&
                /raha|spiritual|remembrance|adhkar|media/i.test(name),
            ),
        );

      for (const otherName of candidateNames) {
        try {
          const otherDb = await new Promise<IDBDatabase>((resolve, reject) => {
            const req = window.indexedDB.open(otherName);
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
          });

          const otherCats: Category[] = [];
          const otherRecords: StoredMediaRecord[] = [];

          if (otherDb.objectStoreNames.contains(STORE_CATEGORIES)) {
            const cats = await new Promise<Category[]>((res) => {
              const tx = otherDb.transaction(STORE_CATEGORIES, 'readonly');
              const req = tx.objectStore(STORE_CATEGORIES).getAll();
              req.onsuccess = () => res((req.result as Category[]) || []);
              req.onerror = () => res([]);
            });
            otherCats.push(...cats);
          }

          for (const storeName of [STORE_MEDIA, STORE_ARCHIVE]) {
            if (otherDb.objectStoreNames.contains(storeName)) {
              const recs = await new Promise<StoredMediaRecord[]>((res) => {
                const tx = otherDb.transaction(storeName, 'readonly');
                const req = tx.objectStore(storeName).getAll();
                req.onsuccess = () => res((req.result as StoredMediaRecord[]) || []);
                req.onerror = () => res([]);
              });
              otherRecords.push(...recs);
            }
          }

          otherDb.close();

          if (otherCats.length > 0 || otherRecords.length > 0) {
            const mainDb = await getDb();
            await new Promise<void>((resolve) => {
              const hasMeta = mainDb.objectStoreNames.contains(STORE_META);
              const stores = hasMeta
                ? [STORE_CATEGORIES, STORE_MEDIA, STORE_ARCHIVE, STORE_META]
                : [STORE_CATEGORIES, STORE_MEDIA, STORE_ARCHIVE];
              const tx = mainDb.transaction(stores, 'readwrite');
              const catStore = tx.objectStore(STORE_CATEGORIES);
              const mediaStore = tx.objectStore(STORE_MEDIA);
              const archiveStore = tx.objectStore(STORE_ARCHIVE);
              const metaStore = hasMeta ? tx.objectStore(STORE_META) : null;

              let existingCats: Category[] = [];
              let mediaIds = new Set<string>();
              let archiveIds = new Set<string>();
              let pending = 3;

              const done = () => {
                pending -= 1;
                if (pending !== 0) return;

                const catIds = new Set([
                  ...DEFAULT_CATEGORIES.map((c) => c.id),
                  ...existingCats.map((c) => c.id),
                ]);
                for (const c of otherCats) {
                  if (
                    c &&
                    c.id &&
                    !catIds.has(c.id) &&
                    !DELETED_DEFAULT_CATEGORY_IDS.has(c.id) &&
                    !isLegacyGriefCategory(c)
                  ) {
                    catStore.put(c);
                    catIds.add(c.id);
                    result.recoveredCategories++;
                  }
                }

                for (const rec of otherRecords) {
                  if (!rec || !rec.id || permanentlyDeletedIds.has(rec.id)) continue;
                  const targetId = getSafeRestoreTargetId(rec);
                  const safeRec: StoredMediaRecord = {
                    ...rec,
                    categoryId: targetId,
                    originalCategoryId: rec.originalCategoryId || targetId,
                  };
                  const shouldRestoreActive = !mediaIds.has(rec.id) && !userDeletedIds.has(rec.id);
                  if (shouldRestoreActive) {
                    mediaStore.put(safeRec);
                    metaStore?.put(stripBinary(safeRec));
                    mediaIds.add(rec.id);
                    result.recoveredFromOtherDbs++;
                    if (!archiveIds.has(rec.id)) {
                      archiveStore.put(stripBinary(safeRec));
                      archiveIds.add(rec.id);
                    }
                  } else if (!archiveIds.has(rec.id)) {
                    // Keep binary in Archive only when item is not active in STORE_MEDIA
                    archiveStore.put(mediaIds.has(rec.id) ? stripBinary(safeRec) : safeRec);
                    archiveIds.add(rec.id);
                  }
                }
              };

              catStore.getAll().onsuccess = (e) => {
                existingCats = ((e.target as IDBRequest).result as Category[]) || [];
                done();
              };
              mediaStore.getAllKeys().onsuccess = (e) => {
                mediaIds = new Set(((e.target as IDBRequest).result as string[]) || []);
                done();
              };
              archiveStore.getAllKeys().onsuccess = (e) => {
                archiveIds = new Set(((e.target as IDBRequest).result as string[]) || []);
                done();
              };

              tx.oncomplete = () => resolve();
              tx.onerror = () => resolve();
              tx.onabort = () => resolve();
            });
          }
        } catch {
          // Ignore unreadable legacy database
        }
      }
    } catch {
      // databases() API not supported on this browser
    }
  }

  // 2) Recover custom categories & link-based items from localStorage mirror + auto-restore unexpected Archive/Media gaps
  const mirroredCats = readMirroredCategories();
  const mirroredLinks = readMirroredLinkMedia();

  if (useMemoryFallback) {
    const catIds = new Set([
      ...DEFAULT_CATEGORIES.map((c) => c.id),
      ...memoryCategories.map((c) => c.id),
    ]);
    for (const c of mirroredCats) {
      if (!catIds.has(c.id)) {
        memoryCategories = [...memoryCategories, c];
        catIds.add(c.id);
        result.recoveredCategories++;
      }
    }
    const mediaIds = new Set(memoryMedia.map((m) => m.id));
    const archiveIds = new Set(memoryArchive.map((a) => a.id));
    for (const arch of memoryArchive) {
      if (!mediaIds.has(arch.id) && !userDeletedIds.has(arch.id) && !permanentlyDeletedIds.has(arch.id)) {
        const targetId =
          arch.categoryId && !DELETED_DEFAULT_CATEGORY_IDS.has(arch.categoryId)
            ? arch.categoryId
            : 'archive';
        memoryMedia = [{ ...arch, categoryId: targetId }, ...memoryMedia];
        mediaIds.add(arch.id);
        result.recoveredFromArchive++;
      }
    }
    for (const link of mirroredLinks) {
      if (permanentlyDeletedIds.has(link.id)) continue;
      if (!archiveIds.has(link.id) || (!mediaIds.has(link.id) && !userDeletedIds.has(link.id))) {
        const item = recordToMediaItem({ ...link, size: 0, data: new ArrayBuffer(0) });
        if (!archiveIds.has(link.id)) {
          memoryArchive = [item, ...memoryArchive];
          archiveIds.add(link.id);
        }
        if (!mediaIds.has(link.id) && !userDeletedIds.has(link.id)) {
          memoryMedia = [item, ...memoryMedia];
          mediaIds.add(link.id);
          result.recoveredFromMirror++;
        }
      }
    }
    return result;
  }

  try {
    const db = await getDb();
    await new Promise<void>((resolve) => {
      const hasMeta = db.objectStoreNames.contains(STORE_META);
      const stores = hasMeta
        ? [STORE_CATEGORIES, STORE_MEDIA, STORE_ARCHIVE, STORE_META]
        : [STORE_CATEGORIES, STORE_MEDIA, STORE_ARCHIVE];
      const tx = createWriteTx(db, stores);
      const catStore = tx.objectStore(STORE_CATEGORIES);
      const mediaStore = tx.objectStore(STORE_MEDIA);
      const archiveStore = tx.objectStore(STORE_ARCHIVE);
      const metaStore = hasMeta ? tx.objectStore(STORE_META) : null;

      let existingCats: Category[] = [];
      let mediaIds = new Set<string>();
      const archiveIds = new Set<string>();
      const linkRecords: StoredMediaRecord[] = [];
      let pending = 2;

      const processArchiveAndMirrors = () => {
        const allCats = [...DEFAULT_CATEGORIES, ...existingCats];
        const catIds = new Set(allCats.map((c) => c.id));

        for (const c of mirroredCats) {
          if (!catIds.has(c.id)) {
            catStore.put(c);
            allCats.push(c);
            catIds.add(c.id);
            result.recoveredCategories++;
          }
        }

        // Stream STORE_ARCHIVE one record at a time (avoids loading all binaries into RAM)
        const cursorReq = archiveStore.openCursor();
        cursorReq.onsuccess = () => {
          const cursor = cursorReq.result;
          if (cursor) {
            const arch = cursor.value as StoredMediaRecord;
            if (arch && arch.id) {
              archiveIds.add(arch.id);
              if (arch.externalUrl) {
                linkRecords.push(stripBinary(arch));
              }
              if (
                !mediaIds.has(arch.id) &&
                !userDeletedIds.has(arch.id) &&
                !permanentlyDeletedIds.has(arch.id)
              ) {
                const targetId = getSafeRestoreTargetId(arch);
                const targetName =
                  arch.originalCategoryName || resolveCategoryNameFromList(allCats, targetId);
                if (targetId !== 'archive' && !catIds.has(targetId)) {
                  const recreated: Category = {
                    id: targetId,
                    name: targetName,
                    subtitle: 'قسم تم استرجاعه تلقائياً من الأرشيف',
                    color: 'teal',
                    iconKey: 'custom',
                    isDefault: false,
                    createdAt: Date.now(),
                  };
                  catStore.put(recreated);
                  allCats.push(recreated);
                  catIds.add(targetId);
                  result.recoveredCategories++;
                }
                const restored: StoredMediaRecord = {
                  ...arch,
                  categoryId: targetId,
                  originalCategoryId: arch.originalCategoryId || targetId,
                  originalCategoryName: targetName,
                };
                const metaOnly = stripBinary(restored);
                mediaStore.put(restored);
                metaStore?.put(metaOnly);
                if (hasBinaryData(arch)) {
                  cursor.update(metaOnly);
                }
                mediaIds.add(arch.id);
                result.recoveredFromArchive++;
              }
            }
            cursor.continue();
            return;
          }

          // Restore link-based items from localStorage mirror if IndexedDB was cleared
          for (const link of mirroredLinks) {
            if (permanentlyDeletedIds.has(link.id)) continue;
            const targetId = getSafeRestoreTargetId({ ...link, size: 0, data: undefined });
            const targetName =
              link.originalCategoryName || resolveCategoryNameFromList(allCats, targetId);
            const rec: StoredMediaRecord = {
              ...link,
              size: 0,
              categoryId: targetId,
              originalCategoryId: link.originalCategoryId || targetId,
              originalCategoryName: targetName,
              data: new ArrayBuffer(0),
            };
            const metaOnly = stripBinary(rec);
            if (!archiveIds.has(link.id)) {
              archiveStore.put(metaOnly);
              archiveIds.add(link.id);
              linkRecords.push(metaOnly);
            }
            if (!mediaIds.has(link.id) && !userDeletedIds.has(link.id)) {
              if (targetId !== 'archive' && !catIds.has(targetId)) {
                const recreated: Category = {
                  id: targetId,
                  name: targetName,
                  subtitle: 'قسم تم استرجاعه تلقائياً من النسخة الاحتياطية',
                  color: 'teal',
                  iconKey: 'custom',
                  isDefault: false,
                  createdAt: Date.now(),
                };
                catStore.put(recreated);
                allCats.push(recreated);
                catIds.add(targetId);
                result.recoveredCategories++;
              }
              mediaStore.put(rec);
              metaStore?.put(metaOnly);
              mediaIds.add(link.id);
              linkRecords.push(metaOnly);
              result.recoveredFromMirror++;
            }
          }

          // Keep mirrors synchronized
          mirrorCategoriesToLocalStorage(allCats);
          if (linkRecords.length > 0) {
            mirrorLinkMediaToLocalStorage(linkRecords);
          }
        };
      };

      const done = () => {
        pending -= 1;
        if (pending === 0) processArchiveAndMirrors();
      };

      catStore.getAll().onsuccess = (e) => {
        existingCats = ((e.target as IDBRequest).result as Category[]) || [];
        done();
      };
      mediaStore.getAllKeys().onsuccess = (e) => {
        mediaIds = new Set(((e.target as IDBRequest).result as string[]) || []);
        done();
      };

      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch {
    // Ignore transient errors
  }

  return result;
}

export interface RestoreArchiveResult {
  restoredCount: number;
  alreadyPresentCount: number;
  totalArchived: number;
}

export async function restoreArchivedFiles(): Promise<RestoreArchiveResult> {
  if (useMemoryFallback) {
    const mediaIds = new Set(memoryMedia.map((m) => m.id));
    let restoredCount = 0;
    let alreadyPresentCount = 0;
    for (const item of memoryArchive) {
      if (mediaIds.has(item.id)) {
        alreadyPresentCount++;
      } else {
        const targetId =
          item.categoryId && item.categoryId !== 'archive' && !DELETED_DEFAULT_CATEGORY_IDS.has(item.categoryId)
            ? item.categoryId
            : item.originalCategoryId &&
                item.originalCategoryId !== 'archive' &&
                !DELETED_DEFAULT_CATEGORY_IDS.has(item.originalCategoryId)
              ? item.originalCategoryId
              : 'archive';
        if (targetId.startsWith('custom_') && !memoryCategories.some((c) => c.id === targetId)) {
          memoryCategories = [
            ...memoryCategories,
            {
              id: targetId,
              name: item.originalCategoryName || 'قسم مسترجع',
              subtitle: 'قسم تم استرجاعه تلقائياً من الأرشيف',
              color: 'teal',
              iconKey: 'custom',
              isDefault: false,
              createdAt: Date.now(),
            },
          ];
        }
        memoryMedia = [{ ...item, categoryId: targetId }, ...memoryMedia];
        mediaIds.add(item.id);
        restoredCount++;
      }
    }
    return {
      restoredCount,
      alreadyPresentCount,
      totalArchived: memoryArchive.length,
    };
  }

  try {
    const db = await getDb();
    return await new Promise<RestoreArchiveResult>((resolve) => {
      const hasMeta = db.objectStoreNames.contains(STORE_META);
      const stores = hasMeta
        ? [STORE_CATEGORIES, STORE_ARCHIVE, STORE_MEDIA, STORE_META]
        : [STORE_CATEGORIES, STORE_ARCHIVE, STORE_MEDIA];
      const tx = createWriteTx(db, stores);
      const catStore = tx.objectStore(STORE_CATEGORIES);
      const archiveStore = tx.objectStore(STORE_ARCHIVE);
      const mediaStore = tx.objectStore(STORE_MEDIA);
      const metaStore = hasMeta ? tx.objectStore(STORE_META) : null;

      let customCats: Category[] = [];
      let mediaKeys = new Set<string>();
      const linkRecords: StoredMediaRecord[] = [];
      let restoredCount = 0;
      let alreadyPresentCount = 0;
      let totalArchived = 0;
      let ready = 2;

      const startArchiveCursor = () => {
        ready -= 1;
        if (ready !== 0) return;
        const existingCatIds = new Set([
          ...DEFAULT_CATEGORIES.map((c) => c.id),
          ...customCats.map((c) => c.id),
        ]);

        const cReq = archiveStore.openCursor();
        cReq.onsuccess = () => {
          const cursor = cReq.result;
          if (!cursor) return;
          const rec = cursor.value as StoredMediaRecord;
          totalArchived++;
          unmarkUserDeletedId(rec.id);

          if (mediaKeys.has(rec.id)) {
            alreadyPresentCount++;
            if (rec.externalUrl) linkRecords.push(stripBinary(rec));
            if (hasBinaryData(rec)) {
              cursor.update(stripBinary(rec));
            }
            cursor.continue();
            return;
          }

          const targetId = getSafeRestoreTargetId(rec);
          if (!existingCatIds.has(targetId) && targetId !== 'archive') {
            catStore.put({
              id: targetId,
              name: rec.originalCategoryName || 'قسم مسترجع',
              subtitle: 'قسم تم استرجاعه تلقائياً من الأرشيف',
              color: 'teal',
              iconKey: 'custom',
              isDefault: false,
              createdAt: Date.now(),
            });
            existingCatIds.add(targetId);
          }

          const restoredRecord: StoredMediaRecord = {
            ...rec,
            categoryId: targetId,
            originalCategoryId: rec.originalCategoryId || targetId,
          };
          const metaCopy = stripBinary(restoredRecord);
          mediaStore.put(restoredRecord);
          if (metaStore) metaStore.put(metaCopy);
          if (metaCopy.externalUrl) linkRecords.push(metaCopy);
          cursor.update(metaCopy);
          mediaKeys.add(rec.id);
          restoredCount++;
          cursor.continue();
        };
      };

      catStore.getAll().onsuccess = (e) => {
        customCats = ((e.target as IDBRequest).result as Category[]) || [];
        startArchiveCursor();
      };
      mediaStore.getAllKeys().onsuccess = (e) => {
        const raw = ((e.target as IDBRequest).result as IDBValidKey[]) || [];
        mediaKeys = new Set(raw.map((k) => String(k)));
        startArchiveCursor();
      };

      tx.oncomplete = () => {
        mirrorCategoriesToLocalStorage([...DEFAULT_CATEGORIES, ...customCats]);
        if (linkRecords.length > 0) {
          mirrorLinkMediaToLocalStorage(linkRecords);
        }
        resolve({
          restoredCount,
          alreadyPresentCount,
          totalArchived,
        });
      };
      tx.onerror = () =>
        resolve({ restoredCount: 0, alreadyPresentCount: 0, totalArchived: 0 });
      tx.onabort = () =>
        resolve({ restoredCount: 0, alreadyPresentCount: 0, totalArchived: 0 });
    });
  } catch {
    return { restoredCount: 0, alreadyPresentCount: 0, totalArchived: 0 };
  }
}

export interface RestoreSingleResult {
  ok: boolean;
  targetCategoryId: string;
  targetCategoryName: string;
  alreadyPresent: boolean;
}

export async function restoreSingleArchivedFile(id: string): Promise<RestoreSingleResult> {
  if (useMemoryFallback) {
    const item = memoryArchive.find((m) => m.id === id);
    if (!item) {
      return { ok: false, targetCategoryId: 'archive', targetCategoryName: 'الأرشيف', alreadyPresent: false };
    }
    const targetId =
      item.categoryId && item.categoryId !== 'archive' && !DELETED_DEFAULT_CATEGORY_IDS.has(item.categoryId)
        ? item.categoryId
        : item.originalCategoryId &&
            item.originalCategoryId !== 'archive' &&
            !DELETED_DEFAULT_CATEGORY_IDS.has(item.originalCategoryId)
          ? item.originalCategoryId
          : 'archive';
    const allCats = [...DEFAULT_CATEGORIES, ...memoryCategories];
    const targetName = item.originalCategoryName || resolveCategoryNameFromList(allCats, targetId);
    const exists = memoryMedia.some((m) => m.id === id);
    if (!exists) {
      if (targetId.startsWith('custom_') && !memoryCategories.some((c) => c.id === targetId)) {
        memoryCategories = [
          ...memoryCategories,
          {
            id: targetId,
            name: targetName,
            subtitle: 'قسم تم استرجاعه تلقائياً من الأرشيف',
            color: 'teal',
            iconKey: 'custom',
            isDefault: false,
            createdAt: Date.now(),
          },
        ];
      }
      memoryMedia = [{ ...item, categoryId: targetId }, ...memoryMedia];
    }
    return { ok: true, targetCategoryId: targetId, targetCategoryName: targetName, alreadyPresent: exists };
  }

  try {
    const db = await getDb();
    return await new Promise<RestoreSingleResult>((resolve) => {
      const hasMeta = db.objectStoreNames.contains(STORE_META);
      const stores = hasMeta
        ? [STORE_CATEGORIES, STORE_ARCHIVE, STORE_MEDIA, STORE_META]
        : [STORE_CATEGORIES, STORE_ARCHIVE, STORE_MEDIA];
      const tx = createWriteTx(db, stores);
      const catStore = tx.objectStore(STORE_CATEGORIES);
      const archiveStore = tx.objectStore(STORE_ARCHIVE);
      const mediaStore = tx.objectStore(STORE_MEDIA);
      const metaStore = hasMeta ? tx.objectStore(STORE_META) : null;

      let customCats: Category[] = [];
      let archivedRec: StoredMediaRecord | undefined;
      let mediaRec: StoredMediaRecord | undefined;
      let result: RestoreSingleResult = {
        ok: false,
        targetCategoryId: 'archive',
        targetCategoryName: 'الأرشيف',
        alreadyPresent: false,
      };
      let pendingReads = 3;

      const finishIfReady = () => {
        pendingReads -= 1;
        if (pendingReads !== 0 || !archivedRec) return;

        const allCats = [...DEFAULT_CATEGORIES, ...customCats];
        const targetId = getSafeRestoreTargetId(archivedRec);
        const targetName =
          archivedRec.originalCategoryName || resolveCategoryNameFromList(allCats, targetId);

        if (targetId !== 'archive' && !allCats.some((c) => c.id === targetId)) {
          catStore.put({
            id: targetId,
            name: targetName,
            subtitle: 'قسم تم استرجاعه تلقائياً من الأرشيف',
            color: 'teal',
            iconKey: 'custom',
            isDefault: false,
            createdAt: Date.now(),
          });
        }

        const sourceForRestore = mediaRec && hasBinaryData(mediaRec) ? mediaRec : archivedRec;
        const restoredRecord: StoredMediaRecord = {
          ...sourceForRestore,
          categoryId: targetId,
          originalCategoryId: archivedRec.originalCategoryId || targetId,
          originalCategoryName: targetName,
        };
        const metaCopy = stripBinary(restoredRecord);

        mediaStore.put(restoredRecord);
        if (metaStore) metaStore.put(metaCopy);
        archiveStore.put(metaCopy);

        result = {
          ok: true,
          targetCategoryId: targetId,
          targetCategoryName: targetName,
          alreadyPresent: Boolean(mediaRec),
        };
      };

      catStore.getAll().onsuccess = (e) => {
        customCats = ((e.target as IDBRequest).result as Category[]) || [];
        finishIfReady();
      };
      archiveStore.get(id).onsuccess = (e) => {
        archivedRec = (e.target as IDBRequest).result as StoredMediaRecord | undefined;
        finishIfReady();
      };
      mediaStore.get(id).onsuccess = (e) => {
        mediaRec = (e.target as IDBRequest).result as StoredMediaRecord | undefined;
        finishIfReady();
      };

      tx.oncomplete = () => {
        if (result.ok) {
          unmarkUserDeletedId(id);
          unmarkPermanentlyDeletedId(id);
        }
        resolve(result);
      };
      tx.onerror = () =>
        resolve({ ok: false, targetCategoryId: 'archive', targetCategoryName: 'الأرشيف', alreadyPresent: false });
      tx.onabort = () =>
        resolve({ ok: false, targetCategoryId: 'archive', targetCategoryName: 'الأرشيف', alreadyPresent: false });
    });
  } catch {
    return { ok: false, targetCategoryId: 'archive', targetCategoryName: 'الأرشيف', alreadyPresent: false };
  }
}

export function extractMediaDuration(file: File, mediaType: MediaType): Promise<number | undefined> {
  if (mediaType === 'image') {
    return Promise.resolve(undefined);
  }

  return new Promise((resolve) => {
    let settled = false;
    const url = URL.createObjectURL(file);
    const el = document.createElement(mediaType === 'audio' ? 'audio' : 'video');
    el.preload = 'metadata';

    const finish = (dur?: number) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(url);
      el.removeAttribute('src');
      el.remove();
      resolve(dur);
    };

    const timer = setTimeout(() => finish(undefined), 3000);

    el.onloadedmetadata = () => {
      clearTimeout(timer);
      const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : undefined;
      finish(dur);
    };

    el.onerror = () => {
      clearTimeout(timer);
      finish(undefined);
    };

    el.src = url;
  });
}

export function generateMediaThumbnail(file: File, mediaType: MediaType): Promise<string | undefined> {
  if (mediaType === 'audio') {
    return Promise.resolve(undefined);
  }

  if (mediaType === 'image') {
    return new Promise((resolve) => {
      let settled = false;
      const url = URL.createObjectURL(file);
      const img = new Image();

      const finish = (dataUrl?: string) => {
        if (settled) return;
        settled = true;
        URL.revokeObjectURL(url);
        resolve(dataUrl);
      };

      const timer = setTimeout(() => finish(undefined), 3500);

      img.onload = () => {
        clearTimeout(timer);
        try {
          const maxDim = 480;
          const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            finish(undefined);
            return;
          }
          ctx.drawImage(img, 0, 0, w, h);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
          canvas.width = 0;
          canvas.height = 0;
          finish(dataUrl);
        } catch {
          finish(undefined);
        }
      };

      img.onerror = () => {
        clearTimeout(timer);
        finish(undefined);
      };

      img.src = url;
    });
  }

  // Video frame capture
  return new Promise((resolve) => {
    let settled = false;
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';

    const finish = (dataUrl?: string) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(url);
      video.pause();
      video.removeAttribute('src');
      video.load();
      resolve(dataUrl);
    };

    const timer = setTimeout(() => finish(undefined), 4000);

    const captureFrame = () => {
      try {
        const vw = video.videoWidth || 480;
        const vh = video.videoHeight || 270;
        const maxDim = 480;
        const scale = Math.min(1, maxDim / Math.max(vw, vh));
        const w = Math.max(1, Math.round(vw * scale));
        const h = Math.max(1, Math.round(vh * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          clearTimeout(timer);
          finish(undefined);
          return;
        }
        ctx.drawImage(video, 0, 0, w, h);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
        canvas.width = 0;
        canvas.height = 0;
        clearTimeout(timer);
        finish(dataUrl);
      } catch {
        clearTimeout(timer);
        finish(undefined);
      }
    };

    video.onloadeddata = () => {
      try {
        const target = Number.isFinite(video.duration) && video.duration > 0.5 ? 0.5 : 0.05;
        video.currentTime = target;
      } catch {
        captureFrame();
      }
    };

    video.onseeked = captureFrame;

    video.onerror = () => {
      clearTimeout(timer);
      finish(undefined);
    };

    video.src = url;
  });
}

async function readFileBytes(file: File): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === 'function') {
    return file.arrayBuffer();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error ?? new Error('تعذر قراءة الملف من الجهاز'));
    reader.readAsArrayBuffer(file);
  });
}

export async function saveMediaFile(params: {
  id?: string;
  categoryId: string;
  mediaType: MediaType;
  title?: string;
  description?: string;
  file?: File;
  thumbnailDataUrl?: string;
  externalUrl?: string;
  sourcePlatform?: string;
  timestampOffset?: number;
}): Promise<MediaItem> {
  const hasRealFile = Boolean(params.file && params.file.size > 32);
  const hasExternalUrl = Boolean(params.externalUrl && params.externalUrl.trim());

  if (!hasRealFile && !hasExternalUrl) {
    throw new Error('EMPTY_FILE');
  }

  const fileName = params.file?.name || 'link_media';
  const rawType = params.file?.type || '';
  const mimeType = inferMimeType(fileName, rawType, params.mediaType);

  let duration: number | undefined;
  let thumbnailDataUrl = params.thumbnailDataUrl;
  let buffer = new ArrayBuffer(0);

  if (hasRealFile && params.file) {
    const [dur, thumb, bytes] = await Promise.all([
      extractMediaDuration(params.file, params.mediaType),
      params.thumbnailDataUrl
        ? Promise.resolve(params.thumbnailDataUrl)
        : generateMediaThumbnail(params.file, params.mediaType),
      readFileBytes(params.file),
    ]);
    duration = dur;
    thumbnailDataUrl = thumb;
    buffer = bytes;

    if (!buffer || buffer.byteLength === 0) {
      if (!hasExternalUrl) {
        throw new Error('FILE_READ_EMPTY');
      }
      buffer = new ArrayBuffer(0);
    }
  }

  const createdAt = Date.now() + (params.timestampOffset || 0);
  const id = params.id?.trim() || `media_${createdAt}_${Math.random().toString(36).slice(2, 8)}`;
  const title =
    params.title?.trim() ||
    (params.file?.name ? params.file.name.replace(/\.[^/.]+$/, '') : 'مقطع من رابط');
  const description = params.description?.trim() || undefined;

  const allCats = await getAllCategories();
  const originalCategoryName = resolveCategoryNameFromList(allCats, params.categoryId);

  const record: StoredMediaRecord = {
    id,
    categoryId: params.categoryId,
    originalCategoryId: params.categoryId,
    originalCategoryName,
    mediaType: params.mediaType,
    title,
    description,
    fileName,
    mimeType,
    size: buffer.byteLength,
    duration,
    thumbnailDataUrl,
    externalUrl: params.externalUrl?.trim() || undefined,
    sourcePlatform: params.sourcePlatform?.trim() || undefined,
    data: buffer,
    createdAt,
  };

  unmarkUserDeletedId(id);
  unmarkPermanentlyDeletedId(id);

  if (useMemoryFallback) {
    const memItem = recordToMediaItem(record);
    memoryMedia = [memItem, ...memoryMedia.filter((m) => m.id !== id)];
    memoryArchive = [memItem, ...memoryArchive.filter((a) => a.id !== id)];
    mirrorLinkMediaToLocalStorage([...memoryArchive, ...memoryMedia]);
    return memItem;
  }

  const finishWrite = beginTrackedWrite();
  try {
    const db = await getDb();
    const metaOnly = stripBinary(record);
    await new Promise<void>((resolve, reject) => {
      const hasMeta = db.objectStoreNames.contains(STORE_META);
      const stores = hasMeta
        ? [STORE_MEDIA, STORE_ARCHIVE, STORE_META]
        : [STORE_MEDIA, STORE_ARCHIVE];
      const tx = createWriteTx(db, stores);
      // Store full binary ONCE in STORE_MEDIA; keep lightweight metadata in STORE_ARCHIVE & STORE_META
      tx.objectStore(STORE_MEDIA).put(record);
      tx.objectStore(STORE_ARCHIVE).put(metaOnly);
      if (hasMeta) {
        tx.objectStore(STORE_META).put(metaOnly);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('IDB_WRITE_FAILED'));
      tx.onabort = () => reject(tx.error ?? new Error('IDB_WRITE_ABORTED'));
    });

    // Read-back verification: ensure the committed key exists on disk before reporting success
    const verified = await new Promise<boolean>((resolve) => {
      try {
        const vTx = db.transaction(STORE_MEDIA, 'readonly');
        const req = vTx.objectStore(STORE_MEDIA).getKey(id);
        req.onsuccess = () => resolve(req.result === id);
        req.onerror = () => resolve(false);
        vTx.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
    if (!verified) {
      throw new Error('SAVE_VERIFICATION_FAILED');
    }

    if (record.externalUrl) {
      const currentMirror = readMirroredLinkMedia();
      mirrorLinkMediaToLocalStorage([...currentMirror.map((m) => ({ ...m, size: 0, data: undefined })), record]);
    }
    return recordToMediaItem(record);
  } catch (err) {
    const errName = err instanceof Error ? err.name : '';
    if (errName === 'QuotaExceededError') {
      throw new Error('QUOTA_EXCEEDED');
    }
    if (isIndexedDbUnavailableError(err)) {
      useMemoryFallback = true;
      const memItem = recordToMediaItem(record);
      memoryMedia = [memItem, ...memoryMedia.filter((m) => m.id !== id)];
      memoryArchive = [memItem, ...memoryArchive.filter((a) => a.id !== id)];
      mirrorLinkMediaToLocalStorage([...memoryArchive, ...memoryMedia]);
      return memItem;
    }
    throw err;
  } finally {
    finishWrite();
  }
}

export async function saveMediaBatch(
  entries: Array<{
    categoryId: string;
    mediaType: MediaType;
    title?: string;
    description?: string;
    file?: File;
    thumbnailDataUrl?: string;
    externalUrl?: string;
    sourcePlatform?: string;
  }>,
  onProgress?: (completed: number, total: number) => void,
): Promise<MediaItem[]> {
  const saved: MediaItem[] = [];
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const item = await saveMediaFile({
      categoryId: entry.categoryId,
      mediaType: entry.mediaType,
      title: entry.title,
      description: entry.description,
      file: entry.file,
      thumbnailDataUrl: entry.thumbnailDataUrl,
      externalUrl: entry.externalUrl,
      sourcePlatform: entry.sourcePlatform,
      timestampOffset: i,
    });
    saved.push(item);
    onProgress?.(i + 1, entries.length);
  }
  return saved;
}

export async function deleteMediaFile(id: string): Promise<void> {
  markUserDeletedId(id);

  if (useMemoryFallback) {
    const target = memoryMedia.find((m) => m.id === id);
    if (target && !memoryArchive.some((a) => a.id === id)) {
      memoryArchive = [target, ...memoryArchive];
    }
    memoryMedia = memoryMedia.filter((m) => m.id !== id);
    return;
  }

  const finishWrite = beginTrackedWrite();
  try {
    const db = await getDb();
    await new Promise<void>((resolve, reject) => {
      const hasMeta = db.objectStoreNames.contains(STORE_META);
      const stores = hasMeta
        ? [STORE_MEDIA, STORE_ARCHIVE, STORE_META]
        : [STORE_MEDIA, STORE_ARCHIVE];
      const tx = createWriteTx(db, stores);
      const mediaStore = tx.objectStore(STORE_MEDIA);
      const archiveStore = tx.objectStore(STORE_ARCHIVE);
      const metaStore = hasMeta ? tx.objectStore(STORE_META) : null;
      const getReq = mediaStore.get(id);

      getReq.onsuccess = () => {
        const record = getReq.result as StoredMediaRecord | undefined;
        if (record) {
          const archivedCopy: StoredMediaRecord = {
            ...record,
            originalCategoryId: record.originalCategoryId || record.categoryId,
          };
          if (hasBinaryData(record)) {
            // Move full binary to Archive so the clip remains playable and restorable
            archiveStore.put(archivedCopy);
          } else {
            const archCheck = archiveStore.get(id);
            archCheck.onsuccess = () => {
              const existingArch = archCheck.result as StoredMediaRecord | undefined;
              if (!hasBinaryData(existingArch)) {
                archiveStore.put(archivedCopy);
              }
            };
          }
        }
        mediaStore.delete(id);
        metaStore?.delete(id);
      };
      getReq.onerror = () => {
        mediaStore.delete(id);
        metaStore?.delete(id);
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('تعذر حذف الملف'));
      tx.onabort = () => reject(tx.error ?? new Error('تعذر حذف الملف'));
    });
  } catch (err) {
    if (isIndexedDbUnavailableError(err)) {
      useMemoryFallback = true;
    }
    memoryMedia = memoryMedia.filter((m) => m.id !== id);
  } finally {
    finishWrite();
  }
}

export async function deleteArchivedMediaFile(id: string): Promise<void> {
  markUserDeletedId(id);
  markPermanentlyDeletedId(id);

  // Remove from localStorage link mirror as well
  try {
    const filtered = readMirroredLinkMedia().filter((m) => m.id !== id);
    localStorage.setItem(BACKUP_LINK_MEDIA_KEY, JSON.stringify(filtered));
  } catch {
    // Ignore
  }

  if (useMemoryFallback) {
    memoryMedia = memoryMedia.filter((m) => m.id !== id);
    memoryArchive = memoryArchive.filter((m) => m.id !== id);
    return;
  }

  const finishWrite = beginTrackedWrite();
  try {
    const db = await getDb();
    await new Promise<void>((resolve, reject) => {
      const hasMeta = db.objectStoreNames.contains(STORE_META);
      const stores = hasMeta
        ? [STORE_MEDIA, STORE_ARCHIVE, STORE_META]
        : [STORE_MEDIA, STORE_ARCHIVE];
      const tx = createWriteTx(db, stores);
      tx.objectStore(STORE_MEDIA).delete(id);
      tx.objectStore(STORE_ARCHIVE).delete(id);
      if (hasMeta) {
        tx.objectStore(STORE_META).delete(id);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('تعذر حذف الملف من الأرشيف'));
      tx.onabort = () => reject(tx.error ?? new Error('تعذر حذف الملف من الأرشيف'));
    });
  } catch (err) {
    if (isIndexedDbUnavailableError(err)) {
      useMemoryFallback = true;
    }
    memoryMedia = memoryMedia.filter((m) => m.id !== id);
    memoryArchive = memoryArchive.filter((m) => m.id !== id);
  } finally {
    finishWrite();
  }
}

export async function moveMediaToCategory(
  id: string,
  targetCategoryId: string,
): Promise<void> {
  const allCats = await getAllCategories();
  const targetCategoryName = resolveCategoryNameFromList(allCats, targetCategoryId);

  if (useMemoryFallback) {
    memoryMedia = memoryMedia.map((m) =>
      m.id === id
        ? {
            ...m,
            categoryId: targetCategoryId,
            originalCategoryId: targetCategoryId,
            originalCategoryName: targetCategoryName,
          }
        : m,
    );
    memoryArchive = memoryArchive.map((m) =>
      m.id === id
        ? {
            ...m,
            categoryId: targetCategoryId,
            originalCategoryId: targetCategoryId,
            originalCategoryName: targetCategoryName,
          }
        : m,
    );
    return;
  }

  unmarkUserDeletedId(id);

  const finishWrite = beginTrackedWrite();
  try {
    const db = await getDb();
    let updatedRec: StoredMediaRecord | undefined;
    await new Promise<void>((resolve, reject) => {
      const hasMeta = db.objectStoreNames.contains(STORE_META);
      const stores = hasMeta
        ? [STORE_MEDIA, STORE_ARCHIVE, STORE_META]
        : [STORE_MEDIA, STORE_ARCHIVE];
      const tx = createWriteTx(db, stores);
      const store = tx.objectStore(STORE_MEDIA);
      const archiveStore = tx.objectStore(STORE_ARCHIVE);
      const metaStore = hasMeta ? tx.objectStore(STORE_META) : null;
      const getReq = store.get(id);

      getReq.onsuccess = () => {
        const record = getReq.result as StoredMediaRecord | undefined;
        if (record) {
          record.categoryId = targetCategoryId;
          record.originalCategoryId = targetCategoryId;
          record.originalCategoryName = targetCategoryName;
          const metaOnly = stripBinary(record);
          updatedRec = metaOnly;
          // Full binary lives in STORE_MEDIA; keep metadata-only copy in STORE_ARCHIVE & STORE_META
          store.put(record);
          archiveStore.put(metaOnly);
          metaStore?.put(metaOnly);
        } else {
          const archGet = archiveStore.get(id);
          archGet.onsuccess = () => {
            const archRec = archGet.result as StoredMediaRecord | undefined;
            if (archRec) {
              archRec.categoryId = targetCategoryId;
              archRec.originalCategoryId = targetCategoryId;
              archRec.originalCategoryName = targetCategoryName;
              const metaOnly = stripBinary(archRec);
              updatedRec = metaOnly;
              store.put(archRec);
              archiveStore.put(metaOnly);
              metaStore?.put(metaOnly);
            }
          };
        }
      };
      getReq.onerror = () => reject(getReq.error ?? new Error('تعذر العثور على المقطع'));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('تعذر نقل المقطع'));
      tx.onabort = () => reject(tx.error ?? new Error('تعذر نقل المقطع'));
    });
    if (updatedRec && updatedRec.externalUrl) {
      const currentMirror = readMirroredLinkMedia();
      mirrorLinkMediaToLocalStorage([...currentMirror.map((m) => ({ ...m, size: 0, data: undefined })), updatedRec]);
    }
  } catch (err) {
    if (isIndexedDbUnavailableError(err)) {
      useMemoryFallback = true;
    }
    memoryMedia = memoryMedia.map((m) =>
      m.id === id
        ? {
            ...m,
            categoryId: targetCategoryId,
            originalCategoryId: targetCategoryId,
            originalCategoryName: targetCategoryName,
          }
        : m,
    );
  } finally {
    finishWrite();
  }
}

export function formatDuration(seconds?: number): string {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) {
    return '';
  }
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function inferCategoryFromFilename(fileName: string, title?: string): string {
  const text = `${fileName} ${title || ''}`.toLowerCase();

  if (/أذكار|اذكار|adhkar|zekr|morning|evening|صباح|مساء|تسبيح/i.test(text)) {
    return 'remembrances';
  }
  if (/أدعية|ادعية|dua|supplication|مناجاة|دعاء/i.test(text)) {
    return 'supplications';
  }
  if (/قرآن|قران|quran|آية|اية|سورة|تلاوة|surah|ayah/i.test(text)) {
    return 'quran_verses';
  }
  if (/رثاء|فقيد|ميت|رحيل|أحبة|احبة|grief|mourning/i.test(text)) {
    return 'sad_peaceful_audio';
  }
  if (/تعاليم|أخلاق|اخلاق|علم|سنة|sunnah|teachings|islamic/i.test(text)) {
    return 'teachings';
  }
  if (/موسيقى|ناي|حزين|حزينة|sad|peaceful|relax|استرخاء|هدوء|melody/i.test(text)) {
    return 'sad_peaceful_audio';
  }
  if (/حكمة|حكم|موعظة|مواعظ|wisdom|lesson/i.test(text)) {
    return 'wisdom';
  }
  if (/حديث|أحاديث|احاديث|hadith|نبوي|صحيح/i.test(text)) {
    return 'hadiths';
  }

  // Default fallback: Archive
  return 'archive';
}

export async function seedQuranRemembrancesIfNeeded(): Promise<void> {
  try {
    const [remItems, archiveItems] = await Promise.all([
      getMediaByCategory('remembrances'),
      getAllArchiveItems(),
    ]);
    const hasAnyRemembrance =
      remItems.length > 0 ||
      archiveItems.some(
        (item) =>
          item.categoryId === 'remembrances' ||
          item.originalCategoryId === 'remembrances' ||
          item.id.startsWith('quran_recitation_'),
      );

    if (hasAnyRemembrance) {
      try {
        localStorage.setItem(QURAN_SEED_FLAG_KEY, '1');
      } catch {
        // Ignore storage error
      }
      return;
    }

    const permanentDeleted = readStringSet(USER_DELETED_PERMANENT_KEY);

    const quranRemembrances = [
      {
        title: 'رَبَّنَا آتِنَا فِي الدُّنْيَا حَسَنَةً وَفِي الْآخِرَةِ حَسَنَةً وَقِنَا عَذَابَ النَّارِ',
        description: 'سورة البقرة: 201 - تلاوة الشيخ ماهر المعيقلي',
        externalUrl: 'https://server11.mp3quran.net/maher/002.mp3',
        mediaType: 'audio' as MediaType,
      },
      {
        title: 'رَبَّنَا أَفْرِغْ عَلَيْنَا صَبْرًا وَثَبِّتْ أَقْدَامَنَا وَانْصُرْنَا عَلَى الْقَوْمِ الْكَافِرِينَ',
        description: 'سورة البقرة: 250 - تلاوة الشيخ ماهر المعيقلي',
        externalUrl: 'https://server11.mp3quran.net/maher/002.mp3',
        mediaType: 'audio' as MediaType,
      },
      {
        title: 'رَبَّنَا لَا تُؤَاخِذْنَا إِنْ نَسِينَا أَوْ أَخْطَأْنَا',
        description: 'سورة البقرة: 286 - تلاوة الشيخ ماهر المعيقلي',
        externalUrl: 'https://server11.mp3quran.net/maher/002.mp3',
        mediaType: 'audio' as MediaType,
      },
      {
        title: 'رَبَّنَا لَا تُزِغْ قُلُوبَنَا بَعْدَ إِذْ هَدَيْتَنَا وَهَبْ لَنَا مِنْ لَدُنْكَ رَحْمَةً إِنَّكَ أَنْتَ الْوَهَّابُ',
        description: 'سورة آل عمران: 8 - تلاوة الشيخ ماهر المعيقلي',
        externalUrl: 'https://server11.mp3quran.net/maher/003.mp3',
        mediaType: 'audio' as MediaType,
      },
      {
        title: 'رَبَّنَا إِنَّنا آمَنَّا فَاغْفِرْ لَنَا ذُنُوبَنَا وَقِنَا عَذَابَ النَّارِ',
        description: 'سورة آل عمران: 16 - تلاوة الشيخ ماهر المعيقلي',
        externalUrl: 'https://server11.mp3quran.net/maher/003.mp3',
        mediaType: 'audio' as MediaType,
      },
      {
        title: 'رَبِّ هَبْ لِي مِنْ لَدُنْكَ ذُرِّيَّةً طَيِّبَةً إِنَّكَ سَمِيعُ الدُّعَاءِ',
        description: 'سورة آل عمران: 38 - تلاوة الشيخ ماهر المعيقلي',
        externalUrl: 'https://server11.mp3quran.net/maher/003.mp3',
        mediaType: 'audio' as MediaType,
      },
      {
        title: 'رَبَّنَا اغْفِرْ لَنَا ذُنُوبَنَا وَإِسْرَافَنَا فِي أَمْرِنَا وَثَبِّتْ أَقْدَامَنَا وَانْصُرْنَا عَلَى الْقَوْمِ الْكَافِرِينَ',
        description: 'سورة آل عمران: 147 - تلاوة الشيخ ماهر المعيقلي',
        externalUrl: 'https://server11.mp3quran.net/maher/003.mp3',
        mediaType: 'audio' as MediaType,
      },
      {
        title: 'رَبَّنَا مَا خَلَقْتَ هَذَا بَاطِلًا سُبْحَانَكَ فَقِنَا عَذَابَ النَّارِ',
        description: 'سورة آل عمران: 191 - تلاوة الشيخ ماهر المعيقلي',
        externalUrl: 'https://server11.mp3quran.net/maher/003.mp3',
        mediaType: 'audio' as MediaType,
      },
      {
        title: 'رَبَّنَا ظَلَمْنَا أَنْفُسَنَا وَإِنْ لَمْ تَغْفِرْ لَنَا وَتَرْحَمْنَا لَنَكُونَنَّ مِنَ الْخَاسِرِينَ',
        description: 'سورة الأعراف: 23 - تلاوة الشيخ ماهر المعيقلي',
        externalUrl: 'https://server11.mp3quran.net/maher/007.mp3',
        mediaType: 'audio' as MediaType,
      },
      {
        title: 'رَبِّ اجْعَلْنِي مُقِيمَ الصَّلَاةِ وَمِنْ ذُرِّيَّتِي رَبَّنَا وَتَقَبَّلْ دُعَاءِ',
        description: 'سورة إبراهيم: 40 - تلاوة الشيخ ماهر المعيقلي',
        externalUrl: 'https://server11.mp3quran.net/maher/014.mp3',
        mediaType: 'audio' as MediaType,
      },
      {
        title: 'رَبِّ اشْرَحْ لِي صَدْرِي * وَيَسِّرْ لِي أَمْرِي',
        description: 'سورة طه: 25-26 - تلاوة الشيخ ماهر المعيقلي',
        externalUrl: 'https://server11.mp3quran.net/maher/020.mp3',
        mediaType: 'audio' as MediaType,
      },
      {
        title: 'رَبِّ زِدْنِي عِلْمًا',
        description: 'سورة طه: 114 - تلاوة الشيخ ماهر المعيقلي',
        externalUrl: 'https://server11.mp3quran.net/maher/020.mp3',
        mediaType: 'audio' as MediaType,
      },
      {
        title: 'رَبِّ أَنْزِلْنِي مُنْزَلًا مُبَارَكًا وَأَنْتَ خَيْرُ الْمُنْزِلِينَ',
        description: 'سورة المؤمنون: 29 - تلاوة الشيخ ماهر المعيقلي',
        externalUrl: 'https://server11.mp3quran.net/maher/023.mp3',
        mediaType: 'audio' as MediaType,
      },
      {
        title: 'رَبِّ اغْفِرْ لِي وَلِوَالِدَيَّ وَلِمَنْ دَخَلَ بَيْتِيَ مُؤْمِنًا',
        description: 'سورة نوح: 28 - تلاوة الشيخ ماهر المعيقلي',
        externalUrl: 'https://server11.mp3quran.net/maher/071.mp3',
        mediaType: 'audio' as MediaType,
      },
    ];

    // Only skip seeding if user explicitly deleted every single seeded Quran item from the Archive
    const allExplicitlyDeleted = quranRemembrances.every((_, idx) =>
      permanentDeleted.has(`quran_recitation_${String(idx + 1).padStart(2, '0')}`),
    );
    if (allExplicitlyDeleted) return;

    for (let i = 0; i < quranRemembrances.length; i++) {
      const id = `quran_recitation_${String(i + 1).padStart(2, '0')}`;
      if (permanentDeleted.has(id)) continue;
      const item = quranRemembrances[i];
      await saveMediaFile({
        id,
        categoryId: 'remembrances',
        mediaType: item.mediaType,
        title: item.title,
        description: item.description,
        externalUrl: item.externalUrl,
        sourcePlatform: 'القرآن الكريم - الشيخ ماهر المعيقلي',
        timestampOffset: i,
      });
    }
    try {
      localStorage.setItem(QURAN_SEED_FLAG_KEY, '1');
    } catch {
      // Ignore storage error
    }
  } catch {
    // Ignore
  }
}

export async function seedSampleDefaultFilesIfNeeded(): Promise<void> {}

export async function migrateLegacyGriefCategory(): Promise<number> {
  const LEGACY_ID = 'grief_remembrance';
  const TARGET_ID = 'sad_peaceful_audio';
  const TARGET_NAME = 'رثاء';

  const legacyIds = new Set<string>([LEGACY_ID]);

  // Read any mirrored categories that match legacy grief/sad names
  try {
    const rawMirror = localStorage.getItem(BACKUP_CATEGORIES_KEY);
    if (rawMirror) {
      const parsed = JSON.parse(rawMirror);
      if (Array.isArray(parsed)) {
        for (const c of parsed) {
          if (c && typeof c.id === 'string' && isLegacyGriefCategory(c)) {
            legacyIds.add(c.id);
          }
        }
      }
    }
  } catch {
    // Ignore parse errors
  }

  // Migrate in-memory fallback if active
  if (useMemoryFallback) {
    for (const c of memoryCategories) {
      if (isLegacyGriefCategory(c)) {
        legacyIds.add(c.id);
      }
    }
    let moved = 0;
    memoryCategories = memoryCategories.filter(
      (c) => !legacyIds.has(c.id) && c.id !== TARGET_ID && !isLegacyGriefCategory(c),
    );
    memoryMedia = memoryMedia.map((item) => {
      const matchCat = legacyIds.has(item.categoryId);
      const matchOrig = Boolean(item.originalCategoryId && legacyIds.has(item.originalCategoryId));
      if (matchCat || matchOrig) {
        if (matchCat) moved += 1;
        return {
          ...item,
          categoryId: matchCat ? TARGET_ID : item.categoryId,
          originalCategoryId: matchOrig ? TARGET_ID : item.originalCategoryId,
          originalCategoryName: matchOrig ? TARGET_NAME : item.originalCategoryName,
        };
      }
      return item;
    });
    memoryArchive = memoryArchive.map((item) => {
      const matchCat = legacyIds.has(item.categoryId);
      const matchOrig = Boolean(item.originalCategoryId && legacyIds.has(item.originalCategoryId));
      if (matchCat || matchOrig) {
        return {
          ...item,
          categoryId: matchCat ? TARGET_ID : item.categoryId,
          originalCategoryId: matchOrig ? TARGET_ID : item.originalCategoryId,
          originalCategoryName: matchOrig ? TARGET_NAME : item.originalCategoryName,
        };
      }
      return item;
    });
    return moved;
  }

  try {
    const db = await getDb();
    const hasMeta = db.objectStoreNames.contains(STORE_META);
    const stores = hasMeta
      ? [STORE_CATEGORIES, STORE_MEDIA, STORE_ARCHIVE, STORE_META]
      : [STORE_CATEGORIES, STORE_MEDIA, STORE_ARCHIVE];

    // First discover any legacy/duplicate grief or sad categories persisted in STORE_CATEGORIES
    const existingCats: Category[] = await new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_CATEGORIES, 'readonly');
        const req = tx.objectStore(STORE_CATEGORIES).getAll();
        req.onsuccess = () => resolve((req.result as Category[]) || []);
        req.onerror = () => resolve([]);
      } catch {
        resolve([]);
      }
    });

    for (const c of existingCats) {
      if (c && typeof c.id === 'string' && isLegacyGriefCategory(c)) {
        legacyIds.add(c.id);
      }
    }

    // Also clean localStorage mirrors
    try {
      const mirroredLinks = readMirroredLinkMedia();
      let mirrorChanged = false;
      const updatedLinks = mirroredLinks.map((rec) => {
        const matchCat = legacyIds.has(rec.categoryId);
        const matchOrig = Boolean(rec.originalCategoryId && legacyIds.has(rec.originalCategoryId));
        if (matchCat || matchOrig) {
          mirrorChanged = true;
          return {
            ...rec,
            categoryId: matchCat ? TARGET_ID : rec.categoryId,
            originalCategoryId: matchOrig ? TARGET_ID : rec.originalCategoryId,
            originalCategoryName: matchOrig ? TARGET_NAME : rec.originalCategoryName,
          };
        }
        return rec;
      });
      if (mirrorChanged) {
        localStorage.setItem(BACKUP_LINK_MEDIA_KEY, JSON.stringify(updatedLinks));
      }

      const rawCats = localStorage.getItem(BACKUP_CATEGORIES_KEY);
      if (rawCats) {
        const parsed = JSON.parse(rawCats);
        if (Array.isArray(parsed)) {
          const filteredCats = parsed.filter(
            (c: Category) =>
              c &&
              typeof c.id === 'string' &&
              !legacyIds.has(c.id) &&
              c.id !== TARGET_ID &&
              !isLegacyGriefCategory(c),
          );
          if (filteredCats.length !== parsed.length) {
            localStorage.setItem(BACKUP_CATEGORIES_KEY, JSON.stringify(filteredCats));
          }
        }
      }
    } catch {
      // Ignore mirror error
    }

    return await new Promise<number>((resolve) => {
      let moved = 0;
      const tx = createWriteTx(db, stores);
      const catStore = tx.objectStore(STORE_CATEGORIES);
      const mediaStore = tx.objectStore(STORE_MEDIA);
      const archiveStore = tx.objectStore(STORE_ARCHIVE);
      const metaStore = hasMeta ? tx.objectStore(STORE_META) : null;

      // Remove stale/duplicate grief or sad-music category entries (and any stale override of TARGET_ID)
      for (const id of legacyIds) {
        catStore.delete(id);
      }
      catStore.delete(TARGET_ID);

      const migrateStore = (store: IDBObjectStore, countActive: boolean) => {
        const cursorReq = store.openCursor();
        cursorReq.onsuccess = (event) => {
          const cursor = (event.target as IDBRequest<IDBCursorWithValue | null>).result;
          if (!cursor) return;
          const rec = cursor.value as StoredMediaRecord;
          if (rec) {
            const matchCat = legacyIds.has(rec.categoryId);
            const matchOrig = Boolean(
              rec.originalCategoryId && legacyIds.has(rec.originalCategoryId),
            );
            if (matchCat || matchOrig) {
              if (countActive && matchCat) {
                moved += 1;
              }
              const nextRec: StoredMediaRecord = {
                ...rec,
                categoryId: matchCat ? TARGET_ID : rec.categoryId,
                originalCategoryId: matchOrig ? TARGET_ID : rec.originalCategoryId,
                originalCategoryName: matchOrig ? TARGET_NAME : rec.originalCategoryName,
              };
              cursor.update(nextRec);
            }
          }
          cursor.continue();
        };
      };

      migrateStore(mediaStore, true);
      if (metaStore) migrateStore(metaStore, false);
      migrateStore(archiveStore, false);

      tx.oncomplete = () => resolve(moved);
      tx.onerror = () => resolve(0);
      tx.onabort = () => resolve(0);
    });
  } catch {
    return 0;
  }
}



