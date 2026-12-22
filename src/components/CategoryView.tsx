import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  Database,
  Download,
  ExternalLink,
  FileAudio,
  FileVideo,
  Globe,
  Image as ImageIcon,
  Heart,
  Pause,
  Play,
  Plus,
  Repeat,
  RotateCcw,
  Share2,
  Square,
  Timer,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import {
  Category,
  CATEGORY_THEMES,
  isHadithsCategory,
  isQuranDuasCategory,
  isTeachingsCategory,
  isWisdomCategory,
  MediaItem,
  MediaType,
} from '../types/media';
import {
  formatDuration,
  recoverAllLocalData,
  restoreArchivedFiles,
  restoreSingleArchivedFile,
  toggleFavorite,
} from '../lib/storage';
import { parseExternalMediaUrl } from '../lib/mediaLinks';
import { CategoryIcon } from './CategoryIcon';
import { ConfirmDialog } from './ConfirmDialog';
import { MoveCategoryModal } from './MoveCategoryModal';
import { SleepCountdownBanner, SleepTimerModal } from './SleepTimer';
import { UploadModalMode } from './UploadModal';
import { HADITHS_TOTAL_COUNT, HadithsSection } from './HadithsSection';
import { WISDOM_TOTAL_COUNT, WisdomSection } from './WisdomSection';
import { ELEGY_TOTAL_COUNT, ElegySection } from './ElegySection';
import { TEACHINGS_TOTAL_COUNT, TeachingsSection } from './TeachingsSection';
import { QuranDuasView } from './QuranDuasView';

function getEffectiveExternalUrl(item: MediaItem): string | undefined {
  if (item.externalUrl && item.externalUrl.trim()) return item.externalUrl.trim();
  if (item.description && item.description.startsWith('مستورد من رابط: ')) {
    return item.description.replace('مستورد من رابط: ', '').trim();
  }
  return undefined;
}

interface CategoryViewProps {
  category: Category;
  allCategories: Category[];
  items: MediaItem[];
  activeMediaIds?: Set<string>;
  loading: boolean;
  initialActiveItemId?: string | null;
  onConsumeInitialActiveItem?: () => void;
  onBackHome: () => void;
  onSelectCategory: (categoryId: string) => void;
  onOpenUpload: (categoryId: string, mode?: UploadModalMode) => void;
  onDeleteMedia: (id: string) => Promise<void>;
  onDeleteFromArchive?: (id: string) => Promise<void>;
  onMoveMedia: (mediaId: string, targetCategoryId: string) => Promise<void>;
  onDeleteCategory?: (categoryId: string) => Promise<void>;
  onOpenBackup?: () => void;
  onToast: (message: string) => void;
  onRefresh?: () => void;
}

type FilterOption = 'all' | MediaType;

