import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Lightbulb,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import namesJson from '../data/names.json';
import { useNeuralReader } from '../hooks/useNeuralReader';
import { buildSpokenText } from '../lib/ttsPlayer';
import { NeuralReadButtons } from './NeuralReadButtons';

interface RawAllahNameItem {
  id: number;
  type: string;
  category?: string;
  name?: string;
  title?: string;
  meaning: string;
  simplify: string;
  action: string;
  source: string;
}

export interface AllahNameItem {
  id: number;
  type: string;
  category?: string;
  name: string;
  meaning: string;
  simplify: string;
  action: string;
  source: string;
}

const NAMES_ITEMS: AllahNameItem[] = (namesJson as RawAllahNameItem[]).map((item) => ({
  ...item,
  name: item.name ?? item.title ?? '',
}));

export const NAMES_TOTAL_COUNT = NAMES_ITEMS.length;

interface NamesViewProps {
  onBackHome: () => void;
  onToast: (message: string) => void;
  onBeforeSpeak?: () => void;
  stopSignal?: number;
}

export function NamesView({
  onBackHome,
  onToast,
  onBeforeSpeak,
  stopSignal = 0,
}: NamesViewProps) {
  const reader = useNeuralReader({
    cardType: 'name',
    onToast,
    onBeforePlay: onBeforeSpeak,
    stopSignal,
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedId, setCopiedId] = useState<number | null>(null);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredItems = useMemo(() => {
    if (!normalizedQuery) return NAMES_ITEMS;
    return NAMES_ITEMS.filter((item) =>
      [item.name, item.meaning, item.simplify, item.action, item.source]
        .join(' ')
        .toLowerCase()
        .includes(normalizedQuery),
    );
  }, [normalizedQuery]);

  const handleCopy = async (item: AllahNameItem) => {
    const content = [
      `${item.name} — من أسماء الله الحسنى`,
      '',
      `المعنى: ${item.meaning}`,
      `التبسيط: ${item.simplify}`,
      `خطوة عملية: ${item.action}`,
      `المصدر: ${item.source}`,
    ].join('\n');

    try {
      await navigator.clipboard.writeText(content);
      setCopiedId(item.id);
      onToast(`تم نسخ بطاقة اسم الله «${item.name}»`);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === item.id ? null : prev));
      }, 1800);
    } catch {
      onToast('تعذر النسخ تلقائياً');
    }
  };

  return (
    <div className="space-y-5">
      {/* Warm Gold Editorial Header */}
      <section className="rounded-3xl border border-[#E5D7C2] dark:border-[#3E3325] bg-gradient-to-br from-[#FBF8F2] via-[#F5EFE6] to-[#EDE0CD] dark:from-[#1E1A14] dark:via-[#1A1611] dark:to-[#241E16] p-5 sm:p-6 shadow-xs">
        <div className="flex items-start gap-3.5 min-w-0">
          <button
            type="button"
            onClick={onBackHome}
            aria-label="العودة للرئيسية"
            className="min-h-[44px] min-w-[44px] rounded-2xl bg-white/85 dark:bg-[#292219] border border-[#E3D4BD] dark:border-[#423628] text-[#8A6530] dark:text-[#E5C185] flex items-center justify-center hover:bg-white dark:hover:bg-[#322A1F] transition-colors shrink-0"
          >
            <ArrowRight className="w-5 h-5" />
          </button>

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-[#B4884B] dark:text-[#E5C185] shrink-0" />
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#2B2216] dark:text-[#F6EDE0] truncate">
                أسماء الله الحسنى
              </h1>
            </div>
            <p className="text-xs sm:text-sm text-[#6B5B47] dark:text-[#C8B7A0] mt-1 leading-relaxed">
              تأمّل في أسماء الله وصفاته بمعانٍ واضحة، وتبسيط قريب من القلب، وخطوات عملية لحياتك اليومية.
            </p>
            <div className="flex items-center gap-2.5 mt-2.5 text-xs text-[#8A6530] dark:text-[#E5C185] tabular-nums">
              <span>{NAMES_ITEMS.length} اسماً من أسماء الله الحسنى</span>
            </div>
          </div>
        </div>
      </section>

      {/* Search */}
      <div className="relative">
        <Search className="w-5 h-5 text-[#A18A6B] dark:text-[#A49072] absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="ابحث باسم الله أو المعنى أو الخطوة العملية..."
          aria-label="ابحث في أسماء الله الحسنى"
          className="w-full min-h-[48px] pr-12 pl-12 rounded-2xl border border-[#E3D5C1] dark:border-[#3A3125] bg-white dark:bg-[#1B1713] text-sm text-[#2B2216] dark:text-[#F5ECE0] placeholder:text-[#9C8B75] focus:outline-none focus:ring-2 focus:ring-[#C59B5F]/35 focus:border-[#C59B5F]"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            aria-label="مسح البحث"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#8A7557] hover:bg-[#F5EFE6] dark:text-[#C5B5A0] dark:hover:bg-[#27211A] absolute left-1.5 top-1/2 -translate-y-1/2"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Cards Grid */}
      {filteredItems.length === 0 ? (
        <div className="rounded-3xl border border-[#E5D7C2] dark:border-[#3A3125] bg-[#FAF6F0] dark:bg-[#1A1713] p-10 text-center space-y-2">
          <Sparkles className="w-7 h-7 text-[#C59B5F] mx-auto opacity-80" />
          <p className="text-sm font-semibold text-[#3C2F1E] dark:text-[#EDE2D4]">
            لا توجد أسماء مطابقة لكلمات البحث.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
          {filteredItems.map((item) => {
            const isCopied = copiedId === item.id;

            return (
              <article
                key={item.id}
                className="rounded-3xl border border-[#E5D7C2] dark:border-[#3A3125] bg-[#FFFDF9] dark:bg-[#1B1713] p-5 sm:p-6 shadow-xs flex flex-col gap-4 transition-colors"
              >
                {/* Prominent Golden Name Display */}
                <div className="rounded-2xl border border-[#E8D8C0] dark:border-[#433524] bg-gradient-to-b from-[#FAF5EC] to-[#F3E9D8] dark:from-[#262018] dark:to-[#1F1A13] py-6 px-4 text-center space-y-1">
                  <span className="block text-[11px] font-medium text-[#9A7A49] dark:text-[#CBB087] tracking-wide">
                    من أسماء الله الحسنى
                  </span>
                  <h2 className="font-display text-4xl sm:text-5xl font-bold text-[#9B7238] dark:text-[#E5C185] leading-relaxed">
                    {item.name}
                  </h2>
                </div>

                {/* Meaning */}
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[#8A6530] dark:text-[#E5C185]">
                    <Lightbulb className="w-4 h-4 shrink-0" />
                    <span>المعنى</span>
                  </div>
                  <p className="text-sm text-[#3F3324] dark:text-[#E5DACB] leading-relaxed">
                    {item.meaning}
                  </p>
                </div>

                {/* Simplification */}
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[#6E5C45] dark:text-[#C8B8A2]">
                    <Sparkles className="w-4 h-4 shrink-0" />
                    <span>التبسيط</span>
                  </div>
                  <p className="text-sm text-[#4B3F2F] dark:text-[#D8CBB9] leading-relaxed">
                    {item.simplify}
                  </p>
                </div>

                {/* Practical Step */}
                <div className="rounded-2xl border border-[#D4E2D8] dark:border-[#263E2F] bg-[#F2F8F4] dark:bg-[#14221A] p-3.5 flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-[#1E6B42] dark:text-[#74DC9B] shrink-0 mt-0.5" />
                  <div className="text-sm text-[#244030] dark:text-[#D6EBDD] leading-relaxed">
                    <span className="font-bold text-[#1E6B42] dark:text-[#74DC9B] ml-1.5">
                      خطوة عملية:
                    </span>
                    <span>{item.action}</span>
                  </div>
                </div>

                {/* Footer: Source, Listen (ShakirNeural), & Copy */}
                <div className="mt-auto pt-3 border-t border-[#EFE6D8] dark:border-[#30281F] flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs text-[#8A7557] dark:text-[#C5B08F]">
                    <strong className="font-semibold">المصدر:</strong> {item.source}
                  </span>

                  <div className="flex items-center gap-2">
                    <NeuralReadButtons
                      isActive={reader.activeId === item.id}
                      isLoading={reader.isLoading}
                      isPlaying={reader.isPlaying}
                      chunkIndex={reader.chunkIndex}
                      chunkTotal={reader.chunkTotal}
                      accent="orange"
                      preloadCardType="name"
                      preloadCardId={item.id}
                      preloadText={buildSpokenText([item.name, item.meaning, item.simplify, item.action])}
                      onPlay={() =>
                        reader.togglePlay(
                          item.id,
                          buildSpokenText([item.name, item.meaning, item.simplify, item.action]),
                        )
                      }
                      onStop={reader.stop}
                    />

                    <button
                      type="button"
                      onClick={() => void handleCopy(item)}
                      className={`min-h-[38px] px-3.5 rounded-xl border text-xs font-semibold transition-colors flex items-center gap-1.5 shrink-0 ${
                        isCopied
                          ? 'bg-[#F3E5CE] dark:bg-[#352816] border-[#C59B5F] text-[#7D5722] dark:text-[#F0CB8A]'
                          : 'bg-white dark:bg-[#221D17] border-[#E3D5C1] dark:border-[#3B3126] text-[#5D4C37] dark:text-[#D5C6B2] hover:bg-[#FAF6F0] dark:hover:bg-[#2B241C]'
                      }`}
                    >
                      {isCopied ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>تم النسخ</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>نسخ</span>
                        </>
                      )}
                    </button>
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
