const TTS_ERROR_MESSAGE = 'تعذر تشغيل الصوت';
const AUDIO_CACHE_VERSION = '8';
const TTS_FETCH_TIMEOUT_MS = 8000;
const FIRST_CHUNK_MAX_CHARS = 90;
const MAX_CHUNK_CHARS = 450;
const MAX_CHUNKS = 3;
const SESSION_CACHE_KEY = 'raha_tts_cache_v8';
const LEGACY_AUDIO_CACHE_KEYS = [
  'raha_tts_cache_v1',
  'raha_tts_cache_v2',
  'raha_tts_cache_v3',
  'raha_tts_cache_v4',
  'raha_tts_cache_v5',
  'raha_tts_cache_v6',
  'raha_tts_cache_v7',
];
const MAX_SESSION_CACHE_ENTRIES = 24;
const MAX_CONCURRENT_PRELOADS = 2;

// Tiny valid silent PCM WAV for iOS Safari autoplay unlock on first user gesture
const SILENT_AUDIO_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

export interface TtsState {
  ownerKey: string | null;
  isLoading: boolean;
  isPlaying: boolean;
  chunkIndex: number;
  chunkTotal: number;
}

interface SessionCacheRecord {
  chunks: string[]; // base64 data URLs
  ts: number;
}

// In-memory cache keyed by cardId + text hash
export const audioCache: Record<string, string[]> = {};
const preloadQueue: Array<{ cardId: number; text: string }> = [];
const inFlightPreloadKeys = new Set<string>();
let activePreloads = 0;

const objectUrls = new Set<string>();

let cachedAudio: HTMLAudioElement | null = null;
let audioUnlocked = false;
let unlockBound = false;
let activeOwnerKey: string | null = null;
let activeChunkIndex = 0;
let activeChunkTotal = 0;
let playbackSessionId = 0;
let activeAbortController: AbortController | null = null;
let isUnlockingSilent = false;
let onChunkEndedHandler: (() => void) | null = null;
let onChunkErrorHandler: (() => void) | null = null;

const stateListeners = new Set<(state: TtsState) => void>();

function emitState(
  ownerKey: string | null,
  isLoading: boolean,
  isPlaying: boolean,
  chunkIndex = activeChunkIndex,
  chunkTotal = activeChunkTotal,
): void {
  activeOwnerKey = ownerKey;
  activeChunkIndex = ownerKey ? chunkIndex : 0;
  activeChunkTotal = ownerKey ? chunkTotal : 0;
  const snapshot: TtsState = {
    ownerKey,
    isLoading,
    isPlaying,
    chunkIndex: activeChunkIndex,
    chunkTotal: activeChunkTotal,
  };
  for (const listener of stateListeners) {
    try {
      listener(snapshot);
    } catch {
      // Ignore listener errors
    }
  }
}

export function subscribeTts(listener: (state: TtsState) => void): () => void {
  stateListeners.add(listener);
  return () => {
    stateListeners.delete(listener);
  };
}

/**
 * Cleans Arabic narration text before speaking:
 * - Replaces newlines with ". "
 * - Removes list numbers ("1.", "2.", "1-", "١.", "١-")
 * - Removes emojis, brackets, diacritics, and excessive symbols
 */