export function CategoryView({
  category,
  allCategories,
  items,
  activeMediaIds,
  loading,
  initialActiveItemId,
  onConsumeInitialActiveItem,
  onBackHome,
  onSelectCategory,
  onOpenUpload,
  onDeleteMedia,
  onDeleteFromArchive,
  onMoveMedia,
  onDeleteCategory,
  onOpenBackup,
  onToast,
  onRefresh,
}: CategoryViewProps) {
  if (isQuranDuasCategory(category)) {
    return (
      <QuranDuasView
        onBackHome={onBackHome}
        onToast={onToast}
      />
    );
  }

  const theme = CATEGORY_THEMES[category.color];
  const [filter, setFilter] = useState<FilterOption>('all');
  const [activeId, setActiveId] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [lightboxItem, setLightboxItem] = useState<MediaItem | null>(null);
  const [pendingDeleteItem, setPendingDeleteItem] = useState<MediaItem | null>(null);
  const [movingItem, setMovingItem] = useState<MediaItem | null>(null);
  const [confirmDeleteCategory, setConfirmDeleteCategory] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [restoringAll, setRestoringAll] = useState(false);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const isArchiveView = category.id === 'archive';
  const isHadithsView = isHadithsCategory(category);
  const isWisdomView = isWisdomCategory(category);
  const isElegyView = category.id === 'sad_peaceful_audio';
  const isTeachingsView = isTeachingsCategory(category);
  const [stopSpeechSignal, setStopSpeechSignal] = useState(0);

  // Sequential Auto-play state
  const [autoPlayNext, setAutoPlayNext] = useState(true);

  const handleMediaEnded = (currentItemId: string) => {
    setIsPlaying(false);
    setCurrentTime(0);
    if (!autoPlayNext) return;

    const playable = filteredItems.filter((i) => i.mediaType === 'audio' || i.mediaType === 'video');
    const idx = playable.findIndex((i) => i.id === currentItemId);
    if (idx !== -1 && idx + 1 < playable.length) {
      const nextItem = playable[idx + 1];
      setTimeout(() => {
        handleToggleItem(nextItem);
      }, 400);
    }
  };

  // Sleep Timer state
  const [sleepModalOpen, setSleepModalOpen] = useState(false);
  const [sleepMinutes, setSleepMinutes] = useState<number | null>(null);
  const [sleepRemainingSecs, setSleepRemainingSecs] = useState<number | null>(null);
  const sleepTimerRef = useRef<number | null>(null);
  const sleepIntervalRef = useRef<number | null>(null);

  const audioRef = useRef<HTMLAudioElement>(null);
  const videoRefs = useRef<Record<string, HTMLVideoElement | null>>({});
  const urlCacheRef = useRef<Map<string, string>>(new Map());

  const blobUrls = useMemo(() => {
    const cache = urlCacheRef.current;
    const currentIds = new Set(items.map((i) => i.id));

    for (const [id, url] of cache.entries()) {
      if (!currentIds.has(id)) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // Ignore revoke error
        }
        cache.delete(id);
      }
    }

    const result: Record<string, string> = {};
    for (const item of items) {
      let url = cache.get(item.id);
      if (!url) {
        try {
          if (item.blob instanceof Blob && item.blob.size > 32) {
            url = URL.createObjectURL(item.blob);
            cache.set(item.id, url);
          }
        } catch {
          url = undefined;
        }
      }
      if (url) {
        result[item.id] = url;
      }
    }
    return result;
  }, [items]);

  useEffect(() => {
    const cache = urlCacheRef.current;
    return () => {
      for (const url of cache.values()) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // Ignore revoke error
        }
      }
      cache.clear();
    };
  }, []);

  useEffect(() => {
    return () => {
      if (sleepTimerRef.current) window.clearTimeout(sleepTimerRef.current);
      if (sleepIntervalRef.current) window.clearInterval(sleepIntervalRef.current);
    };
  }, []);

  useEffect(() => {
    setFilter('all');
    setActiveId(null);
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setLightboxItem(null);
    setBrokenImages({});
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.removeAttribute('src');
      audioRef.current.load();
    }
  }, [category.id]);

  const clearSleepTimer = () => {
    if (sleepTimerRef.current) {
      window.clearTimeout(sleepTimerRef.current);
      sleepTimerRef.current = null;
    }
    if (sleepIntervalRef.current) {
      window.clearInterval(sleepIntervalRef.current);
      sleepIntervalRef.current = null;
    }
    setSleepMinutes(null);
    setSleepRemainingSecs(null);
  };

  const handleSetSleepTimer = (minutes: number | null) => {
    clearSleepTimer();
    if (minutes === null) {
      onToast('تم إلغاء مؤقت النوم');
      return;
    }

    setSleepMinutes(minutes);
    const totalSecs = minutes * 60;
    setSleepRemainingSecs(totalSecs);

    onToast(`تم ضبط مؤقت النوم على ${minutes} دقيقة`);

    sleepIntervalRef.current = window.setInterval(() => {
      setSleepRemainingSecs((prev) => {
        if (prev === null || prev <= 1) {
          if (sleepIntervalRef.current) {
            window.clearInterval(sleepIntervalRef.current);
            sleepIntervalRef.current = null;
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    sleepTimerRef.current = window.setTimeout(() => {
      handleStopPlayback();
      clearSleepTimer();
      onToast('انتهى وقت مؤقت النوم، تم إيقاف التشغيل هدوءاً');
    }, totalSecs * 1000);
  };

  const filteredItems = useMemo(() => {
    if (filter === 'all') return items;
    return items.filter((item) => item.mediaType === filter);
  }, [items, filter]);

  const activeItem = useMemo(
    () => items.find((i) => i.id === activeId) ?? null,
    [items, activeId],
  );

  const pauseAllVideosExcept = (keepId?: string) => {
    for (const [id, vid] of Object.entries(videoRefs.current)) {
      if (id !== keepId && vid && !vid.paused) {
        vid.pause();
      }
    }
  };

  const handleStopPlayback = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    pauseAllVideosExcept();
    setIsPlaying(false);
    setCurrentTime(0);
    setActiveId(null);
  };

  const handleToggleItem = async (item: MediaItem) => {
    setStopSpeechSignal((n) => n + 1);
    const extUrl = getEffectiveExternalUrl(item);
    const parsedLink = extUrl ? parseExternalMediaUrl(extUrl) : null;
    const localUrl = blobUrls[item.id];

    if (item.mediaType === 'image') {
      if (!localUrl && !extUrl) {
        onToast('تعذر فتح هذه الصورة');
        return;
      }
      if (lightboxItem?.id === item.id) {
        setLightboxItem(null);
      } else {
        setLightboxItem(item);
      }
      return;
    }

    // Embedded platform link (YouTube, Facebook, Vimeo, SoundCloud) or web link
    if (!localUrl && parsedLink && (parsedLink.embedUrl || !parsedLink.isDirectMedia)) {
      if (audioRef.current && !audioRef.current.paused) {
        audioRef.current.pause();
      }
      pauseAllVideosExcept();
      if (activeId === item.id) {
        setActiveId(null);
        setIsPlaying(false);
      } else {
        setActiveId(item.id);
        setIsPlaying(true);
      }
      return;
    }

    const mediaUrl = localUrl || (parsedLink?.isDirectMedia ? parsedLink.normalizedUrl : undefined);
    if (!mediaUrl) {
      onToast('تعذر فتح هذا الملف على الجهاز');
      return;
    }

    if (item.mediaType === 'audio') {
      pauseAllVideosExcept();
      const audioEl = audioRef.current;
      if (!audioEl) return;

      if (activeId === item.id) {
        if (audioEl.paused) {
          try {
            await audioEl.play();
            setIsPlaying(true);
          } catch {
            setIsPlaying(false);
            onToast('تعذر تشغيل المقطع الصوتي');
          }
        } else {
          audioEl.pause();
          setIsPlaying(false);
        }
        return;
      }

      setActiveId(item.id);
      setCurrentTime(0);
      setDuration(item.duration || 0);
      audioEl.src = mediaUrl;
      audioEl.load();
      try {
        await audioEl.play();
        setIsPlaying(true);
      } catch {
        setIsPlaying(false);
        onToast('تعذر تشغيل المقطع الصوتي على هذا المتصفح');
      }
      return;
    }

    if (item.mediaType === 'video') {
      if (audioRef.current && !audioRef.current.paused) {
        audioRef.current.pause();
      }

      if (activeId === item.id) {
        const vid = videoRefs.current[item.id];
        if (vid) {
          if (vid.paused) {
            try {
              await vid.play();
              setIsPlaying(true);
            } catch {
              setIsPlaying(false);
            }
          } else {
            vid.pause();
            setIsPlaying(false);
          }
        }
      } else {
        pauseAllVideosExcept(item.id);
        setActiveId(item.id);
        setIsPlaying(true);
      }
    }
  };

  useEffect(() => {
    if (!initialActiveItemId || loading) return;
    const target = items.find((i) => i.id === initialActiveItemId);
    if (target) {
      onConsumeInitialActiveItem?.();
      void handleToggleItem(target);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialActiveItemId, loading, items]);

  const handleSaveToDevice = (item: MediaItem) => {
    const url = blobUrls[item.id];
    const extUrl = getEffectiveExternalUrl(item);
    if (!url) {
      if (extUrl) {
        onToast('هذا المقطع محفوظ كرابط خارجي، يمكنك فتحه من زر «فتح المصدر»');
      } else {
        onToast('تعذر حفظ هذا الملف');
      }
      return;
    }
    const a = document.createElement('a');
    a.href = url;
    a.download = item.fileName || `${item.title || 'media'}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    onToast('تم حفظ الملف على جهازك');
  };

  const handleShare = async (item: MediaItem) => {
    try {
      const file = new File([item.blob], item.fileName, { type: item.mimeType });
      if (typeof navigator !== 'undefined' && navigator.share) {
        let canShareFiles = false;
        try {
          canShareFiles = Boolean(navigator.canShare && navigator.canShare({ files: [file] }));
        } catch {
          canShareFiles = false;
        }

        if (canShareFiles) {
          await navigator.share({
            title: item.title || category.name,
            files: [file],
          });
          return;
        }
        await navigator.share({
          title: item.title || category.name,
          text: item.title ? `${item.title} — ${category.name}` : category.name,
        });
        return;
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return;
      }
    }

    handleSaveToDevice(item);
  };

  const handleMoveConfirm = async (mediaId: string, targetCategoryId: string) => {
    if (activeId === mediaId) {
      handleStopPlayback();
    }
    if (lightboxItem?.id === mediaId) {
      setLightboxItem(null);
    }
    await onMoveMedia(mediaId, targetCategoryId);
  };

  const confirmDeleteSingleItem = async () => {
    if (!pendingDeleteItem) return;
    setDeleting(true);
    try {
      if (activeId === pendingDeleteItem.id) {
        handleStopPlayback();
      }
      if (lightboxItem?.id === pendingDeleteItem.id) {
        setLightboxItem(null);
      }
      if (isArchiveView && onDeleteFromArchive) {
        await onDeleteFromArchive(pendingDeleteItem.id);
        setPendingDeleteItem(null);
        onToast('تم حذف المقطع من الأرشيف نهائياً');
      } else {
        await onDeleteMedia(pendingDeleteItem.id);
        setPendingDeleteItem(null);
        onToast('تم حذف المقطع من القسم وبقيت نسخة منه في الأرشيف للاسترجاع');
      }
    } catch {
      onToast('تعذر حذف المقطع');
    } finally {
      setDeleting(false);
    }
  };

  const confirmDeleteCustomCat = async () => {
    if (!onDeleteCategory) return;
    setDeleting(true);
    try {
      await onDeleteCategory(category.id);
      setConfirmDeleteCategory(false);
    } catch {
      onToast('تعذر حذف القسم');
    } finally {
      setDeleting(false);
    }
  };

  const handleToggleFavorite = async (item: MediaItem) => {
    await toggleFavorite(item.id);
    onToast(item.isFavorite ? 'تمت إزالة المقطع من المفضلة' : 'تمت إضافة المقطع إلى المفضلة');
    onRefresh?.();
  };

  const handleRestoreSingleItem = async (item: MediaItem) => {
    setRestoringId(item.id);
    try {
      const res = await restoreSingleArchivedFile(item.id);
      if (res.ok) {
        onRefresh?.();
        if (res.alreadyPresent) {
          onToast(`هذا الملف موجود بالفعل في قسم «${res.targetCategoryName}»`);
        } else {
          onToast(`تم استرجاع الملف فوراً إلى قسم «${res.targetCategoryName}»`);
        }
      } else {
        onToast('تعذر استرجاع الملف من الأرشيف');
      }
    } catch {
      onToast('تعذر استرجاع الملف من الأرشيف');
    } finally {
      setRestoringId(null);
    }
  };

  const handleRestoreArchiveToCategories = async () => {
    setRestoringAll(true);
    try {
      const localRec = await recoverAllLocalData();
      const res = await restoreArchivedFiles();
      const totalRecovered =
        localRec.recoveredFromArchive +
        localRec.recoveredFromMirror +
        localRec.recoveredFromOtherDbs +
        res.restoredCount;
      if (totalRecovered > 0) {
        onToast(`تم استرجاع عدد (${totalRecovered}) ملفاً فوراً إلى أقسامها الأصلية بنجاح`);
        onRefresh?.();
      } else if (res.totalArchived === 0) {
        onToast('لا توجد ملفات في الأرشيف للاسترجاع');
      } else {
        onToast(`جميع الملفات المحفوظة (${res.totalArchived}) موجودة بالفعل في أقسامها الأصلية`);
      }
    } catch {
      onToast('تعذر استرجاع الملفات من الأرشيف');
    } finally {
      setRestoringAll(false);
    }
  };

  return (
    <div className="space-y-5">
      <audio
        ref={audioRef}
        onTimeUpdate={() => {
          if (audioRef.current) {
            setCurrentTime(audioRef.current.currentTime);
          }
        }}
        onLoadedMetadata={() => {
          if (audioRef.current && Number.isFinite(audioRef.current.duration)) {
            setDuration(audioRef.current.duration);
          }
        }}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => {
          if (activeId) {
            handleMediaEnded(activeId);
          } else {
            setIsPlaying(false);
            setCurrentTime(0);
          }
        }}
        onError={() => {
          if (audioRef.current?.getAttribute('src')) {
            setIsPlaying(false);
            onToast('تعذر تشغيل هذه الصيغة الصوتية على متصفح الجهاز');
          }
        }}
      />

      {/* Sleep Timer Countdown Banner */}
      <SleepCountdownBanner
        remainingSeconds={sleepRemainingSecs}
        onCancel={() => handleSetSleepTimer(null)}
      />

      {/* Quick Section Switcher Strip */}
      <nav
        aria-label="التحويل بين الأقسام"
        className="flex items-center gap-2 overflow-x-auto pb-1 -mx-1 px-1"
      >
        {allCategories.map((cat) => {
          const catTheme = CATEGORY_THEMES[cat.color];
          const isCurrent = cat.id === category.id;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => onSelectCategory(cat.id)}
              className={`min-h-[42px] px-3.5 py-2 rounded-2xl border text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 transition-all flex items-center gap-2 ${
                isCurrent
                  ? `${catTheme.accentBg} text-white border-transparent shadow-xs`
                  : `${catTheme.cardBg} ${catTheme.cardBorder} ${catTheme.accentText} hover:opacity-90`
              }`}
            >
              <span>{cat.name}</span>
            </button>
          );
        })}
      </nav>

      {/* Category Banner */}
      <section
        className={`rounded-3xl border ${theme.cardBg} ${theme.cardBorder} p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4`}
      >
        <div className="flex items-center gap-4 min-w-0">
          <CategoryIcon category={category} size="lg" />
          <div className="min-w-0">
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#1C2420] dark:text-[#EDF2EE] truncate">
              {category.name}
            </h1>
            <p className="text-sm text-stone-600 dark:text-stone-300 mt-1">{category.subtitle}</p>
            <div className="mt-1.5 text-xs text-stone-500 dark:text-stone-400 tabular-nums flex items-center gap-2 flex-wrap">
              {isHadithsView ? (
                <>
                  <span>{HADITHS_TOTAL_COUNT} حديث صحيح</span>
                  <span aria-hidden="true">·</span>
                  <span>{items.length} ملف محفوظ</span>
                </>
              ) : isWisdomView ? (
                <>
                  <span>{WISDOM_TOTAL_COUNT} حكمة وموعظة</span>
                  <span aria-hidden="true">·</span>
                  <span>{items.length} ملف محفوظ</span>
                </>
              ) : isElegyView ? (
                <>
                  <span>{ELEGY_TOTAL_COUNT} بطاقات</span>
                  <span aria-hidden="true">·</span>
                  <span>{items.length} ملف محفوظ</span>
                </>
              ) : isTeachingsView ? (
                <>
                  <span>{TEACHINGS_TOTAL_COUNT} بطاقات تعليمية</span>
                  <span aria-hidden="true">·</span>
                  <span>{items.length} ملف محفوظ</span>
                </>
              ) : (
                <>
                  <span>{items.length} ملف محفوظ</span>
                  <span aria-hidden="true">·</span>
                  <span>التخزين الدائم على جهازك</span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0 flex-wrap self-start sm:self-center">
          <button
            type="button"
            onClick={onBackHome}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-stone-200/90 dark:border-stone-700 bg-white dark:bg-[#171F1B] text-stone-700 dark:text-stone-200 text-sm font-medium hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <ArrowRight className="w-4 h-4" />
            <span>العودة للرئيسية</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenUpload(category.id, 'link')}
            className="min-h-[44px] px-3.5 py-2 rounded-xl border border-[#0B5C8E]/30 dark:border-[#7DD3FC]/30 bg-white dark:bg-[#171F1B] text-[#0B5C8E] dark:text-[#7DD3FC] text-sm font-medium hover:bg-[#F1F8FC] dark:hover:bg-[#121F2A] transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Globe className="w-4 h-4" />
            <span>إضافة رابط</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenUpload(category.id, 'device')}
            className={`min-h-[44px] px-4 py-2 rounded-xl ${theme.accentBg} text-white text-sm font-medium hover:opacity-95 active:scale-[0.98] transition-all flex items-center gap-1.5 whitespace-nowrap shrink-0`}
          >
            <Plus className="w-4 h-4" />
            <span>إضافة هنا</span>
          </button>

          {isArchiveView && (
            <>
              <button
                type="button"
                onClick={handleRestoreArchiveToCategories}
                disabled={restoringAll}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#156C36] text-white text-sm font-medium hover:bg-[#11572B] disabled:opacity-60 transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 shadow-sm"
                title="استرجاع جميع الملفات لأقسامها الأصلية"
              >
                <RotateCcw className={`w-4 h-4 ${restoringAll ? 'animate-spin' : ''}`} />
                <span>{restoringAll ? 'جارٍ الاسترجاع...' : 'استرجاع الكل لأقسامها'}</span>
              </button>
              {onOpenBackup && (
                <button
                  type="button"
                  onClick={onOpenBackup}
                  className="min-h-[44px] px-4 py-2 rounded-xl border border-[#3730A3]/30 dark:border-[#A5B4FC]/30 bg-white dark:bg-[#171F1B] text-[#3730A3] dark:text-[#A5B4FC] text-sm font-medium hover:opacity-90 transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
                  title="تصدير أو استيراد نسخة احتياطية"
                >
                  <Database className="w-4 h-4" />
                  <span>نسخة احتياطية / استيراد</span>
                </button>
              )}
            </>
          )}

          {!category.isDefault && onDeleteCategory && (
            <button
              type="button"
              onClick={() => setConfirmDeleteCategory(true)}
              aria-label="حذف القسم المخصص"
              title="حذف القسم"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-red-200 dark:border-red-900 bg-white dark:bg-[#171F1B] text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors shrink-0"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </section>



      {/* Filter Tabs & Sequential Auto-play Toggle */}
      {((!isHadithsView && !isWisdomView && !isElegyView && !isTeachingsView) || items.length > 0) && (
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div
          className="inline-flex items-center gap-1 p-1 bg-stone-200/70 dark:bg-stone-800/80 rounded-xl"
          role="tablist"
          aria-label="تصفية حسب نوع الوسائط"
        >
          {(
            [
              { key: 'all', label: 'الكل' },
              { key: 'audio', label: 'صوتيات' },
              { key: 'video', label: 'فيديو' },
              { key: 'image', label: 'صور' },
            ] as const
          ).map((tab) => {
            const active = filter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(tab.key)}
                className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white dark:bg-[#171F1B] text-[#1C2420] dark:text-[#EDF2EE] shadow-xs'
                    : 'text-stone-600 dark:text-stone-400 hover:text-[#1C2420] dark:hover:text-[#EDF2EE]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => {
            setAutoPlayNext((prev) => {
              const next = !prev;
              onToast(next ? 'تم تفعيل التشغيل المتتالي التلقائي' : 'تم إيقاف التشغيل المتتالي');
              return next;
            });
          }}
          className={`min-h-[40px] px-3.5 py-1.5 rounded-xl border text-xs font-medium flex items-center gap-1.5 transition-colors shrink-0 ${
            autoPlayNext
              ? 'border-[#156C36]/30 dark:border-[#6EE79D]/30 bg-[#F2F9F4] dark:bg-[#132219] text-[#156C36] dark:text-[#6EE79D]'
              : 'border-stone-200 dark:border-stone-700 bg-white dark:bg-[#171F1B] text-stone-500 dark:text-stone-400'
          }`}
          title="التشغيل التلقائي المتتالي للمقاطع التالية"
        >
          <Repeat className="w-4 h-4" />
          <span>{autoPlayNext ? 'تشغيل متتالي: مفعل' : 'تشغيل متتالي: متوقف'}</span>
        </button>
      </div>
      )}

      {/* Inline Audio Player Strip with Play / Pause / Stop (Only when audio uses native <audio>) */}
      {activeItem &&
        activeItem.mediaType === 'audio' &&
        (blobUrls[activeItem.id] ||
          parseExternalMediaUrl(getEffectiveExternalUrl(activeItem) || '').isDirectMedia) && (
        <div
          className={`rounded-2xl border ${theme.cardBg} ${theme.cardBorder} p-3.5 sm:p-4 flex items-center gap-2.5`}
        >
          <button
            type="button"
            onClick={() => handleToggleItem(activeItem)}
            aria-label={isPlaying ? 'إيقاف مؤقت' : 'تشغيل'}
            className={`min-h-[44px] px-3 rounded-xl ${theme.accentBg} text-white text-xs font-medium flex items-center gap-1.5 shrink-0`}
          >
            {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            <span>{isPlaying ? 'إيقاف مؤقت' : 'تشغيل'}</span>
          </button>

          <button
            type="button"
            onClick={handleStopPlayback}
            aria-label="إيقاف"
            className="min-h-[44px] px-3 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#171F1B] text-stone-700 dark:text-stone-200 text-xs font-medium flex items-center gap-1.5 shrink-0 hover:bg-stone-50 dark:hover:bg-stone-800"
          >
            <Square className="w-3.5 h-3.5" />
            <span>إيقاف</span>
          </button>

          <div className="flex-1 flex items-center gap-2 min-w-0">
            <span className="text-xs text-stone-700 dark:text-stone-300 tabular-nums w-10 text-left shrink-0">
              {formatDuration(currentTime) || '0:00'}
            </span>
            <input
              type="range"
              min={0}
              max={duration || activeItem.duration || 100}
              step={0.1}
              value={currentTime}
              onChange={(e) => {
                const val = Number(e.target.value);
                setCurrentTime(val);
                if (audioRef.current) {
                  audioRef.current.currentTime = val;
                }
              }}
              aria-label="شريط التقدم الصوتي"
              className="flex-1 accent-[#156C36] h-1.5 cursor-pointer"
            />
            <span className="text-xs text-stone-500 dark:text-stone-400 tabular-nums w-10 text-right shrink-0">
              {formatDuration(duration || activeItem.duration) || '0:00'}
            </span>
          </div>
        </div>
      )}

      {/* Visual Media Grid */}
      {loading ? (
        <div className="bg-white dark:bg-[#171F1B] rounded-3xl border border-stone-200/80 dark:border-stone-800 p-8 text-center text-sm text-stone-500 dark:text-stone-400">
          جارٍ تحميل المقاطع المحفوظة...
        </div>
      ) : filteredItems.length === 0 ? (
        (isHadithsView || isWisdomView || isElegyView || isTeachingsView) && items.length === 0 ? null : (
        <div className="bg-white dark:bg-[#171F1B] rounded-3xl border border-stone-200/80 dark:border-stone-800 p-8 sm:p-12 text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-[#F2F9F4] dark:bg-[#132219] text-[#156C36] dark:text-[#6EE79D] flex items-center justify-center mx-auto">
            <FileAudio className="w-6 h-6" />
          </div>
          <div className="space-y-1 max-w-sm mx-auto">
            <h2 className="text-base font-semibold text-[#1C2420] dark:text-[#EDF2EE]">
              {items.length === 0
                ? `لا توجد مقاطع في قسم «${category.name}» بعد`
                : 'لا توجد مقاطع مطابقة لهذا التصفية'}
            </h2>
            <p className="text-xs sm:text-sm text-stone-500 dark:text-stone-400 leading-relaxed">
              {items.length === 0
                ? 'اضغط على زر «+» لإضافة ملف أو مجموعة مقاطع وصور وفيديوهات من جهازك.'
                : 'جرّب اختيار «الكل» لعرض جميع المقاطع المحفوظة في هذا القسم.'}
            </p>
          </div>
          {items.length === 0 && (
            <button
              type="button"
              onClick={() => onOpenUpload(category.id)}
              className={`min-h-[44px] px-5 py-2.5 rounded-xl ${theme.accentBg} text-white text-sm font-medium inline-flex items-center gap-2 hover:opacity-95 transition-opacity`}
            >
              <Plus className="w-4 h-4" />
              <span>إضافة مقاطع</span>
            </button>
          )}
        </div>
        )
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5 sm:gap-4">
          {filteredItems.map((item) => {
            const isSelected = activeId === item.id;
            const isCurrentlyPlaying = isSelected && isPlaying;
            const localUrl = blobUrls[item.id];
            const extUrl = getEffectiveExternalUrl(item);
            const parsedLink = extUrl ? parseExternalMediaUrl(extUrl) : null;
            const isEmbeddedPlayer = Boolean(
              !localUrl && parsedLink && (parsedLink.embedUrl || !parsedLink.isDirectMedia),
            );
            const directMediaUrl =
              localUrl || (parsedLink?.isDirectMedia ? parsedLink.normalizedUrl : undefined);
            const isActiveVideo = item.mediaType === 'video' && isSelected && !isEmbeddedPlayer;
            const isActiveEmbed = isSelected && isEmbeddedPlayer;
            const visualSrc =
              item.mediaType === 'image'
                ? item.thumbnailDataUrl || localUrl || extUrl
                : item.thumbnailDataUrl || parsedLink?.thumbnailUrl;
            const isBrokenImg = Boolean(brokenImages[item.id]);

            return (
              <div
                key={item.id}
                className={`rounded-3xl border overflow-hidden transition-all shadow-xs flex flex-col bg-white dark:bg-[#171F1B] ${
                  isActiveVideo || isActiveEmbed
                    ? `col-span-2 sm:col-span-3 lg:col-span-4 ${theme.cardBorder} ring-2 ring-[#156C36]/25`
                    : isSelected
                      ? `${theme.cardBorder} ring-2 ring-[#156C36]/30`
                      : 'border-stone-200/80 dark:border-stone-800 hover:border-stone-300 dark:hover:border-stone-700'
                }`}
              >
                {isActiveEmbed && parsedLink ? (
                  <div className="bg-stone-950 flex flex-col">
                    <div className="px-4 py-2.5 bg-stone-900 text-white flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2 min-w-0">
                        <Globe className="w-4 h-4 text-[#7DD3FC] shrink-0" />
                        <span className="text-xs sm:text-sm font-semibold truncate">
                          {item.title}
                        </span>
                        <span className="text-[11px] px-2 py-0.5 rounded-lg bg-white/10 text-stone-200 shrink-0">
                          {item.sourcePlatform || parsedLink.platformLabel}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <a
                          href={parsedLink.normalizedUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[36px] px-3 rounded-lg bg-[#0B5C8E] text-white text-xs font-medium hover:opacity-90 flex items-center gap-1.5"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>فتح في المصدر</span>
                        </a>
                        <button
                          type="button"
                          onClick={handleStopPlayback}
                          className="min-h-[36px] px-3 rounded-lg bg-white/15 text-white text-xs font-medium hover:bg-white/25 flex items-center gap-1.5"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>إغلاق</span>
                        </button>
                      </div>
                    </div>

                    {parsedLink.embedUrl ? (
                      <div className="w-full aspect-video max-h-[420px] bg-black">
                        <iframe
                          src={parsedLink.embedUrl}
                          title={item.title}
                          className="w-full h-full border-0"
                          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                          allowFullScreen
                        />
                      </div>
                    ) : (
                      <div className="p-8 text-center text-white space-y-3">
                        <Globe className="w-10 h-10 text-[#7DD3FC] mx-auto" />
                        <p className="text-sm text-stone-200">
                          هذا الرابط من موقع ({parsedLink.platformLabel}) ويمكن تشغيله مباشرة عبر المصدر الأصلي:
                        </p>
                        <a
                          href={parsedLink.normalizedUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-[44px] px-5 py-2.5 rounded-xl bg-[#156C36] text-white text-sm font-semibold items-center gap-2 hover:bg-[#11572B]"
                        >
                          <ExternalLink className="w-4 h-4" />
                          <span>فتح وتشغيل المقطع في {parsedLink.platformLabel}</span>
                        </a>
                      </div>
                    )}
                  </div>
                ) : isActiveVideo ? (
                  <div className="relative bg-black">
                    <video
                      ref={(el) => {
                        videoRefs.current[item.id] = el;
                      }}
                      src={directMediaUrl}
                      poster={item.thumbnailDataUrl || parsedLink?.thumbnailUrl}
                      autoPlay
                      controls
                      playsInline
                      onPlay={() => setIsPlaying(true)}
                      onPause={() => setIsPlaying(false)}
                      onEnded={() => handleMediaEnded(item.id)}
                      onError={() => {
                        setIsPlaying(false);
                        onToast('تعذر تشغيل صيغة هذا الفيديو على متصفح الجهاز');
                      }}
                      className="w-full max-h-[380px] object-contain mx-auto"
                    />
                    <div className="absolute top-3 right-3 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleToggleItem(item)}
                        className="min-h-[40px] px-3 rounded-xl bg-black/65 text-white text-xs font-medium flex items-center gap-1.5 backdrop-blur-xs hover:bg-black/85 transition-colors"
                      >
                        {isCurrentlyPlaying ? (
                          <>
                            <Pause className="w-3.5 h-3.5" />
                            <span>إيقاف مؤقت</span>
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
                        onClick={handleStopPlayback}
                        className="min-h-[40px] px-3 rounded-xl bg-black/65 text-white text-xs font-medium flex items-center gap-1.5 backdrop-blur-xs hover:bg-black/85 transition-colors"
                      >
                        <Square className="w-3.5 h-3.5" />
                        <span>إيقاف</span>
                      </button>
                    </div>
                  </div>
                ) : (
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => handleToggleItem(item)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleToggleItem(item);
                        }
                      }}
                      aria-label={
                        item.mediaType === 'image'
                          ? 'عرض الصورة'
                          : isCurrentlyPlaying
                            ? 'إيقاف مؤقت'
                            : 'تشغيل المقطع'
                      }
                      className={`relative aspect-square w-full overflow-hidden ${theme.iconBg} flex items-center justify-center group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#156C36]`}
                    >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleToggleFavorite(item);
                      }}
                      aria-label="المفضلة"
                      className={`absolute top-3 left-3 w-9 h-9 rounded-full flex items-center justify-center backdrop-blur-md shadow-md transition-colors z-20 ${
                        item.isFavorite
                          ? 'bg-rose-500 text-white'
                          : 'bg-black/50 text-white hover:bg-black/70'
                      }`}
                    >
                      <Heart className={`w-4 h-4 ${item.isFavorite ? 'fill-current' : ''}`} />
                    </button>
                    {item.mediaType === 'image' && visualSrc && !isBrokenImg ? (
                      <img
                        src={visualSrc}
                        alt=""
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setBrokenImages((prev) => ({ ...prev, [item.id]: true }))
                        }
                        className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                      />
                    ) : item.mediaType === 'image' ? (
                      <div className="w-full h-full flex flex-col items-center justify-center p-4 gap-2">
                        <ImageIcon className={`w-10 h-10 ${theme.accentText}`} />
                      </div>
                    ) : item.mediaType === 'video' ? (
                      visualSrc && !isBrokenImg ? (
                        <img
                          src={visualSrc}
                          alt=""
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setBrokenImages((prev) => ({ ...prev, [item.id]: true }))
                          }
                          className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                        />
                      ) : directMediaUrl ? (
                        <video
                          src={directMediaUrl}
                          muted
                          playsInline
                          preload="metadata"
                          className="w-full h-full object-cover pointer-events-none"
                        />
                      ) : (
                        <FileVideo className={`w-10 h-10 ${theme.accentText}`} />
                      )
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center p-5 gap-3">
                        <CategoryIcon category={category} size="lg" />
                        <div className={`flex items-center gap-1.5 ${theme.accentText} opacity-80`}>
                          <Volume2 className="w-4 h-4" />
                        </div>
                      </div>
                    )}

                    {item.mediaType !== 'image' && (
                      <div
                        className={`absolute inset-0 flex items-center justify-center transition-colors ${
                          item.mediaType === 'video'
                            ? 'bg-black/20 group-hover:bg-black/30'
                            : isSelected
                              ? 'bg-black/15'
                              : 'bg-transparent group-hover:bg-black/10'
                        }`}
                      >
                        <div
                          className={`w-12 h-12 rounded-full flex items-center justify-center shadow-md transition-transform group-hover:scale-105 ${
                            isCurrentlyPlaying
                              ? `${theme.accentBg} text-white`
                              : 'bg-white/95 dark:bg-[#171F1B]/95 text-[#1C2420] dark:text-[#EDF2EE]'
                          }`}
                        >
                          {isCurrentlyPlaying ? (
                            <Pause className="w-5 h-5" />
                          ) : (
                            <Play className="w-5 h-5" />
                          )}
                        </div>
                      </div>
                    )}

                    {(item.duration || item.mediaType === 'image') && (
                      <div className="absolute bottom-2 right-2 px-2 py-0.5 rounded-lg bg-black/55 text-white text-[11px] font-medium tabular-nums flex items-center gap-1 backdrop-blur-xs">
                        {item.mediaType === 'image' ? (
                          <ImageIcon className="w-3 h-3" />
                        ) : item.mediaType === 'video' ? (
                          <>
                            <FileVideo className="w-3 h-3" />
                            {item.duration ? <span>{formatDuration(item.duration)}</span> : null}
                          </>
                        ) : (
                          <>
                            <FileAudio className="w-3 h-3" />
                            {item.duration ? <span>{formatDuration(item.duration)}</span> : null}
                          </>
                        )}
                      </div>
                    )}
                    </div>
                )}

                {/* Card Title & Recited Ayah / Description */}
                <div className="px-3.5 py-2.5 bg-white dark:bg-[#171F1B] border-t border-stone-100 dark:border-stone-800 space-y-1 text-right">
                  <div className="text-xs sm:text-sm font-bold text-[#1C2420] dark:text-[#EDF2EE] leading-relaxed line-clamp-2">
                    {item.title}
                  </div>
                  {item.description && (
                    <div className="text-[11px] text-stone-500 dark:text-stone-400 line-clamp-2 leading-relaxed">
                      {item.description}
                    </div>
                  )}
                  {isArchiveView && (() => {
                    const origId = item.originalCategoryId || item.categoryId;
                    const origCat = allCategories.find((c) => c.id === origId);
                    const origName = origCat?.name || item.originalCategoryName || 'الأرشيف';
                    const isPresent = activeMediaIds ? activeMediaIds.has(item.id) : true;
                    return (
                      <div className="pt-1 flex items-center justify-between gap-1.5 text-[11px] flex-wrap">
                        <span className="text-stone-500 dark:text-stone-400 truncate">
                          القسم الأصلي: <strong className="font-semibold text-stone-700 dark:text-stone-200">{origName}</strong>
                        </span>
                        <span
                          className={`font-medium shrink-0 ${
                            isPresent
                              ? 'text-[#156C36] dark:text-[#6EE79D]'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {isPresent ? 'موجود' : 'محذوف (قابل للاسترجاع)'}
                        </span>
                      </div>
                    );
                  })()}
                </div>

                {/* Bottom Card Controls: 2 clean ergonomic rows */}
                <div className="bg-white dark:bg-[#171F1B] border-t border-stone-100 dark:border-stone-800 divide-y divide-stone-100 dark:divide-stone-800">
                  <div className="px-1.5 py-1 grid grid-cols-3 gap-1">
                    {item.mediaType !== 'image' ? (
                      <button
                        type="button"
                        onClick={() =>
                          isCurrentlyPlaying ? handleStopPlayback() : handleToggleItem(item)
                        }
                        aria-label={isCurrentlyPlaying ? 'إيقاف' : 'تشغيل'}
                        className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-medium transition-colors ${
                          isCurrentlyPlaying
                            ? `${theme.accentText} bg-stone-100 dark:bg-stone-800`
                            : 'text-stone-600 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-800 hover:text-[#156C36]'
                        }`}
                      >
                        {isCurrentlyPlaying ? (
                          <>
                            <Square className="w-3.5 h-3.5" />
                            <span>إيقاف</span>
                          </>
                        ) : (
                          <>
                            <Play className="w-3.5 h-3.5" />
                            <span>تشغيل</span>
                          </>
                        )}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleToggleItem(item)}
                        aria-label="عرض"
                        className="min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-medium text-stone-600 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-800"
                      >
                        <ImageIcon className="w-3.5 h-3.5" />
                        <span>عرض</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleSaveToDevice(item)}
                      aria-label="حفظ"
                      className="min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-medium text-stone-600 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-800 hover:text-[#156C36]"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>حفظ</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleShare(item)}
                      aria-label="مشاركة"
                      className="min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-medium text-stone-600 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-800 hover:text-[#0B5C8E] dark:hover:text-[#7DD3FC]"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      <span>مشاركة</span>
                    </button>
                  </div>

                  <div className={`px-1.5 py-1 grid gap-1 ${isArchiveView ? 'grid-cols-3' : 'grid-cols-2'}`}>
                    {isArchiveView && (
                      <button
                        type="button"
                        onClick={() => handleRestoreSingleItem(item)}
                        disabled={restoringId === item.id}
                        aria-label="استرجاع لقسمه"
                        className="min-h-[44px] flex items-center justify-center gap-1 rounded-xl text-[11px] font-semibold text-[#156C36] dark:text-[#6EE79D] bg-[#F2F9F4] dark:bg-[#132219] hover:opacity-90 disabled:opacity-60 whitespace-nowrap"
                      >
                        <RotateCcw className={`w-3.5 h-3.5 shrink-0 ${restoringId === item.id ? 'animate-spin' : ''}`} />
                        <span>استرجاع</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setMovingItem(item)}
                      aria-label="تحويل إلى قسم آخر"
                      className="min-h-[44px] flex items-center justify-center gap-1 rounded-xl text-[11px] font-medium text-stone-600 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-800 hover:text-[#5B21B6] dark:hover:text-[#C4B5FD] whitespace-nowrap"
                    >
                      <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
                      <span>{isArchiveView ? 'نقل' : 'تحويل لقسم'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setPendingDeleteItem(item)}
                      aria-label="حذف"
                      className="min-h-[44px] flex items-center justify-center gap-1 rounded-xl text-[11px] font-medium text-stone-600 dark:text-stone-300 hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-700 dark:hover:text-red-400 whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5 shrink-0" />
                      <span>حذف</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Authentic Hadith Cards inside «أحاديث» */}
      {isHadithsView && (
        <HadithsSection
          onToast={onToast}
          onBeforeSpeak={handleStopPlayback}
          stopSignal={stopSpeechSignal}
        />
      )}

      {/* Wisdom & Sermons Cards inside «حكم ومواعظ» */}
      {isWisdomView && (
        <WisdomSection
          onToast={onToast}
          onBeforeSpeak={handleStopPlayback}
          stopSignal={stopSpeechSignal}
        />
      )}

      {/* Elegy & Remembrance of the Hereafter Cards inside «رثاء» */}
      {isElegyView && (
        <ElegySection
          onToast={onToast}
          onBeforeSpeak={handleStopPlayback}
          stopSignal={stopSpeechSignal}
        />
      )}

      {/* Practical Teaching Cards inside «تعاليم» */}
      {isTeachingsView && (
        <TeachingsSection
          onToast={onToast}
          onBeforeSpeak={handleStopPlayback}
          stopSignal={stopSpeechSignal}
        />
      )}

      {/* Image Lightbox Modal */}
      {lightboxItem && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setLightboxItem(null)}
          role="dialog"
          aria-modal="true"
          aria-label="عرض الصورة"
        >
          <div
            className="relative max-w-3xl w-full bg-white dark:bg-[#171F1B] rounded-3xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-stone-100 dark:border-stone-800">
              <span className="text-sm font-semibold text-[#1C2420] dark:text-[#EDF2EE]">
                {category.name}
              </span>
              <button
                type="button"
                onClick={() => setLightboxItem(null)}
                aria-label="إغلاق الصورة"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="bg-stone-950 flex items-center justify-center p-2 sm:p-4 max-h-[78vh]">
              <img
                src={
                  blobUrls[lightboxItem.id] ||
                  lightboxItem.thumbnailDataUrl ||
                  getEffectiveExternalUrl(lightboxItem)
                }
                alt=""
                referrerPolicy="no-referrer"
                className="max-h-[70vh] w-auto object-contain rounded-xl"
              />
            </div>
          </div>
        </div>
      )}

      {/* Sleep Timer Modal */}
      <SleepTimerModal
        open={sleepModalOpen}
        activeTimerMinutes={sleepMinutes}
        onClose={() => setSleepModalOpen(false)}
        onSetTimer={handleSetSleepTimer}
      />

      {/* Move to Another Section Modal */}
      <MoveCategoryModal
        open={!!movingItem}
        item={movingItem}
        categories={allCategories}
        onClose={() => setMovingItem(null)}
        onMove={handleMoveConfirm}
      />

      {/* Delete File Confirmation */}
      <ConfirmDialog
        open={!!pendingDeleteItem}
        title={isArchiveView ? 'تأكيد الحذف النهائي من الأرشيف' : 'تأكيد حذف المقطع من القسم'}
        description={
          isArchiveView
            ? 'هل أنت متأكد من حذف هذا المقطع نهائياً من الأرشيف؟ لا يمكن استرجاعه بعد هذا الإجراء.'
            : 'سيتم حذف هذا المقطع من هذا القسم مع الاحتفاظ بنسخة كاملة منه داخل الأرشيف لتتمكن من استرجاعه في أي وقت.'
        }
        onConfirm={confirmDeleteSingleItem}
        onCancel={() => setPendingDeleteItem(null)}
        isBusy={deleting}
      />

      {/* Delete Custom Category Confirmation */}
      <ConfirmDialog
        open={confirmDeleteCategory}
        title="حذف القسم المخصص"
        description={`سيؤدي حذف القسم «${category.name}» إلى إزالته مع بقاء نسخ من جميع المقاطع داخل الأرشيف لإمكانية استرجاعها لاحقاً. هل تريد المتابعة؟`}
        onConfirm={confirmDeleteCustomCat}
        onCancel={() => setConfirmDeleteCategory(false)}
        isBusy={deleting}
      />
    </div>
  );
}
