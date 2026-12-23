import {
  BookOpen,
  CheckCircle2,
  Lightbulb,
} from 'lucide-react';
import teachingsJson from '../data/teachings.json';
import { useNeuralReader } from '../hooks/useNeuralReader';
import { buildSpokenText } from '../lib/ttsPlayer';
import { NeuralReadButtons } from './NeuralReadButtons';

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
  const reader = useNeuralReader({
    cardType: 'teaching',
    onToast,
    onBeforePlay: onBeforeSpeak,
    stopSignal,
  });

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
          const isActive = reader.activeId === item.id;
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

              {/* Footer: Source & /api/tts Edge Neural Audio Reader (no EveryAyah button) */}
              <div className="pt-3 border-t border-[#E3E7F5] dark:border-[#252C47] flex items-center justify-between gap-3 flex-wrap">
                <p className="text-xs text-stone-500 dark:text-stone-400">
                  <span className="font-semibold text-stone-600 dark:text-stone-300">
                    المصدر:
                  </span>{' '}
                  {item.source}
                </p>

                <NeuralReadButtons
                  isActive={isActive}
                  isLoading={reader.isLoading}
                  isPlaying={reader.isPlaying}
                  chunkIndex={reader.chunkIndex}
                  chunkTotal={reader.chunkTotal}
                  accent="indigo"
                  preloadCardType="teaching"
                  preloadCardId={item.id}
                  preloadText={buildSpokenText([item.title, item.text, item.benefit, item.action])}
                  onPlay={() =>
                    reader.togglePlay(
                      item.id,
                      buildSpokenText([item.title, item.text, item.benefit, item.action]),
                    )
                  }
                  onStop={reader.stop}
                />
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
