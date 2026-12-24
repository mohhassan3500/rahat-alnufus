/**
 * Single shared audio player for all card sections.
 * Plays ONLY Egyptian male neural voice (ar-EG-ShakirNeural) via /api/tts (Nutq.online).
 *
 * Characteristics:
 * - Cleans Arabic text identically to /api/tts (replaces ﷺ, ۝, strips tashkeel, emojis, brackets, asterisks, list numbers)
 * - Splits into max 90-char chunks at sentence/word boundaries
 * - Uses ONE global Audio element unlocked on first user tap with silent data URI
 * - On button click: synchronously sets audio.src = '/api/tts?text=...' and calls audio.play() immediately
 *   inside click handler (NO fetch/blob/await before play)
 * - Clears loading state immediately on play() promise resolve or 'playing' event, with a 6s watchdog timeout
 * - Handles audio.onended for next chunk, audio.onerror to clear loading and stop immediately
 */

const TTS_ERROR_MESSAGE = 'تعذر تشغيل الصوت';
export const TTS_VOICE = 'ar-EG-ShakirNeural';
const MAX_CHUNK_CHARS = 90;
const WATCHDOG_TIMEOUT_MS = 6000;
const STATIC_AUDIO_WATCHDOG_MS = 3500;
const SILENT_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

const missingStaticAudioUrls = new Set<string>();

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
  preferRecorded?: boolean;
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

