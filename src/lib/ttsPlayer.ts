const TTS_ERROR_MESSAGE = 'تعذر تشغيل الصوت';
const TTS_FETCH_TIMEOUT_MS = 8000;
const MAX_CHUNK_CHARS = 450;
const MAX_CHUNKS = 3;
const SESSION_CACHE_KEY = 'raha_tts_cache_v1';
const MAX_SESSION_CACHE_ENTRIES = 18;

// Tiny valid silent PCM WAV for iOS Safari autoplay unlock on first user gesture
const SILENT_AUDIO_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

// Known pre-generated ShakirNeural static MP3 card IDs in /public/audio
const STATIC_AUDIO_IDS = new Set<number>([
  ...Array.from({ length: 40 }, (_, i) => 101 + i), // Hadiths 101–140
  501, 502, 503, 504, 505,                          // Elegy 501–505
  ...Array.from({ length: 10 }, (_, i) => 601 + i), // Wisdom 601–610
]);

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

// In-memory cache: cacheKey -> array of playable URLs (object URLs or data URLs)
export const audioCache: Record<string, string[]> = {};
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

function cleanTextForTts(raw: string): string {
  return raw
    // Strip Arabic tashkeel / diacritics / tatweel
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    // Strip decorative symbols & SSML-sensitive characters
    .replace(/[<>]/g, ' ')
    .replace(/&/g, ' و ')
    .replace(/[«»""“”‘’•▪︎▸▹►…—–_~`^*#()[\]{}]/g, ' ')
    // Normalize punctuation spacing
    .replace(/\s*([.,،؛:!?؟])\s*/g, '$1 ')
    .replace(/\.{2,}/g, '.')
    .replace(/\s+/g, ' ')
    .trim();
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
      // Split by words as last resort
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
 * Splits cleaned Arabic text into at most 3 chunks of up to 450 characters each,
 * preferring sentence boundaries for natural, fast playback.
 */
function splitIntoChunks(text: string): string[] {
  const cleaned = cleanTextForTts(text);
  if (!cleaned) return [];
  if (cleaned.length <= MAX_CHUNK_CHARS) return [cleaned];

  const sentences = cleaned.split(/(?<=[.!؟؛])\s+/).filter(Boolean);
  const packed: string[] = [];
  let current = '';

  for (const sentence of sentences) {
    if (sentence.length > MAX_CHUNK_CHARS) {
      if (current) {
        packed.push(current.trim());
        current = '';
      }
      packed.push(...splitLongSegment(sentence, MAX_CHUNK_CHARS));
      continue;
    }
    if ((current + ' ' + sentence).trim().length <= MAX_CHUNK_CHARS) {
      current = current ? `${current} ${sentence}` : sentence;
    } else {
      if (current) packed.push(current.trim());
      current = sentence;
    }
  }
  if (current.trim()) {
    packed.push(current.trim());
  }

  // Enforce max 3 chunks (merging trailing segments safely within MAX_CHUNK_CHARS if possible)
  if (packed.length <= MAX_CHUNKS) return packed;

  const limited = packed.slice(0, MAX_CHUNKS - 1);
  const rest = packed.slice(MAX_CHUNKS - 1).join(' ');
  limited.push(rest.slice(0, MAX_CHUNK_CHARS).trim());
  return limited.filter(Boolean);
}

function readSessionCache(): Record<string, SessionCacheRecord> {
  if (typeof window === 'undefined') return {};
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
      // Quota exceeded: keep only the newest few items and retry once
      const trimmedEntries = entries.slice(-6);
      const trimmed: Record<string, SessionCacheRecord> = {};
      for (const [k, v] of trimmedEntries) trimmed[k] = v;
      try {
        window.sessionStorage.setItem(SESSION_CACHE_KEY, JSON.stringify(trimmed));
      } catch {
        // Skip sessionStorage silently; memory cache still works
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

async function fetchTtsChunkBlob(text: string, signal: AbortSignal): Promise<Blob> {
  const url = `/api/tts?text=${encodeURIComponent(text)}`;
  let lastError: unknown = null;

  // Retry once on failure, each attempt capped at 8s timeout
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
      audio.muted = true;
      audio.src = SILENT_AUDIO_DATA_URI;
      const p = audio.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          if (!activeOwnerKey) {
            audio.pause();
            audio.currentTime = 0;
            audio.muted = false;
            audio.removeAttribute('src');
          }
        }).catch(() => {
          if (!activeOwnerKey) {
            audio.muted = false;
            audio.removeAttribute('src');
          }
        });
      }
    } catch {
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
  onFallback?: () => void,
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
      if (index === 0 && onFallback) {
        onFallback();
        return;
      }
      stopGlobalTts();
      onToast(TTS_ERROR_MESSAGE);
    };

    audio.muted = false;
    audio.volume = 1;
    isUnlockingSilent = false;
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
          if (index === 0 && onFallback) {
            onFallback();
            return;
          }
          stopGlobalTts();
          onToast(TTS_ERROR_MESSAGE);
        });
      }
    } catch {
      if (index === 0 && onFallback) {
        onFallback();
        return;
      }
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

  // Kick off ALL chunk fetches in parallel so chunk 1..N preload while chunk 0 plays!
  const blobPromises = chunks.map((chunk) =>
    fetchTtsChunkBlob(chunk, controller.signal),
  );

  // Track resolved object URLs for immediate playback & background base64 conversion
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

    audio.muted = false;
    audio.volume = 1;
    isUnlockingSilent = false;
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

  // Start playing chunk 0 as soon as it arrives
  void playChunkAt(0);

  // When all chunks complete, save them in memory + sessionStorage for instant replay
  void Promise.all(blobPromises)
    .then(async (blobs) => {
      // Populate in-memory cache immediately with object URLs
      const memUrls = blobs.map((blob, i) => {
        if (playUrls[i]) return playUrls[i];
        const url = URL.createObjectURL(blob);
        objectUrls.add(url);
        playUrls[i] = url;
        return url;
      });
      audioCache[cacheKey] = memUrls;

      // Persist base64 data URLs to sessionStorage in the background
      try {
        const dataUrls = await Promise.all(blobs.map((b) => blobToDataUrl(b)));
        writeSessionCache(cacheKey, dataUrls);
      } catch {
        // Memory cache already populated
      }
    })
    .catch(() => {
      // Failure is handled by playChunkAt
    });
}

export function playCardAudio(
  ownerKey: string,
  cardId: number,
  fallbackText: string | undefined,
  onToast: (message: string) => void,
): void {
  audioUnlocked = true;

  // Cancel any previous playback and pending chunk fetches
  stopGlobalTts();
  const sessionId = playbackSessionId;

  const audio = getGlobalTtsAudio();
  if (!audio) {
    onToast(TTS_ERROR_MESSAGE);
    return;
  }

  // Unlock iOS Safari audio element synchronously inside user click handler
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

  const tryTtsFallback = () => {
    if (sessionId !== playbackSessionId) return;
    if (fallbackText && fallbackText.trim()) {
      playViaChunkedTts(sessionId, ownerKey, cardId, fallbackText, onToast);
    } else {
      stopGlobalTts();
      onToast(TTS_ERROR_MESSAGE);
    }
  };

  // Use known pre-generated ShakirNeural static MP3s immediately (zero 404 probes for other cards!)
  if (STATIC_AUDIO_IDS.has(cardId)) {
    const staticUrl = `/audio/card-${cardId}.mp3`;
    playUrlsSequentially(sessionId, ownerKey, [staticUrl], onToast, tryTtsFallback);
    return;
  }

  tryTtsFallback();
}