export function cleanTextForTts(raw: string): string {
  return String(raw || '')
    .replace(/ﷺ/g, 'صلى الله عليه وسلم')
    .replace(/ﷻ/g, 'جل جلاله')
    .replace(/\r\n?/g, '\n')
    // Strip leading list markers on lines: "1.", "2)", "1-", "١.", "١-"
    .replace(/(?:^|\n)\s*(?:\d+|[٠-٩]+)\s*[.\-)\]:]+\s*/g, '\n')
    // Replace newlines with ". "
    .replace(/\n+/g, '. ')
    // Strip inline numbered list bullets after punctuation
    .replace(/([.،؛:!?؟])\s*(?:\d+|[٠-٩]+)\s*[.\-)\]:]+\s*/g, '$1 ')
    // Strip emojis & pictographs
    .replace(/\p{Extended_Pictographic}|\uFE0F|\u200D/gu, ' ')
    // Strip Arabic tashkeel / diacritics / tatweel
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    // Replace ampersand with Arabic "and"
    .replace(/&/g, ' و ')
    // Strip brackets, quotes, bullets, and excessive symbols
    .replace(/[()[\]{}<>«»""“”‘’'"•▪︎▸▹►…—–_~`^*#|\\/+=@]/g, ' ')
    // Normalize punctuation spacing and collapse duplicates
    .replace(/\s*([.,،؛:!?؟])\s*/g, '$1 ')
    .replace(/([.,،؛:!?؟])(?:\s*[.,،؛:!?؟])+/g, '$1 ')
    .replace(/\s+/g, ' ')
    .replace(/^[.,،؛:\s]+|[.,،؛:\s]+$/g, '')
    .trim();
}

/**
 * Builds canonical spoken narration string from ordered card fields.
 */
export function buildSpokenText(parts: Array<string | undefined | null>): string {
  return cleanTextForTts(
    parts
      .map((part) => (part ? cleanTextForTts(part) : ''))
      .filter(Boolean)
      .join('. '),
  );
}

function hashText(str: string): string {
  let h = 5381;
  for (let i = 0; i < str.length; i++) {
    h = ((h << 5) + h + str.charCodeAt(i)) | 0;
  }
  return (h >>> 0).toString(36);
}

function makeCacheKey(cardId: number, cleanedText: string): string {
  return `${cardId}:${hashText(cleanedText)}`;
}

function takePrefixChunk(text: string, maxLen: number): { head: string; tail: string } {
  if (text.length <= maxLen) {
    return { head: text, tail: '' };
  }

  const window = text.slice(0, maxLen);

  const sentenceMatch = Math.max(
    window.lastIndexOf('. '),
    window.lastIndexOf('! '),
    window.lastIndexOf('؟ '),
    window.lastIndexOf('؛ '),
  );
  if (sentenceMatch >= 8) {
    return {
      head: text.slice(0, sentenceMatch + 1).trim(),
      tail: text.slice(sentenceMatch + 1).trim(),
    };
  }

  const commaMatch = Math.max(window.lastIndexOf('، '), window.lastIndexOf(', '));
  if (commaMatch >= 16) {
    return {
      head: text.slice(0, commaMatch + 1).trim(),
      tail: text.slice(commaMatch + 1).trim(),
    };
  }

  const spaceMatch = window.lastIndexOf(' ');
  if (spaceMatch >= 12) {
    return {
      head: text.slice(0, spaceMatch).trim(),
      tail: text.slice(spaceMatch).trim(),
    };
  }

  return {
    head: window.trim(),
    tail: text.slice(maxLen).trim(),
  };
}

function splitLongSegment(segment: string, maxLen: number): string[] {
  const parts: string[] = [];
  const clauses = segment.split(/(?<=[،,;])\s+/);
  let current = '';

  for (const clause of clauses) {
    if (!clause) continue;
    if ((current + ' ' + clause).trim().length <= maxLen) {
      current = current ? `${current} ${clause}` : clause;
      continue;
    }
    if (current) {
      parts.push(current.trim());
      current = '';
    }
    if (clause.length <= maxLen) {
      current = clause;
    } else {
      for (const word of clause.split(/\s+/)) {
        if (!word) continue;
        if ((current + ' ' + word).trim().length <= maxLen) {
          current = current ? `${current} ${word}` : word;
        } else {
          if (current) parts.push(current.trim());
          current = word.slice(0, maxLen);
        }
      }
    }
  }
  if (current.trim()) {
    parts.push(current.trim());
  }
  return parts;
}

/**
 * Keeps the first chunk short (<= 90 chars) for fast time-to-first-audio on /api/tts,
 * then packs remaining text into at most 2 more chunks (<= 450 chars each).
 */
function splitIntoChunks(text: string): string[] {
  const cleaned = cleanTextForTts(text);
  if (!cleaned) return [];
  if (cleaned.length <= FIRST_CHUNK_MAX_CHARS) return [cleaned];

  const { head, tail } = takePrefixChunk(cleaned, FIRST_CHUNK_MAX_CHARS);
  if (!tail) return [head];

  const sentences = tail.split(/(?<=[.!؟؛])\s+/).filter(Boolean);
  const restPacked: string[] = [];
  let current = '';

  for (const sentence of sentences) {
    if (sentence.length > MAX_CHUNK_CHARS) {
      if (current) {
        restPacked.push(current.trim());
        current = '';
      }
      restPacked.push(...splitLongSegment(sentence, MAX_CHUNK_CHARS));
      continue;
    }
    if ((current + ' ' + sentence).trim().length <= MAX_CHUNK_CHARS) {
      current = current ? `${current} ${sentence}` : sentence;
    } else {
      if (current) restPacked.push(current.trim());
      current = sentence;
    }
  }
  if (current.trim()) {
    restPacked.push(current.trim());
  }

  const maxRest = MAX_CHUNKS - 1;
  if (restPacked.length <= maxRest) {
    return [head, ...restPacked].filter(Boolean);
  }

  const limitedRest = restPacked.slice(0, maxRest - 1);
  const overflow = restPacked.slice(maxRest - 1).join(' ').slice(0, MAX_CHUNK_CHARS).trim();
  return [head, ...limitedRest, overflow].filter(Boolean);
}

let legacyCachePurged = false;
function purgeLegacySessionCaches(): void {
  if (legacyCachePurged || typeof window === 'undefined') return;
  legacyCachePurged = true;
  const stores: Array<Storage | undefined> = [window.sessionStorage, window.localStorage];
  for (const store of stores) {
    if (!store) continue;
    try {
      for (const key of LEGACY_AUDIO_CACHE_KEYS) {
        store.removeItem(key);
      }
      for (let i = store.length - 1; i >= 0; i--) {
        const key = store.key(i);
        if (!key || key === SESSION_CACHE_KEY) continue;
        if (/^(raha_tts_|audio_?cache|tts_?cache)/i.test(key)) {
          store.removeItem(key);
        }
      }
    } catch {
      // Ignore storage errors
    }
  }
}

function readSessionCache(): Record<string, SessionCacheRecord> {
  if (typeof window === 'undefined') return {};
  purgeLegacySessionCaches();
  try {
    const raw = window.sessionStorage.getItem(SESSION_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, SessionCacheRecord>) : {};
  } catch {
    return {};
  }
}

function writeSessionCache(cacheKey: string, dataUrls: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    const store = readSessionCache();
    store[cacheKey] = { chunks: dataUrls, ts: Date.now() };

    const entries = Object.entries(store).sort((a, b) => (a[1]?.ts ?? 0) - (b[1]?.ts ?? 0));
    while (entries.length > MAX_SESSION_CACHE_ENTRIES) {
      const oldest = entries.shift();
      if (oldest) delete store[oldest[0]];
    }

    try {
      window.sessionStorage.setItem(SESSION_CACHE_KEY, JSON.stringify(store));
    } catch {
      const trimmedEntries = entries.slice(-6);
      const trimmed: Record<string, SessionCacheRecord> = {};
      for (const [k, v] of trimmedEntries) trimmed[k] = v;
      try {
        window.sessionStorage.setItem(SESSION_CACHE_KEY, JSON.stringify(trimmed));
      } catch {
        // Memory cache still holds the audio
      }
    }
  } catch {
    // Ignore sessionStorage errors
  }
}

