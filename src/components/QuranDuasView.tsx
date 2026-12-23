import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Lightbulb,
  Loader2,
  Pause,
  Play,
  Search,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import quranDuasJson from '../data/quranDuas.json';
import { buildAyahAudioUrl } from '../lib/quranAudio';
import { formatDuration } from '../lib/storage';
import { useNeuralReader } from '../hooks/useNeuralReader';
import { buildSpokenText } from '../lib/ttsPlayer';
import { NeuralReadButtons } from './NeuralReadButtons';

const QURAN_DUA_EXPLAIN_ID_OFFSET = 15000;

function getQuranDuaExplainAudioId(id: number): number {
  return QURAN_DUA_EXPLAIN_ID_OFFSET + Number(id);
}

function getQuranDuaExplainText(item: QuranDuaItem): string {
  return buildSpokenText([item.title, item.benefit, item.action]);
}

export interface QuranDuaItem {
  id: number;
  type: string;
  category: string;
  title: string;
  surah: string;
  surah_num: number;
  ayah_num: number;
  end_ayah?: number;
  text: string;
  benefit: string;
  action: string;
  source: string;
}

const QURAN_DUAS_ITEMS: QuranDuaItem[] = [...(quranDuasJson as QuranDuaItem[])].sort(
  (a, b) => a.surah_num - b.surah_num || a.ayah_num - b.ayah_num,
);

export const QURAN_DUAS_TOTAL_COUNT = QURAN_DUAS_ITEMS.length;

function getAyahQueue(item: QuranDuaItem): number[] {
  const end =
    item.end_ayah && item.end_ayah >= item.ayah_num
      ? item.end_ayah
      : item.ayah_num;
  const list: number[] = [];
  for (let a = item.ayah_num; a <= end; a += 1) {
    list.push(a);
  }
  return list;
}

interface QuranDuasViewProps {
  onBackHome: () => void;
  onToast: (message: string) => void;
  onBeforePlayAudio?: () => void;
  stopAudioSignal?: number;
}

