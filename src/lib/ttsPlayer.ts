const AUDIO_PENDING_MESSAGE = 'جاري تجهيز الصوت';
const REQUEST_TIMEOUT_MS = 10000;
const STREAMELEMENTS_BASE = 'https://api.streamelements.com/kappa/v2/speech';
const STREAMELEMENTS_FALLBACK_VOICE = 'ar-SA-HamedNeural';
const STREAMELEMENTS_MAX_CHUNK = 180;

// Tiny valid silent PCM WAV for iOS Safari autoplay unlock on first user gesture
const SILENT_AUDIO_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

export interface TtsState {
  ownerKey: string | null;
  isLoading: boolean;
  isPlaying: boolean;
}

interface AudioSession {
  id: number;
  ownerKey: string;
  mode: 'local' | 'streamelements';
  chunks: string[];
  chunkIndex: number;
  onToast: (message: string) => void;
}

let cachedAudio: HTMLAudioElement | null = null;
let audioUnlocked = false;
let unlockBound = false;
let sessionCounter = 0;
let activeSession: AudioSession | null = null;
let timeoutHandle: number | null = null;
const stateListeners = new Set<(state: TtsState) => void>();

export function buildCardAudioUrl(cardId: number): string {
  return `/audio/card-${cardId}.mp3`;
}

export function buildStreamElementsUrl(chunk: string): string {
  return `${STREAMELEMENTS_BASE}?voice=${STREAMELEMENTS_FALLBACK_VOICE}&text=${encodeURIComponent(chunk)}`;
}

function cleanTextForSpeech(rawText: string): string {
  return rawText
    .replace(/ﷺ/g, 'صلى الله عليه وسلم')
    .replace(/\r\n|\r/g, '\n')
    .replace(/^\s*(?:\d+|[٠-٩]+)\s*[.\-)\]]\s*/gm, '')
    .replace(/\n+/g, '. ')
    .replace(/[^\u0600-\u06FF\u064B-\u065F\u0670\u0660-\u06690-9a-zA-Z\s.,!?؟؛:،\-()"'«»]/g, ' ')
    .replace(/(?:\.\s*){2,}/g, '. ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitSpeechIntoChunks(rawText: string, maxLen = STREAMELEMENTS_MAX_CHUNK): string[] {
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

function failSession(session: AudioSession): void {
  clearRequestTimeout();
  if (!activeSession || activeSession.id !== session.id) return;
  const toastFn = session.onToast;
  stopGlobalTts();
  toastFn(AUDIO_PENDING_MESSAGE);
}

function armTimeout(session: AudioSession, audio: HTMLAudioElement, srcSnapshot: string): void {
  clearRequestTimeout();
  if (typeof window !== 'undefined') {
    timeoutHandle = window.setTimeout(() => {
      if (
        activeSession &&
        activeSession.id === session.id &&
        audio.getAttribute('src') === srcSnapshot &&
        audio.paused
      ) {
        handleSessionError(session);
      }
    }, REQUEST_TIMEOUT_MS);
  }
}

function playStreamElementsChunk(session: AudioSession, index: number): void {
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

  session.mode = 'streamelements';
  session.chunkIndex = index;
  emitState({ isLoading: true, isPlaying: false });

  const url = buildStreamElementsUrl(session.chunks[index]);
  audio.muted = false;
  audio.volume = 1;
  audio.src = url;
  armTimeout(session, audio, url);

  try {
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise
        .then(() => {
          if (
            activeSession &&
            activeSession.id === session.id &&
            activeSession.mode === 'streamelements' &&
            activeSession.chunkIndex === index
          ) {
            clearRequestTimeout();
            emitState({ isLoading: false, isPlaying: true });
          }
        })
        .catch((err: unknown) => {
          if (!activeSession || activeSession.id !== session.id) return;
          if (err instanceof DOMException && err.name === 'AbortError') return;
          failSession(session);
        });
    }
  } catch {
    failSession(session);
  }
}

function handleSessionError(session: AudioSession): void {
  if (!activeSession || activeSession.id !== session.id) return;
  if (session.mode === 'local' && session.chunks.length > 0) {
    playStreamElementsChunk(session, 0);
    return;
  }
  failSession(session);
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
    if (
      session.mode === 'streamelements' &&
      session.chunkIndex + 1 < session.chunks.length
    ) {
      playStreamElementsChunk(session, session.chunkIndex + 1);
      return;
    }
    stopGlobalTts();
  };
  audio.onerror = () => {
    const session = activeSession;
    if (!session || !audio.getAttribute('src')) return;
    handleSessionError(session);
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
  emitState({ ownerKey: null, isLoading: false, isPlaying: false });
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

export function playCardAudio(
  ownerKey: string,
  cardId: number,
  rawText: string | undefined,
  onToast: (message: string) => void,
): void {
  audioUnlocked = true;
  clearRequestTimeout();

  sessionCounter += 1;
  const session: AudioSession = {
    id: sessionCounter,
    ownerKey,
    mode: 'local',
    chunks: rawText ? splitSpeechIntoChunks(rawText) : [],
    chunkIndex: 0,
    onToast,
  };
  activeSession = session;

  const audio = getGlobalTtsAudio();
  if (!audio) {
    failSession(session);
    return;
  }

  try {
    audio.pause();
  } catch {
    // Ignore pause errors
  }

  emitState({ isLoading: true, isPlaying: false });

  const localUrl = buildCardAudioUrl(cardId);
  audio.muted = false;
  audio.volume = 1;
  audio.src = localUrl;
  armTimeout(session, audio, localUrl);

  try {
    // Synchronous audio.play() inside click handler for iOS Safari
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise
        .then(() => {
          if (
            activeSession &&
            activeSession.id === session.id &&
            activeSession.mode === 'local'
          ) {
            clearRequestTimeout();
            emitState({ isLoading: false, isPlaying: true });
          }
        })
        .catch((err: unknown) => {
          if (!activeSession || activeSession.id !== session.id) return;
          if (err instanceof DOMException && err.name === 'AbortError') return;
          handleSessionError(session);
        });
    }
  } catch {
    handleSessionError(session);
  }
}