function startWatchdog(sessionId: number, onToast?: (message: string) => void): void {
  clearWatchdog();
  watchdogTimeoutId = setTimeout(() => {
    if (sessionId !== playbackSessionId) return;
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

/**
 * Cleans Arabic text identically to /api/tts before synthesis:
 * - Replaces `ﷺ` with `صلى الله عليه وسلم` and `ﷻ` with `جل جلاله`
 * - Replaces `۝` and replacement chars with `، `
 * - Strips all Arabic tashkeel/diacritics (\u064B-\u065F, \u0670, \u0640, \u06D6-\u06ED)
 * - Removes list numbers, emojis, brackets, asterisks, English letters
 * - Replaces newlines with a single space and collapses whitespace
 */
export function cleanTextForTts(raw: string): string {
  return String(raw || '')
    .replace(/ﷺ/g, 'صلى الله عليه وسلم')
    .replace(/ﷻ/g, 'جل جلاله')
    .replace(/[۝\uFFFD…]/g, '، ')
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
 * Splits text into chunks of max 90 characters each at sentence/word boundaries.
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
 * ONE shared playback function for all card types (ar-EG-ShakirNeural only).
 *
 * - Checks `/audio/{type}-{cardId}.mp3` (e.g. `/audio/teaching-601.mp3`) first synchronously inside the click handler
 * - If the static MP3 file does not exist or fails to play, seamlessly falls back to `/api/tts` chunked playback
 * - Cleans text, splits into max 90-char chunks for `/api/tts`
 * - Clears loading immediately when play() resolves or 'playing' fires
 * - 6-second watchdog timeout clears loading and shows 'تعذر تشغيل الصوت' if audio fails to start
 * - audio.onended advances to next chunk; audio.onerror clears loading and stops immediately
 */
export function playAudio(text: string, options?: PlayAudioOptions): void {
  const onToast = options?.onToast;
  const ownerKey =
    options?.ownerKey ||
    (options?.type && options?.cardId !== undefined
      ? `${options.type}:${String(options.cardId)}`
      : 'global');

  // Stop any prior playback cleanly
  stopAudio();

  const chunks = splitIntoChunks(text, MAX_CHUNK_CHARS);
  const staticUrl =
    options?.type && options?.cardId !== undefined && options.cardId !== ''
      ? `/audio/${options.type}-${encodeURIComponent(String(options.cardId))}.mp3`
      : null;

  const shouldTryStatic = Boolean(staticUrl && !missingStaticAudioUrls.has(staticUrl));
  if (!shouldTryStatic && chunks.length === 0) {
    onToast?.(TTS_ERROR_MESSAGE);
    return;
  }

  const audio = getGlobalAudio();
  if (!audio) {
    onToast?.(TTS_ERROR_MESSAGE);
    return;
  }

  isAudioUnlocked = true;

  const sessionId = ++playbackSessionId;
  const total = chunks.length;

  function playChunk(index: number) {
    if (sessionId !== playbackSessionId || !audio) return;
    if (chunks.length === 0) {
      stopAudio();
      onToast?.(TTS_ERROR_MESSAGE);
      return;
    }
    if (index >= chunks.length) {
      stopAudio();
      return;
    }

    const chunk = chunks[index];
    const url = `/api/tts?text=${encodeURIComponent(chunk)}`;

    // Brief initial loading state while connecting
    emitState(ownerKey, true, false, index + 1, total);

    // 6-second watchdog clears loading and notifies user if no audio starts
    startWatchdog(sessionId, onToast);

    audio.onended = () => {
      if (sessionId !== playbackSessionId) return;
      playChunk(index + 1);
    };

    audio.onplaying = () => {
      if (sessionId !== playbackSessionId) return;
      clearWatchdog();
      emitState(ownerKey, false, true, index + 1, total);
    };

    audio.onerror = () => {
      if (sessionId !== playbackSessionId) return;
      stopAudio();
      onToast?.(TTS_ERROR_MESSAGE);
    };

    // Synchronously set src and call audio.play()
    audio.src = url;
    try {
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise.then(
          () => {
            if (sessionId !== playbackSessionId) return;
            clearWatchdog();
            emitState(ownerKey, false, true, index + 1, total);
          },
          (err) => {
            if (sessionId !== playbackSessionId) return;
            if (err?.name === 'AbortError') return;
            stopAudio();
            onToast?.(TTS_ERROR_MESSAGE);
          },
        );
      } else {
        clearWatchdog();
        emitState(ownerKey, false, true, index + 1, total);
      }
    } catch {
      if (sessionId !== playbackSessionId) return;
      stopAudio();
      onToast?.(TTS_ERROR_MESSAGE);
    }
  }

  if (shouldTryStatic && staticUrl) {
    let fellBack = false;
    const fallbackToTts = () => {
      if (fellBack || sessionId !== playbackSessionId) return;
      fellBack = true;
      clearWatchdog();
      missingStaticAudioUrls.add(staticUrl);
      playChunk(0);
    };

    emitState(ownerKey, true, false, 1, 1);
    clearWatchdog();
    watchdogTimeoutId = setTimeout(fallbackToTts, STATIC_AUDIO_WATCHDOG_MS);

    audio.onended = () => {
      if (sessionId !== playbackSessionId || fellBack) return;
      stopAudio();
    };

    audio.onplaying = () => {
      if (sessionId !== playbackSessionId || fellBack) return;
      clearWatchdog();
      emitState(ownerKey, false, true, 1, 1);
    };

    audio.onerror = () => {
      fallbackToTts();
    };

    // Synchronously attempt /audio/{type}-{cardId}.mp3 inside user click handler
    audio.src = staticUrl;
    try {
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise.then(
          () => {
            if (sessionId !== playbackSessionId || fellBack) return;
            clearWatchdog();
            emitState(ownerKey, false, true, 1, 1);
          },
          (err) => {
            if (sessionId !== playbackSessionId || fellBack) return;
            if (err?.name === 'AbortError') return;
            fallbackToTts();
          },
        );
      } else {
        clearWatchdog();
        emitState(ownerKey, false, true, 1, 1);
      }
    } catch {
      fallbackToTts();
    }
    return;
  }

  // Synchronously initiate /api/tts chunk 0
  playChunk(0);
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
 * Unlock global Audio element on first user click/touch with silent data URI for iOS Safari.
 */
export function initGlobalTtsUnlock(): () => void {
  if (typeof window === 'undefined') return () => {};

  const unlockOnce = () => {
    if (isAudioUnlocked) return;
    const audio = getGlobalAudio();
    if (audio) {
      try {
        audio.src = SILENT_DATA_URI;
        const p = audio.play();
        if (p && typeof p.catch === 'function') {
          p.catch(() => {});
        }
        isAudioUnlocked = true;
      } catch {
        // Ignore
      }
    }
    window.removeEventListener('pointerdown', unlockOnce);
    window.removeEventListener('touchstart', unlockOnce);
  };

  window.addEventListener('pointerdown', unlockOnce, { passive: true, once: true });
  window.addEventListener('touchstart', unlockOnce, { passive: true, once: true });

  return () => {
    window.removeEventListener('pointerdown', unlockOnce);
    window.removeEventListener('touchstart', unlockOnce);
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
  // Direct streaming via audio.src = /api/tts?text=...
}


