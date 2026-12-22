const AUDIO_PENDING_MESSAGE = 'جاري تجهيز الصوت';
const REQUEST_TIMEOUT_MS = 10000;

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
    if (!activeSession) return;
    stopGlobalTts();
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
  onToast: (message: string) => void,
): void {
  audioUnlocked = true;
  clearRequestTimeout();

  sessionCounter += 1;
  const session: AudioSession = {
    id: sessionCounter,
    ownerKey,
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

  audio.muted = false;
  audio.volume = 1;
  audio.src = buildCardAudioUrl(cardId);

  if (typeof window !== 'undefined') {
    timeoutHandle = window.setTimeout(() => {
      if (activeSession && activeSession.id === session.id && audio.paused) {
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
          if (activeSession && activeSession.id === session.id) {
            clearRequestTimeout();
            emitState({ isLoading: false, isPlaying: true });
          }
        })
        .catch((err: unknown) => {
          if (!activeSession || activeSession.id !== session.id) {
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
