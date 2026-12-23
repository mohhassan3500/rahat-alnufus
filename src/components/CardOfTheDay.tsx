import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Calendar,
  Check,
  CheckCircle2,
  ExternalLink,
  Pause,
  Play,
  Share2,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { buildAyahAudioUrl } from '../lib/quranAudio';
import {
  buildSpokenText,
  playAudio,
  playUnifiedAudio,
  preloadCardAudio,
  stopGlobalTts,
  subscribeTts,
  TtsCardType,
} from '../lib/ttsPlayer';
import reflectionsList from '../data/reflections';
import quranDuasJson from '../data/quranDuas.json';
import hadithsJson from '../data/hadiths.json';
import wisdomJson from '../data/wisdom.json';
import teachingsJson from '../data/teachings.json';
import adhkarJson from '../data/adhkar.json';
import namesJson from '../data/names.json';

export interface DailyCardData {
  id: string | number;
  type:
    | 'reflection'
    | 'quran_dua'
    | 'hadith'
    | 'wisdom'
    | 'teaching'
    | 'dhikr'
    | 'name';
  categoryId: string;
  categoryLabel: string;
  badgeBg: string;
  badgeText: string;
  title: string;
  text: string;
  benefit?: string;
  action?: string;
  source?: string;
  surah_num?: number;
  ayah_num?: number;
  ttsType: TtsCardType;
  rawId: string | number;
}

const FAVORITES_KEY = 'raha_favorite_cards_v1';

