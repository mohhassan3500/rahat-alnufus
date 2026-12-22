import { useCallback, useEffect, useState } from 'react';
import {
  getActiveTtsOwnerKey,
  playCardAudio,
  stopGlobalTts,
  subscribeTts,
  TtsState,
} from '../lib/ttsPlayer';

interface UseNeuralReaderOptions {
  onToast: (message: string) => void;
  onBeforePlay?: () => void;
  stopSignal?: number;
}

const OWNER_PREFIX = 'card:';

function parseCardId(ownerKey: string | null): number | null {
  if (!ownerKey || !ownerKey.startsWith(OWNER_PREFIX)) return null;
  const num = Number(ownerKey.slice(OWNER_PREFIX.length));
  return Number.isFinite(num) ? num : null;
}

export function useNeuralReader({
  onToast,
  onBeforePlay,
  stopSignal = 0,
}: UseNeuralReaderOptions) {
  const [state, setState] = useState<TtsState>(() => ({
    ownerKey: getActiveTtsOwnerKey(),
    isLoading: false,
    isPlaying: false,
    chunkIndex: 0,
    chunkTotal: 0,
  }));

  useEffect(() => {
    const unsubscribe = subscribeTts((next) => {
      setState(next);
    });
    return () => {
      unsubscribe();
      if (getActiveTtsOwnerKey()?.startsWith(OWNER_PREFIX)) {
        stopGlobalTts();
      }
    };
  }, []);

  useEffect(() => {
    if (stopSignal > 0) {
      stopGlobalTts();
    }
  }, [stopSignal]);

  const stop = useCallback(() => {
    stopGlobalTts();
  }, []);

  const togglePlay = useCallback(
    (cardId: number, rawText: string) => {
      const ownerKey = `${OWNER_PREFIX}${cardId}`;
      if (state.ownerKey === ownerKey && (state.isLoading || state.isPlaying)) {
        stopGlobalTts();
        return;
      }

      onBeforePlay?.();
      // Synchronous audio.play() inside click handler for iOS Safari
      playCardAudio(ownerKey, cardId, rawText, onToast);
    },
    [onBeforePlay, onToast, state.isLoading, state.isPlaying, state.ownerKey],
  );

  return {
    activeId: parseCardId(state.ownerKey),
    isLoading: state.isLoading,
    isPlaying: state.isPlaying,
    chunkIndex: state.chunkIndex,
    chunkTotal: state.chunkTotal,
    togglePlay,
    stop,
  };
}
