export const TTS_MAX_CHUNK_LENGTH = 180;
const TTS_ERROR_MESSAGE = 'تعذر تشغيل الصوت';
const REQUEST_TIMEOUT_MS = 12000;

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

interface TtsSession {
  id: number;
  ownerKey: string;
  chunks: string[];
  chunkIndex: number;
  onToast: (message: string) => void;
}

let cachedAudio: HTMLAudioElement | null = null;
let audioUnlocked = false;
let unlockBound = false;
let sessionCounter = 0;
let activeSession: TtsSession | null = null;
let timeoutHandle: number | null = null;
const stateListeners = new Set<(state: TtsState) => void>();

export function buildTtsApiUrl(chunk: string): string {
  return `/api/tts?text=${encodeURIComponent(chunk)}`;
}

function cleanTextForSpeech(rawText: string): string {
  return rawText
    .replace(/ﷺ/g, 'صلى الله عليه وسلم')
    .replace(/\r\n|\r/g, '\n')
    .replace(/^\s*(?:\d+|[٠-٩]+)\s*[.\-)\]]\s*/gm, '')
    .replace(/\n+/g, '. ')
    .replace(
      /[^\u0600-\u06FF\u064B-\u065F\u0670\u0660-\u06690-9a-zA-Z\s.,!?؟؛:،\-()"'«»]/g,
      ' ',
    )
    .replace(/(?:\.\s*){2,}/g, '. ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitSpeechIntoChunks(
  rawText: string,
  maxLen = TTS_MAX_CHUNK_LENGTH,
): string[] {
  const cleaned = cleanTextForSpeech(rawText);
  if (!cleaned) return [];
  if (cleaned.length <= maxLen) return [cleaned];

  const sentences = cleaned
    .split(/(?:(?<=(?<!\d)\.)|(?<=[!?؟؛:]))\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let current = '';

  const pushLong = (piece: string) => {
    let buf = '';
    for (const word of piece.split(/\s+/)) {
      const candidate = buf ? `${buf} ${word}` : word;
      if (candidate.length <= maxLen) {
        buf = candidate;
      } else {
        if (buf) chunks.push(buf);
        let rest = word;
        while (rest.length > maxLen) {
          chunks.push(rest.slice(0, maxLen));
          rest = rest.slice(maxLen);
        }
        buf = rest;
      }
    }
    if (buf) chunks.push(buf);
  };

  for (const sentence of sentences) {
    if (sentence.length > maxLen) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      pushLong(sentence);
      continue;
    }
    const candidate = current ? `${current} ${sentence}` : sentence;
    if (candidate.length <= maxLen) {
      current = candidate;
    } else {
      if (current) chunks.push(current);
      current = sentence;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

function clearRequestTimeout(): void {
  if (timeoutHandle !== null && typeof window !== 'undefined') {
    window.clearTimeout(timeoutHandle);
    timeoutHandle = null;
  }
}

function emitState(partial?: Partial<TtsState>): void {
  const snapshot: TtsState = {
    ownerKey: activeSession ? activeSession.ownerKey : null,
    isLoading: partial?.isLoading ?? false,
    isPlaying: partial?.isPlaying ?? false,
    chunkIndex: activeSession ? activeSession.chunkIndex + 1 : 0,
    chunkTotal: activeSession ? activeSession.chunks.length : 0,
  };
  for (const listener of stateListeners) {
    try {
      listener(snapshot);
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function subscribeTts(listener: (state: TtsState) => void): () => void {
  stateListeners.add(listener);
  return () => {
    stateListeners.delete(listener);
  };
}

function failSession(session: TtsSession): void {
  clearRequestTimeout();
  if (!activeSession || activeSession.id !== session.id) return;
  const toastFn = session.onToast;
  stopGlobalTts();
  toastFn(TTS_ERROR_MESSAGE);
}

function playChunkSync(session: TtsSession, index: number): void {
  clearRequestTimeout();
  if (!activeSession || activeSession.id !== session.id) return;

  if (index >= session.chunks.length) {
    stopGlobalTts();
    return;
  }

  const audio = getGlobalTtsAudio();
  if (!audio) {
    failSession(session);
    return;
  }

  session.chunkIndex = index;
  // Show loading state cleanly (button displays "جاري تجهيز الصوت" for the first chunk)
  emitState({ isLoading: true, isPlaying: false });

  const url = buildTtsApiUrl(session.chunks[index]);
  audio.muted = false;
  audio.volume = 1;
  audio.src = url;

  if (typeof window !== 'undefined') {
    timeoutHandle = window.setTimeout(() => {
      if (
        activeSession &&
        activeSession.id === session.id &&
        activeSession.chunkIndex === index &&
        audio.paused
      ) {
        failSession(session);
      }
    }, REQUEST_TIMEOUT_MS);
  }

  try {
    // Synchronous audio.play() inside click handler for iOS Safari
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise
        .then(() => {
          if (
            activeSession &&
            activeSession.id === session.id &&
            activeSession.chunkIndex === index
          ) {
            clearRequestTimeout();
            emitState({ isLoading: false, isPlaying: true });
          }
        })
        .catch((err: unknown) => {
          if (
            !activeSession ||
            activeSession.id !== session.id ||
            activeSession.chunkIndex !== index
          ) {
            return;
          }
          if (err instanceof DOMException && err.name === 'AbortError') return;
          failSession(session);
        });
    }
  } catch {
    failSession(session);
  }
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
    // Ignore attribute errors
  }

  audio.onwaiting = () => {
    if (activeSession) {
      emitState({ isLoading: true, isPlaying: false });
    }
  };
  audio.oncanplay = () => {
    if (activeSession && !audio.paused) {
      clearRequestTimeout();
      emitState({ isLoading: false, isPlaying: true });
    }
  };
  audio.onplaying = () => {
    if (activeSession) {
      clearRequestTimeout();
      emitState({ isLoading: false, isPlaying: true });
    }
  };
  audio.onpause = () => {
    if (activeSession && !audio.ended) {
      emitState({ isLoading: false, isPlaying: false });
    }
  };
  audio.onended = () => {
    clearRequestTimeout();
    const session = activeSession;
    if (!session) return;
    if (session.chunkIndex + 1 < session.chunks.length) {
      playChunkSync(session, session.chunkIndex + 1);
    } else {
      stopGlobalTts();
    }
  };
  audio.onerror = () => {
    const session = activeSession;
    if (!session || !audio.getAttribute('src')) return;
    failSession(session);
  };

  cachedAudio = audio;
  return cachedAudio;
}

export function stopGlobalTts(): void {
  clearRequestTimeout();
  sessionCounter += 1;
  activeSession = null;
  if (cachedAudio) {
    try {
      cachedAudio.pause();
      cachedAudio.currentTime = 0;
    } catch {
      // Ignore pause/seek errors
    }
    try {
      cachedAudio.removeAttribute('src');
    } catch {
      // Ignore attribute removal errors
    }
  }
  emitState({
    ownerKey: null,
    isLoading: false,
    isPlaying: false,
    chunkIndex: 0,
    chunkTotal: 0,
  });
}

export function getActiveTtsOwnerKey(): string | null {
  return activeSession ? activeSession.ownerKey : null;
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
    if (activeSession) {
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
          if (!activeSession) {
            audio.pause();
            audio.currentTime = 0;
            audio.muted = false;
            audio.removeAttribute('src');
          }
        }).catch(() => {
          if (!activeSession) {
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

export function playCardTts(
  ownerKey: string,
  rawText: string,
  onToast: (message: string) => void,
): void {
  const chunks = splitSpeechIntoChunks(rawText, TTS_MAX_CHUNK_LENGTH);
  if (chunks.length === 0) {
    onToast(TTS_ERROR_MESSAGE);
    return;
  }

  audioUnlocked = true;
  clearRequestTimeout();

  sessionCounter += 1;
  const session: TtsSession = {
    id: sessionCounter,
    ownerKey,
    chunks,
    chunkIndex: 0,
    onToast,
  };
  activeSession = session;

  if (cachedAudio) {
    try {
      cachedAudio.pause();
    } catch {
      // Ignore pause errors
    }
  }

  playChunkSync(session, 0);
}
