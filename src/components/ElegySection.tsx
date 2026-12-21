import { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Lightbulb,
  Square,
  Volume2,
} from 'lucide-react';
import elegyJson from '../data/elegy.json';

export interface ElegyCardItem {
  id: number;
  type: string;
  category: string;
  title: string;
  text: string;
  benefit: string;
  action: string;
  source: string;
}

const ELEGY_ITEMS: ElegyCardItem[] = elegyJson as ElegyCardItem[];

export const ELEGY_TOTAL_COUNT = ELEGY_ITEMS.length;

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

interface ElegySectionProps {
  onToast: (message: string) => void;
  onBeforeSpeak?: () => void;
  stopSignal?: number;
}

export function ElegySection({
  onToast,
  onBeforeSpeak,
  stopSignal = 0,
}: ElegySectionProps) {
  const [speakingId, setSpeakingId] = useState<number | null>(null);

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

  const handleToggleSpeak = (item: ElegyCardItem) => {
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
    <section className="space-y-4 pt-1" aria-label="تأملات ومواعظ في الرثاء وتذكر الآخرة">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BookOpen className="w-4 h-4 text-[#5B21B6] dark:text-[#C4B5FD]" />
          <h2 className="text-sm sm:text-base font-bold text-[#1C2420] dark:text-[#EDF2EE]">
            بطاقات الرثاء والتذكرة بالآخرة
          </h2>
        </div>
        <span className="text-xs text-stone-500 dark:text-stone-400 tabular-nums">
          {ELEGY_ITEMS.length} بطاقات
        </span>
      </div>

      <div className="grid grid-cols-1 gap-4">
        {ELEGY_ITEMS.map((item) => {
          const isSpeaking = speakingId === item.id;

          return (
            <article
              key={item.id}
              className="rounded-3xl border border-[#DFD8EB] dark:border-[#332B45] bg-[#FFFDF9] dark:bg-[#191620] p-5 sm:p-6 shadow-xs space-y-4 transition-colors"
            >
              {/* Header */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border border-[#D4CAE6] dark:border-[#423659] bg-[#F3EFF9] dark:bg-[#241E33] text-xs font-semibold text-[#5B21B6] dark:text-[#C4B5FD]">
                    <span className="w-1.5 h-1.5 rounded-full bg-current opacity-80" />
                    <span>{item.category}</span>
                  </span>
                  <span className="text-xs text-[#7B6B94] dark:text-[#B5A5CE] tabular-nums">
                    #{item.id}
                  </span>
                </div>

                <h3 className="font-display text-xl sm:text-2xl font-bold text-[#231B31] dark:text-[#F1ECF8] leading-snug">
                  {item.title}
                </h3>
              </div>

              {/* Framed Quote Text */}
              <div className="rounded-2xl border-r-4 border-[#6D28D9] dark:border-[#C4B5FD] bg-[#F6F3FA] dark:bg-[#211C2D] px-4 py-4 sm:px-5 sm:py-5">
                <p className="font-display text-lg sm:text-[21px] leading-[1.95] text-[#281F38] dark:text-[#F2ECFA]">
                  {item.text}
                </p>
              </div>

              {/* Benefit */}
              <div className="flex items-start gap-2.5 text-sm text-[#393045] dark:text-[#DCD4E6] leading-relaxed">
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

              {/* Footer: Source & Arabic Read-Aloud Toggle (no EveryAyah button) */}
              <div className="pt-3 border-t border-[#EAE3F3] dark:border-[#2E2740] flex items-center justify-between gap-3 flex-wrap">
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
                      ? 'bg-[#5B21B6] border-[#5B21B6] text-white dark:bg-[#7C3AED] dark:border-[#7C3AED]'
                      : 'bg-[#F3EFF9] dark:bg-[#241E33] border-[#D4CAE6] dark:border-[#423659] text-[#5B21B6] dark:text-[#C4B5FD] hover:bg-[#EAE2F6] dark:hover:bg-[#302744]'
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