function loadFavorites(): string[] {
  try {
    const raw = localStorage.getItem(FAVORITES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveFavorites(keys: string[]): void {
  try {
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(keys));
  } catch {
    // Ignore storage errors
  }
}

interface CardOfTheDayProps {
  onSelectCategory: (categoryId: string) => void;
  onToast: (message: string) => void;
  onBeforePlayAudio?: () => void;
}

export function CardOfTheDay({
  onSelectCategory,
  onToast,
  onBeforePlayAudio,
}: CardOfTheDayProps) {
  // Build unified card pool
  const pool = useMemo<DailyCardData[]>(() => {
    const list: DailyCardData[] = [];

    // 1. Quran Duas (EveryAyah Maher Al-Muaiqly audio)
    for (const d of quranDuasJson as any[]) {
      list.push({
        id: `quran_dua_${d.id}`,
        type: 'quran_dua',
        categoryId: 'quran_duas',
        categoryLabel: 'دعاء قرآني',
        badgeBg: 'bg-[#E5F4F2] dark:bg-[#182E2B]',
        badgeText: 'text-[#0F665D] dark:text-[#5EEAD4]',
        title: d.title,
        text: d.text,
        benefit: d.benefit,
        action: d.action,
        source: `${d.surah} (${d.ayah_num})`,
        surah_num: d.surah_num,
        ayah_num: d.ayah_num,
        ttsType: 'quran_dua_explain',
        rawId: d.id,
      });
    }

    // 2. Hadiths
    for (const h of hadithsJson as any[]) {
      list.push({
        id: `hadith_${h.id}`,
        type: 'hadith',
        categoryId: 'hadiths',
        categoryLabel: 'حديث شريف',
        badgeBg: 'bg-[#FDF1E2] dark:bg-[#2E2216]',
        badgeText: 'text-[#9A4A08] dark:text-[#FDBA74]',
        title: h.title,
        text: h.text,
        benefit: h.benefit,
        action: h.action,
        source: h.source,
        ttsType: 'hadith',
        rawId: h.id,
      });
    }

    // 3. Wisdom
    for (const w of wisdomJson as any[]) {
      list.push({
        id: `wisdom_${w.id}`,
        type: 'wisdom',
        categoryId: 'wisdom',
        categoryLabel: 'حكمة وموعظة',
        badgeBg: 'bg-[#EFEAFB] dark:bg-[#251D36]',
        badgeText: 'text-[#5B21B6] dark:text-[#C4B5FD]',
        title: w.title,
        text: w.text,
        benefit: w.benefit,
        action: w.action,
        source: w.source,
        ttsType: 'wisdom',
        rawId: w.id,
      });
    }

    // 4. Teachings
    for (const t of teachingsJson as any[]) {
      list.push({
        id: `teaching_${t.id}`,
        type: 'teaching',
        categoryId: 'teachings',
        categoryLabel: 'تعاليم وأخلاق',
        badgeBg: 'bg-[#E9ECFA] dark:bg-[#1D223B]',
        badgeText: 'text-[#3730A3] dark:text-[#A5B4FC]',
        title: t.title,
        text: t.text,
        benefit: t.benefit,
        action: t.action,
        source: t.source,
        ttsType: 'teaching',
        rawId: t.id,
      });
    }

    // 5. Reflections
    for (const r of reflectionsList) {
      list.push({
        id: `reflection_${r.id}`,
        type: 'reflection',
        categoryId: 'reflections',
        categoryLabel: 'خاطرة وتدبر',
        badgeBg: 'bg-[#FAF6F0] dark:bg-[#2A231A]',
        badgeText: 'text-[#8A6530] dark:text-[#E5C185]',
        title: r.title,
        text: r.coreIdea,
        benefit: r.simplification,
        action: r.practicalStep,
        source: r.reference || 'تدبر قرآني ونبوي',
        ttsType: 'reflection_explain',
        rawId: r.id,
      });
    }

    // 6. Adhkar
    for (const a of adhkarJson as any[]) {
      list.push({
        id: `dhikr_${a.id}`,
        type: 'dhikr',
        categoryId: 'adhkar_prayers',
        categoryLabel: 'ذكر ودعاء',
        badgeBg: 'bg-[#E6F4EC] dark:bg-[#1A2F22]',
        badgeText: 'text-[#156C36] dark:text-[#6EE79D]',
        title: a.title,
        text: a.text,
        benefit: a.virtue,
        action: a.action,
        source: a.source,
        ttsType: 'dhikr',
        rawId: a.id,
      });
    }

    // 7. Names of Allah
    for (const n of namesJson as any[]) {
      const displayName = n.name ?? n.title ?? '';
      list.push({
        id: `name_${n.id}`,
        type: 'name',
        categoryId: 'allah_names',
        categoryLabel: 'اسم من أسماء الله الحسنى',
        badgeBg: 'bg-[#FAF6F0] dark:bg-[#2A231A]',
        badgeText: 'text-[#8A6530] dark:text-[#E5C185]',
        title: displayName,
        text: n.meaning,
        benefit: n.simplify,
        action: n.action,
        source: n.source,
        ttsType: 'name',
        rawId: n.id,
      });
    }

    return list;
  }, []);

  // Deterministic daily index based on date
  const card = useMemo<DailyCardData | null>(() => {
    if (pool.length === 0) return null;
    const now = new Date();
    // Use days since epoch
    const daysSinceEpoch = Math.floor(
      (now.getTime() - new Date('2025-01-01').getTime()) / (1000 * 60 * 60 * 24),
    );
    const index = Math.abs(daysSinceEpoch) % pool.length;
    return pool[index];
  }, [pool]);

  const [favorites, setFavorites] = useState<string[]>(() => loadFavorites());
  const [isPlayingQuran, setIsPlayingQuran] = useState(false);
  const [isTtsPlaying, setIsTtsPlaying] = useState(false);
  const [copied, setCopied] = useState(false);
  const quranAudioRef = useRef<HTMLAudioElement | null>(null);

  const cardKey = card ? String(card.id) : '';
  const isFavorite = favorites.includes(cardKey);

  useEffect(() => {
    const unsub = subscribeTts((s) => {
      setIsTtsPlaying(
        Boolean(s.ownerKey?.startsWith('daily:') && (s.isPlaying || s.isLoading)),
      );
    });
    return () => unsub();
  }, []);

  // Preload Card of the Day audio immediately so Listen starts instantaneously
  useEffect(() => {
    if (!card) return;
    const fullReadText =
      card.type === 'quran_dua'
        ? buildSpokenText([card.title, card.benefit, card.action])
        : buildSpokenText([card.title, card.text, card.benefit, card.action]);
    preloadCardAudio(card.ttsType, card.rawId, fullReadText, true);
  }, [card]);

  const toggleFavorite = () => {
    if (!cardKey) return;
    setFavorites((prev) => {
      const exists = prev.includes(cardKey);
      const updated = exists ? prev.filter((k) => k !== cardKey) : [...prev, cardKey];
      saveFavorites(updated);
      onToast(exists ? 'تمت إزالة البطاقة من المفضلة' : 'تم حفظ البطاقة في المفضلة بنجاح ❤️');
      return updated;
    });
  };

  const handleShare = async () => {
    if (!card) return;
    const shareText = `«${card.title}»\n\n${card.text}${
      card.benefit ? `\n\nالفائدة: ${card.benefit}` : ''
    }${card.action ? `\nالخطوة العملية: ${card.action}` : ''}${
      card.source ? `\nالمصدر: ${card.source}` : ''
    }\n\nتطبيق راحة النفوس والقلوب`;

    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: card.title,
          text: shareText,
        });
        onToast('تمت المشاركة بنجاح');
        return;
      } catch {
        // Fallback to clipboard
      }
    }

    try {
      await navigator.clipboard.writeText(shareText);
      setCopied(true);
      onToast('تم نسخ نص بطاقة اليوم بنجاح');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      onToast('تعذر نسخ النص');
    }
  };

  const handleTogglePlay = useCallback(() => {
    if (!card) return;

    // 1. Quran Dua audio via EveryAyah
    if (card.type === 'quran_dua' && card.surah_num && card.ayah_num) {
      onBeforePlayAudio?.();
      stopGlobalTts();

      if (!quranAudioRef.current) {
        quranAudioRef.current = new Audio();
        quranAudioRef.current.onended = () => setIsPlayingQuran(false);
        quranAudioRef.current.onerror = () => {
          setIsPlayingQuran(false);
          onToast('تعذر تشغيل التلاوة الصوتية');
        };
      }

      const audio = quranAudioRef.current;
      if (isPlayingQuran) {
        audio.pause();
        audio.currentTime = 0;
        setIsPlayingQuran(false);
      } else {
        audio.src = buildAyahAudioUrl(card.surah_num, card.ayah_num);
        audio.play().then(() => {
          setIsPlayingQuran(true);
        }).catch(() => {
          setIsPlayingQuran(false);
          onToast('تعذر تشغيل الصوت');
        });
      }
      return;
    }

    // 2. Unified TTS playback
    onBeforePlayAudio?.();
    if (quranAudioRef.current) {
      quranAudioRef.current.pause();
      setIsPlayingQuran(false);
    }
    if (isTtsPlaying) {
      stopGlobalTts();
    } else {
      const fullReadText = buildSpokenText([card.title, card.text, card.benefit, card.action]);
      playAudio(fullReadText, {
        ownerKey: `daily:${card.ttsType}:${String(card.rawId)}`,
        type: card.ttsType,
        cardId: card.rawId,
        onToast,
      });
    }
  }, [card, isPlayingQuran, isTtsPlaying, onBeforePlayAudio, onToast]);

  const handleToggleExplainPlay = useCallback(() => {
    if (!card) return;
    onBeforePlayAudio?.();
    if (quranAudioRef.current) {
      quranAudioRef.current.pause();
      setIsPlayingQuran(false);
    }
    if (isTtsPlaying) {
      stopGlobalTts();
      return;
    }
    const explainText = buildSpokenText([card.title, card.benefit, card.action]);
    playAudio(explainText, {
      ownerKey: `daily:${card.ttsType}:${String(card.rawId)}`,
      type: card.ttsType,
      cardId: card.rawId,
      onToast,
    });
  }, [card, isTtsPlaying, onBeforePlayAudio, onToast]);

  useEffect(() => {
    return () => {
      if (quranAudioRef.current) {
        quranAudioRef.current.pause();
        quranAudioRef.current.removeAttribute('src');
      }
    };
  }, []);

  const todayDateString = useMemo(() => {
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

  if (!card) return null;

  const hasAudio = true;

  return (
    <section
      aria-label="بطاقة اليوم المختارة"
      className="relative rounded-3xl border border-[#CFE7D6] dark:border-[#223E2D] bg-gradient-to-br from-[#F4FAF6] via-[#EEF7F2] to-[#E3F2E9] dark:from-[#132019] dark:via-[#16261E] dark:to-[#192E24] p-5 sm:p-6 shadow-xs overflow-hidden"
    >
      {/* Top Bar: Sparkles Title, Category Badge, and Date */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-[#156C36] text-white flex items-center justify-center shadow-xs">
            <Sparkles className="w-4 h-4" />
          </div>
          <span className="font-bold text-sm sm:text-base text-[#156C36] dark:text-[#6EE79D]">
            بطاقة اليوم
          </span>
          <span className="text-stone-300 dark:text-stone-700" aria-hidden="true">·</span>
          <span className={`text-xs px-2.5 py-0.5 rounded-lg font-semibold ${card.badgeBg} ${card.badgeText}`}>
            {card.categoryLabel}
          </span>
        </div>

        <div className="flex items-center gap-1.5 text-xs text-stone-500 dark:text-stone-400">
          <Calendar className="w-3.5 h-3.5" />
          <span>{todayDateString}</span>
        </div>
      </div>

      {/* Main Content */}
      <div className="mt-4 space-y-3">
        <h2 className="font-display text-xl sm:text-2xl font-bold text-[#183624] dark:text-[#EDF6F1] leading-snug">
          {card.title}
        </h2>

        {/* Text Box */}
        <div className="rounded-2xl border-r-4 border-[#156C36] dark:border-[#6EE79D] bg-white/80 dark:bg-[#1C2C23]/90 px-4 py-3.5 sm:px-5 sm:py-4 shadow-2xs">
          <p className="font-display text-base sm:text-lg leading-[1.9] text-[#1E3227] dark:text-[#F3F7F4]">
            {card.text}
          </p>
        </div>

        {/* Benefit & Action if present */}
        {card.benefit && (
          <div className="flex items-start gap-2 text-xs sm:text-sm text-stone-700 dark:text-stone-300 leading-relaxed pt-1">
            <Sparkles className="w-4 h-4 text-[#C59B5F] shrink-0 mt-0.5" />
            <div>
              <span className="font-bold text-[#8A6530] dark:text-[#E5C185] ml-1">
                الفائدة:
              </span>
              <span>{card.benefit}</span>
            </div>
          </div>
        )}

        {card.action && (
          <div className="rounded-xl border border-[#CFE7D6] dark:border-[#2B4B38] bg-white/70 dark:bg-[#182B21]/70 p-3 flex items-start gap-2 text-xs sm:text-sm text-[#183624] dark:text-[#D5EADB]">
            <CheckCircle2 className="w-4 h-4 text-[#156C36] dark:text-[#6EE79D] shrink-0 mt-0.5" />
            <div>
              <span className="font-bold text-[#156C36] dark:text-[#6EE79D] ml-1">
                الخطوة العملية:
              </span>
              <span>{card.action}</span>
            </div>
          </div>
        )}

        {card.source && (
          <p className="text-xs text-stone-500 dark:text-stone-400">
            <span className="font-semibold text-stone-600 dark:text-stone-300">
              المصدر:
            </span>{' '}
            {card.source}
          </p>
        )}
      </div>

      {/* Action Footer */}
      <div className="mt-5 pt-3.5 border-t border-[#D5E8DC] dark:border-[#223E2D] flex items-center justify-between gap-2.5 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          {hasAudio && (
            <button
              type="button"
              onClick={handleTogglePlay}
              className={`min-h-[42px] px-3.5 rounded-xl border text-xs sm:text-sm font-semibold transition-all flex items-center gap-1.5 shadow-2xs ${
                isPlayingQuran || (card.type !== 'quran_dua' && isTtsPlaying)
                  ? 'bg-[#156C36] text-white border-[#156C36]'
                  : 'bg-white dark:bg-[#1A2E22] border-[#CFE7D6] dark:border-[#274833] text-[#156C36] dark:text-[#6EE79D] hover:bg-[#F2F9F4] dark:hover:bg-[#20392A]'
              }`}
            >
              {isPlayingQuran || (card.type !== 'quran_dua' && isTtsPlaying) ? (
                <>
                  <Pause className="w-4 h-4" />
                  <span>إيقاف الصوت</span>
                </>
              ) : (
                <>
                  {card.type === 'quran_dua' ? (
                    <Volume2 className="w-4 h-4" />
                  ) : (
                    <Play className="w-4 h-4" />
                  )}
                  <span>{card.type === 'quran_dua' ? 'استمع للآية' : 'استمع للبطاقة'}</span>
                </>
              )}
            </button>
          )}

          {card.type === 'quran_dua' && (
            <button
              type="button"
              onClick={handleToggleExplainPlay}
              className={`min-h-[42px] px-3.5 rounded-xl border text-xs sm:text-sm font-semibold transition-all flex items-center gap-1.5 shadow-2xs ${
                isTtsPlaying
                  ? 'bg-[#9A4A08] text-white border-[#9A4A08]'
                  : 'bg-[#FDF5E8] dark:bg-[#2C2014] border-[#ECCFA3] dark:border-[#593E22] text-[#9A4A08] dark:text-[#FDBA74] hover:bg-[#FAEAD1] dark:hover:bg-[#38291A]'
              }`}
            >
              {isTtsPlaying ? (
                <>
                  <Pause className="w-4 h-4" />
                  <span>إيقاف الشرح</span>
                </>
              ) : (
                <>
                  <Volume2 className="w-4 h-4" />
                  <span>استمع للشرح</span>
                </>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={toggleFavorite}
            aria-label={isFavorite ? 'إزالة من المفضلة' : 'حفظ في المفضلة'}
            className={`min-h-[42px] px-3.5 rounded-xl border text-xs sm:text-sm font-semibold transition-all flex items-center gap-1.5 ${
              isFavorite
                ? 'bg-amber-500 text-white border-amber-500 shadow-2xs'
                : 'bg-white dark:bg-[#1A2E22] border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-[#203026]'
            }`}
          >
            <Bookmark className={`w-4 h-4 ${isFavorite ? 'fill-current' : ''}`} />
            <span>{isFavorite ? 'محفوظة بالمفضلة' : 'حفظ بالمفضلة'}</span>
          </button>

          <button
            type="button"
            onClick={handleShare}
            className="min-h-[42px] px-3.5 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#1A2E22] text-stone-700 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-[#203026] text-xs sm:text-sm font-semibold transition-colors flex items-center gap-1.5"
          >
            {copied ? <Check className="w-4 h-4 text-[#156C36]" /> : <Share2 className="w-4 h-4" />}
            <span>{copied ? 'تم النسخ' : 'مشاركة'}</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => onSelectCategory(card.categoryId)}
          className="min-h-[42px] px-3.5 rounded-xl text-xs sm:text-sm font-medium text-[#156C36] dark:text-[#6EE79D] hover:underline flex items-center gap-1 mr-auto"
        >
          <span>فتح في قسم {card.categoryLabel}</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </button>
      </div>
    </section>
  );
}
