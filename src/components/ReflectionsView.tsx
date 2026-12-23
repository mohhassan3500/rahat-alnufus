import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Bookmark,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Lightbulb,
  Loader2,
  Pause,
  Play,
  Plus,
  Search,
  Share2,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import {
  CURATED_REFLECTIONS,
  loadCustomReflections,
  loadFavoriteReflectionIds,
  REFLECTION_CATEGORY_META,
  ReflectionCategory,
  ReflectionItem,
  saveCustomReflections,
  saveFavoriteReflectionIds,
} from '../data/reflections';
import { formatDuration } from '../lib/storage';
import { AyahAudioInfo, getReflectionAyahAudio } from '../lib/quranAudio';
import { useNeuralReader } from '../hooks/useNeuralReader';
import { buildSpokenText } from '../lib/ttsPlayer';
import { NeuralReadButtons } from './NeuralReadButtons';

function getReflectionAudioId(item: ReflectionItem): number {
  const match = item.id.match(/(\d+)$/);
  if (!item.isCustom && match) {
    return 10000 + Number(match[1]);
  }
  let hash = 5381;
  for (let i = 0; i < item.id.length; i++) {
    hash = ((hash << 5) + hash + item.id.charCodeAt(i)) | 0;
  }
  return 20000 + (Math.abs(hash) % 900000);
}

interface ReflectionsViewProps {
  onBackHome: () => void;
  onToast: (message: string) => void;
  onCountChange?: (totalCount: number) => void;
  onBeforePlayAudio?: () => void;
  stopAudioSignal?: number;
}

type FilterMode = 'all' | 'favorites' | ReflectionCategory;

const FILTER_OPTIONS: Array<{ id: FilterMode; label: string }> = [
  { id: 'all', label: 'الكل' },
  { id: 'favorites', label: 'المفضلة' },
  { id: 'tawheed', label: REFLECTION_CATEGORY_META.tawheed.label },
  { id: 'rida', label: REFLECTION_CATEGORY_META.rida.label },
  { id: 'quran', label: REFLECTION_CATEGORY_META.quran.label },
  { id: 'sabr', label: REFLECTION_CATEGORY_META.sabr.label },
  { id: 'tawbah', label: REFLECTION_CATEGORY_META.tawbah.label },
  { id: 'tazkiyah', label: REFLECTION_CATEGORY_META.tazkiyah.label },
  { id: 'amanah', label: REFLECTION_CATEGORY_META.amanah.label },
  { id: 'family_prophets', label: REFLECTION_CATEGORY_META.family_prophets.label },
  { id: 'qanaah', label: REFLECTION_CATEGORY_META.qanaah.label },
  { id: 'dunya_akhirah', label: REFLECTION_CATEGORY_META.dunya_akhirah.label },
  { id: 'iman_yaqeen', label: REFLECTION_CATEGORY_META.iman_yaqeen.label },
];

