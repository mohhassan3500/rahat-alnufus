import { useCallback, useEffect, useState } from 'react';
import {
  Bookmark,
  BookOpen,
  CheckCircle2,
  Lightbulb,
  Square,
  Volume2,
} from 'lucide-react';
import wisdomJson from '../data/wisdom.json';

export interface WisdomCardItem {
  id: number;
  type: string;
  category: string;
  title: string;
  text: string;
  benefit: string;
  action: string;
  source: string;
}

const WISDOM_FAVORITES_KEY = 'raha_wisdom_favorites_v1';

const WISDOM_ITEMS: WisdomCardItem[] = wisdomJson as WisdomCardItem[];

export const WISDOM_TOTAL_COUNT = WISDOM_ITEMS.length;

function loadFavorites(): Set<number> {
  try {
    const raw = localStorage.getItem(WISDOM_FAVORITES_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((n): n is number => typeof n === 'number'));
  } catch {
    return new Set();
  }
}

function saveFavorites(ids: Set<number>): void {
  try {
    localStorage.setItem(WISDOM_FAVORITES_KEY, JSON.stringify(Array.from(ids)));
  } catch {
    // Ignore storage errors
  }
}

function pickArabicVoice(): SpeechSynthesisVoice | null {
  try {
    const voices = window.speechSynthesis.getVoices();
    if (!voices || voices.length === 0) return null;
    return (
      voices.find((v) => v.lang.toLowerCase() === 'ar-sa') ||
      voices.find((v) => v.lang.toLowerCase().startsWith('ar')) ||
      null
    );
  } catch {
    return null;
  }
}

interface WisdomSectionProps {
  onToast: (message: string) => void;
  onBeforeSpeak?: () => void;
  stopSignal?: number;
}

