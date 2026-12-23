/**
 * Single shared audio player for all card sections.
 * Plays Egyptian male neural voice (ar-EG-ShakirNeural) via /api/tts with instant fallback.
 *
 * Characteristics:
 * - Cleans Arabic text & strips tashkeel/diacritics/emojis/brackets
 * - Splits into max 90-char chunks at word/punctuation boundaries
 * - Synchronously sets audio.src = '/api/tts?text=...' and calls audio.play() immediately
 *   inside the user click handler (NO await/fetch/blob before play to preserve iOS user gesture)
 * - Chain chunks via audio.onended
 * - On audio.onerror, retries once with fallback=1, then immediately stops and clears loading
 * - Stop button immediately pauses audio, clears watchdog timeout, and resets state
 */

const TTS_ERROR_MESSAGE = 'تعذر تشغيل الصوت';
export const TTS_VOICE = 'ar-EG-ShakirNeural';
const MAX_CHUNK_CHARS = 90;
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
  if (isAudioUnlocked) return;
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

/**
 * Cleans Arabic text and strips tashkeel/diacritics/emojis/brackets:
 * - Replaces `ﷺ` with `صلى الله عليه وسلم` and `ﷻ` with `جل جلاله`
 * - Strips all Arabic tashkeel/diacritics (\u064B-\u065F, \u0670, \u0640, \u06D6-\u06ED)
 * - Removes list numbers, emojis, brackets, asterisks, English letters
 * - Replaces newlines with a single space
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
    // Replace newlines with space
    .replace(/\r?\n+/g, ' ')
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
 * Splits text into chunks of max 90 characters each at word/punctuation boundaries.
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

/**
 * Stops any active audio playback, clears timeouts, and resets loading/playing state.
 */
export function stopAudio(): void {
  playbackSessionId++;
  clearWatchdog();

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

  emitState(null, false, false, 0, 0);
}

export const stopGlobalTts = stopAudio;

/**
 * ONE shared playback function for all card types.
 *
 * Characteristics:
 * - Cleans text, splits into max 90-char chunks at word boundaries
 * - Synchronously unlocks audio element inside user gesture for iOS Safari
 * - Synchronously sets audio.src = '/api/tts?text=...' and calls audio.play() immediately
 *   inside click handler (no await/fetch/blob)
 * - Chains next chunk in audio.onended
 * - On audio.onerror, retries once with fallback=1, then immediately stops and clears loading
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

  // Synchronously unlock audio inside user click handler for iOS Safari
  unlockAudioSynchronously(audio);

  const sessionId = ++playbackSessionId;
  const total = chunks.length;

  function playChunk(index: number, isFallback = false) {
    if (sessionId !== playbackSessionId || !audio) return;
    if (index >= chunks.length) {
      stopAudio();
      return;
    }

    const chunk = chunks[index];
    const url = `/api/tts?text=${encodeURIComponent(chunk)}${isFallback ? '&fallback=1' : ''}`;

    // Emit loading state for current chunk
    emitState(ownerKey, true, false, index + 1, total);

    // Watchdog: clear loading after 8s max if audio hangs
    startWatchdog(onToast);

    audio.onended = () => {
      if (sessionId !== playbackSessionId) return;
      playChunk(index + 1, false);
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

    audio.onerror = () => {
      if (sessionId !== playbackSessionId) return;
      if (!isFallback) {
        // Try fast fallback once
        playChunk(index, true);
      } else {
        stopAudio();
        onToast?.(TTS_ERROR_MESSAGE);
      }
    };

    // Synchronously set audio.src and call audio.play() immediately inside user click handler
    audio.src = url;
    try {
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch((err) => {
          if (sessionId !== playbackSessionId) return;
          if (err?.name === 'AbortError') return;
          if (!isFallback) {
            playChunk(index, true);
          } else {
            stopAudio();
            onToast?.(TTS_ERROR_MESSAGE);
          }
        });
      }
    } catch {
      if (sessionId !== playbackSessionId) return;
      if (!isFallback) {
        playChunk(index, true);
      } else {
        stopAudio();
        onToast?.(TTS_ERROR_MESSAGE);
      }
    }
  }

  // Synchronously start chunk 0 inside user gesture
  playChunk(0, false);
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
 * Proactive unlock helper for App lifecycle.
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
  // Direct streaming via audio.src = /api/tts?text=... requires no prefetch
}