function getCachedUrls(cacheKey: string): string[] | null {
  const mem = audioCache[cacheKey];
  if (mem && mem.length > 0) return mem;

  const sessionStore = readSessionCache();
  const hit = sessionStore[cacheKey];
  if (hit && Array.isArray(hit.chunks) && hit.chunks.length > 0) {
    audioCache[cacheKey] = hit.chunks;
    return hit.chunks;
  }
  return null;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Failed to read blob'));
    };
    reader.onerror = () => reject(reader.error || new Error('FileReader error'));
    reader.readAsDataURL(blob);
  });
}

async function fetchTtsChunkBlob(
  cacheId: string,
  text: string,
  signal: AbortSignal,
): Promise<Blob> {
  const url = `/api/tts?v=${AUDIO_CACHE_VERSION}&id=${encodeURIComponent(cacheId)}&text=${encodeURIComponent(text)}`;
  let lastError: unknown = null;

  for (let attempt = 1; attempt <= 2; attempt++) {
    if (signal.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    const controller = new AbortController();
    const onParentAbort = () => controller.abort();
    signal.addEventListener('abort', onParentAbort, { once: true });

    const timeoutId = window.setTimeout(() => {
      controller.abort();
    }, TTS_FETCH_TIMEOUT_MS);

    try {
      const response = await fetch(url, {
        method: 'GET',
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`TTS HTTP ${response.status}`);
      }

      const blob = await response.blob();
      if (!blob || blob.size < 64) {
        throw new Error('TTS returned empty audio');
      }
      return blob;
    } catch (err) {
      lastError = err;
      if (signal.aborted) throw err;
    } finally {
      window.clearTimeout(timeoutId);
      signal.removeEventListener('abort', onParentAbort);
    }
  }

  throw lastError || new Error('TTS fetch failed');
}

function pumpPreloadQueue(): void {
  while (activePreloads < MAX_CONCURRENT_PRELOADS && preloadQueue.length > 0) {
    const task = preloadQueue.shift();
    if (!task) break;
    const chunks = splitIntoChunks(task.text);
    if (chunks.length === 0) continue;

    const cacheKey = makeCacheKey(task.cardId, chunks.join(' '));
    if (getCachedUrls(cacheKey) || inFlightPreloadKeys.has(cacheKey)) continue;

    inFlightPreloadKeys.add(cacheKey);
    activePreloads += 1;

    void (async () => {
      try {
        const controller = new AbortController();
        const blobs = await Promise.all(
          chunks.map((chunk, i) =>
            fetchTtsChunkBlob(`${cacheKey}-c${i}`, chunk, controller.signal),
          ),
        );
        const urls = blobs.map((b) => {
          const u = URL.createObjectURL(b);
          objectUrls.add(u);
          return u;
        });
        audioCache[cacheKey] = urls;
        try {
          const dataUrls = await Promise.all(blobs.map((b) => blobToDataUrl(b)));
          writeSessionCache(cacheKey, dataUrls);
        } catch {
          // Memory cache already populated
        }
      } catch {
        // Silent preload failure
      } finally {
        inFlightPreloadKeys.delete(cacheKey);
        activePreloads -= 1;
        pumpPreloadQueue();
      }
    })();
  }
}

/**
 * Optionally warms `/api/tts` in the background for high-priority single cards (e.g. «بطاقة اليوم»).
 * Static `public/audio/*` files are intentionally never used so every section shares one consistent voice.
 */
export function preloadCardAudio(
  cardId: number,
  fallbackText?: string,
  warmTts = false,
): void {
  if (!warmTts || typeof window === 'undefined' || !Number.isFinite(cardId) || !fallbackText?.trim()) {
    return;
  }
  if (preloadQueue.some((q) => q.cardId === cardId)) return;
  preloadQueue.push({ cardId, text: fallbackText });
  pumpPreloadQueue();
}

export function getGlobalTtsAudio(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') {
    return null;
  }
  if (cachedAudio) return cachedAudio;

  const audio = new Audio();
  audio.preload = 'auto';
  try {
    audio.setAttribute('playsinline', 'true');
  } catch {
    // Ignore
  }

  audio.onplaying = () => {
    if (isUnlockingSilent) return;
    if (activeOwnerKey) {
      emitState(activeOwnerKey, false, true, activeChunkIndex, activeChunkTotal);
    }
  };
  audio.onpause = () => {
    if (isUnlockingSilent) return;
    if (activeOwnerKey && !audio.ended) {
      emitState(activeOwnerKey, false, false, activeChunkIndex, activeChunkTotal);
    }
  };
  audio.onended = () => {
    if (isUnlockingSilent) {
      isUnlockingSilent = false;
      return;
    }
    if (onChunkEndedHandler) {
      onChunkEndedHandler();
    } else {
      stopGlobalTts();
    }
  };
  audio.onerror = () => {
    if (isUnlockingSilent) {
      isUnlockingSilent = false;
      return;
    }
    if (onChunkErrorHandler) {
      onChunkErrorHandler();
    } else if (activeOwnerKey) {
      stopGlobalTts();
    }
  };

  cachedAudio = audio;
  return cachedAudio;
}

