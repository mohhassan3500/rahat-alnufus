import { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Lightbulb,
  Square,
  Volume2,
} from 'lucide-react';
import hadithsJson from '../data/hadiths.json';

export interface HadithCardItem {
  id: number;
  type: string;
  category: string;
  title: string;
  text: string;
  benefit: string;
  action: string;
  source: string;
}

const HADITH_ITEMS: HadithCardItem[] = hadithsJson as HadithCardItem[];

export const HADITHS_TOTAL_COUNT = HADITH_ITEMS.length;

interface HadithsSectionProps {
  onToast: (message: string) => void;
  onBeforeSpeak?: () => void;
  stopSignal?: number;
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

export function HadithsSection({
  onToast,
  onBeforeSpeak,
  stopSignal = 0,
}: HadithsSectionProps) {
  const [speakingId, setSpeakingId] = useState<number | null>(null);

  const stopSpeech = useCallback(() => {
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // Ignore speech synthesis cancel errors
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

  const handleToggleSpeak = (item: HadithCardItem) => {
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

  return (
    <section className="space-y-4 pt-1" aria-label="الأحاديث النبوية الصحيحة">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BookOpen className="w-4 h-4 text-[#9A4A08] dark:text-[#FDBA74]" />
          <h2 className="text-sm sm:text-base font-bold text-[#1C2420] dark:text-[#EDF2EE]">
            أحاديث نبوية صحيحة
          </h2>
        </div>
        <span className="text-xs text-stone-500 dark:text-stone-400 tabular-nums">
          {HADITH_ITEMS.length} حديث
        </span>
      </div>

      <div className="grid grid-cols-1 gap-4">
        {HADITH_ITEMS.map((item) => {
          const isSpeaking = speakingId === item.id;

          return (
            <article
              key={item.id}
              className="rounded-3xl border border-[#EFE0C7] dark:border-[#46331F] bg-[#FFFDF9] dark:bg-[#1E1811] p-5 sm:p-6 shadow-xs space-y-4 transition-colors"
            >
              {/* Header: Badge & Title */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border border-[#F0D5AD] dark:border-[#593E22] bg-[#FDF5E8] dark:bg-[#2C2014] text-xs font-semibold text-[#9A4A08] dark:text-[#FDBA74]">
                    <span className="w-1.5 h-1.5 rounded-full bg-current opacity-80" />
                    <span>حديث نبوي صحيح</span>
                  </span>
                  <span className="text-xs text-[#9A7A49] dark:text-[#D5B285] tabular-nums">
                    #{item.id}
                  </span>
                </div>

                <h3 className="font-display text-xl sm:text-2xl font-bold text-[#2B2014] dark:text-[#F8EDE0] leading-snug">
                  {item.title}
                </h3>
              </div>

              {/* Hadith Text Frame */}
              <div className="rounded-2xl border-r-4 border-[#B45309] dark:border-[#FDBA74] bg-[#FBF3E7] dark:bg-[#271F15] px-4 py-4 sm:px-5 sm:py-5">
                <p className="font-display text-lg sm:text-[21px] leading-[1.95] text-[#2F2112] dark:text-[#F6EAE0]">
                  {item.text}
                </p>
              </div>

              {/* Simplified Benefit */}
              <div className="flex items-start gap-2.5 text-sm text-[#423424] dark:text-[#E5D6C3] leading-relaxed">
                <Lightbulb className="w-4 h-4 text-[#B45309] dark:text-[#FDBA74] shrink-0 mt-1" />
                <div>
                  <span className="font-bold text-[#9A4A08] dark:text-[#FDBA74] ml-1.5">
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

              {/* Footer: Source & SpeechSynthesis Button (NO EveryAyah button) */}
              <div className="pt-3 border-t border-[#F0E5D3] dark:border-[#3A2B1B] flex items-center justify-between gap-3 flex-wrap">
                <p className="text-xs text-stone-500 dark:text-stone-400">
                  <span className="font-semibold text-stone-600 dark:text-stone-300">
                    المصدر:
                  </span>{' '}
                  {item.source}
                </p>

                <button
                  type="button"
                  onClick={() => handleToggleSpeak(item)}
                  aria-pressed={isSpeaking}
                  className={`min-h-[42px] px-4 rounded-xl border text-xs sm:text-sm font-semibold transition-colors inline-flex items-center gap-1.5 shrink-0 ${
                    isSpeaking
                      ? 'bg-[#9A4A08] border-[#9A4A08] text-white dark:bg-[#C25E0C] dark:border-[#C25E0C]'
                      : 'bg-[#FDF5E8] dark:bg-[#2C2014] border-[#ECCFA3] dark:border-[#593E22] text-[#9A4A08] dark:text-[#FDBA74] hover:bg-[#FAEAD1] dark:hover:bg-[#38291A]'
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
    </section>
  );
}