export function ReflectionsView({
  onBackHome,
  onToast,
  onCountChange,
  onBeforePlayAudio,
  stopAudioSignal = 0,
}: ReflectionsViewProps) {
  const [customItems, setCustomItems] = useState<ReflectionItem[]>(() =>
    loadCustomReflections(),
  );
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(() =>
    loadFavoriteReflectionIds(),
  );
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<FilterMode>('all');
  const [addModalOpen, setAddModalOpen] = useState(false);

  // Quranic Ayah audio recitation state (Sheikh Maher Al-Muaiqly)
  const audioRef = useRef<HTMLAudioElement>(null);
  const [audioItemId, setAudioItemId] = useState<string | null>(null);
  const [audioPlaying, setAudioPlaying] = useState(false);
  const [audioLoading, setAudioLoading] = useState(false);
  const [audioCurrentTime, setAudioCurrentTime] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);

  const stopRecitation = useCallback(() => {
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
    setAudioItemId(null);
    setAudioPlaying(false);
    setAudioLoading(false);
    setAudioCurrentTime(0);
    setAudioDuration(0);
  }, []);

  useEffect(() => {
    return () => {
      const el = audioRef.current;
      if (el) {
        el.pause();
        el.removeAttribute('src');
        el.load();
      }
    };
  }, []);

  useEffect(() => {
    if (stopAudioSignal > 0) {
      stopRecitation();
    }
  }, [stopAudioSignal, stopRecitation]);

  const handleBeforeExplanationPlay = useCallback(() => {
    stopRecitation();
    onBeforePlayAudio?.();
  }, [onBeforePlayAudio, stopRecitation]);

  const explanationReader = useNeuralReader({
    onToast,
    onBeforePlay: handleBeforeExplanationPlay,
    stopSignal: stopAudioSignal,
  });

  const handleToggleAyahAudio = async (item: ReflectionItem, info: AyahAudioInfo) => {
    const el = audioRef.current;
    if (!el) return;
    explanationReader.stop();

    // Toggle play/pause on the currently active card
    if (audioItemId === item.id && el.getAttribute('src')) {
      if (el.paused) {
        onBeforePlayAudio?.();
        setAudioLoading(true);
        try {
          await el.play();
          setAudioPlaying(true);
        } catch {
          setAudioPlaying(false);
          onToast('تعذر تشغيل التلاوة حالياً، يرجى التحقق من الاتصال بالإنترنت');
        } finally {
          setAudioLoading(false);
        }
      } else {
        el.pause();
        setAudioPlaying(false);
      }
      return;
    }

    // Stop any other audio in the app before starting this ayah
    onBeforePlayAudio?.();

    setAudioItemId(item.id);
    setAudioPlaying(false);
    setAudioLoading(true);
    setAudioCurrentTime(0);
    setAudioDuration(0);

    el.src = info.url;
    el.load();

    try {
      await el.play();
      setAudioPlaying(true);
    } catch {
      setAudioPlaying(false);
      setAudioLoading(false);
      onToast('تعذر تشغيل التلاوة حالياً، يرجى التحقق من الاتصال بالإنترنت');
    }
  };

  // Add reflection form state
  const [newCategory, setNewCategory] = useState<ReflectionCategory>('tawheed');
  const [newSourceType, setNewSourceType] = useState<'ayah' | 'hadith'>('ayah');
  const [newTitle, setNewTitle] = useState('');
  const [newText, setNewText] = useState('');
  const [newRef, setNewRef] = useState('');
  const [newCoreIdea, setNewCoreIdea] = useState('');
  const [newSimplification, setNewSimplification] = useState('');
  const [newPracticalStep, setNewPracticalStep] = useState('');
  const [newScholar, setNewScholar] = useState('');
  const [newAltText, setNewAltText] = useState('');
  const [formError, setFormError] = useState('');

  const allItems = useMemo(
    () => [...customItems, ...CURATED_REFLECTIONS],
    [customItems],
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredItems = useMemo(() => {
    return allItems.filter((item) => {
      if (activeFilter === 'favorites' && !favoriteIds.has(item.id)) return false;
      if (
        activeFilter !== 'all' &&
        activeFilter !== 'favorites' &&
        item.category !== activeFilter
      ) {
        return false;
      }

      if (!normalizedQuery) return true;

      const catLabel = REFLECTION_CATEGORY_META[item.category].label;
      const haystack = [
        item.title,
        catLabel,
        item.surah || '',
        item.sourceBook || '',
        item.verseOrHadith,
        item.reference,
        item.coreIdeaLabel || '',
        item.coreIdea,
        item.simplification,
        item.practicalStep,
        item.alternativeReflection.scholar,
        item.alternativeReflection.text,
      ]
        .join(' ')
        .toLowerCase();

      return haystack.includes(normalizedQuery);
    });
  }, [allItems, activeFilter, favoriteIds, normalizedQuery]);

  const toggleFavorite = (id: string) => {
    setFavoriteIds((prev) => {
      const next = new Set(prev);
      const isRemoving = next.has(id);
      if (isRemoving) {
        next.delete(id);
      } else {
        next.add(id);
      }
      saveFavoriteReflectionIds(next);
      onToast(
        isRemoving
          ? 'تمت إزالة الخاطرة من المفضلة'
          : 'تم حفظ الخاطرة في المفضلة',
      );
      return next;
    });
  };

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleShare = async (item: ReflectionItem) => {
    const catLabel = REFLECTION_CATEGORY_META[item.category].label;
    const parts = [`«${item.title}» — ${catLabel}`];
    if (item.verseOrHadith) {
      parts.push('', item.verseOrHadith, `(${item.reference})`);
    } else if (item.sourceBook) {
      parts.push('', `المصدر: ${item.sourceBook}`);
    }
    parts.push(
      '',
      `${item.coreIdeaLabel || 'الفكرة الأساسية'}: ${item.coreIdea}`,
      `التبسيط: ${item.simplification}`,
      `خطوة عملية: ${item.practicalStep}`,
    );
    if (item.alternativeReflection.scholar && item.alternativeReflection.text) {
      parts.push(
        '',
        `تأمل بديل (${item.alternativeReflection.scholar}): ${item.alternativeReflection.text}`,
      );
    }
    const shareText = parts.join('\n');

    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share({
          title: item.title,
          text: shareText,
        });
        return;
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
    }

    try {
      await navigator.clipboard.writeText(shareText);
      onToast('تم نسخ الخاطرة كاملة للمشاركة');
    } catch {
      onToast('تعذر نسخ الخاطرة تلقائياً');
    }
  };

  const handleDeleteCustom = (id: string) => {
    if (audioItemId === id) {
      stopRecitation();
    }
    const updated = customItems.filter((item) => item.id !== id);
    setCustomItems(updated);
    saveCustomReflections(updated);
    onCountChange?.(CURATED_REFLECTIONS.length + updated.length);
    if (favoriteIds.has(id)) {
      const nextFavs = new Set(favoriteIds);
      nextFavs.delete(id);
      setFavoriteIds(nextFavs);
      saveFavoriteReflectionIds(nextFavs);
    }
    onToast('تم حذف الخاطرة المضافة');
  };

  const resetForm = () => {
    setNewCategory('tawheed');
    setNewSourceType('ayah');
    setNewTitle('');
    setNewText('');
    setNewRef('');
    setNewCoreIdea('');
    setNewSimplification('');
    setNewPracticalStep('');
    setNewScholar('');
    setNewAltText('');
    setFormError('');
  };

  const handleAddSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newText.trim() || !newCoreIdea.trim()) {
      setFormError('يرجى إدخال العنوان والآية أو الحديث والفكرة الأساسية على الأقل.');
      return;
    }

    const created: ReflectionItem = {
      id: `custom_ref_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      category: newCategory,
      title: newTitle.trim(),
      sourceType: newSourceType,
      verseOrHadith: newText.trim(),
      reference: newRef.trim() || (newSourceType === 'ayah' ? 'القرآن الكريم' : 'السنة النبوية'),
      coreIdea: newCoreIdea.trim(),
      simplification:
        newSimplification.trim() || newCoreIdea.trim(),
      practicalStep:
        newPracticalStep.trim() || 'تأمل المعنى اليوم وطبّقه بهدوء في موقف واحد.',
      alternativeReflection: {
        scholar: newScholar.trim() || 'تأمل شخصي',
        text:
          newAltText.trim() ||
          'يُضاف التأمل البديل لاحقاً عند الحاجة أو عند استحضار قول أحد العلماء.',
      },
      isCustom: true,
      createdAt: Date.now(),
    };

    const updated = [created, ...customItems];
    setCustomItems(updated);
    saveCustomReflections(updated);
    onCountChange?.(CURATED_REFLECTIONS.length + updated.length);
    setAddModalOpen(false);
    resetForm();
    onToast('تم حفظ الخاطرة الجديدة في قسم خواطر وتدبر');
  };

  const favoritesCount = useMemo(
    () => allItems.filter((item) => favoriteIds.has(item.id)).length,
    [allItems, favoriteIds],
  );

  return (
    <div className="space-y-5">
      <audio
        ref={audioRef}
        preload="none"
        onWaiting={() => setAudioLoading(true)}
        onCanPlay={() => setAudioLoading(false)}
        onLoadedMetadata={() => {
          if (audioRef.current && Number.isFinite(audioRef.current.duration)) {
            setAudioDuration(audioRef.current.duration);
          }
        }}
        onTimeUpdate={() => {
          if (audioRef.current) {
            setAudioCurrentTime(audioRef.current.currentTime);
          }
        }}
        onPlay={() => {
          setAudioPlaying(true);
          setAudioLoading(false);
        }}
        onPause={() => {
          setAudioPlaying(false);
        }}
        onEnded={() => {
          setAudioPlaying(false);
          setAudioCurrentTime(0);
        }}
        onError={() => {
          if (audioRef.current?.getAttribute('src')) {
            setAudioPlaying(false);
            setAudioLoading(false);
            onToast('تعذر تحميل تلاوة الآية، يرجى التحقق من الاتصال بالإنترنت');
          }
        }}
      />

      {/* Warm Editorial Section Header */}
      <section className="rounded-3xl border border-[#E5D7C2] dark:border-[#3A3125] bg-gradient-to-br from-[#FAF6F0] via-[#F5EFE6] to-[#EFE3D2] dark:from-[#1D1914] dark:via-[#191612] dark:to-[#221C15] p-5 sm:p-6 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <button
              type="button"
              onClick={onBackHome}
              aria-label="العودة للرئيسية"
              className="min-h-[44px] min-w-[44px] rounded-2xl bg-white/80 dark:bg-[#27211A] border border-[#E3D4BD] dark:border-[#413629] text-[#6E5023] dark:text-[#E5C185] flex items-center justify-center hover:bg-white dark:hover:bg-[#312920] transition-colors shrink-0"
            >
              <ArrowRight className="w-5 h-5" />
            </button>

            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <BookOpen className="w-5 h-5 text-[#B4884B] dark:text-[#E5C185] shrink-0" />
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#2B2216] dark:text-[#F5ECE0] truncate">
                  خواطر وتدبر
                </h1>
              </div>
              <p className="text-xs sm:text-sm text-[#6B5B47] dark:text-[#C5B5A0] mt-1 leading-relaxed">
                بطاقات تأمل قرآنية ونبوية مبسّطة مع خطوات عملية وتأملات مختارة من أقوال العلماء.
              </p>
              <div className="flex items-center gap-2.5 mt-2.5 text-xs text-[#7F6847] dark:text-[#D9C29D] tabular-nums">
                <span>{allItems.length} خاطرة متاحة</span>
                <span aria-hidden="true">·</span>
                <span>{favoritesCount} محفوظة في المفضلة</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              resetForm();
              setAddModalOpen(true);
            }}
            className="min-h-[44px] px-4 rounded-2xl bg-[#9B7238] hover:bg-[#845F2D] dark:bg-[#C59B5F] dark:text-[#1D170E] dark:hover:bg-[#D5AD73] text-white text-xs sm:text-sm font-semibold transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 shadow-xs"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة خاطرة</span>
          </button>
        </div>
      </section>

      {/* Search & Filter Toolbar */}
      <section className="space-y-3" aria-label="البحث والتصفية في خواطر وتدبر">
        <div className="relative">
          <Search className="w-5 h-5 text-[#A18A6B] dark:text-[#A49072] absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="ابحث بالكلمات في العنوان، الآية أو الحديث، الفكرة، الخطوة العملية، أو اسم العالم..."
            aria-label="ابحث في خواطر وتدبر"
            className="w-full min-h-[48px] pr-12 pl-12 rounded-2xl border border-[#E3D5C1] dark:border-[#3A3125] bg-white dark:bg-[#1B1713] text-sm text-[#2B2216] dark:text-[#F5ECE0] placeholder:text-[#9C8B75] dark:placeholder:text-[#8E7F6B] shadow-xs focus:outline-none focus:ring-2 focus:ring-[#C59B5F]/35 focus:border-[#C59B5F]"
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

        <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
          {FILTER_OPTIONS.map((opt) => {
            const active = activeFilter === opt.id;
            const countLabel =
              opt.id === 'favorites'
                ? ` (${favoritesCount})`
                : opt.id === 'all'
                  ? ` (${allItems.length})`
                  : '';
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setActiveFilter(opt.id)}
                className={`min-h-[38px] px-3.5 rounded-xl border text-xs font-medium whitespace-nowrap transition-colors flex items-center gap-1.5 shrink-0 ${
                  active
                    ? 'bg-[#9B7238] border-[#9B7238] text-white dark:bg-[#C59B5F] dark:border-[#C59B5F] dark:text-[#1D170E]'
                    : 'bg-[#FAF6F0] dark:bg-[#1C1813] border-[#E5D7C2] dark:border-[#3A3125] text-[#5C4B36] dark:text-[#D1C2AD] hover:border-[#C59B5F]/60'
                }`}
              >
                {opt.id === 'favorites' && (
                  <Bookmark
                    className={`w-3.5 h-3.5 ${active ? 'fill-current' : ''}`}
                  />
                )}
                <span>
                  {opt.label}
                  {countLabel}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Reflection Cards List */}
      {filteredItems.length === 0 ? (
        <div className="rounded-3xl border border-[#E5D7C2] dark:border-[#3A3125] bg-[#FAF6F0] dark:bg-[#1A1713] p-10 text-center space-y-2">
          <BookOpen className="w-8 h-8 text-[#C59B5F] mx-auto opacity-80" />
          <p className="text-sm font-semibold text-[#3C2F1E] dark:text-[#EDE2D4]">
            {activeFilter === 'favorites'
              ? 'لم تحفظ أي خاطرة في المفضلة بعد.'
              : 'لا توجد خواطر مطابقة لكلمات البحث.'}
          </p>
          <p className="text-xs text-[#7D6C56] dark:text-[#B5A58E]">
            {activeFilter === 'favorites'
              ? 'اضغط على زر «حفظ في المفضلة» أسفل أي بطاقة لتجدها هنا بسرعة.'
              : 'جرّب كلمات أخرى أو اختر «الكل» لعرض جميع الخواطر.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:gap-5">
          {filteredItems.map((item) => {
            const catMeta = REFLECTION_CATEGORY_META[item.category];
            const isFav = favoriteIds.has(item.id);
            const isExpanded = expandedIds.has(item.id);
            const ayahAudio = getReflectionAyahAudio(item);
            const isAudioActive = audioItemId === item.id;
            const isAudioPlayingThis = isAudioActive && audioPlaying;
            const isAudioLoadingThis = isAudioActive && audioLoading;

            return (
              <article
                key={item.id}
                className="rounded-3xl border border-[#E5D7C2] dark:border-[#3A3125] bg-[#FFFDF9] dark:bg-[#1B1713] p-5 sm:p-6 shadow-xs space-y-4 transition-colors"
              >
                {/* Top row: Category Badge + Source Type */}
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border text-xs font-semibold ${catMeta.badgeClasses}`}
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-current opacity-80" />
                    <span>{catMeta.label}</span>
                  </span>

                  <span className="text-xs text-[#8A7557] dark:text-[#BDA888] font-medium">
                    {item.sourceType === 'book'
                      ? item.sourceBook || 'من كتب الرقائق'
                      : item.sourceType === 'ayah'
                        ? 'آية قرآنية'
                        : 'حديث نبوي'}
                  </span>
                </div>

                {/* Title */}
                <h2 className="font-display text-xl sm:text-2xl font-bold text-[#2B2216] dark:text-[#F6EDE0] leading-snug">
                  {item.title}
                </h2>

                {/* Verse / Hadith Frame (only when ayah/hadith text exists) */}
                {item.verseOrHadith ? (
                  <blockquote className="rounded-2xl border-r-4 border-[#C59B5F] bg-[#F7F1E7] dark:bg-[#231E18] px-4 py-3.5 sm:px-5 sm:py-4 space-y-2.5">
                    <p className="font-display text-lg sm:text-xl leading-loose text-[#322618] dark:text-[#F4E9D8]">
                      {item.verseOrHadith}
                    </p>
                    <footer className="flex items-center justify-between gap-2.5 flex-wrap">
                      <span className="text-xs font-medium text-[#8B6A37] dark:text-[#E2BF84]">
                        {item.reference}
                      </span>

                      {ayahAudio && (
                        <button
                          type="button"
                          onClick={() => void handleToggleAyahAudio(item, ayahAudio)}
                          aria-label={
                            isAudioPlayingThis
                              ? `إيقاف مؤقت لتلاوة سورة ${ayahAudio.surahName} الآية ${ayahAudio.ayahNumber}`
                              : `استمع للآية ${ayahAudio.ayahNumber} من سورة ${ayahAudio.surahName} بصوت الشيخ ماهر المعيقلي`
                          }
                          title={`الشيخ ماهر المعيقلي — سورة ${ayahAudio.surahName}: آية ${ayahAudio.ayahNumber}`}
                          className={`min-h-[38px] px-3.5 rounded-xl border text-xs font-semibold transition-colors inline-flex items-center gap-1.5 shrink-0 ${
                            isAudioPlayingThis
                              ? 'bg-[#9B7238] border-[#9B7238] text-white dark:bg-[#C59B5F] dark:border-[#C59B5F] dark:text-[#1D170E]'
                              : 'bg-white/90 dark:bg-[#2C241B] border-[#DECBAE] dark:border-[#4A3B28] text-[#7D5722] dark:text-[#F0CB8A] hover:bg-white dark:hover:bg-[#352B20]'
                          }`}
                        >
                          {isAudioLoadingThis ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>جارٍ التحميل...</span>
                            </>
                          ) : isAudioPlayingThis ? (
                            <>
                              <Pause className="w-3.5 h-3.5" />
                              <span>إيقاف مؤقت</span>
                            </>
                          ) : (
                            <>
                              <Volume2 className="w-3.5 h-3.5" />
                              <span>استمع للآية</span>
                            </>
                          )}
                        </button>
                      )}
                    </footer>

                    {ayahAudio && isAudioActive && (
                      <div className="pt-2.5 mt-1 border-t border-[#E6D9C5] dark:border-[#3A3024] space-y-2">
                        <div className="flex items-center justify-between gap-2 text-[11px] text-[#7D633E] dark:text-[#D9C096]">
                          <span className="font-medium truncate">
                            الشيخ ماهر المعيقلي · سورة {ayahAudio.surahName} (آية {ayahAudio.ayahNumber})
                          </span>
                          <span className="tabular-nums shrink-0">
                            {formatDuration(audioCurrentTime) || '0:00'} /{' '}
                            {formatDuration(audioDuration) || '0:00'}
                          </span>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void handleToggleAyahAudio(item, ayahAudio)}
                            aria-label={isAudioPlayingThis ? 'إيقاف مؤقت' : 'تشغيل'}
                            className="min-h-[36px] px-3 rounded-lg bg-[#9B7238] hover:bg-[#845F2D] dark:bg-[#C59B5F] dark:text-[#1D170E] text-white text-xs font-semibold inline-flex items-center gap-1 shrink-0 transition-colors"
                          >
                            {isAudioLoadingThis ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : isAudioPlayingThis ? (
                              <Pause className="w-3.5 h-3.5" />
                            ) : (
                              <Play className="w-3.5 h-3.5" />
                            )}
                            <span>{isAudioPlayingThis ? 'إيقاف مؤقت' : 'تشغيل'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={stopRecitation}
                            aria-label="إيقاف التلاوة"
                            className="min-h-[36px] px-3 rounded-lg border border-[#DECBAE] dark:border-[#4A3B28] bg-white dark:bg-[#2C241B] text-[#6E5023] dark:text-[#E5C185] text-xs font-semibold inline-flex items-center gap-1 shrink-0 hover:bg-[#FAF6F0] dark:hover:bg-[#352B20] transition-colors"
                          >
                            <Square className="w-3 h-3" />
                            <span>إيقاف</span>
                          </button>

                          <input
                            type="range"
                            min={0}
                            max={audioDuration || 100}
                            step={0.1}
                            value={Math.min(audioCurrentTime, audioDuration || 100)}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              setAudioCurrentTime(val);
                              if (audioRef.current) {
                                audioRef.current.currentTime = val;
                              }
                            }}
                            aria-label="شريط تقدم التلاوة"
                            className="flex-1 accent-[#9B7238] dark:accent-[#C59B5F] h-1.5 cursor-pointer min-w-[60px]"
                          />
                        </div>
                      </div>
                    )}
                  </blockquote>
                ) : null}

                {/* Core Idea & Simplification */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 pt-1">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[#8A6530] dark:text-[#E5C185]">
                      <Lightbulb className="w-4 h-4 shrink-0" />
                      <span>{item.coreIdeaLabel || 'الفكرة الأساسية'}</span>
                    </div>
                    <p className="text-sm text-[#3F3324] dark:text-[#E5DACB] leading-relaxed">
                      {item.coreIdea}
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[#6E5C45] dark:text-[#C8B8A2]">
                      <Sparkles className="w-4 h-4 shrink-0" />
                      <span>التبسيط</span>
                    </div>
                    <p className="text-sm text-[#4B3F2F] dark:text-[#D8CBB9] leading-relaxed">
                      {item.simplification}
                    </p>
                  </div>
                </div>

                {/* Practical Action Step */}
                <div className="rounded-2xl border border-[#D4E2D8] dark:border-[#263E2F] bg-[#F2F8F4] dark:bg-[#14221A] p-3.5 sm:p-4 flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-[#1E6B42] dark:text-[#74DC9B] shrink-0 mt-0.5" />
                  <div className="space-y-0.5 min-w-0">
                    <span className="block text-xs font-bold text-[#1E6B42] dark:text-[#74DC9B]">
                      خطوة عملية
                    </span>
                    <p className="text-sm text-[#244030] dark:text-[#D6EBDD] leading-relaxed">
                      {item.practicalStep}
                    </p>
                  </div>
                </div>

                {/* Collapsible Alternative Scholar Reflection */}
                <div className="rounded-2xl border border-[#E7DAC6] dark:border-[#3A3125] bg-[#FAF6F0] dark:bg-[#201C16] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => toggleExpand(item.id)}
                    aria-expanded={isExpanded}
                    className="w-full min-h-[46px] px-4 py-2.5 flex items-center justify-between gap-2 text-right hover:bg-[#F3ECE0] dark:hover:bg-[#29231B] transition-colors"
                  >
                    <span className="text-xs sm:text-sm font-semibold text-[#6E5023] dark:text-[#E5C185]">
                      تأمل بديل ({item.alternativeReflection.scholar})
                    </span>
                    {isExpanded ? (
                      <ChevronUp className="w-4 h-4 text-[#8B6A37] dark:text-[#E5C185] shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-[#8B6A37] dark:text-[#E5C185] shrink-0" />
                    )}
                  </button>

                  {isExpanded && (
                    <div className="px-4 pb-4 pt-1 border-t border-[#ECE1D0] dark:border-[#332B21] space-y-1.5">
                      <p className="text-xs font-bold text-[#8A6530] dark:text-[#E5C185]">
                        {item.alternativeReflection.scholar}
                      </p>
                      <p className="text-sm text-[#4A3D2C] dark:text-[#DFD2C0] leading-relaxed">
                        {item.alternativeReflection.text}
                      </p>
                    </div>
                  )}
                </div>

                {/* Action Row: Explanation TTS, Favorite & Share */}
                <div className="pt-2 border-t border-[#EFE6D8] dark:border-[#30281F] flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap">
                    <NeuralReadButtons
                      isActive={explanationReader.activeId === getReflectionAudioId(item)}
                      isLoading={explanationReader.isLoading}
                      isPlaying={explanationReader.isPlaying}
                      chunkIndex={explanationReader.chunkIndex}
                      chunkTotal={explanationReader.chunkTotal}
                      accent="orange"
                      idleLabel="استمع للشرح"
                      preloadCardId={getReflectionAudioId(item)}
                      preloadText={buildSpokenText([item.title, item.coreIdea, item.simplification, item.practicalStep])}
                      onPlay={() =>
                        explanationReader.togglePlay(
                          getReflectionAudioId(item),
                          buildSpokenText([item.title, item.coreIdea, item.simplification, item.practicalStep]),
                        )
                      }
                      onStop={explanationReader.stop}
                    />

                    <button
                      type="button"
                      onClick={() => toggleFavorite(item.id)}
                      aria-pressed={isFav}
                      className={`min-h-[40px] px-3.5 rounded-xl border text-xs font-semibold transition-colors flex items-center gap-1.5 ${
                        isFav
                          ? 'bg-[#F3E5CE] dark:bg-[#352816] border-[#C59B5F] text-[#7D5722] dark:text-[#F0CB8A]'
                          : 'bg-white dark:bg-[#221D17] border-[#E3D5C1] dark:border-[#3B3126] text-[#5D4C37] dark:text-[#D5C6B2] hover:bg-[#FAF6F0] dark:hover:bg-[#2B241C]'
                      }`}
                    >
                      <Bookmark
                        className={`w-4 h-4 ${isFav ? 'fill-current' : ''}`}
                      />
                      <span>{isFav ? 'محفوظة في المفضلة' : 'حفظ في المفضلة'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleShare(item)}
                      className="min-h-[40px] px-3.5 rounded-xl border border-[#E3D5C1] dark:border-[#3B3126] bg-white dark:bg-[#221D17] text-[#5D4C37] dark:text-[#D5C6B2] hover:bg-[#FAF6F0] dark:hover:bg-[#2B241C] text-xs font-semibold transition-colors flex items-center gap-1.5"
                    >
                      <Share2 className="w-4 h-4" />
                      <span>مشاركة</span>
                    </button>
                  </div>

                  {item.isCustom && (
                    <button
                      type="button"
                      onClick={() => handleDeleteCustom(item.id)}
                      aria-label={`حذف خاطرة ${item.title}`}
                      className="min-h-[40px] px-3 rounded-xl text-xs font-medium text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>حذف</span>
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Add Custom Reflection Modal */}
      {addModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-reflection-title"
        >
          <form
            onSubmit={handleAddSubmit}
            className="w-full sm:max-w-xl bg-[#FFFDF9] dark:bg-[#1B1713] rounded-t-3xl sm:rounded-3xl shadow-xl border border-[#E5D7C2] dark:border-[#3A3125] p-5 sm:p-6 pb-8 sm:pb-6 max-h-[92vh] overflow-y-auto space-y-4"
          >
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#EFE5D5] dark:border-[#312920]">
              <h2
                id="add-reflection-title"
                className="font-display text-xl font-bold text-[#2B2216] dark:text-[#F5ECE0]"
              >
                إضافة خاطرة وتدبر جديدة
              </h2>
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                aria-label="إغلاق"
                className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-[#7D6A51] hover:bg-[#F5EFE6] dark:text-[#C5B5A0] dark:hover:bg-[#27211A]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#5E4D37] dark:text-[#D1C2AD] mb-1">
                  التصنيف
                </label>
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value as ReflectionCategory)}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-[#E3D5C1] dark:border-[#3B3126] bg-[#FAF6F0] dark:bg-[#221D17] text-sm text-[#2B2216] dark:text-[#F5ECE0]"
                >
                  {(Object.keys(REFLECTION_CATEGORY_META) as ReflectionCategory[]).map((key) => (
                    <option key={key} value={key}>
                      {REFLECTION_CATEGORY_META[key].label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#5E4D37] dark:text-[#D1C2AD] mb-1">
                  نوع النص
                </label>
                <select
                  value={newSourceType}
                  onChange={(e) => setNewSourceType(e.target.value as 'ayah' | 'hadith')}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-[#E3D5C1] dark:border-[#3B3126] bg-[#FAF6F0] dark:bg-[#221D17] text-sm text-[#2B2216] dark:text-[#F5ECE0]"
                >
                  <option value="ayah">آية قرآنية</option>
                  <option value="hadith">حديث نبوي</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#5E4D37] dark:text-[#D1C2AD] mb-1">
                العنوان *
              </label>
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="مثال: طمأنينة الرضا بالقضاء"
                className="w-full min-h-[42px] px-3.5 rounded-xl border border-[#E3D5C1] dark:border-[#3B3126] bg-[#FAF6F0] dark:bg-[#221D17] text-sm text-[#2B2216] dark:text-[#F5ECE0]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#5E4D37] dark:text-[#D1C2AD] mb-1">
                الآية أو الحديث *
              </label>
              <textarea
                rows={2}
                value={newText}
                onChange={(e) => setNewText(e.target.value)}
                placeholder="اكتب نص الآية أو الحديث الشريف..."
                className="w-full p-3 rounded-xl border border-[#E3D5C1] dark:border-[#3B3126] bg-[#FAF6F0] dark:bg-[#221D17] text-sm text-[#2B2216] dark:text-[#F5ECE0]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#5E4D37] dark:text-[#D1C2AD] mb-1">
                المصدر / المرجع
              </label>
              <input
                type="text"
                value={newRef}
                onChange={(e) => setNewRef(e.target.value)}
                placeholder="مثال: سورة الشرح: ٥ أو رواه مسلم"
                className="w-full min-h-[42px] px-3.5 rounded-xl border border-[#E3D5C1] dark:border-[#3B3126] bg-[#FAF6F0] dark:bg-[#221D17] text-sm text-[#2B2216] dark:text-[#F5ECE0]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#5E4D37] dark:text-[#D1C2AD] mb-1">
                الفكرة الأساسية *
              </label>
              <textarea
                rows={2}
                value={newCoreIdea}
                onChange={(e) => setNewCoreIdea(e.target.value)}
                placeholder="الخلاصة الإيمانية الرئيسية..."
                className="w-full p-3 rounded-xl border border-[#E3D5C1] dark:border-[#3B3126] bg-[#FAF6F0] dark:bg-[#221D17] text-sm text-[#2B2216] dark:text-[#F5ECE0]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#5E4D37] dark:text-[#D1C2AD] mb-1">
                  التبسيط
                </label>
                <textarea
                  rows={2}
                  value={newSimplification}
                  onChange={(e) => setNewSimplification(e.target.value)}
                  placeholder="شرح مبسّط قريب من القلب..."
                  className="w-full p-3 rounded-xl border border-[#E3D5C1] dark:border-[#3B3126] bg-[#FAF6F0] dark:bg-[#221D17] text-sm text-[#2B2216] dark:text-[#F5ECE0]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5E4D37] dark:text-[#D1C2AD] mb-1">
                  خطوة عملية
                </label>
                <textarea
                  rows={2}
                  value={newPracticalStep}
                  onChange={(e) => setNewPracticalStep(e.target.value)}
                  placeholder="تطبيق عملي بسيط لليوم..."
                  className="w-full p-3 rounded-xl border border-[#E3D5C1] dark:border-[#3B3126] bg-[#FAF6F0] dark:bg-[#221D17] text-sm text-[#2B2216] dark:text-[#F5ECE0]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#5E4D37] dark:text-[#D1C2AD] mb-1">
                  اسم العالم (اختياري)
                </label>
                <input
                  type="text"
                  value={newScholar}
                  onChange={(e) => setNewScholar(e.target.value)}
                  placeholder="مثال: ابن القيم"
                  className="w-full min-h-[42px] px-3 rounded-xl border border-[#E3D5C1] dark:border-[#3B3126] bg-[#FAF6F0] dark:bg-[#221D17] text-sm text-[#2B2216] dark:text-[#F5ECE0]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[#5E4D37] dark:text-[#D1C2AD] mb-1">
                  التأمل البديل (اختياري)
                </label>
                <input
                  type="text"
                  value={newAltText}
                  onChange={(e) => setNewAltText(e.target.value)}
                  placeholder="قول أو تأمل بديل للعالم..."
                  className="w-full min-h-[42px] px-3 rounded-xl border border-[#E3D5C1] dark:border-[#3B3126] bg-[#FAF6F0] dark:bg-[#221D17] text-sm text-[#2B2216] dark:text-[#F5ECE0]"
                />
              </div>
            </div>

            {formError && (
              <p className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-xl px-3.5 py-2.5">
                {formError}
              </p>
            )}

            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="submit"
                className="flex-1 min-h-[46px] px-4 rounded-xl bg-[#9B7238] hover:bg-[#845F2D] dark:bg-[#C59B5F] dark:text-[#1D170E] text-white text-sm font-semibold transition-colors"
              >
                حفظ الخاطرة
              </button>
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                className="min-h-[46px] px-4 rounded-xl border border-[#E3D5C1] dark:border-[#3B3126] text-[#5D4C37] dark:text-[#D5C6B2] text-sm font-medium hover:bg-[#FAF6F0] dark:hover:bg-[#27211A]"
              >
                إلغاء
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