export function stopGlobalTts(): void {
  playbackSessionId += 1;
  isUnlockingSilent = false;
  onChunkEndedHandler = null;
  onChunkErrorHandler = null;

  if (activeAbortController) {
    try {
      activeAbortController.abort();
    } catch {
      // Ignore
    }
    activeAbortController = null;
  }

  if (cachedAudio) {
    try {
      cachedAudio.pause();
      cachedAudio.currentTime = 0;
      cachedAudio.removeAttribute('src');
    } catch {
      // Ignore
    }
  }
  emitState(null, false, false, 0, 0);
}

export function getActiveTtsOwnerKey(): string | null {
  return activeOwnerKey;
}

export function initGlobalTtsUnlock(): () => void {
  if (typeof window === 'undefined' || unlockBound) {
    return () => {};
  }
  unlockBound = true;

  const removeListeners = () => {
    window.removeEventListener('pointerdown', handleFirstInteraction, true);
    window.removeEventListener('touchstart', handleFirstInteraction, true);
    window.removeEventListener('click', handleFirstInteraction, true);
  };

  const handleFirstInteraction = (event: Event) => {
    if (audioUnlocked) {
      removeListeners();
      return;
    }
    const target = event.target as HTMLElement | null;
    if (
      target &&
      typeof target.closest === 'function' &&
      target.closest('[data-tts-play="true"]')
    ) {
      return;
    }
    if (activeOwnerKey) {
      audioUnlocked = true;
      removeListeners();
      return;
    }

    const audio = getGlobalTtsAudio();
    if (!audio) return;

    audioUnlocked = true;
    removeListeners();

    try {
      isUnlockingSilent = true;
      audio.muted = true;
      audio.src = SILENT_AUDIO_DATA_URI;
      const p = audio.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          if (!activeOwnerKey) {
            isUnlockingSilent = false;
            audio.pause();
            audio.currentTime = 0;
            audio.muted = false;
            audio.removeAttribute('src');
          }
        }).catch(() => {
          isUnlockingSilent = false;
          if (!activeOwnerKey) {
            audio.muted = false;
            audio.removeAttribute('src');
          }
        });
      }
    } catch {
      isUnlockingSilent = false;
      audio.muted = false;
    }
  };

  window.addEventListener('pointerdown', handleFirstInteraction, {
    capture: true,
    passive: true,
  });
  window.addEventListener('touchstart', handleFirstInteraction, {
    capture: true,
    passive: true,
  });
  window.addEventListener('click', handleFirstInteraction, {
    capture: true,
    passive: true,
  });

  return () => {
    removeListeners();
    unlockBound = false;
  };
}

