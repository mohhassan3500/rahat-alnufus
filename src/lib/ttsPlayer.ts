/**
 * Single shared audio player for all card sections.
 * Plays Egyptian male neural voice (ar-EG-ShakirNeural) via /api/tts.
 *
 * Characteristics:
 * - Cleans Arabic text & strips tashkeel/diacritics/symbols
 * - Splits into max 55-char chunks at word/punctuation boundaries
 * - Unlocks audio element synchronously on click for iOS Safari
 * - Fetches /api/tts as Blob -> URL.createObjectURL(blob) to avoid Safari Range request errors
 * - Preloads the next chunk Blob while playing current chunk for gapless playback
 * - Shows "تعذر تشغيل الصوت" ONLY on real fetch/network error (never on pause/switch/abort)
 * - Watchdog clears loading state after 8s max
 * - Stop button immediately pauses audio, clears watchdog timeout, revokes blob URLs, and resets state
 */

const TTS_ERROR_MESSAGE = 'تعذر تشغيل الصوت';
export const TTS_VOICE = 'ar-EG-ShakirNeural';
const MAX_CHUNK_CHARS = 55;
const WATCHDOG_TIMEOUT_MS = 8000;
const SILENT_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

export type TtsCardType =
  | 'teaching'
  | 'hadith'
  | 'wisdom'
  | 'ritha'
  | 'name'
  | 'dhikr'
  | 'quran_dua_explain'
  | 'reflection_explain';

export interface TtsState {
  ownerKey: string | null;
  isLoading: boolean;
  isPlaying: boolean;
  chunkIndex: number;
  chunkTotal: number;
}

export interface PlayAudioOptions {
  ownerKey?: string;
  type?: TtsCardType;
  cardId?: string | number;
  onToast?: (message: string) => void;
}

export type PlayUnifiedAudioOptions = PlayAudioOptions;

let globalAudio: HTMLAudioElement | null = null;
let activeOwnerKey: string | null = null;
let activeChunkIndex = 0;
let activeChunkTotal = 0;
let playbackSessionId = 0;
let watchdogTimeoutId: ReturnType<typeof setTimeout> | null = null;
let activeAbortController: AbortController | null = null;
const activeBlobUrls: string[] = [];
const blobCache = new Map<string, Promise<Blob>>();
let isAudioUnlocked = false;

const stateListeners = new Set<(state: TtsState) => void>();

function clearWatchdog(): void {
  if (watchdogTimeoutId !== null) {
    clearTimeout(watchdogTimeoutId);
    watchdogTimeoutId = null;
  }
}

function startWatchdog(onToast?: (message: string) => void): void {
  clearWatchdog();
  watchdogTimeoutId = setTimeout(() => {
    stopAudio();
    onToast?.(TTS_ERROR_MESSAGE);
  }, WATCHDOG_TIMEOUT_MS);
}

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
      // Ignore listener error
    }
  }
}

export function subscribeTts(listener: (state: TtsState) => void): () => void {
  stateListeners.add(listener);
  return () => {
    stateListeners.delete(listener);
  };
}

export function getActiveTtsOwnerKey(): string | null {
  return activeOwnerKey;
}

export function getGlobalAudio(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') {
    return null;
  }
  if (!globalAudio) {
    globalAudio = new Audio();
    globalAudio.preload = 'auto';
    try {
      globalAudio.setAttribute('playsinline', 'true');
      (globalAudio as HTMLMediaElement & { webkitPlaysInline?: boolean }).webkitPlaysInline = true;
    } catch {
      // Ignore
    }
  }
  return globalAudio;
}

function unlockAudioSynchronously(audio: HTMLAudioElement): void {
  try {
    audio.src = SILENT_DATA_URI;
    const promise = audio.play();
    if (promise && typeof promise.catch === 'function') {
      promise.catch(() => {});
    }
    isAudioUnlocked = true;
  } catch {
    // Ignore synchronous unlock errors
  }
}

function revokeAllBlobUrls(): void {
  while (activeBlobUrls.length > 0) {
    const url = activeBlobUrls.pop();
    if (url) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignore
      }
    }
  }
}

/**
 * Cleans Arabic text and strips tashkeel/diacritics/symbols to optimize TTS synthesis:
 * - Replaces `ﷺ` with `صلى الله عليه وسلم` and `ﷻ` with `جل جلاله`
 * - Strips all Arabic tashkeel/diacritics (\u064B-\u065F, \u0670, \u0640, \u06D6-\u06ED)
 * - Removes list numbers ("1.", "2-", "1)", "١.", "١-"), emojis, brackets, asterisks, English letters
 * - Replaces newlines with ". " and collapses multiple spaces
 */
