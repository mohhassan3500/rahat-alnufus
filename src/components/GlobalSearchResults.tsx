import { useMemo, useState, useRef, useEffect } from 'react';
import {
  ArrowLeftRight,
  BookOpen,
  Copy,
  Check,
  Download,
  ExternalLink,
  FileAudio,
  FileVideo,
  Image as ImageIcon,
  Pause,
  Play,
  Share2,
  Square,
  Trash2,
  Volume2,
} from 'lucide-react';
import { Category, CATEGORY_THEMES, MediaItem } from '../types/media';
import { formatDuration } from '../lib/storage';
import { buildAyahAudioUrl } from '../lib/quranAudio';
import {
  buildSpokenText,
  playAudio,
  playUnifiedAudio,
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
import elegyJson from '../data/elegy.json';

export interface WrittenSearchItem {
  id: string | number;
  sectionId: string;
  sectionName: string;
  badgeBg: string;
  badgeText: string;
  title: string;
  text: string;
  categoryLabel?: string;
  benefit?: string;
  action?: string;
  source?: string;
  rawId?: string | number;
  ttsType?: TtsCardType;
  explainTtsType?: TtsCardType;
  surah_num?: number;
  ayah_num?: number;
}

interface GlobalSearchResultsProps {
  query: string;
  allMedia: MediaItem[];
  categoryMap: Record<string, Category>;
  searchActiveId: string | null;
  searchPlaying: boolean;
  onSearchPlayToggle: (item: MediaItem) => void;
  onSearchStop: () => void;
  onSearchSave: (item: MediaItem) => void;
  onSearchMove: (item: MediaItem) => void;
  onSearchShare: (item: MediaItem) => void;
  onSearchDelete: (item: MediaItem) => void;
  onSelectCategory: (categoryId: string) => void;
  onToast: (msg: string) => void;
  onBeforePlayAudio?: () => void;
}

export function GlobalSearchResults({
  query,
  allMedia,
  categoryMap,
  searchActiveId,
  searchPlaying,
  onSearchPlayToggle,
  onSearchStop,
  onSearchSave,
  onSearchMove,
  onSearchShare,
  onSearchDelete,
  onSelectCategory,
  onToast,
  onBeforePlayAudio,
}: GlobalSearchResultsProps) {
  const trimmed = query.trim().toLowerCase();
  const [copiedId, setCopiedId] = useState<string | number | null>(null);

  // Audio for Quran duas or written cards
  const [activeWrittenId, setActiveWrittenId] = useState<string | number | null>(null);
  const [isWrittenPlaying, setIsWrittenPlaying] = useState(false);
  const quranAudioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const unsub = subscribeTts((s) => {
      if (s.ownerKey?.startsWith('search:')) {
        setIsWrittenPlaying(s.isPlaying || s.isLoading);
      } else if (!s.ownerKey && (!quranAudioRef.current || quranAudioRef.current.paused)) {
        setIsWrittenPlaying(false);
        setActiveWrittenId(null);
      }
    });
    return () => {
      unsub();
    };
  }, []);

  // 1. Build written items database
  const allWrittenItems = useMemo<WrittenSearchItem[]>(() => {
    const list: WrittenSearchItem[] = [];

    // Quran Duas
    for (const d of quranDuasJson as any[]) {
      list.push({
        id: `qd_${d.id}`,
        sectionId: 'quran_duas',
        sectionName: 'أدعية قرآنية',
        badgeBg: 'bg-[#E5F4F2] dark:bg-[#182E2B]',
        badgeText: 'text-[#0F665D] dark:text-[#5EEAD4]',
        title: d.title,
        text: d.text,
        categoryLabel: d.surah,
        benefit: d.benefit,
        action: d.action,
        source: `${d.surah} (${d.ayah_num})`,
        rawId: d.id,
        explainTtsType: 'quran_dua_explain',
        surah_num: d.surah_num,
        ayah_num: d.ayah_num,
      });
    }

    // Hadiths
    for (const h of hadithsJson as any[]) {
      list.push({
        id: `h_${h.id}`,
        sectionId: 'hadiths',
        sectionName: 'أحاديث',
        badgeBg: 'bg-[#FDF1E2] dark:bg-[#2E2216]',
        badgeText: 'text-[#9A4A08] dark:text-[#FDBA74]',
        title: h.title,
        text: h.text,
        categoryLabel: h.category,
        benefit: h.benefit,
        action: h.action,
        source: h.source,
        rawId: h.id,
        ttsType: 'hadith',
      });
    }

    // Wisdom
    for (const w of wisdomJson as any[]) {
      list.push({
        id: `w_${w.id}`,
        sectionId: 'wisdom',
        sectionName: 'حكم ومواعظ',
        badgeBg: 'bg-[#EFEAFB] dark:bg-[#251D36]',
        badgeText: 'text-[#5B21B6] dark:text-[#C4B5FD]',
        title: w.title,
        text: w.text,
        categoryLabel: w.category,
        benefit: w.benefit,
        action: w.action,
        source: w.source,
        rawId: w.id,
        ttsType: 'wisdom',
      });
    }

    // Teachings
    for (const t of teachingsJson as any[]) {
      list.push({
        id: `t_${t.id}`,
        sectionId: 'teachings',
        sectionName: 'تعاليم',
        badgeBg: 'bg-[#E9ECFA] dark:bg-[#1D223B]',
        badgeText: 'text-[#3730A3] dark:text-[#A5B4FC]',
        title: t.title,
        text: t.text,
        categoryLabel: t.subcategory || t.category,
        benefit: t.benefit,
        action: t.action,
        source: t.source,
        rawId: t.id,
        ttsType: 'teaching',
      });
    }

    // Adhkar
    for (const a of adhkarJson as any[]) {
      list.push({
        id: `a_${a.id}`,
        sectionId: 'adhkar_prayers',
        sectionName: 'الأذكار والأدعية',
        badgeBg: 'bg-[#E6F4EC] dark:bg-[#1A2F22]',
        badgeText: 'text-[#156C36] dark:text-[#6EE79D]',
        title: a.title,
        text: a.text,
        categoryLabel: a.category,
        benefit: a.virtue,
        action: a.action,
        source: a.source,
        rawId: a.id,
        ttsType: 'dhikr',
      });
    }

    // Names of Allah
    for (const n of namesJson as any[]) {
      const displayName = n.name ?? n.title ?? '';
      list.push({
        id: `n_${n.id}`,
        sectionId: 'allah_names',
        sectionName: 'أسماء الله الحسنى',
        badgeBg: 'bg-[#FAF6F0] dark:bg-[#2A231A]',
        badgeText: 'text-[#8A6530] dark:text-[#E5C185]',
        title: displayName,
        text: n.meaning,
        categoryLabel: 'أسماء الله الحسنى',
        benefit: n.simplify,
        action: n.action,
        source: n.source,
        rawId: n.id,
        ttsType: 'name',
      });
    }

    // Elegy
    for (const e of elegyJson as any[]) {
      list.push({
        id: `e_${e.id}`,
        sectionId: 'sad_peaceful_audio',
        sectionName: 'رثاء',
        badgeBg: 'bg-[#FCF3F5] dark:bg-[#251419]',
        badgeText: 'text-[#9F2D49] dark:text-[#FDA4AF]',
        title: e.title,
        text: e.text,
        categoryLabel: e.category,
        benefit: e.benefit,
        action: e.action,
        source: e.source,
        rawId: e.id,
        ttsType: 'ritha',
      });
    }

    // Reflections
    for (const r of reflectionsList) {
      list.push({
        id: `r_${r.id}`,
        sectionId: 'reflections',
        sectionName: 'خواطر وتدبر',
        badgeBg: 'bg-[#FAF6F0] dark:bg-[#2A231A]',
        badgeText: 'text-[#8A6530] dark:text-[#E5C185]',
        title: r.title,
        text: r.coreIdea,
        categoryLabel: 'خواطر وتدبر',
        benefit: r.simplification,
        action: r.practicalStep,
        source: r.reference || 'تدبر قرآني ونبوي',
        rawId: r.id,
        ttsType: 'reflection_explain',
      });
    }

    return list;
  }, []);

  // Filter written matches
  const writtenMatches = useMemo(() => {
    if (!trimmed) return [];
    return allWrittenItems.filter((item) => {
      const haystack = [
        item.title,
        item.text,
        item.sectionName,
        item.categoryLabel || '',
        item.benefit || '',
        item.action || '',
        item.source || '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(trimmed);
    });
  }, [allWrittenItems, trimmed]);

  // Filter media matches
  const mediaMatches = useMemo(() => {
    if (!trimmed) return [];
    return allMedia.filter((item) => {
      const catName = categoryMap[item.categoryId]?.name ?? '';
      return (
        item.title.toLowerCase().includes(trimmed) ||
        item.fileName.toLowerCase().includes(trimmed) ||
        catName.toLowerCase().includes(trimmed) ||
        (item.description && item.description.toLowerCase().includes(trimmed))
      );
    });
  }, [allMedia, categoryMap, trimmed]);

  const totalResults = writtenMatches.length + mediaMatches.length;

  const handleCopyWritten = async (item: WrittenSearchItem) => {
    const fullText = `«${item.title}»\n\n${item.text}${
      item.benefit ? `\n\nالفائدة: ${item.benefit}` : ''
    }${item.action ? `\nالخطوة العملية: ${item.action}` : ''}${
      item.source ? `\nالمصدر: ${item.source}` : ''
    }\n\nتطبيق راحة النفوس والقلوب`;
    try {
      await navigator.clipboard.writeText(fullText);
      setCopiedId(item.id);
      onToast('تم نسخ المحتوى بنجاح');
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      onToast('تعذر نسخ المحتوى');
    }
  };

  const handleToggleWrittenAudio = (item: WrittenSearchItem) => {
    if (activeWrittenId === item.id && isWrittenPlaying) {
      if (quranAudioRef.current) {
        quranAudioRef.current.pause();
      }
      stopGlobalTts();
      setIsWrittenPlaying(false);
      setActiveWrittenId(null);
      return;
    }

    onBeforePlayAudio?.();
    onSearchStop(); // stop media if playing

    if (item.surah_num && item.ayah_num) {
      // Quran Dua
      stopGlobalTts();
      if (!quranAudioRef.current) {
        quranAudioRef.current = new Audio();
        quranAudioRef.current.onended = () => {
          setIsWrittenPlaying(false);
          setActiveWrittenId(null);
        };
      }
      const audio = quranAudioRef.current;
      audio.src = buildAyahAudioUrl(item.surah_num, item.ayah_num);
      audio
        .play()
        .then(() => {
          setActiveWrittenId(item.id);
          setIsWrittenPlaying(true);
        })
        .catch(() => {
          setIsWrittenPlaying(false);
          onToast('تعذر تشغيل التلاوة');
        });
      return;
    }

    if (item.ttsType && item.rawId !== undefined) {
      if (quranAudioRef.current) {
        quranAudioRef.current.pause();
      }
      const readText = buildSpokenText([item.title, item.text, item.benefit, item.action]);
      playAudio(readText, {
        ownerKey: `search:${item.ttsType}:${String(item.rawId)}`,
        type: item.ttsType,
        cardId: item.rawId,
        onToast,
      });
      setActiveWrittenId(item.id);
      setIsWrittenPlaying(true);
    }
  };

  const handleToggleExplainAudio = (item: WrittenSearchItem) => {
    if (!item.explainTtsType || item.rawId === undefined) return;
    const explainKey = `explain:${item.id}`;
    if (activeWrittenId === explainKey && isWrittenPlaying) {
      stopGlobalTts();
      setIsWrittenPlaying(false);
      setActiveWrittenId(null);
      return;
    }
    onBeforePlayAudio?.();
    onSearchStop();
    if (quranAudioRef.current) {
      quranAudioRef.current.pause();
    }
    const readText = buildSpokenText([item.title, item.benefit, item.action]);
    playAudio(readText, {
      ownerKey: `search:${item.explainTtsType}:${String(item.rawId)}`,
      type: item.explainTtsType,
      cardId: item.rawId,
      onToast,
    });
    setActiveWrittenId(explainKey);
    setIsWrittenPlaying(true);
  };

  if (!trimmed) return null;

  return (
    <div className="mt-3 rounded-3xl border border-stone-200/90 dark:border-stone-800 bg-white dark:bg-[#171F1B] overflow-hidden shadow-sm">
      <div className="px-4 py-3 border-b border-stone-100 dark:border-stone-800 flex items-center justify-between text-xs text-stone-500 dark:text-stone-400 tabular-nums">
        <span>نتائج البحث الشامل ({totalResults})</span>
        {searchActiveId && searchPlaying && (
          <button
            type="button"
            onClick={onSearchStop}
            className="text-[#156C36] dark:text-[#6EE79D] font-medium flex items-center gap-1"
          >
            <Square className="w-3 h-3" />
            <span>إيقاف التشغيل</span>
          </button>
        )}
      </div>

      {totalResults === 0 ? (
        <div className="p-8 text-center text-sm text-stone-500 dark:text-stone-400">
          لم يتم العثور على بطاقات أو أدعية أو مقاطع مطابقة لـ «{query}».
        </div>
      ) : (
        <div className="divide-y divide-stone-100 dark:divide-stone-800 max-h-[520px] overflow-y-auto">
          {/* Written Cards Matches */}
          {writtenMatches.map((item) => {
            const isPlayingThis = activeWrittenId === item.id && isWrittenPlaying;
            const hasAudio = Boolean(item.surah_num && item.ayah_num) || Boolean(item.ttsType && item.rawId !== undefined);

            return (
              <div
                key={item.id}
                className="p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3 hover:bg-stone-50/60 dark:hover:bg-[#1A2420]/50 transition-colors"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`text-xs px-2.5 py-0.5 rounded-lg font-semibold ${item.badgeBg} ${item.badgeText}`}
                    >
                      {item.sectionName}
                    </span>
                    {item.categoryLabel && item.categoryLabel !== item.sectionName && (
                      <span className="text-xs text-stone-500 dark:text-stone-400">
                        {item.categoryLabel}
                      </span>
                    )}
                  </div>

                  <h3 className="text-sm font-bold text-[#1C2420] dark:text-[#EDF2EE]">
                    {item.title}
                  </h3>

                  <p className="text-xs text-stone-600 dark:text-stone-300 line-clamp-2 leading-relaxed">
                    {item.text}
                  </p>

                  {item.source && (
                    <p className="text-[11px] text-stone-400 dark:text-stone-500">
                      المصدر: {item.source}
                    </p>
                  )}
                </div>

                {/* Actions */}
                <div className="flex items-center gap-1.5 shrink-0 flex-wrap sm:self-center">
                  {hasAudio && (
                    <button
                      type="button"
                      onClick={() => handleToggleWrittenAudio(item)}
                      className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                        isPlayingThis
                          ? 'bg-[#156C36] text-white'
                          : 'bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-200 hover:bg-stone-200 dark:hover:bg-stone-700'
                      }`}
                    >
                      {isPlayingThis ? (
                        <>
                          <Pause className="w-3.5 h-3.5" />
                          <span>إيقاف</span>
                        </>
                      ) : (
                        <>
                          <Play className="w-3.5 h-3.5" />
                          <span>{item.surah_num ? 'استمع للآية' : 'استماع'}</span>
                        </>
                      )}
                    </button>
                  )}

                  {item.explainTtsType && item.rawId !== undefined && (
                    <button
                      type="button"
                      onClick={() => handleToggleExplainAudio(item)}
                      className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                        activeWrittenId === `explain:${item.id}` && isWrittenPlaying
                          ? 'bg-[#9A4A08] text-white'
                          : 'bg-[#FDF5E8] dark:bg-[#2C2014] text-[#9A4A08] dark:text-[#FDBA74] hover:bg-[#FAEAD1] dark:hover:bg-[#38291A]'
                      }`}
                    >
                      {activeWrittenId === `explain:${item.id}` && isWrittenPlaying ? (
                        <>
                          <Pause className="w-3.5 h-3.5" />
                          <span>إيقاف الشرح</span>
                        </>
                      ) : (
                        <>
                          <Volume2 className="w-3.5 h-3.5" />
                          <span>استمع للشرح</span>
                        </>
                      )}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleCopyWritten(item)}
                    className="min-h-[38px] px-3 rounded-xl bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-200 hover:bg-stone-200 dark:hover:bg-stone-700 text-xs font-medium flex items-center gap-1.5"
                  >
                    {copiedId === item.id ? (
                      <Check className="w-3.5 h-3.5 text-[#156C36]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedId === item.id ? 'تم النسخ' : 'نسخ'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onSelectCategory(item.sectionId)}
                    className="min-h-[38px] px-3 rounded-xl bg-[#156C36]/10 dark:bg-[#156C36]/20 text-[#156C36] dark:text-[#6EE79D] hover:bg-[#156C36]/20 text-xs font-semibold flex items-center gap-1"
                  >
                    <span>فتح القسم</span>
                    <ExternalLink className="w-3 h-3" />
                  </button>
                </div>
              </div>
            );
          })}

          {/* Media Clips Matches */}
          {mediaMatches.map((item) => {
            const cat = categoryMap[item.categoryId];
            const theme = CATEGORY_THEMES[cat?.color ?? 'green'];
            const isPlayingThis = searchActiveId === item.id && searchPlaying;

            return (
              <div
                key={item.id}
                className="p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => onSearchPlayToggle(item)}
                    className={`w-12 h-12 rounded-xl overflow-hidden shrink-0 ${theme.iconBg} flex items-center justify-center border ${theme.cardBorder}`}
                    aria-label={isPlayingThis ? 'إيقاف مؤقت' : 'تشغيل'}
                  >
                    {item.thumbnailDataUrl ? (
                      <img
                        src={item.thumbnailDataUrl}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : item.mediaType === 'video' ? (
                      <FileVideo className={`w-5 h-5 ${theme.accentText}`} />
                    ) : item.mediaType === 'image' ? (
                      <ImageIcon className={`w-5 h-5 ${theme.accentText}`} />
                    ) : (
                      <FileAudio className={`w-5 h-5 ${theme.accentText}`} />
                    )}
                  </button>

                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-[#1C2420] dark:text-[#EDF2EE] truncate">
                      {item.title}
                    </div>
                    <div className="mt-0.5 text-xs text-stone-500 dark:text-stone-400 flex items-center gap-2 tabular-nums">
                      <button
                        type="button"
                        onClick={() => onSelectCategory(item.categoryId)}
                        className={`font-medium hover:underline ${theme.accentText}`}
                      >
                        {cat?.name ?? 'تصنيف'}
                      </button>
                      {item.duration ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{formatDuration(item.duration)}</span>
                        </>
                      ) : null}
                    </div>
                  </div>
                </div>

                {/* Media Actions */}
                <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                  <button
                    type="button"
                    onClick={() => onSearchPlayToggle(item)}
                    className={`min-h-[38px] px-3 rounded-xl text-xs font-medium flex items-center gap-1.5 transition-colors ${
                      isPlayingThis
                        ? 'bg-[#156C36] text-white'
                        : 'bg-stone-100 dark:bg-stone-800 text-[#1C2420] dark:text-[#EDF2EE] hover:bg-stone-200 dark:hover:bg-stone-700'
                    }`}
                  >
                    {isPlayingThis ? (
                      <>
                        <Pause className="w-3.5 h-3.5" />
                        <span>إيقاف</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5" />
                        <span>تشغيل</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => onSearchSave(item)}
                    className="min-h-[38px] px-3 rounded-xl bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-200 hover:bg-stone-200 dark:hover:bg-stone-700 text-xs font-medium flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>حفظ</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onSearchMove(item)}
                    className="min-h-[38px] px-3 rounded-xl bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-200 hover:bg-stone-200 dark:hover:bg-stone-700 text-xs font-medium flex items-center gap-1.5"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5" />
                    <span>تحويل</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onSearchShare(item)}
                    className="min-h-[38px] px-3 rounded-xl bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-200 hover:bg-stone-200 dark:hover:bg-stone-700 text-xs font-medium flex items-center gap-1.5"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>مشاركة</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onSearchDelete(item)}
                    className="min-h-[38px] px-3 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-950/60 text-xs font-medium flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>حذف</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