function playUrlsSequentially(
  sessionId: number,
  ownerKey: string,
  urls: string[],
  onToast: (message: string) => void,
): void {
  const audio = getGlobalTtsAudio();
  if (!audio || sessionId !== playbackSessionId) return;

  const total = urls.length;
  let index = 0;

  const playCurrent = () => {
    if (sessionId !== playbackSessionId) return;
    const url = urls[index];
    if (!url) {
      stopGlobalTts();
      return;
    }

    emitState(ownerKey, true, false, index + 1, total);

    onChunkEndedHandler = () => {
      if (sessionId !== playbackSessionId) return;
      index += 1;
      if (index < total) {
        playCurrent();
      } else {
        stopGlobalTts();
      }
    };

    onChunkErrorHandler = () => {
      if (sessionId !== playbackSessionId) return;
      stopGlobalTts();
      onToast(TTS_ERROR_MESSAGE);
    };

    isUnlockingSilent = false;
    audio.muted = false;
    audio.volume = 1;
    audio.src = url;

    try {
      const p = audio.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          if (sessionId === playbackSessionId) {
            emitState(ownerKey, false, true, index + 1, total);
          }
        }).catch(() => {
          if (sessionId !== playbackSessionId) return;
          stopGlobalTts();
          onToast(TTS_ERROR_MESSAGE);
        });
      }
    } catch {
      stopGlobalTts();
      onToast(TTS_ERROR_MESSAGE);
    }
  };

  playCurrent();
}