export function cleanTextForTts(raw: string): string {
  return String(raw || '')
    .replace(/ﷺ/g, 'صلى الله عليه وسلم')
    .replace(/ﷻ/g, 'جل جلاله')
    .replace(/\uFFFD/g, '، ')
    .replace(/…/g, '، ')
    // Strip all Arabic tashkeel/diacritics & Quranic annotation signs
    .replace(/[\u064B-\u065F\u0670\u0640\u06D6-\u06ED]/g, '')
    // Remove leading list numbers on lines: "1.", "2-", "1)", "١.", "١-"
    .replace(/(?:^|\n)\s*(?:\d+|[٠-٩]+)\s*[.\-)\]:]+\s*/g, ' ')
    // Replace newlines with ". "
    .replace(/\r?\n+/g, '. ')
    // Remove inline numbered list markers after punctuation
    .replace(/([.،؛:!?؟])\s*(?:\d+|[٠-٩]+)\s*[.\-)\]:]+\s*/g, '$1 ')
    // Remove emojis & pictographs
    .replace(/\p{Extended_Pictographic}|\uFE0F|\u200D/gu, ' ')
    // Remove English letters
    .replace(/[A-Za-z]+/g, ' ')
    // Replace ampersand with Arabic "and"
    .replace(/&/g, ' و ')
    // Remove brackets, asterisks, quotes, bullets, and decorative symbols
    .replace(/[()[\]{}<>«»""“”‘’'"•▪︎▸▹►—–_~`^*#|\\/+=@$%]/g, ' ')
    // Normalize punctuation spacing and collapse duplicates
    .replace(/\s*([.,،؛:!?؟])\s*/g, '$1 ')
    .replace(/([.,،؛:!?؟])(?:\s*[.,،؛:!?؟])+/g, '$1 ')
    .replace(/\s+/g, ' ')
    .replace(/^[.,،؛:\s]+|[.,،؛:\s]+$/g, '')
    .trim();
}

/**
 * Builds canonical spoken narration text from ordered card fields.
 */
export function buildSpokenText(parts: Array<string | undefined | null>): string {
  return cleanTextForTts(
    parts
      .map((part) => (part ? cleanTextForTts(part) : ''))
      .filter(Boolean)
      .join('. '),
  );
}

/**
 * Splits text into chunks of max 55 characters each at word/punctuation boundaries.
 */
export function splitIntoChunks(text: string, maxLen = MAX_CHUNK_CHARS): string[] {
  const cleaned = cleanTextForTts(text);
  if (!cleaned) return [];
  if (cleaned.length <= maxLen) return [cleaned];

  // Split by sentence boundaries (. ! ؟ ؛ ،) or spaces
  const tokens = cleaned.split(/(?<=[.!?؛،])\s+/).filter(Boolean);
  const chunks: string[] = [];
  let current = '';

  for (const token of tokens) {
    if (token.length > maxLen) {
      if (current) {
        chunks.push(current.trim());
        current = '';
      }
      const words = token.split(/\s+/).filter(Boolean);
      for (const word of words) {
        if ((current ? `${current} ${word}` : word).length <= maxLen) {
          current = current ? `${current} ${word}` : word;
        } else {
          if (current) chunks.push(current.trim());
          current = word;
        }
      }
      continue;
    }

    if ((current ? `${current} ${token}` : token).length <= maxLen) {
      current = current ? `${current} ${token}` : token;
    } else {
      if (current) chunks.push(current.trim());
      current = token;
    }
  }

  if (current.trim()) {
    chunks.push(current.trim());
  }

  return chunks.filter(Boolean);
}

async function fetchChunkBlob(chunkText: string, signal?: AbortSignal): Promise<Blob> {
  const key = chunkText.trim();
  const cached = blobCache.get(key);
  if (cached) {
    return cached;
  }

  const promise = (async () => {
    const url = `/api/tts?text=${encodeURIComponent(chunkText)}`;
    const response = await fetch(url, { signal, cache: 'default' });
    if (!response.ok) {
      throw new Error(`TTS server responded with ${response.status}`);
    }
    const blob = await response.blob();
    if (!blob || blob.size < 64) {
      throw new Error('Invalid audio blob received');
    }
    return blob;
  })();

  blobCache.set(key, promise);
  promise.catch(() => {
    blobCache.delete(key);
  });

  return promise;
}

/**
 * Stops any active audio playback, clears timeouts, and resets loading/playing state.
 */
export function stopAudio(): void {
  playbackSessionId++;
  clearWatchdog();

  if (activeAbortController) {
    activeAbortController.abort();
    activeAbortController = null;
  }

  if (globalAudio) {
    globalAudio.onended = null;
    globalAudio.onerror = null;
    globalAudio.onplaying = null;
    globalAudio.onwaiting = null;
    globalAudio.onstalled = null;
    globalAudio.pause();
    globalAudio.removeAttribute('src');
    try {
      globalAudio.load();
    } catch {
      // Ignore
    }
  }

  revokeAllBlobUrls();
  emitState(null, false, false, 0, 0);
}

export const stopGlobalTts = stopAudio;

/**
 * ONE shared playback function for all card types.
 *
 * Characteristics:
 * - Cleans text, splits into max 55-char chunks at word boundaries
 * - Synchronously unlocks audio element inside user gesture for iOS Safari
 * - Fetches /api/tts -> blob -> URL.createObjectURL -> audio.play()
 * - Preloads next chunk Blob while playing current
 * - Shows "تعذر تشغيل الصوت" ONLY on real network/fetch error (not on pause/switch)
 * - Watchdog clears loading after 8s max
 */
export function playAudio(text: string, options?: PlayAudioOptions): void {
  const onToast = options?.onToast;
  const ownerKey =
    options?.ownerKey ||
    (options?.type && options?.cardId ? `${options.type}:${String(options.cardId)}` : 'global');

  // Immediately stop any prior playback
  stopAudio();

  const chunks = splitIntoChunks(text, MAX_CHUNK_CHARS);
  if (chunks.length === 0) {
    onToast?.(TTS_ERROR_MESSAGE);
    return;
  }

  const audio = getGlobalAudio();
  if (!audio) {
    onToast?.(TTS_ERROR_MESSAGE);
    return;
  }

  // 1. Synchronously unlock audio inside user click handler for iOS Safari
  unlockAudioSynchronously(audio);

  const sessionId = ++playbackSessionId;
  const abortCtrl = new AbortController();
  activeAbortController = abortCtrl;
  const total = chunks.length;

  async function playChunk(index: number) {
    if (sessionId !== playbackSessionId || !audio) return;
    if (index >= chunks.length) {
      stopAudio();
      return;
    }

    const chunk = chunks[index];

    // Emit loading state for current chunk
    emitState(ownerKey, true, false, index + 1, total);

    // Start 8-second watchdog: if audio hangs or fails to play within 8s, stop and toast
    startWatchdog(onToast);

    // Preload next chunk Blob in parallel if available
    if (index + 1 < chunks.length) {
      fetchChunkBlob(chunks[index + 1], abortCtrl.signal).catch(() => {});
    }

    try {
      const blob = await fetchChunkBlob(chunk, abortCtrl.signal);
      if (sessionId !== playbackSessionId) return;

      const blobUrl = URL.createObjectURL(blob);
      activeBlobUrls.push(blobUrl);

      audio.onended = () => {
        if (sessionId !== playbackSessionId) return;
        playChunk(index + 1);
      };

      audio.onerror = () => {
        if (sessionId !== playbackSessionId) return;
        stopAudio();
        onToast?.(TTS_ERROR_MESSAGE);
      };

      audio.onplaying = () => {
        if (sessionId !== playbackSessionId) return;
        clearWatchdog();
        emitState(ownerKey, false, true, index + 1, total);
      };

      audio.onwaiting = () => {
        if (sessionId !== playbackSessionId) return;
        emitState(ownerKey, true, false, index + 1, total);
      };

      audio.src = blobUrl;
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch((err) => {
          if (sessionId !== playbackSessionId) return;
          if (err?.name === 'AbortError') return;
          stopAudio();
          onToast?.(TTS_ERROR_MESSAGE);
        });
      }
    } catch (err: unknown) {
      if (sessionId !== playbackSessionId) return;
      if (err instanceof Error && err.name === 'AbortError') return;
      // Real fetch/network error encountered
      stopAudio();
      onToast?.(TTS_ERROR_MESSAGE);
    }
  }

  void playChunk(0);
}

