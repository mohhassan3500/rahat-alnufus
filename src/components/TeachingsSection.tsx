import { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Lightbulb,
  Square,
  Volume2,
} from 'lucide-react';
import teachingsJson from '../data/teachings.json';

export interface TeachingCardItem {
  id: number;
  type: string;
  category: string;
  subcategory: string;
  title: string;
  text: string;
  benefit: string;
  action: string;
  source: string;
}

const TEACHING_ITEMS: TeachingCardItem[] = teachingsJson as TeachingCardItem[];

export const TEACHINGS_TOTAL_COUNT = TEACHING_ITEMS.length;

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

interface TeachingsSectionProps {
  onToast: (message: string) => void;
  onBeforeSpeak?: () => void;
  stopSignal?: number;
}

export function TeachingsSection({
  onToast,
  onBeforeSpeak,
  stopSignal = 0,
}: TeachingsSectionProps) {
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

  const handleToggleSpeak = (item: TeachingCardItem) => {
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
      const stepsSpoken = item.text.replace(/\n+/g, ' ');
      const spokenText = `${item.title}. التصنيف: ${item.subcategory}. ${stepsSpoken} الفائدة المبسطة: ${item.benefit}`;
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
    <section className="space-y-4 pt-1" aria-label="بطاقات تعاليم إسلامية عملية">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BookOpen className="w-4 h-4 text-[#3730A3] dark:text-[#A5B4FC]" />
          <h2 className="text-sm sm:text-base font-bold text-[#1C2420] dark:text-[#EDF2EE]">
            بطاقات تعليمية عملية
          </h2>
        </div>
        <span className="text-xs text-stone-500 dark:text-stone-400 tabular-nums">
          {TEACHING_ITEMS.length} بطاقات
        </span>
      </div>

      <div className="grid grid-cols-1 gap-4">
        {TEACHING_ITEMS.map((item) => {
          const isSpeaking = speakingId === item.id;
          const stepLines = item.text
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean);

          return (
            <article
              key={item.id}
              className="rounded-3xl border border-[#D4DAF0] dark:border-[#2A3150] bg-[#FFFDF9] dark:bg-[#141724] p-5 sm:p-6 shadow-xs space-y-4 transition-colors"
            >
              {/* Header: Subcategory Badge & ID */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border border-[#C7D2F4] dark:border-[#364070] bg-[#EEF2FC] dark:bg-[#1D2340] text-xs font-semibold text-[#3730A3] dark:text-[#A5B4FC]">
                    <span className="w-1.5 h-1.5 rounded-full bg-current opacity-80" />
                    <span>{item.subcategory}</span>
                  </span>
                  <span className="text-xs text-[#64709E] dark:text-[#9CA8D6] tabular-nums">
                    #{item.id}
                  </span>
                </div>

                <h3 className="font-display text-xl sm:text-2xl font-bold text-[#1B1F3A] dark:text-[#EEF0FA] leading-snug">
                  {item.title}
                </h3>
              </div>

              {/* Framed Steps / Explanation */}
              <div className="rounded-2xl border-r-4 border-[#4338CA] dark:border-[#A5B4FC] bg-[#F3F5FC] dark:bg-[#1B2036] px-4 py-4 sm:px-5 sm:py-5">
                <ul className="space-y-2 text-base sm:text-[17px] leading-[1.85] text-[#222742] dark:text-[#E9ECFA]">
                  {stepLines.map((line, idx) => (
                    <li key={idx}>{line}</li>
                  ))}
                </ul>
              </div>

              {/* Simplified Benefit */}
              <div className="flex items-start gap-2.5 text-sm text-[#323850] dark:text-[#D5DBEE] leading-relaxed">
                <Lightbulb className="w-4 h-4 text-[#4338CA] dark:text-[#A5B4FC] shrink-0 mt-1" />
                <div>
                  <span className="font-bold text-[#3730A3] dark:text-[#A5B4FC] ml-1.5">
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

              {/* Footer: Source & Arabic Read-Aloud Button (no EveryAyah button) */}
              <div className="pt-3 border-t border-[#E3E7F5] dark:border-[#252C47] flex items-center justify-between gap-3 flex-wrap">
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
                      ? 'bg-[#3730A3] border-[#3730A3] text-white dark:bg-[#4F46E5] dark:border-[#4F46E5]'
                      : 'bg-[#EEF2FC] dark:bg-[#1D2340] border-[#C7D2F4] dark:border-[#364070] text-[#3730A3] dark:text-[#A5B4FC] hover:bg-[#E1E7F9] dark:hover:bg-[#272F54]'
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
