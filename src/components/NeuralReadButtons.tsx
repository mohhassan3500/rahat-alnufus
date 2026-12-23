import { useEffect, useRef } from 'react';
import { Loader2, Square, Volume2 } from 'lucide-react';
import { preloadCardAudio, TtsCardType } from '../lib/ttsPlayer';

interface NeuralReadButtonsProps {
  isActive: boolean;
  isLoading: boolean;
  isPlaying: boolean;
  chunkIndex: number;
  chunkTotal: number;
  onPlay: () => void;
  onStop: () => void;
  accent?: 'orange' | 'purple' | 'indigo';
  idleLabel?: string;
  preloadCardType?: TtsCardType;
  preloadCardId?: string | number;
  preloadText?: string;
}

const ACCENT_MAP: Record<
  NonNullable<NeuralReadButtonsProps['accent']>,
  { activePlay: string; idlePlay: string; activeStop: string }
> = {
  orange: {
    activePlay:
      'bg-[#9A4A08] border-[#9A4A08] text-white dark:bg-[#C25E0C] dark:border-[#C25E0C]',
    idlePlay:
      'bg-[#FDF5E8] dark:bg-[#2C2014] border-[#ECCFA3] dark:border-[#593E22] text-[#9A4A08] dark:text-[#FDBA74] hover:bg-[#FAEAD1] dark:hover:bg-[#38291A]',
    activeStop:
      'bg-white dark:bg-[#241B12] border-[#9A4A08]/40 dark:border-[#FDBA74]/40 text-[#9A4A08] dark:text-[#FDBA74] hover:bg-[#FDF5E8] dark:hover:bg-[#332618]',
  },
  purple: {
    activePlay:
      'bg-[#5B21B6] border-[#5B21B6] text-white dark:bg-[#7C3AED] dark:border-[#7C3AED]',
    idlePlay:
      'bg-[#F4EFFB] dark:bg-[#251C36] border-[#D7C9EF] dark:border-[#423261] text-[#5B21B6] dark:text-[#C4B5FD] hover:bg-[#EAE0F8] dark:hover:bg-[#312547]',
    activeStop:
      'bg-white dark:bg-[#221B31] border-[#5B21B6]/40 dark:border-[#C4B5FD]/40 text-[#5B21B6] dark:text-[#C4B5FD] hover:bg-[#F4EFFB] dark:hover:bg-[#2D2340]',
  },
  indigo: {
    activePlay:
      'bg-[#3730A3] border-[#3730A3] text-white dark:bg-[#4F46E5] dark:border-[#4F46E5]',
    idlePlay:
      'bg-[#EEF2FC] dark:bg-[#1D2340] border-[#C7D2F4] dark:border-[#364070] text-[#3730A3] dark:text-[#A5B4FC] hover:bg-[#E1E7F9] dark:hover:bg-[#272F54]',
    activeStop:
      'bg-white dark:bg-[#181D36] border-[#3730A3]/40 dark:border-[#A5B4FC]/40 text-[#3730A3] dark:text-[#A5B4FC] hover:bg-[#EEF2FC] dark:hover:bg-[#22294A]',
  },
};

export function NeuralReadButtons({
  isActive,
  isLoading,
  isPlaying,
  chunkIndex,
  chunkTotal,
  onPlay,
  onStop,
  accent = 'purple',
  idleLabel = 'استمع للقراءة',
  preloadCardType,
  preloadCardId,
  preloadText,
}: NeuralReadButtonsProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!preloadCardType || preloadCardId === undefined || preloadCardId === '') return;
    const node = containerRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      preloadCardAudio(preloadCardType, preloadCardId, preloadText, false);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          preloadCardAudio(preloadCardType, preloadCardId, preloadText, false);
          observer.disconnect();
        }
      },
      { rootMargin: '250px' },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [preloadCardType, preloadCardId, preloadText]);

  const styles = ACCENT_MAP[accent];
  const loadingThis = isActive && isLoading;
  const loadingFirstChunk = loadingThis && chunkIndex <= 1;
  const playingThis = isActive && isPlaying;
  const showChunkProgress = isActive && chunkTotal > 1;

  return (
    <div ref={containerRef} className="inline-flex items-center gap-2 shrink-0 flex-wrap">
      <button
        type="button"
        data-tts-play="true"
        onClick={onPlay}
        aria-pressed={playingThis || loadingThis}
        className={`min-h-[42px] px-4 rounded-xl border text-xs sm:text-sm font-semibold transition-colors inline-flex items-center gap-1.5 shrink-0 ${
          playingThis || loadingThis ? styles.activePlay : styles.idlePlay
        }`}
      >
        {loadingThis ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>
              {loadingFirstChunk
                ? 'جاري تجهيز الصوت'
                : `جارٍ التشغيل${showChunkProgress ? ` (${chunkIndex}/${chunkTotal})` : ''}`}
            </span>
          </>
        ) : playingThis ? (
          <>
            <Volume2 className="w-4 h-4" />
            <span className="tabular-nums">
              جارٍ التشغيل{showChunkProgress ? ` (${chunkIndex}/${chunkTotal})` : ''}
            </span>
          </>
        ) : (
          <>
            <Volume2 className="w-4 h-4" />
            <span>{idleLabel}</span>
          </>
        )}
      </button>

      <button
        type="button"
        onClick={onStop}
        disabled={!isActive}
        aria-label="إيقاف القراءة"
        className={`min-h-[42px] px-3.5 rounded-xl border text-xs sm:text-sm font-semibold transition-colors inline-flex items-center gap-1.5 shrink-0 ${
          isActive
            ? styles.activeStop
            : 'bg-stone-100/70 dark:bg-stone-800/40 border-stone-200 dark:border-stone-700/70 text-stone-400 dark:text-stone-500 cursor-not-allowed'
        }`}
      >
        <Square className="w-3.5 h-3.5 fill-current" />
        <span>إيقاف</span>
      </button>
    </div>
  );
}