/**
 * Unified alias for playAudio supporting structured options.
 */
export function playUnifiedAudio(
  rawText: string | undefined,
  options: PlayUnifiedAudioOptions,
): void {
  playAudio(rawText || '', options);
}

/**
 * Optional proactive unlock helper for App lifecycle.
 */
export function initGlobalTtsUnlock(): () => void {
  if (typeof window === 'undefined') return () => {};

  const unlockOnce = () => {
    if (isAudioUnlocked) return;
    const audio = getGlobalAudio();
    if (audio) {
      unlockAudioSynchronously(audio);
    }
    window.removeEventListener('pointerdown', unlockOnce);
    window.removeEventListener('touchstart', unlockOnce);
    window.removeEventListener('click', unlockOnce);
  };

  window.addEventListener('pointerdown', unlockOnce, { passive: true, once: true });
  window.addEventListener('touchstart', unlockOnce, { passive: true, once: true });
  window.addEventListener('click', unlockOnce, { passive: true, once: true });

  return () => {
    window.removeEventListener('pointerdown', unlockOnce);
    window.removeEventListener('touchstart', unlockOnce);
    window.removeEventListener('click', unlockOnce);
  };
}

/**
 * Kept for backward compatibility with existing component calls.
 */
export function preloadCardAudio(
  _type?: TtsCardType,
  _cardId?: string | number,
  _text?: string,
  _warmTts?: boolean,
): void {
  // Preloading is managed via in-flight Blob cache in playAudio
}