function playViaChunkedTts(
  sessionId: number,
  ownerKey: string,
  cardId: number,
  rawText: string,
  onToast: (message: string) => void,
): void {
  const chunks = splitIntoChunks(rawText);
  if (chunks.length === 0) {
    stopGlobalTts();
    onToast(TTS_ERROR_MESSAGE);
    return;
  }

  const cacheKey = makeCacheKey(cardId, chunks.join(' '));
  const cachedUrls = getCachedUrls(cacheKey);
  if (cachedUrls) {
    playUrlsSequentially(sessionId, ownerKey, cachedUrls, onToast);
    return;
  }

  const controller = new AbortController();
  activeAbortController = controller;
  const total = chunks.length;

  emitState(ownerKey, true, false, 1, total);

  // Fetch all chunks in parallel; chunk 0 is <= 90 chars so playback starts quickly
  const blobPromises = chunks.map((chunk, i) =>
    fetchTtsChunkBlob(`${cacheKey}-c${i}`, chunk, controller.signal),
  );

  const playUrls: string[] = new Array(total);

  const playChunkAt = async (idx: number) => {
    if (sessionId !== playbackSessionId) return;
    emitState(ownerKey, true, false, idx + 1, total);

    let blob: Blob;
    try {
      blob = await blobPromises[idx];
    } catch {
      if (sessionId !== playbackSessionId || controller.signal.aborted) return;
      stopGlobalTts();
      onToast(TTS_ERROR_MESSAGE);
      return;
    }

    if (sessionId !== playbackSessionId) return;

    const audio = getGlobalTtsAudio();
    if (!audio) {
      stopGlobalTts();
      onToast(TTS_ERROR_MESSAGE);
      return;
    }

    const objUrl = URL.createObjectURL(blob);
    objectUrls.add(objUrl);
    playUrls[idx] = objUrl;

    onChunkEndedHandler = () => {
      if (sessionId !== playbackSessionId) return;
      if (idx + 1 < total) {
        void playChunkAt(idx + 1);
      } else {
        stopGlobalTts();
      }
    };

    onChunkErrorHandler = () => {
      if (sessionId !== playbackSessionId) return;
      stopGlobalTts();
      onToast(TTS_ERROR_MESSAGE);
    };

    isUnlockingSilent = false;
    audio.muted = false;
    audio.volume = 1;
    audio.src = objUrl;

    try {
      const p = audio.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          if (sessionId === playbackSessionId) {
            emitState(ownerKey, false, true, idx + 1, total);
          }
        }).catch(() => {
          if (sessionId !== playbackSessionId) return;
          stopGlobalTts();
          onToast(TTS_ERROR_MESSAGE);
        });
      }
    } catch {
      stopGlobalTts();
      onToast(TTS_ERROR_MESSAGE);
    }
  };

  void playChunkAt(0);

  void Promise.all(blobPromises)
    .then(async (blobs) => {
      const memUrls = blobs.map((blob, i) => {
        if (playUrls[i]) return playUrls[i];
        const url = URL.createObjectURL(blob);
        objectUrls.add(url);
        playUrls[i] = url;
        return url;
      });
      audioCache[cacheKey] = memUrls;

      try {
        const dataUrls = await Promise.all(blobs.map((b) => blobToDataUrl(b)));
        writeSessionCache(cacheKey, dataUrls);
      } catch {
        // Memory cache already populated
      }
    })
    .catch(() => {
      // Handled by playChunkAt
    });
}

/**
 * Single unified TTS playback entry point used across ALL sections.
 * Always plays through `/api/tts` (male Egyptian neural voice ar-EG-ShakirNeural)
 * with short first chunk, parallel prefetching, and memory + sessionStorage caching.
 */
export function playCardAudio(
  ownerKey: string,
  cardId: number,
  rawText: string | undefined,
  onToast: (message: string) => void,
): void {
  audioUnlocked = true;

  stopGlobalTts();
  const sessionId = playbackSessionId;

  const audio = getGlobalTtsAudio();
  if (!audio || !rawText || !rawText.trim()) {
    onToast(TTS_ERROR_MESSAGE);
    return;
  }

  // Unlock iOS Safari synchronously inside user tap before async /api/tts fetch
  try {
    isUnlockingSilent = true;
    audio.muted = true;
    audio.src = SILENT_AUDIO_DATA_URI;
    const unlockP = audio.play();
    if (unlockP && typeof unlockP.catch === 'function') {
      unlockP.catch(() => {
        isUnlockingSilent = false;
      });
    }
  } catch {
    isUnlockingSilent = false;
  }

  emitState(ownerKey, true, false, 1, 1);
  playViaChunkedTts(sessionId, ownerKey, cardId, rawText, onToast);
}
