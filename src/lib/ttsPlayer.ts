const TTS_ERROR_MESSAGE = 'تعذر تشغيل الصوت';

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

let cachedAudio: HTMLAudioElement | null = null;
let audioUnlocked = false;
let unlockBound = false;
let activeOwnerKey: string | null = null;
let activeIsPlaying = false;
let activeIsLoading = false;
const stateListeners = new Set<(state: TtsState) => void>();

function emitState(ownerKey: string | null, isLoading: boolean, isPlaying: boolean): void {
  activeOwnerKey = ownerKey;
  activeIsLoading = isLoading;
  activeIsPlaying = isPlaying;
  const snapshot: TtsState = {
    ownerKey,
    isLoading,
    isPlaying,
    chunkIndex: isPlaying || isLoading ? 1 : 0,
    chunkTotal: isPlaying || isLoading ? 1 : 0,
  };
  for (const listener of stateListeners) {
    try {
      listener(snapshot);
    } catch {
      // Ignore
    }
  }
}

export function subscribeTts(listener: (state: TtsState) => void): () => void {
  stateListeners.add(listener);
  return () => {
    stateListeners.delete(listener);
  };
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
    if (activeOwnerKey) {
      emitState(activeOwnerKey, false, true);
    }
  };
  audio.onpause = () => {
    if (activeOwnerKey && !audio.ended) {
      emitState(activeOwnerKey, false, false);
    }
  };
  audio.onended = () => {
    stopGlobalTts();
  };
  audio.onerror = () => {
    const key = activeOwnerKey;
    stopGlobalTts();
    if (key) {
      // If audio file doesn't exist, try falling back to standard /api/tts or show error
      console.warn('Local card audio failed to load');
    }
  };

  cachedAudio = audio;
  return cachedAudio;
}

export function stopGlobalTts(): void {
  if (cachedAudio) {
    try {
      cachedAudio.pause();
      cachedAudio.currentTime = 0;
      cachedAudio.removeAttribute('src');
    } catch {
      // Ignore
    }
  }
  emitState(null, false, false);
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

export function playCardAudio(
  ownerKey: string,
  cardId: number,
  fallbackText: string | undefined,
  onToast: (message: string) => void,
): void {
  audioUnlocked = true;

  const audio = getGlobalTtsAudio();
  if (!audio) {
    onToast(TTS_ERROR_MESSAGE);
    return;
  }

  try {
    audio.pause();
    audio.currentTime = 0;
  } catch {
    // Ignore
  }

  emitState(ownerKey, true, false);

  const audioPath = `/audio/card-${cardId}.mp3`;
  audio.muted = false;
  audio.volume = 1;
  audio.src = audioPath;

  try {
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise
        .then(() => {
          if (activeOwnerKey === ownerKey) {
            emitState(ownerKey, false, true);
          }
        })
        .catch(() => {
          // If local audio file fails or is missing, fallback to /api/tts
          if (fallbackText) {
            audio.src = `/api/tts?text=${encodeURIComponent(fallbackText)}`;
            audio.play().then(() => {
              if (activeOwnerKey === ownerKey) {
                emitState(ownerKey, false, true);
              }
            }).catch(() => {
              stopGlobalTts();
              onToast(TTS_ERROR_MESSAGE);
            });
          } else {
            stopGlobalTts();
            onToast(TTS_ERROR_MESSAGE);
          }
        });
    }
  } catch {
    if (fallbackText) {
      audio.src = `/api/tts?text=${encodeURIComponent(fallbackText)}`;
      audio.play().then(() => {
        if (activeOwnerKey === ownerKey) {
          emitState(ownerKey, false, true);
        }
      }).catch(() => {
        stopGlobalTts();
        onToast(TTS_ERROR_MESSAGE);
      });
    } else {
      stopGlobalTts();
      onToast(TTS_ERROR_MESSAGE);
    }
  }
}