export function QuranDuasView({
  onBackHome,
  onToast,
  onBeforePlayAudio,
  stopAudioSignal = 0,
}: QuranDuasViewProps) {
  const [searchQuery, setSearchQuery] = useState('');

  // Single shared audio player with sequential multi-ayah playback
  const audioRef = useRef<HTMLAudioElement>(null);
  const queueRef = useRef<{ itemId: number; surahNum: number; ayahs: number[]; index: number } | null>(null);

  const [activeId, setActiveId] = useState<number | null>(null);
  const [currentAyahNum, setCurrentAyahNum] = useState<number | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  const stopPlayback = useCallback(() => {
    const el = audioRef.current;
    if (el) {
      el.pause();
      try {
        el.currentTime = 0;
      } catch {
        // Ignore seek error
      }
      el.removeAttribute('src');
      el.load();
    }
    queueRef.current = null;
    setActiveId(null);
    setCurrentAyahNum(null);
    setIsPlaying(false);
    setIsLoading(false);
    setCurrentTime(0);
    setDuration(0);
  }, []);

  useEffect(() => {
    return () => {
      const el = audioRef.current;
      if (el) {
        el.pause();
        el.removeAttribute('src');
        el.load();
      }
      queueRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (stopAudioSignal > 0) {
      stopPlayback();
    }
  }, [stopAudioSignal, stopPlayback]);

  const handleBeforeExplanationPlay = useCallback(() => {
    stopPlayback();
    onBeforePlayAudio?.();
  }, [onBeforePlayAudio, stopPlayback]);

  const explanationReader = useNeuralReader({
    onToast,
    onBeforePlay: handleBeforeExplanationPlay,
    stopSignal: stopAudioSignal,
  });

  const startQueueIndex = useCallback(
    async (index: number) => {
      const el = audioRef.current;
      const q = queueRef.current;
      if (!el || !q || index < 0 || index >= q.ayahs.length) {
        stopPlayback();
        return;
      }
      q.index = index;
      const ayah = q.ayahs[index];
      setCurrentAyahNum(ayah);
      setCurrentTime(0);
      setDuration(0);
      setIsLoading(true);
      setIsPlaying(false);

      el.src = buildAyahAudioUrl(q.surahNum, ayah);
      el.load();

      try {
        await el.play();
        setIsPlaying(true);
      } catch {
        setIsPlaying(false);
        setIsLoading(false);
        onToast('تعذر تشغيل التلاوة حالياً، يرجى التحقق من الاتصال بالإنترنت');
      }
    },
    [onToast, stopPlayback],
  );

  const handleTogglePlay = async (item: QuranDuaItem) => {
    const el = audioRef.current;
    if (!el) return;
    explanationReader.stop();

    if (activeId === item.id && el.getAttribute('src')) {
      if (el.paused) {
        onBeforePlayAudio?.();
        setIsLoading(true);
        try {
          await el.play();
          setIsPlaying(true);
        } catch {
          setIsPlaying(false);
          onToast('تعذر تشغيل التلاوة حالياً، يرجى التحقق من الاتصال بالإنترنت');
        } finally {
          setIsLoading(false);
        }
      } else {
        el.pause();
        setIsPlaying(false);
      }
      return;
    }

    onBeforePlayAudio?.();
    const ayahs = getAyahQueue(item);
    queueRef.current = {
      itemId: item.id,
      surahNum: item.surah_num,
      ayahs,
      index: 0,
    };
    setActiveId(item.id);
    await startQueueIndex(0);
  };

  const handleAudioEnded = () => {
    const q = queueRef.current;
    if (q && q.index + 1 < q.ayahs.length) {
      void startQueueIndex(q.index + 1);
    } else {
      stopPlayback();
    }
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredItems = useMemo(() => {
    if (!normalizedQuery) return QURAN_DUAS_ITEMS;
    return QURAN_DUAS_ITEMS.filter((item) =>
      [item.title, item.surah, item.text, item.benefit, item.action, item.source]
        .join(' ')
        .toLowerCase()
        .includes(normalizedQuery),
    );
  }, [normalizedQuery]);

  return (
    <div className="space-y-5">
      <audio
        ref={audioRef}
        preload="none"
        onWaiting={() => setIsLoading(true)}
        onCanPlay={() => setIsLoading(false)}
        onLoadedMetadata={() => {
          if (audioRef.current && Number.isFinite(audioRef.current.duration)) {
            setDuration(audioRef.current.duration);
          }
        }}
        onTimeUpdate={() => {
          if (audioRef.current) {
            setCurrentTime(audioRef.current.currentTime);
          }
        }}
        onPlay={() => {
          setIsPlaying(true);
          setIsLoading(false);
        }}
        onPause={() => setIsPlaying(false)}
        onEnded={handleAudioEnded}
        onError={() => {
          if (audioRef.current?.getAttribute('src')) {
            setIsPlaying(false);
            setIsLoading(false);
            onToast('تعذر تحميل تلاوة الآية، يرجى التحقق من الاتصال بالإنترنت');
          }
        }}
      />

      {/* Editorial Header */}
      <section className="rounded-3xl border border-[#C7E5DF] dark:border-[#22423D] bg-gradient-to-br from-[#F0F9F7] via-[#E8F4F1] to-[#DDF0EB] dark:from-[#122220] dark:via-[#142724] dark:to-[#18302C] p-5 sm:p-6 shadow-xs">
        <div className="flex items-start gap-3.5 min-w-0">
          <button
            type="button"
            onClick={onBackHome}
            aria-label="العودة للرئيسية"
            className="min-h-[44px] min-w-[44px] rounded-2xl bg-white/85 dark:bg-[#1B3330] border border-[#C7E5DF] dark:border-[#294F49] text-[#0F665D] dark:text-[#5EEAD4] flex items-center justify-center hover:bg-white dark:hover:bg-[#22403C] transition-colors shrink-0"
          >
            <ArrowRight className="w-5 h-5" />
          </button>

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <BookOpen className="w-5 h-5 text-[#0F665D] dark:text-[#5EEAD4] shrink-0" />
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#142B28] dark:text-[#EAF6F4] truncate">
                أدعية قرآنية
              </h1>
            </div>
            <p className="text-xs sm:text-sm text-[#355954] dark:text-[#AED4CD] mt-1 leading-relaxed">
              أدعية مختارة من كتاب الله مرتبة حسب ترتيب المصحف، مع الاستماع المتسلسل بصوت الشيخ ماهر المعيقلي.
            </p>
            <div className="flex items-center gap-2.5 mt-2.5 text-xs text-[#0F665D] dark:text-[#5EEAD4] tabular-nums">
              <span>{QURAN_DUAS_ITEMS.length} أدعية قرآنية</span>
              <span aria-hidden="true">·</span>
              <span>مرتبة حسب المصحف</span>
            </div>
          </div>
        </div>
      </section>

      {/* Search */}
      <div className="relative">
        <Search className="w-5 h-5 text-[#5D827C] dark:text-[#84ABA4] absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="ابحث بالعنوان، السورة، نص الدعاء، أو الفائدة..."
          aria-label="ابحث في أدعية قرآنية"
          className="w-full min-h-[48px] pr-12 pl-12 rounded-2xl border border-[#C7E5DF] dark:border-[#22423D] bg-white dark:bg-[#131F1D] text-sm text-[#1C2420] dark:text-[#EDF2EE] placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-[#0F665D]/30 focus:border-[#0F665D]"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            aria-label="مسح البحث"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-stone-500 hover:bg-stone-100 dark:text-stone-400 dark:hover:bg-[#1C2E2B] absolute left-1.5 top-1/2 -translate-y-1/2"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Cards List */}
      {filteredItems.length === 0 ? (
        <div className="rounded-3xl border border-[#C7E5DF] dark:border-[#22423D] bg-[#F5FBF9] dark:bg-[#131F1D] p-10 text-center space-y-2">
          <BookOpen className="w-7 h-7 text-[#0F665D] dark:text-[#5EEAD4] mx-auto opacity-80" />
          <p className="text-sm font-semibold text-[#1C2420] dark:text-[#EDF2EE]">
            لا توجد أدعية مطابقة لكلمات البحث.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {filteredItems.map((item) => {
            const isActive = activeId === item.id;
            const isPlayingThis = isActive && isPlaying;
            const isLoadingThis = isActive && isLoading;
            const ayahLabel =
              item.end_ayah && item.end_ayah > item.ayah_num
                ? `سورة ${item.surah} · آية ${item.ayah_num}-${item.end_ayah}`
                : `سورة ${item.surah} · آية ${item.ayah_num}`;
            const hasSequence = Boolean(item.end_ayah && item.end_ayah > item.ayah_num);
            const explainId = getQuranDuaExplainAudioId(item.id);
            const explainText = getQuranDuaExplainText(item);

            return (
              <article
                key={item.id}
                className="rounded-3xl border border-[#CBE4DE] dark:border-[#24423D] bg-[#FFFDF9] dark:bg-[#131E1C] p-5 sm:p-6 shadow-xs space-y-4 transition-colors"
              >
                {/* Header: Surah & Ayah badge + Mushaf number */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border border-[#BFE0D9] dark:border-[#284E47] bg-[#EFF8F6] dark:bg-[#182E2B] text-xs font-semibold text-[#0F665D] dark:text-[#5EEAD4]">
                      <span className="w-1.5 h-1.5 rounded-full bg-current opacity-80" />
                      <span>{ayahLabel}</span>
                    </span>

                    <span className="text-xs text-[#6B8C87] dark:text-[#98BEB8] tabular-nums">
                      سورة رقم {item.surah_num}
                    </span>
                  </div>

                  <h2 className="font-display text-xl sm:text-2xl font-bold text-[#142B28] dark:text-[#EDF6F4] leading-snug">
                    {item.title}
                  </h2>
                </div>

                {/* Quranic Dua Text Frame */}
                <div className="rounded-2xl border-r-4 border-[#0F665D] dark:border-[#5EEAD4] bg-[#F2F9F7] dark:bg-[#192A27] px-4 py-4 sm:px-5 sm:py-5 space-y-3">
                  <p className="font-display text-xl sm:text-[23px] leading-[2.05] text-[#172B28] dark:text-[#EEF7F5]">
                    {item.text}
                  </p>

                  {isActive && (
                    <div className="pt-3 border-t border-[#D3E8E3] dark:border-[#294540] space-y-2">
                      <div className="flex items-center justify-between gap-2 text-[11px] text-[#285751] dark:text-[#9AD8CD]">
                        <span className="font-medium truncate">
                          الشيخ ماهر المعيقلي · سورة {item.surah}
                          {hasSequence && currentAyahNum
                            ? ` (آية ${currentAyahNum} من ${item.ayah_num}-${item.end_ayah})`
                            : ` (آية ${currentAyahNum ?? item.ayah_num})`}
                        </span>
                        <span className="tabular-nums shrink-0">
                          {formatDuration(currentTime) || '0:00'} /{' '}
                          {formatDuration(duration) || '0:00'}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleTogglePlay(item)}
                          aria-label={isPlayingThis ? 'إيقاف مؤقت' : 'تشغيل'}
                          className="min-h-[38px] px-3 rounded-lg bg-[#0F665D] hover:bg-[#0C524B] dark:bg-[#149082] text-white text-xs font-semibold inline-flex items-center gap-1 shrink-0 transition-colors"
                        >
                          {isLoadingThis ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : isPlayingThis ? (
                            <Pause className="w-3.5 h-3.5" />
                          ) : (
                            <Play className="w-3.5 h-3.5" />
                          )}
                          <span>{isPlayingThis ? 'إيقاف مؤقت' : 'تشغيل'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={stopPlayback}
                          aria-label="إيقاف التلاوة"
                          className="min-h-[38px] px-3 rounded-lg border border-[#BDDCD5] dark:border-[#2D504A] bg-white dark:bg-[#1F3430] text-[#0F665D] dark:text-[#5EEAD4] text-xs font-semibold inline-flex items-center gap-1 shrink-0 hover:bg-[#F0F9F7] dark:hover:bg-[#27423D] transition-colors"
                        >
                          <Square className="w-3 h-3 fill-current" />
                          <span>إيقاف</span>
                        </button>

                        <input
                          type="range"
                          min={0}
                          max={duration || 100}
                          step={0.1}
                          value={Math.min(currentTime, duration || 100)}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            setCurrentTime(val);
                            if (audioRef.current) {
                              audioRef.current.currentTime = val;
                            }
                          }}
                          aria-label="شريط تقدم التلاوة"
                          className="flex-1 accent-[#0F665D] dark:accent-[#5EEAD4] h-1.5 cursor-pointer min-w-[60px]"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Simplified Benefit */}
                <div className="flex items-start gap-2.5 text-sm text-[#324642] dark:text-[#D1E3DF] leading-relaxed">
                  <Lightbulb className="w-4 h-4 text-[#0F665D] dark:text-[#5EEAD4] shrink-0 mt-1" />
                  <div>
                    <span className="font-bold text-[#0F665D] dark:text-[#5EEAD4] ml-1.5">
                      الفائدة المبسطة:
                    </span>
                    <span>{item.benefit}</span>
                  </div>
                </div>

                {/* Practical Action */}
                <div className="rounded-2xl border border-[#D4E2D8] dark:border-[#263E2F] bg-[#F2F8F4] dark:bg-[#14221A] p-3.5 flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-[#1E6B42] dark:text-[#74DC9B] shrink-0 mt-0.5" />
                  <div className="text-sm text-[#244030] dark:text-[#D6EBDD] leading-relaxed">
                    <span className="font-bold text-[#1E6B42] dark:text-[#74DC9B] ml-1.5">
                      خطوة عملية:
                    </span>
                    <span>{item.action}</span>
                  </div>
                </div>

                {/* Footer: Source & Play Recitation Button */}
                <div className="pt-3 border-t border-[#E2EFEC] dark:border-[#213B37] flex items-center justify-between gap-3 flex-wrap">
                  <p className="text-xs text-stone-500 dark:text-stone-400">
                    <span className="font-semibold text-stone-600 dark:text-stone-300">
                      المصدر:
                    </span>{' '}
                    {item.source}
                  </p>

                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => void handleTogglePlay(item)}
                      aria-label="استمع للآية بصوت ماهر المعيقلي"
                      title="تلاوة الشيخ ماهر المعيقلي"
                      className={`min-h-[42px] px-4 rounded-xl border text-xs sm:text-sm font-semibold transition-colors inline-flex items-center gap-1.5 shrink-0 ${
                        isPlayingThis
                          ? 'bg-[#0F665D] border-[#0F665D] text-white dark:bg-[#149082] dark:border-[#149082]'
                          : 'bg-[#EFF8F6] dark:bg-[#182E2B] border-[#BFE0D9] dark:border-[#284E47] text-[#0F665D] dark:text-[#5EEAD4] hover:bg-[#E1F3EF] dark:hover:bg-[#1F3A36]'
                      }`}
                    >
                      {isLoadingThis ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>جارٍ التحميل...</span>
                        </>
                      ) : isPlayingThis ? (
                        <>
                          <Pause className="w-4 h-4" />
                          <span>إيقاف مؤقت</span>
                        </>
                      ) : (
                        <>
                          <Volume2 className="w-4 h-4" />
                          <span>استمع للآية</span>
                        </>
                      )}
                    </button>

                    {isActive && (
                      <button
                        type="button"
                        onClick={stopPlayback}
                        aria-label="إيقاف"
                        title="إيقاف"
                        className="min-h-[42px] min-w-[42px] rounded-xl border border-[#BFE0D9] dark:border-[#284E47] bg-white dark:bg-[#1A2F2C] text-[#0F665D] dark:text-[#5EEAD4] hover:bg-[#EFF8F6] dark:hover:bg-[#223E3A] flex items-center justify-center shrink-0 transition-colors"
                      >
                        <Square className="w-3.5 h-3.5 fill-current" />
                      </button>
                    )}

                    <NeuralReadButtons
                      isActive={explanationReader.activeId === explainId}
                      isLoading={explanationReader.isLoading}
                      isPlaying={explanationReader.isPlaying}
                      chunkIndex={explanationReader.chunkIndex}
                      chunkTotal={explanationReader.chunkTotal}
                      accent="orange"
                      idleLabel="استمع للشرح"
                      preloadCardId={explainId}
                      preloadText={explainText}
                      onPlay={() => explanationReader.togglePlay(explainId, explainText)}
                      onStop={explanationReader.stop}
                    />
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
