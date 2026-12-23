import { useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CalendarCheck,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  RotateCcw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import adhkarJson from '../data/adhkar.json';
import { useNeuralReader } from '../hooks/useNeuralReader';
import { buildSpokenText } from '../lib/ttsPlayer';
import { NeuralReadButtons } from './NeuralReadButtons';

export interface DhikrJsonItem {
  id: number;
  type: string;
  category: string;
  title: string;
  time: string;
  text: string;
  virtue: string;
  action: string;
  source: string;
  count: number;
}

const ADHKAR_COUNTERS_KEY = 'raha_adhkar_counters_v1';
const DAILY_TRACKER_PREFIX = 'raha_daily_adhkar_done_';

export function getTodayDateKey(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function loadDailyDone(dateKey: string): number[] {
  try {
    const raw = localStorage.getItem(`${DAILY_TRACKER_PREFIX}${dateKey}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((n) => typeof n === 'number') : [];
  } catch {
    return [];
  }
}

function saveDailyDone(dateKey: string, ids: number[]): void {
  try {
    localStorage.setItem(`${DAILY_TRACKER_PREFIX}${dateKey}`, JSON.stringify(ids));
  } catch {
    // Ignore storage errors
  }
}

const ADHKAR_ITEMS: DhikrJsonItem[] = adhkarJson as DhikrJsonItem[];

export const ADHKAR_TOTAL_COUNT = ADHKAR_ITEMS.length;

const BASE_SUB_TABS = [
  'الكل',
  'أذكار الصباح والمساء',
  'أذكار بعد الصلوات',
  'أوقات وأدعية مستجابة',
];

const SUB_TABS: string[] = [
  ...BASE_SUB_TABS,
  ...Array.from(
    new Set(
      ADHKAR_ITEMS.map((item) => item.category).filter(
        (cat) => !BASE_SUB_TABS.includes(cat),
      ),
    ),
  ),
];

type SubTab = string;

function loadCounters(): Record<number, number> {
  try {
    const raw = localStorage.getItem(ADHKAR_COUNTERS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const safe: Record<number, number> = {};
    for (const [key, val] of Object.entries(parsed)) {
      const id = Number(key);
      if (Number.isFinite(id) && typeof val === 'number' && val >= 0) {
        safe[id] = val;
      }
    }
    return safe;
  } catch {
    return {};
  }
}

function saveCounters(counters: Record<number, number>): void {
  try {
    localStorage.setItem(ADHKAR_COUNTERS_KEY, JSON.stringify(counters));
  } catch {
    // Ignore storage errors
  }
}

interface AdhkarViewProps {
  onBackHome: () => void;
  onToast: (message: string) => void;
  onBeforeSpeak?: () => void;
  stopSignal?: number;
}

export function AdhkarView({
  onBackHome,
  onToast,
  onBeforeSpeak,
  stopSignal = 0,
}: AdhkarViewProps) {
  const reader = useNeuralReader({
    cardType: 'dhikr',
    onToast,
    onBeforePlay: onBeforeSpeak,
    stopSignal,
  });
  const [activeTab, setActiveTab] = useState<SubTab>('الكل');
  const [searchQuery, setSearchQuery] = useState('');
  const [counters, setCounters] = useState<Record<number, number>>(() => loadCounters());
  const [copiedId, setCopiedId] = useState<number | null>(null);

  // Daily Adhkar Tracker (persisted in localStorage with YYYY-MM-DD)
  const [todayKey] = useState<string>(() => getTodayDateKey());
  const [dailyDoneIds, setDailyDoneIds] = useState<number[]>(() => loadDailyDone(getTodayDateKey()));

  const todayFormatted = useMemo(() => {
    try {
      return new Intl.DateTimeFormat('ar-EG', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      }).format(new Date());
    } catch {
      return 'اليوم';
    }
  }, []);

  const toggleDailyDone = (id: number) => {
    setDailyDoneIds((prev) => {
      const exists = prev.includes(id);
      const updated = exists ? prev.filter((x) => x !== id) : [...prev, id];
      saveDailyDone(todayKey, updated);
      if (!exists) {
        onToast('تم تسجيل إتمام الورد اليومي لهذا الذكر بنجاح');
        if (updated.length === ADHKAR_TOTAL_COUNT) {
          onToast('ما شاء الله مبارك! أتممت الورد اليومي كاملاً، تقبل الله منكم ✨');
        }
      } else {
        onToast('تم إلغاء تحديد الذكر من ورد اليوم');
      }
      return updated;
    });
  };

  const handleResetDailyDone = () => {
    setDailyDoneIds([]);
    saveDailyDone(todayKey, []);
    onToast('تمت إعادة ضبط متابعة الورد اليومي');
  };

  const dailyDonePct = useMemo(() => {
    if (ADHKAR_TOTAL_COUNT === 0) return 0;
    return Math.min(100, Math.round((dailyDoneIds.length / ADHKAR_TOTAL_COUNT) * 100));
  }, [dailyDoneIds.length]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredItems = useMemo(() => {
    return ADHKAR_ITEMS.filter((item) => {
      if (activeTab !== 'الكل' && item.category !== activeTab) return false;
      if (!normalizedQuery) return true;
      const haystack = [
        item.title,
        item.category,
        item.time,
        item.text,
        item.virtue,
        item.action,
        item.source,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(normalizedQuery);
    });
  }, [activeTab, normalizedQuery]);

  const handleIncrement = (item: DhikrJsonItem) => {
    setCounters((prev) => {
      const current = prev[item.id] || 0;
      if (current >= item.count) return prev;
      const nextCount = current + 1;
      const updated = { ...prev, [item.id]: nextCount };
      saveCounters(updated);
      try {
        if (typeof navigator !== 'undefined' && navigator.vibrate) {
          navigator.vibrate(nextCount === item.count ? [20, 40, 20] : 12);
        }
      } catch {
        // Ignore unsupported vibration
      }
      if (nextCount === item.count) {
        onToast(`تم بحمد الله إتمام «${item.title}»`);
      }
      return updated;
    });

    if (item.count > 1) {
      const current = counters[item.id] || 0;
      if (current + 1 === item.count) {
        setDailyDoneIds((prevDaily) => {
          if (!prevDaily.includes(item.id)) {
            const updatedDaily = [...prevDaily, item.id];
            saveDailyDone(todayKey, updatedDaily);
            return updatedDaily;
          }
          return prevDaily;
        });
      }
    }
  };

  const handleReset = (id: number) => {
    setCounters((prev) => {
      const updated = { ...prev, [id]: 0 };
      saveCounters(updated);
      return updated;
    });
  };

  const handleCopy = async (item: DhikrJsonItem) => {
    const content = [
      item.title,
      '',
      item.text,
      '',
      `الوقت: ${item.time}`,
      `الفضل: ${item.virtue}`,
      `خطوة عملية: ${item.action}`,
      `المصدر: ${item.source}`,
    ].join('\n');

    try {
      await navigator.clipboard.writeText(content);
      setCopiedId(item.id);
      onToast('تم نسخ الذكر');
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === item.id ? null : prev));
      }, 1800);
    } catch {
      onToast('تعذر نسخ الذكر تلقائياً');
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <section className="rounded-3xl border border-[#CBE0D2] dark:border-[#244230] bg-gradient-to-br from-[#F4FAF6] via-[#EDF6F0] to-[#E2F0E7] dark:from-[#121F18] dark:via-[#14231B] dark:to-[#182B20] p-5 sm:p-6 shadow-xs">
        <div className="flex items-start gap-3.5 min-w-0">
          <button
            type="button"
            onClick={onBackHome}
            aria-label="العودة للرئيسية"
            className="min-h-[44px] min-w-[44px] rounded-2xl bg-white/85 dark:bg-[#1C3025] border border-[#CFE7D6] dark:border-[#2B4B38] text-[#156C36] dark:text-[#6EE79D] flex items-center justify-center hover:bg-white dark:hover:bg-[#223B2D] transition-colors shrink-0"
          >
            <ArrowRight className="w-5 h-5" />
          </button>

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <BookOpen className="w-5 h-5 text-[#156C36] dark:text-[#6EE79D] shrink-0" />
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#1B2B22] dark:text-[#ECF5EF] truncate">
                الأذكار والأدعية
              </h1>
            </div>
            <p className="text-xs sm:text-sm text-[#3F5749] dark:text-[#B9D1C2] mt-1 leading-relaxed">
              أذكار الصباح والمساء، وأذكار بعد الصلوات، وأوقات وأدعية مستجابة مع عدّاد تسبيح تفاعلي.
            </p>
            <div className="flex items-center gap-2.5 mt-2.5 text-xs text-[#2D6242] dark:text-[#8BE6AD] tabular-nums">
              <span>{ADHKAR_ITEMS.length} ذكر ودعاء</span>
              <span aria-hidden="true">·</span>
              <span>التسبيح يُحفظ تلقائياً على جهازك</span>
            </div>
          </div>
        </div>
      </section>

      {/* Daily Adhkar Progress Tracker */}
      <section
        aria-label="متابعة الورد اليومي للأذكار"
        className="rounded-3xl border border-[#CDE5D5] dark:border-[#22402D] bg-[#F4FAF6] dark:bg-[#132018] p-4 sm:p-5 space-y-3.5 shadow-xs"
      >
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-[#156C36] text-white flex items-center justify-center shrink-0 shadow-xs">
              <CalendarCheck className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm sm:text-base font-bold text-[#183624] dark:text-[#E8F5ED]">
                  متابعة الورد اليومي
                </h2>
                <span className="text-[11px] font-medium text-[#156C36] dark:text-[#6EE79D] bg-[#E3F4EA] dark:bg-[#193323] px-2 py-0.5 rounded-md">
                  {todayFormatted}
                </span>
              </div>
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                اضغط «تم الورد» أسفل كل ذكر عند قراءته، ويتجدد تلقائياً كل يوم.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs sm:text-sm font-bold text-[#156C36] dark:text-[#6EE79D] tabular-nums bg-white dark:bg-[#1A2E22] px-3 py-1.5 rounded-xl border border-[#CFE7D6] dark:border-[#274833] shadow-2xs">
              {dailyDoneIds.length} من {ADHKAR_TOTAL_COUNT} ({dailyDonePct}%)
            </span>
            {dailyDoneIds.length > 0 && (
              <button
                type="button"
                onClick={handleResetDailyDone}
                title="إعادة تصفير ورد اليوم"
                className="min-h-[36px] px-2.5 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#1A2E22] text-xs text-stone-600 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors"
              >
                إعادة ضبط
              </button>
            )}
          </div>
        </div>

        {/* Visual Progress Bar */}
        <div className="w-full h-3 rounded-full bg-stone-200/80 dark:bg-stone-800 overflow-hidden relative">
          <div
            className="h-full bg-gradient-to-l from-[#15803D] to-[#22C55E] transition-all duration-300 rounded-full"
            style={{ width: `${dailyDonePct}%` }}
          />
        </div>

        <div className="flex items-center justify-between text-xs text-stone-600 dark:text-stone-300 pt-0.5">
          <span>
            {dailyDonePct === 100
              ? '✨ مبارك! أتممت جميع أذكار اليوم، تقبل الله طاعاتكم ونوّر بصائركم.'
              : dailyDoneIds.length === 0
                ? 'ابدأ وردك اليوم بذكر الله والاستعانة به'
                : `متبقي ${ADHKAR_TOTAL_COUNT - dailyDoneIds.length} أذكار لإتمام وردك اليوم.`}
          </span>
          {dailyDonePct > 0 && (
            <span className="font-semibold text-[#156C36] dark:text-[#6EE79D] tabular-nums">
              {dailyDonePct}% مكتمل
            </span>
          )}
        </div>
      </section>

      {/* Search & Sub-Tabs */}
      <section className="space-y-3" aria-label="البحث وتصفية الأذكار">
        <div className="relative">
          <Search className="w-5 h-5 text-[#6D8576] dark:text-[#8AA394] absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="ابحث في الأذكار، الفضل، الوقت، أو المصدر..."
            aria-label="ابحث في الأذكار والأدعية"
            className="w-full min-h-[48px] pr-12 pl-12 rounded-2xl border border-[#D4E3D9] dark:border-[#243B2D] bg-white dark:bg-[#131D17] text-sm text-[#1C2420] dark:text-[#EDF2EE] placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-[#156C36]/30 focus:border-[#156C36]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="مسح البحث"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-stone-500 hover:bg-stone-100 dark:text-stone-400 dark:hover:bg-[#1D2B22] absolute left-1.5 top-1/2 -translate-y-1/2"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div
          className="flex items-center gap-2 overflow-x-auto pb-1 -mx-1 px-1"
          role="tablist"
          aria-label="تصنيفات الأذكار والأدعية"
        >
          {SUB_TABS.map((tab) => {
            const active = activeTab === tab;
            const tabCount =
              tab === 'الكل'
                ? ADHKAR_ITEMS.length
                : ADHKAR_ITEMS.filter((i) => i.category === tab).length;
            return (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab)}
                className={`min-h-[42px] px-4 py-2 rounded-2xl border text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-all tabular-nums ${
                  active
                    ? 'bg-[#156C36] dark:bg-[#1F8B49] text-white border-transparent shadow-xs'
                    : 'bg-white dark:bg-[#131D17] border-[#D4E3D9] dark:border-[#243B2D] text-[#1C2420] dark:text-[#D5E3DA] hover:bg-[#F2F9F4] dark:hover:bg-[#1A2B21]'
                }`}
              >
                {tab} ({tabCount})
              </button>
            );
          })}
        </div>
      </section>

      {/* Adhkar Cards */}
      {filteredItems.length === 0 ? (
        <div className="rounded-3xl border border-[#D4E3D9] dark:border-[#243B2D] bg-[#F7FAF8] dark:bg-[#131D17] p-10 text-center space-y-2">
          <BookOpen className="w-7 h-7 text-[#156C36] dark:text-[#6EE79D] mx-auto opacity-80" />
          <p className="text-sm font-semibold text-[#1C2420] dark:text-[#EDF2EE]">
            لا توجد أذكار مطابقة لكلمات البحث.
          </p>
          <p className="text-xs text-stone-500 dark:text-stone-400">
            جرّب كلمات أخرى أو اختر تبويب «الكل».
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {filteredItems.map((item) => {
            const current = counters[item.id] || 0;
            const isCompleted = item.count > 1 && current >= item.count;
            const progressPct =
              item.count > 1
                ? Math.min(100, Math.round((current / item.count) * 100))
                : 0;
            const isCopied = copiedId === item.id;
            const isDailyDone = dailyDoneIds.includes(item.id);

            return (
              <article
                key={item.id}
                className="rounded-3xl border border-[#D8E5DC] dark:border-[#243B2D] bg-[#FFFDF9] dark:bg-[#131B16] p-5 sm:p-6 shadow-xs space-y-4 transition-colors"
              >
                {/* Header: Time Badge & Category */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border border-[#C7E0CE] dark:border-[#264532] bg-[#F0F8F2] dark:bg-[#182B20] text-xs font-semibold text-[#156C36] dark:text-[#6EE79D]">
                      <Clock className="w-3.5 h-3.5 shrink-0" />
                      <span>{item.time}</span>
                    </span>

                    <span className="text-xs text-[#8A7557] dark:text-[#C5B08F] font-medium">
                      {item.category}
                    </span>
                  </div>

                  <h2 className="font-display text-xl sm:text-2xl font-bold text-[#1C2420] dark:text-[#F4EFE6] leading-snug">
                    {item.title}
                  </h2>
                </div>

                {/* Dhikr Text Frame */}
                <div className="rounded-2xl border-r-4 border-[#C59B5F] bg-[#F8F3EB] dark:bg-[#1C211D] px-4 py-4 sm:px-5 sm:py-5">
                  <p className="font-display text-lg sm:text-[22px] leading-[2] text-[#2B2216] dark:text-[#F5ECE0]">
                    {item.text}
                  </p>
                </div>

                {/* Virtue */}
                <div className="flex items-start gap-2.5 text-sm text-[#3F3527] dark:text-[#E2D8C8] leading-relaxed">
                  <Sparkles className="w-4 h-4 text-[#B4884B] dark:text-[#E5C185] shrink-0 mt-1" />
                  <div>
                    <span className="font-bold text-[#8A6530] dark:text-[#E5C185] ml-1.5">
                      الفضل:
                    </span>
                    <span>{item.virtue}</span>
                  </div>
                </div>

                {/* Practical Action */}
                <div className="rounded-2xl border border-[#D4E2D8] dark:border-[#263E2F] bg-[#F2F8F4] dark:bg-[#16261C] p-3.5 flex items-start gap-2.5">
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

                {/* Actions: Listen + Daily Done Tracker + Copy + Tasbeeh Counter */}
                <div className="pt-3 border-t border-stone-200/70 dark:border-[#223529] flex items-center justify-between gap-2.5 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap">
                    <NeuralReadButtons
                      isActive={reader.activeId === item.id}
                      isLoading={reader.isLoading}
                      isPlaying={reader.isPlaying}
                      chunkIndex={reader.chunkIndex}
                      chunkTotal={reader.chunkTotal}
                      accent="orange"
                      preloadCardType="dhikr"
                      preloadCardId={item.id}
                      preloadText={buildSpokenText([item.title, item.text, item.virtue, item.action])}
                      onPlay={() =>
                        reader.togglePlay(
                          item.id,
                          buildSpokenText([item.title, item.text, item.virtue, item.action]),
                        )
                      }
                      onStop={reader.stop}
                    />

                    <button
                      type="button"
                      onClick={() => toggleDailyDone(item.id)}
                      aria-label={`تحديد تم الورد لـ ${item.title}`}
                      className={`min-h-[44px] px-3.5 rounded-xl border text-xs sm:text-sm font-semibold transition-all flex items-center gap-1.5 ${
                        isDailyDone
                          ? 'bg-[#156C36] dark:bg-[#1F8B49] border-[#156C36] dark:border-[#1F8B49] text-white shadow-xs'
                          : 'bg-white dark:bg-[#19241D] border-stone-200 dark:border-[#2A4234] text-stone-700 dark:text-stone-300 hover:bg-[#F2F9F4] dark:hover:bg-[#1E2E24]'
                      }`}
                    >
                      <CheckCircle2
                        className={`w-4 h-4 ${isDailyDone ? 'text-white' : 'text-[#156C36] dark:text-[#6EE79D]'}`}
                      />
                      <span>{isDailyDone ? 'تم الورد اليوم ✓' : 'تم الورد'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleCopy(item)}
                      className={`min-h-[44px] px-3.5 rounded-xl border text-xs sm:text-sm font-semibold transition-colors flex items-center gap-1.5 ${
                        isCopied
                          ? 'bg-[#E6F4EC] dark:bg-[#1A2F22] border-[#156C36]/40 text-[#156C36] dark:text-[#6EE79D]'
                          : 'bg-white dark:bg-[#19241D] border-stone-200 dark:border-[#2A4234] text-[#1C2420] dark:text-[#EDF2EE] hover:bg-stone-50 dark:hover:bg-[#203026]'
                      }`}
                    >
                      {isCopied ? (
                        <>
                          <Check className="w-4 h-4" />
                          <span>تم النسخ</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-4 h-4" />
                          <span>نسخ الذكر</span>
                        </>
                      )}
                    </button>
                  </div>

                  {item.count > 1 && (
                    <div className="flex items-center gap-2 flex-1 sm:flex-initial justify-end">
                      <button
                        type="button"
                        onClick={() => handleIncrement(item)}
                        disabled={isCompleted}
                        aria-label={`عدّاد التسبيح لـ ${item.title}: ${current} من ${item.count}`}
                        className={`relative overflow-hidden min-h-[44px] min-w-[164px] px-4 rounded-xl text-xs sm:text-sm font-bold tabular-nums transition-all active:scale-[0.97] flex items-center justify-center gap-2 border ${
                          isCompleted
                            ? 'bg-[#156C36] border-[#156C36] text-white'
                            : 'bg-[#F0F8F2] dark:bg-[#182B20] border-[#156C36]/30 dark:border-[#6EE79D]/30 text-[#156C36] dark:text-[#6EE79D] hover:bg-[#E3F2E8] dark:hover:bg-[#1E3828]'
                        }`}
                      >
                        {!isCompleted && progressPct > 0 && (
                          <span
                            aria-hidden="true"
                            className="absolute inset-y-0 right-0 bg-[#156C36]/14 dark:bg-[#6EE79D]/18 transition-all duration-150"
                            style={{ width: `${progressPct}%` }}
                          />
                        )}
                        <span className="relative z-10">
                          {isCompleted
                            ? `تم بحمد الله (${item.count})`
                            : `اضغط للتسبيح · ${current} / ${item.count}`}
                        </span>
                      </button>

                      {current > 0 && (
                        <button
                          type="button"
                          onClick={() => handleReset(item.id)}
                          aria-label={`إعادة تصفير عدّاد ${item.title}`}
                          title="إعادة من البداية"
                          className="min-h-[44px] min-w-[44px] rounded-xl border border-stone-200 dark:border-[#2A4234] bg-white dark:bg-[#19241D] text-stone-500 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-[#203026] flex items-center justify-center transition-colors shrink-0"
                        >
                          <RotateCcw className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