export function WisdomSection({
  onToast,
  onBeforeSpeak,
  stopSignal = 0,
}: WisdomSectionProps) {
  const [speakingId, setSpeakingId] = useState<number | null>(null);
  const [favoriteIds, setFavoriteIds] = useState<Set<number>>(() => loadFavorites());
  const [showFavoritesOnly, setShowFavoritesOnly] = useState(false);

  const stopSpeech = useCallback(() => {
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // Ignore cancel errors
    }
    setSpeakingId(null);
  }, []);

  useEffect(() => {
    return () => {
      stopSpeech();
    };
  }, [stopSpeech]);

  useEffect(() => {
    if (stopSignal > 0) {
      stopSpeech();
    }
  }, [stopSignal, stopSpeech]);

  const handleToggleFavorite = (id: number) => {
    setFavoriteIds((prev) => {
      const next = new Set(prev);
      const removing = next.has(id);
      if (removing) {
        next.delete(id);
      } else {
        next.add(id);
      }
      saveFavorites(next);
      onToast(
        removing ? 'تمت إزالة الحكمة من المحفوظات' : 'تم حفظ الحكمة في المفضلة',
      );
      return next;
    });
  };

  const handleToggleSpeak = (item: WisdomCardItem) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      onToast('ميزة القراءة الصوتية غير مدعومة في هذا المتصفح');
      return;
    }

    if (speakingId === item.id) {
      stopSpeech();
      return;
    }

    onBeforeSpeak?.();
    stopSpeech();

    try {
      const spokenText = `${item.title}. ${item.text} الفائدة: ${item.benefit}`;
      const utterance = new SpeechSynthesisUtterance(spokenText);
      utterance.lang = 'ar-SA';
      utterance.rate = 0.92;
      utterance.pitch = 1;

      const arabicVoice = pickArabicVoice();
      if (arabicVoice) {
        utterance.voice = arabicVoice;
      }

      utterance.onend = () => {
        setSpeakingId((prev) => (prev === item.id ? null : prev));
      };
      utterance.onerror = (event) => {
        setSpeakingId((prev) => (prev === item.id ? null : prev));
        if (event.error !== 'interrupted' && event.error !== 'canceled') {
          onToast('تعذر تشغيل القراءة الصوتية على هذا الجهاز');
        }
      };

      setSpeakingId(item.id);
      window.speechSynthesis.speak(utterance);
    } catch {
      setSpeakingId(null);
      onToast('تعذر تشغيل القراءة الصوتية على هذا الجهاز');
    }
  };

  const visibleItems = showFavoritesOnly
    ? WISDOM_ITEMS.filter((i) => favoriteIds.has(i.id))
    : WISDOM_ITEMS;

  return (
    <section className="space-y-4 pt-1" aria-label="حكم ومواعظ مأثورة">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <BookOpen className="w-4 h-4 text-[#5B21B6] dark:text-[#C4B5FD]" />
          <h2 className="text-sm sm:text-base font-bold text-[#1C2420] dark:text-[#EDF2EE]">
            حكم ومواعظ مأثورة
          </h2>
          <span className="text-xs text-stone-500 dark:text-stone-400 tabular-nums">
            ({WISDOM_ITEMS.length})
          </span>
        </div>

        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-stone-200/70 dark:bg-stone-800/80">
          <button
            type="button"
            onClick={() => setShowFavoritesOnly(false)}
            className={`min-h-[34px] px-3 rounded-lg text-xs font-medium transition-colors ${
              !showFavoritesOnly
                ? 'bg-white dark:bg-[#1C1628] text-[#1C2420] dark:text-[#EDF2EE] shadow-xs'
                : 'text-stone-600 dark:text-stone-400'
            }`}
          >
            الكل
          </button>
          <button
            type="button"
            onClick={() => setShowFavoritesOnly(true)}
            className={`min-h-[34px] px-3 rounded-lg text-xs font-medium transition-colors inline-flex items-center gap-1 tabular-nums ${
              showFavoritesOnly
                ? 'bg-white dark:bg-[#1C1628] text-[#5B21B6] dark:text-[#C4B5FD] shadow-xs'
                : 'text-stone-600 dark:text-stone-400'
            }`}
          >
            <Bookmark className="w-3.5 h-3.5" />
            <span>المحفوظة ({favoriteIds.size})</span>
          </button>
        </div>
      </div>

      {visibleItems.length === 0 ? (
        <div className="rounded-3xl border border-[#DED4F2] dark:border-[#34284B] bg-[#F6F3FC] dark:bg-[#1C1628] p-8 text-center space-y-2">
          <Bookmark className="w-7 h-7 text-[#5B21B6] dark:text-[#C4B5FD] mx-auto opacity-80" />
          <p className="text-sm font-semibold text-[#1C2420] dark:text-[#EDF2EE]">
            لم تحفظ أي حكمة بعد.
          </p>
          <p className="text-xs text-stone-500 dark:text-stone-400">
            اضغط على زر «حفظ» أسفل أي بطاقة للرجوع إليها بسرعة لاحقاً.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {visibleItems.map((item) => {
            const isSpeaking = speakingId === item.id;
            const isFav = favoriteIds.has(item.id);

            return (
              <article
                key={item.id}
                className="rounded-3xl border border-[#E2D9F3] dark:border-[#34284B] bg-[#FFFDF9] dark:bg-[#191522] p-5 sm:p-6 shadow-xs space-y-4 transition-colors"
              >
                {/* Header */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border border-[#D7C9EF] dark:border-[#423261] bg-[#F4EFFB] dark:bg-[#251C36] text-xs font-semibold text-[#5B21B6] dark:text-[#C4B5FD]">
                      <span className="w-1.5 h-1.5 rounded-full bg-current opacity-80" />
                      <span>حكم ومواعظ</span>
                    </span>
                    <span className="text-xs text-[#7E6A9E] dark:text-[#B9A7D6] tabular-nums">
                      #{item.id}
                    </span>
                  </div>

                  <h3 className="font-display text-xl sm:text-2xl font-bold text-[#231A33] dark:text-[#F2ECFA] leading-snug">
                    {item.title}
                  </h3>
                </div>

                {/* Framed Wisdom Quote */}
                <div className="rounded-2xl border-r-4 border-[#6D28D9] dark:border-[#C4B5FD] bg-[#F6F2FC] dark:bg-[#221B31] px-4 py-4 sm:px-5 sm:py-5">
                  <p className="font-display text-lg sm:text-[21px] leading-[1.95] text-[#281C3A] dark:text-[#F3ECFB]">
                    {item.text}
                  </p>
                </div>

                {/* Benefit */}
                <div className="flex items-start gap-2.5 text-sm text-[#392F46] dark:text-[#DDD4E8] leading-relaxed">
                  <Lightbulb className="w-4 h-4 text-[#6D28D9] dark:text-[#C4B5FD] shrink-0 mt-1" />
                  <div>
                    <span className="font-bold text-[#5B21B6] dark:text-[#C4B5FD] ml-1.5">
                      الفائدة:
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

                {/* Source */}
                <p className="text-xs text-stone-500 dark:text-stone-400">
                  <span className="font-semibold text-stone-600 dark:text-stone-300">
                    المصدر:
                  </span>{' '}
                  {item.source}
                </p>

                {/* Footer Actions: Save + Read Aloud */}
                <div className="pt-3 border-t border-[#EAE2F5] dark:border-[#2F2544] flex items-center justify-between gap-2.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => handleToggleFavorite(item.id)}
                    aria-pressed={isFav}
                    className={`min-h-[42px] px-4 rounded-xl border text-xs sm:text-sm font-semibold transition-colors inline-flex items-center gap-1.5 shrink-0 ${
                      isFav
                        ? 'bg-[#EDE4FA] dark:bg-[#31244A] border-[#6D28D9]/50 text-[#5B21B6] dark:text-[#D8CCFF]'
                        : 'bg-white dark:bg-[#221B31] border-[#DDD3EE] dark:border-[#3D3058] text-[#4A3B63] dark:text-[#D4C9E6] hover:bg-[#F6F2FC] dark:hover:bg-[#2C233F]'
                    }`}
                  >
                    <Bookmark className={`w-4 h-4 ${isFav ? 'fill-current' : ''}`} />
                    <span>{isFav ? 'محفوظة' : 'حفظ'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleToggleSpeak(item)}
                    aria-pressed={isSpeaking}
                    className={`min-h-[42px] px-4 rounded-xl border text-xs sm:text-sm font-semibold transition-colors inline-flex items-center gap-1.5 shrink-0 ${
                      isSpeaking
                        ? 'bg-[#5B21B6] border-[#5B21B6] text-white dark:bg-[#7C3AED] dark:border-[#7C3AED]'
                        : 'bg-[#F4EFFB] dark:bg-[#251C36] border-[#D7C9EF] dark:border-[#423261] text-[#5B21B6] dark:text-[#C4B5FD] hover:bg-[#EAE0F8] dark:hover:bg-[#312547]'
                    }`}
                  >
                    {isSpeaking ? (
                      <>
                        <Square className="w-3.5 h-3.5 fill-current" />
                        <span>إيقاف القراءة</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-4 h-4" />
                        <span>استمع للقراءة</span>
                      </>
                    )}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
