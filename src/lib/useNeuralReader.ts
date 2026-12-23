import { useCallback, useEffect, useState } from 'react';
import {
  getActiveTtsOwnerKey,
  playAudio,
  playUnifiedAudio,
  stopGlobalTts,
  subscribeTts,
  TtsCardType,
  TtsState,
} from '../lib/ttsPlayer';

interface UseNeuralReaderOptions {
  cardType: TtsCardType;
  onToast: (message: string) => void;
  onBeforePlay?: () => void;
  stopSignal?: number;
}

function parseCardIdForType(ownerKey: string | null, cardType: TtsCardType): string | number | null {
  const prefix = `${cardType}:`;
  if (!ownerKey || !ownerKey.startsWith(prefix)) return null;
  const raw = ownerKey.slice(prefix.length);
  if (!raw) return null;
  const asNum = Number(raw);
  return Number.isFinite(asNum) && String(asNum) === raw ? asNum : raw;
}

export function useNeuralReader({
  cardType,
  onToast,
  onBeforePlay,
  stopSignal = 0,
}: UseNeuralReaderOptions) {
  const ownerPrefix = `${cardType}:`;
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
      if (getActiveTtsOwnerKey()?.startsWith(ownerPrefix)) {
        stopGlobalTts();
      }
    };
  }, [ownerPrefix]);

  useEffect(() => {
    if (stopSignal > 0) {
      stopGlobalTts();
    }
  }, [stopSignal]);

  const stop = useCallback(() => {
    stopGlobalTts();
  }, []);

  const togglePlay = useCallback(
    (cardId: string | number, rawText: string) => {
      const ownerKey = `${ownerPrefix}${String(cardId)}`;
      if (state.ownerKey === ownerKey && (state.isLoading || state.isPlaying)) {
        stopGlobalTts();
        return;
      }

      onBeforePlay?.();
      // Synchronous audio.play() unlock inside user click handler for iOS Safari
      playAudio(rawText, {
        ownerKey,
        type: cardType,
        cardId,
        preferRecorded: true,
        onToast,
      });
    },
    [cardType, onBeforePlay, onToast, ownerPrefix, state.isLoading, state.isPlaying, state.ownerKey],
  );

  return {
    activeId: parseCardIdForType(state.ownerKey, cardType),
    isLoading: state.isLoading,
    isPlaying: state.isPlaying,
    chunkIndex: state.chunkIndex,
    chunkTotal: state.chunkTotal,
    togglePlay,
    stop,
  };
}
