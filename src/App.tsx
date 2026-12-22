import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Database,
  Download,
  FileAudio,
  FileVideo,
  FolderPlus,
  Globe,
  Home,
  Image as ImageIcon,
  Moon,
  Pause,
  Play,
  Plus,
  Search,
  Share2,
  Square,
  Sun,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import {
  Category,
  CATEGORY_THEMES,
  CategoryColorKey,
  DEFAULT_CATEGORIES,
  isHadithsCategory,
  isTeachingsCategory,
  isWisdomCategory,
  MediaItem,
} from './types/media';
import {
  createCustomCategory,
  deleteArchivedMediaFile,
  deleteCustomCategoryAndMedia,
  deleteMediaFile,
  flushMirrorBackupNow,
  formatDuration,
  getAllCategories,
  getAllMediaMetadata,
  getCategoryMediaCounts,
  getMediaBlobById,
  getMediaByCategory,
  hasPendingWrites,
  migrateLegacyGriefCategory,
  moveMediaToCategory,
  recoverAllLocalData,
  requestPersistentStorage,
  saveMediaBatch,
  seedQuranRemembrancesIfNeeded,
  seedSampleDefaultFilesIfNeeded,
  subscribePendingWrites,
  syncMediaToArchive,
} from './lib/storage';
import { BackupRestoreModal } from './components/BackupRestore';
import { CategoryIcon } from './components/CategoryIcon';
import { CategoryView } from './components/CategoryView';
import { ConfirmDialog } from './components/ConfirmDialog';
import { MoveCategoryModal } from './components/MoveCategoryModal';
import { NewCategoryModal } from './components/NewCategoryModal';
import { ReflectionsView } from './components/ReflectionsView';
import { ADHKAR_TOTAL_COUNT, AdhkarView } from './components/AdhkarView';
import { NAMES_TOTAL_COUNT, NamesView } from './components/NamesView';
import { HADITHS_TOTAL_COUNT } from './components/HadithsSection';
import { WISDOM_TOTAL_COUNT } from './components/WisdomSection';
import { ELEGY_TOTAL_COUNT } from './components/ElegySection';
import { TEACHINGS_TOTAL_COUNT } from './components/TeachingsSection';
import { QURAN_DUAS_TOTAL_COUNT, QuranDuasView } from './components/QuranDuasView';
import { BatchUploadEntry, UploadModal, UploadModalMode } from './components/UploadModal';
import { getTotalReflectionsCount } from './data/reflections';
import {
  OPENING_AYAH_SOURCES,
  OPENING_AYAH_STORAGE_KEY,
  OpeningAyahBanner,
} from './components/OpeningAyahBanner';
import { parseExternalMediaUrl } from './lib/mediaLinks';
import { initGlobalTtsUnlock, stopGlobalTts } from './lib/ttsPlayer';

const HERO_IMAGE_PATH = '/assets/aistudio/IMG_7130_6c0b78df.jpeg';
const THEME_STORAGE_KEY = 'raha_theme_mode';

export default function App() {
  const [categories, setCategories] = useState<Category[]>(DEFAULT_CATEGORIES);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [allMedia, setAllMedia] = useState<MediaItem[]>([]);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [categoryItems, setCategoryItems] = useState<MediaItem[]>([]);
  const [loadingCategory, setLoadingCategory] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    try {
      const stored = localStorage.getItem(THEME_STORAGE_KEY);
      if (stored === 'dark') return true;
      if (stored === 'light') return false;

      // Automatic sunset and sunrise hours (night time: 18:00 to 06:00)
      const hour = new Date().getHours();
      return hour >= 18 || hour < 6;
    } catch {
      const hour = new Date().getHours();
      return hour >= 18 || hour < 6;
    }
  });
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  useEffect(() => {
    try {
      document.documentElement.classList.toggle('dark', isDarkMode);
    } catch {
      // Ignore
    }
  }, [isDarkMode]);

  // Search playback & actions state
  const [searchActiveId, setSearchActiveId] = useState<string | null>(null);
  const [searchPlaying, setSearchPlaying] = useState(false);
  const [searchPendingDelete, setSearchPendingDelete] = useState<MediaItem | null>(null);
  const [searchMovingItem, setSearchMovingItem] = useState<MediaItem | null>(null);
  const [searchDeleting, setSearchDeleting] = useState(false);
  const searchAudioRef = useRef<HTMLAudioElement>(null);
  const searchObjectUrlRef = useRef<string | null>(null);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadMode, setUploadMode] = useState<UploadModalMode>('device');
  const [pendingPlayItemId, setPendingPlayItemId] = useState<string | null>(null);
  const [newCategoryOpen, setNewCategoryOpen] = useState(false);
  const [backupModalOpen, setBackupModalOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [pendingWritesCount, setPendingWritesCount] = useState(0);
  const [uploadHasUnsaved, setUploadHasUnsaved] = useState(false);
  const [uploadIsSaving, setUploadIsSaving] = useState(false);
  const [reflectionsCount, setReflectionsCount] = useState<number>(() =>
    getTotalReflectionsCount(),
  );
  const [stopReflectionAudioSignal, setStopReflectionAudioSignal] = useState(0);

  const handleUploadUnsavedChange = useCallback((hasUnsaved: boolean, isSaving: boolean) => {
    setUploadHasUnsaved(hasUnsaved);
    setUploadIsSaving(isSaving);
  }, []);

  useEffect(() => {
    return subscribePendingWrites((count) => {
      setPendingWritesCount(count);
    });
  }, []);

  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      flushMirrorBackupNow();
      if (hasPendingWrites() || uploadIsSaving || uploadHasUnsaved) {
        e.preventDefault();
        e.returnValue = '';
      }
    };

    const handleExitFlush = () => {
      flushMirrorBackupNow();
      void requestPersistentStorage();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        handleExitFlush();
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pagehide', handleExitFlush);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pagehide', handleExitFlush);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [uploadIsSaving, uploadHasUnsaved]);

  // Opening Quranic Ayah (Surah Ar-Ra'd 13:28 - Sheikh Maher Al-Muaiqly)
  const openingAudioRef = useRef<HTMLAudioElement>(null);
  const openingSourceIdxRef = useRef(0);
  const [openingBannerVisible, setOpeningBannerVisible] = useState(false);
  const [openingPlaying, setOpeningPlaying] = useState(false);
  const [openingAutoplayBlocked, setOpeningAutoplayBlocked] = useState(false);
  const [openingHasError, setOpeningHasError] = useState(false);
  const [openingSourceUrl, setOpeningSourceUrl] = useState(OPENING_AYAH_SOURCES[0]);

  const markOpeningAyahSeen = useCallback(() => {
    try {
      localStorage.setItem(OPENING_AYAH_STORAGE_KEY, '1');
    } catch {
      // Ignore storage error
    }
  }, []);

  const stopOpeningAyah = useCallback(() => {
    const el = openingAudioRef.current;
    if (el) {
      el.pause();
      try {
        el.currentTime = 0;
      } catch {
        // Ignore seek error
      }
    }
    setOpeningPlaying(false);
  }, []);

  const dismissOpeningAyah = useCallback(() => {
    stopOpeningAyah();
    markOpeningAyahSeen();
    setOpeningBannerVisible(false);
    setOpeningAutoplayBlocked(false);
    setOpeningHasError(false);
  }, [stopOpeningAyah, markOpeningAyahSeen]);

  const playOpeningAyah = useCallback(async (resetSource = false) => {
    const el = openingAudioRef.current;
    if (!el) return;
    if (searchAudioRef.current) {
      searchAudioRef.current.pause();
      setSearchPlaying(false);
    }
    setStopReflectionAudioSignal((n) => n + 1);
    if (resetSource) {
      openingSourceIdxRef.current = 0;
      const firstUrl = OPENING_AYAH_SOURCES[0];
      setOpeningSourceUrl(firstUrl);
      el.src = firstUrl;
      el.load();
    } else if (!el.getAttribute('src')) {
      const currentUrl = OPENING_AYAH_SOURCES[openingSourceIdxRef.current] || OPENING_AYAH_SOURCES[0];
      el.src = currentUrl;
      el.load();
    }
    setOpeningHasError(false);
    try {
      await el.play();
      setOpeningPlaying(true);
      setOpeningAutoplayBlocked(false);
    } catch (err) {
      setOpeningPlaying(false);
      if (err instanceof Error && err.name === 'NotAllowedError') {
        setOpeningAutoplayBlocked(true);
      } else if (openingSourceIdxRef.current + 1 < OPENING_AYAH_SOURCES.length) {
        openingSourceIdxRef.current += 1;
        const nextUrl = OPENING_AYAH_SOURCES[openingSourceIdxRef.current];
        setOpeningSourceUrl(nextUrl);
        el.src = nextUrl;
        el.load();
        try {
          await el.play();
          setOpeningPlaying(true);
          setOpeningAutoplayBlocked(false);
        } catch (err2) {
          setOpeningPlaying(false);
          if (err2 instanceof Error && err2.name === 'NotAllowedError') {
            setOpeningAutoplayBlocked(true);
          } else {
            setOpeningHasError(true);
          }
        }
      } else {
        setOpeningHasError(true);
      }
    }
  }, []);

  const handleToggleOpeningAyah = useCallback(async () => {
    const el = openingAudioRef.current;
    if (!el) return;
    if (openingPlaying && !el.paused) {
      el.pause();
      setOpeningPlaying(false);
      return;
    }
    setOpeningBannerVisible(true);
    await playOpeningAyah(openingHasError);
  }, [openingPlaying, openingHasError, playOpeningAyah]);

  const handleOpeningAudioError = useCallback(() => {
    const el = openingAudioRef.current;
    if (!el || !el.getAttribute('src')) return;
    if (openingSourceIdxRef.current + 1 < OPENING_AYAH_SOURCES.length) {
      openingSourceIdxRef.current += 1;
      const nextUrl = OPENING_AYAH_SOURCES[openingSourceIdxRef.current];
      setOpeningSourceUrl(nextUrl);
      el.src = nextUrl;
      el.load();
      el.play()
        .then(() => {
          setOpeningPlaying(true);
          setOpeningHasError(false);
          setOpeningAutoplayBlocked(false);
        })
        .catch((err) => {
          setOpeningPlaying(false);
          if (err instanceof Error && err.name === 'NotAllowedError') {
            setOpeningAutoplayBlocked(true);
          }
        });
    } else {
      setOpeningPlaying(false);
      setOpeningHasError(true);
    }
  }, []);

  useEffect(() => {
    let alreadyPlayed = false;
    try {
      alreadyPlayed = localStorage.getItem(OPENING_AYAH_STORAGE_KEY) === '1';
    } catch {
      alreadyPlayed = false;
    }
    if (alreadyPlayed) return;

    setOpeningBannerVisible(true);
    const timer = window.setTimeout(() => {
      void playOpeningAyah(false);
    }, 300);

    return () => {
      window.clearTimeout(timer);
    };
  }, [playOpeningAyah]);

  const openUploadModal = useCallback((mode: UploadModalMode = 'device', categoryId?: string | null) => {
    if (categoryId !== undefined) {
      setSelectedCategoryId(categoryId);
    }
    setUploadMode(mode);
    setUploadOpen(true);
  }, []);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = setTimeout(() => setToastMessage(null), 3200);
    return () => clearTimeout(timer);
  }, [toastMessage]);

  const toggleDarkMode = () => {
    setIsDarkMode((prev) => {
      const next = !prev;
      try {
        document.documentElement.classList.toggle('dark', next);
        localStorage.setItem(THEME_STORAGE_KEY, next ? 'dark' : 'light');
      } catch {
        // Ignore storage error
      }
      return next;
    });
  };

  const refreshHomeData = useCallback(async () => {
    try {
      const [cats, countMap, mediaList] = await Promise.all([
        getAllCategories(),
        getCategoryMediaCounts(),
        getAllMediaMetadata(),
      ]);
      if (cats.length > 0) {
        setCategories(cats);
      }
      setCounts(countMap);
      setAllMedia(mediaList);
    } catch {
      // Preserve last known state instead of wiping sections to empty on transient read errors
    }
  }, []);

  const refreshCategoryItems = useCallback(
    async (categoryId: string) => {
      setLoadingCategory(true);
      try {
        const items = await getMediaByCategory(categoryId);
        setCategoryItems(items);
      } catch {
        setCategoryItems([]);
        showToast('تعذر تحميل مقاطع هذا القسم');
      } finally {
        setLoadingCategory(false);
      }
    },
    [showToast],
  );

  useEffect(() => {
    const cleanupUnlock = initGlobalTtsUnlock();
    return cleanupUnlock;
  }, []);

  useEffect(() => {
    void requestPersistentStorage();
    (async () => {
      await seedSampleDefaultFilesIfNeeded();
      const rec = await recoverAllLocalData();
      const migratedGrief = await migrateLegacyGriefCategory();
      await seedQuranRemembrancesIfNeeded();
      await syncMediaToArchive();
      await refreshHomeData();

      if (migratedGrief > 0) {
        showToast(`تم نقل (${migratedGrief}) عنصر إلى قسم «رثاء»`);
      }

      const totalRecovered =
        rec.recoveredFromArchive +
        rec.recoveredFromMirror +
        rec.recoveredFromOtherDbs;
      if (totalRecovered > 0) {
        showToast(`تم استرجاع (${totalRecovered}) ملفاً تلقائياً إلى أقسامها الأصلية`);
      }
    })();
  }, [refreshHomeData, showToast]);

  useEffect(() => {
    if (selectedCategoryId) {
      if (searchAudioRef.current) {
        searchAudioRef.current.pause();
        searchAudioRef.current.removeAttribute('src');
        searchAudioRef.current.load();
      }
      setSearchActiveId(null);
      setSearchPlaying(false);
      stopOpeningAyah();
      stopGlobalTts();
      if (
        selectedCategoryId === 'reflections' ||
        selectedCategoryId === 'adhkar_prayers' ||
        selectedCategoryId === 'allah_names' ||
        selectedCategoryId === 'quran_duas'
      ) {
        setCategoryItems([]);
      } else {
        refreshCategoryItems(selectedCategoryId);
      }
    } else {
      setCategoryItems([]);
    }
  }, [selectedCategoryId, refreshCategoryItems, stopOpeningAyah]);

  const revokeSearchObjectUrl = useCallback(() => {
    if (searchObjectUrlRef.current) {
      try {
        URL.revokeObjectURL(searchObjectUrlRef.current);
      } catch {
        // Ignore
      }
      searchObjectUrlRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      revokeSearchObjectUrl();
    };
  }, [revokeSearchObjectUrl]);

  const categoryMap = useMemo(() => {
    const map: Record<string, Category> = {};
    for (const c of categories) {
      map[c.id] = c;
    }
    return map;
  }, [categories]);

  const trimmedQuery = searchQuery.trim().toLowerCase();

  const searchResults = useMemo(() => {
    if (!trimmedQuery) return [];
    return allMedia.filter((item) => {
      const catName = categoryMap[item.categoryId]?.name ?? '';
      return (
        item.title.toLowerCase().includes(trimmedQuery) ||
        item.fileName.toLowerCase().includes(trimmedQuery) ||
        catName.toLowerCase().includes(trimmedQuery)
      );
    });
  }, [allMedia, categoryMap, trimmedQuery]);

  const activeCategory = categories.find((c) => c.id === selectedCategoryId) ?? null;

  const handleSaveBatch = async (
    entries: BatchUploadEntry[],
    onProgress?: (done: number, total: number) => void,
    options?: { autoPlayFirst?: boolean },
  ) => {
    const saved = await saveMediaBatch(entries, onProgress);
    await refreshHomeData();
    if (options?.autoPlayFirst && saved.length > 0) {
      const firstItem = saved[0];
      setPendingPlayItemId(firstItem.id);
      setSelectedCategoryId(firstItem.categoryId);
      await refreshCategoryItems(firstItem.categoryId);
      showToast(
        saved.length === 1
          ? 'تم حفظ المقطع وبدأ التشغيل المباشر'
          : `تم حفظ ${saved.length} مقاطع وبدأ التشغيل المباشر`,
      );
      return;
    }

    if (selectedCategoryId) {
      await refreshCategoryItems(selectedCategoryId);
    }
    showToast(
      entries.length === 1
        ? 'تم حفظ المقطع وتأكيد تخزينه بأمان في القسم والأرشيف'
        : `تم حفظ ${entries.length} مقاطع وتأكيد تخزينها بأمان في أقسامها والأرشيف`,
    );
  };

  const activeMediaIds = useMemo(() => new Set(allMedia.map((m) => m.id)), [allMedia]);

  const handleDeleteMedia = async (id: string) => {
    await deleteMediaFile(id);
    await refreshHomeData();
    if (selectedCategoryId) {
      await refreshCategoryItems(selectedCategoryId);
    }
  };

  const handleDeleteFromArchive = async (id: string) => {
    await deleteArchivedMediaFile(id);
    await refreshHomeData();
    if (selectedCategoryId) {
      await refreshCategoryItems(selectedCategoryId);
    }
  };

  const handleMoveMedia = async (mediaId: string, targetCategoryId: string) => {
    await moveMediaToCategory(mediaId, targetCategoryId);
    await refreshHomeData();
    if (selectedCategoryId) {
      await refreshCategoryItems(selectedCategoryId);
    }
    const targetCat = categories.find((c) => c.id === targetCategoryId);
    showToast(`تم تحويل المقطع إلى قسم «${targetCat?.name ?? ''}»`);
  };

  const handleCreateCategory = async (
    name: string,
    subtitle: string,
    color: CategoryColorKey,
  ) => {
    const created = await createCustomCategory(name, subtitle, color);
    await refreshHomeData();
    showToast(`تم إنشاء قسم «${created.name}»`);
  };

  const handleDeleteCustomCategory = async (categoryId: string) => {
    await deleteCustomCategoryAndMedia(categoryId);
    setSelectedCategoryId(null);
    await refreshHomeData();
    showToast('تم حذف القسم المخصص');
  };

  const handleShareApp = async () => {
    const shareTitle = 'راحة النفوس والقلوب (ب)';
    const shareText = 'تطبيق راحة النفوس والقلوب (ب) — واحتك الهادئة للأذكار والأدعية والحكم والأحاديث.';
    const shareUrl = window.location.href;
    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share({
          title: shareTitle,
          text: shareText,
          url: shareUrl,
        });
        return;
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
    }

    try {
      await navigator.clipboard.writeText(`${shareTitle}\n${shareUrl}`);
      showToast('تم نسخ رابط التطبيق للمشاركة');
    } catch {
      showToast('يمكنك مشاركة رابط الصفحة من شريط المتصفح');
    }
  };

  const handleSearchStop = () => {
    if (searchAudioRef.current) {
      searchAudioRef.current.pause();
      searchAudioRef.current.removeAttribute('src');
      searchAudioRef.current.load();
    }
    revokeSearchObjectUrl();
    setSearchPlaying(false);
    setSearchActiveId(null);
  };

  const handleSearchPlayToggle = async (item: MediaItem) => {
    const extUrl =
      item.externalUrl ||
      (item.description?.startsWith('مستورد من رابط: ')
        ? item.description.replace('مستورد من رابط: ', '').trim()
        : undefined);
    const parsedLink = extUrl ? parseExternalMediaUrl(extUrl) : null;

    if (item.mediaType !== 'audio') {
      setPendingPlayItemId(item.id);
      setSelectedCategoryId(item.categoryId);
      return;
    }

    const audioEl = searchAudioRef.current;
    if (!audioEl) {
      showToast('تعذر تشغيل هذا المقطع');
      return;
    }

    stopOpeningAyah();
    setStopReflectionAudioSignal((n) => n + 1);

    if (searchActiveId === item.id && audioEl.getAttribute('src')) {
      if (audioEl.paused) {
        try {
          await audioEl.play();
          setSearchPlaying(true);
        } catch {
          setSearchPlaying(false);
        }
      } else {
        audioEl.pause();
        setSearchPlaying(false);
      }
      return;
    }

    let nextUrl: string | undefined;
    let createdObjectUrl: string | null = null;
    if (parsedLink?.isDirectMedia) {
      nextUrl = parsedLink.normalizedUrl;
    } else {
      const blob = await getMediaBlobById(item.id);
      if (blob && blob.size > 32) {
        createdObjectUrl = URL.createObjectURL(blob);
        nextUrl = createdObjectUrl;
      }
    }

    if (!nextUrl) {
      if (parsedLink) {
        setPendingPlayItemId(item.id);
        setSelectedCategoryId(item.categoryId);
        return;
      }
      showToast('تعذر تشغيل هذا المقطع');
      return;
    }

    revokeSearchObjectUrl();
    if (createdObjectUrl) {
      searchObjectUrlRef.current = createdObjectUrl;
    }

    setSearchActiveId(item.id);
    audioEl.src = nextUrl;
    audioEl.load();
    try {
      await audioEl.play();
      setSearchPlaying(true);
    } catch {
      setSearchPlaying(false);
      showToast('تعذر تشغيل المقطع الصوتي على هذا المتصفح');
    }
  };

  const handleSearchSave = async (item: MediaItem) => {
    const blob = await getMediaBlobById(item.id);
    if (!blob || blob.size <= 32) {
      showToast('تعذر تحميل بيانات الملف للحفظ');
      return;
    }
    const url = URL.createObjectURL(blob);
    try {
      const a = document.createElement('a');
      a.href = url;
      a.download = item.fileName || item.title;
      document.body.appendChild(a);
      a.click();
      a.remove();
      showToast('تم حفظ الملف على جهازك');
    } finally {
      window.setTimeout(() => {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // Ignore
        }
      }, 2000);
    }
  };

  const handleSearchShare = async (item: MediaItem) => {
    const cat = categoryMap[item.categoryId];
    try {
      const blob = await getMediaBlobById(item.id);
      if (blob && blob.size > 32 && typeof navigator !== 'undefined' && navigator.share) {
        const file = new File([blob], item.fileName, { type: item.mimeType });
        let canFiles = false;
        try {
          canFiles = Boolean(navigator.canShare && navigator.canShare({ files: [file] }));
        } catch {
          canFiles = false;
        }
        if (canFiles) {
          await navigator.share({ title: item.title, files: [file] });
          return;
        }
        await navigator.share({
          title: item.title,
          text: `${item.title} — ${cat?.name ?? ''}`,
        });
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.share && item.externalUrl) {
        await navigator.share({
          title: item.title,
          text: `${item.title} — ${cat?.name ?? ''}`,
          url: item.externalUrl,
        });
        return;
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
    }
    await handleSearchSave(item);
  };

  const confirmDeleteFromSearch = async () => {
    if (!searchPendingDelete) return;
    setSearchDeleting(true);
    try {
      if (searchActiveId === searchPendingDelete.id) {
        handleSearchStop();
      }
      await handleDeleteMedia(searchPendingDelete.id);
      setSearchPendingDelete(null);
      showToast('تم حذف المقطع من القسم وبقيت نسخة منه في الأرشيف للاسترجاع');
    } catch {
      showToast('تعذر حذف المقطع');
    } finally {
      setSearchDeleting(false);
    }
  };

  const totalFilesCount = allMedia.length;

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F7F4] dark:bg-[#0E1311] text-[#1C2420] dark:text-[#EDF2EE] transition-colors duration-200">
      <audio
        ref={searchAudioRef}
        onPlay={() => setSearchPlaying(true)}
        onPause={() => setSearchPlaying(false)}
        onEnded={() => setSearchPlaying(false)}
        onError={() => setSearchPlaying(false)}
      />

      <audio
        ref={openingAudioRef}
        src={openingSourceUrl}
        preload="auto"
        onPlay={() => {
          setOpeningPlaying(true);
          setOpeningAutoplayBlocked(false);
          setOpeningHasError(false);
        }}
        onPause={() => setOpeningPlaying(false)}
        onEnded={() => {
          setOpeningPlaying(false);
          markOpeningAyahSeen();
          setOpeningBannerVisible(false);
        }}
        onError={handleOpeningAudioError}
      />

      {/* Compact Sticky Top Bar (52px) */}
      <header className="sticky top-0 z-30 h-[52px] bg-[#F6F7F4]/90 dark:bg-[#0E1311]/90 backdrop-blur-md border-b border-stone-200/70 dark:border-stone-800/80">
        <div className="max-w-5xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setSelectedCategoryId(null)}
            className="font-display text-lg sm:text-xl font-bold text-[#1C2420] dark:text-[#EDF2EE] whitespace-nowrap shrink-0 hover:opacity-80 transition-opacity"
          >
            راحة النفوس والقلوب (ب)
          </button>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {(pendingWritesCount > 0 || uploadIsSaving) && (
              <span
                role="status"
                aria-live="polite"
                className="text-xs font-medium text-[#156C36] dark:text-[#6EE79D] whitespace-nowrap shrink-0 px-2"
              >
                جارٍ الحفظ...
              </span>
            )}
            {activeCategory && (
              <button
                type="button"
                onClick={() => setSelectedCategoryId(null)}
                className="min-h-[40px] px-2.5 sm:px-3 py-1.5 rounded-xl text-xs sm:text-sm font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-200/60 dark:hover:bg-stone-800 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Home className="w-4 h-4" />
                <span className="hidden xs:inline">الرئيسية</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setSelectedCategoryId('archive')}
              aria-label="الأرشيف"
              title="الأرشيف"
              className="min-h-[40px] px-2.5 rounded-xl text-[#156C36] dark:text-[#6EE79D] bg-[#F2F9F4] dark:bg-[#132219] hover:opacity-90 transition-colors flex items-center gap-1.5 text-xs font-medium shrink-0"
            >
              <Database className="w-4 h-4" />
              <span className="hidden md:inline">الأرشيف</span>
            </button>

            <button
              type="button"
              onClick={handleShareApp}
              aria-label="مشاركة التطبيق"
              title="مشاركة التطبيق"
              className="min-h-[40px] min-w-[40px] px-2.5 rounded-xl text-stone-600 dark:text-stone-300 hover:bg-stone-200/60 dark:hover:bg-stone-800 transition-colors flex items-center justify-center gap-1.5 text-xs font-medium shrink-0"
            >
              <Share2 className="w-4 h-4" />
              <span className="hidden md:inline">مشاركة</span>
            </button>

            <button
              type="button"
              onClick={toggleDarkMode}
              aria-label={isDarkMode ? 'التبديل إلى الوضع النهاري' : 'التبديل إلى الوضع الليلي'}
              title={isDarkMode ? 'الوضع النهاري' : 'الوضع الليلي'}
              className="min-h-[40px] min-w-[40px] px-2.5 rounded-xl text-stone-600 dark:text-stone-300 hover:bg-stone-200/60 dark:hover:bg-stone-800 transition-colors flex items-center justify-center gap-1.5 text-xs font-medium shrink-0"
            >
              {isDarkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
              <span className="hidden md:inline">{isDarkMode ? 'نهاري' : 'ليلي'}</span>
            </button>

            <button
              type="button"
              onClick={() => openUploadModal('device')}
              className="hidden sm:inline-flex min-h-[40px] px-4 py-1.5 rounded-xl bg-[#156C36] text-white text-xs sm:text-sm font-medium hover:bg-[#11572B] active:scale-[0.98] transition-all items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة محتوى</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 pt-5 pb-24">
        <OpeningAyahBanner
          visible={openingBannerVisible}
          isPlaying={openingPlaying}
          autoplayBlocked={openingAutoplayBlocked}
          hasError={openingHasError}
          onTogglePlay={() => void handleToggleOpeningAyah()}
          onDismiss={dismissOpeningAyah}
        />

        {activeCategory ? (
          activeCategory.id === 'reflections' ? (
            <ReflectionsView
              onBackHome={() => setSelectedCategoryId(null)}
              onToast={showToast}
              onCountChange={setReflectionsCount}
              onBeforePlayAudio={() => {
                stopOpeningAyah();
                if (searchAudioRef.current) {
                  searchAudioRef.current.pause();
                  setSearchPlaying(false);
                }
              }}
              stopAudioSignal={stopReflectionAudioSignal}
            />
          ) : activeCategory.id === 'adhkar_prayers' ? (
            <AdhkarView
              onBackHome={() => setSelectedCategoryId(null)}
              onToast={showToast}
            />
          ) : activeCategory.id === 'allah_names' ? (
            <NamesView
              onBackHome={() => setSelectedCategoryId(null)}
              onToast={showToast}
            />
          ) : activeCategory.id === 'quran_duas' ? (
            <QuranDuasView
              onBackHome={() => setSelectedCategoryId(null)}
              onToast={showToast}
              onBeforePlayAudio={() => {
                stopOpeningAyah();
                if (searchAudioRef.current) {
                  searchAudioRef.current.pause();
                  setSearchPlaying(false);
                }
              }}
              stopAudioSignal={stopReflectionAudioSignal}
            />
          ) : (
            <CategoryView
            category={activeCategory}
            allCategories={categories}
            items={categoryItems}
            activeMediaIds={activeMediaIds}
            loading={loadingCategory}
            initialActiveItemId={pendingPlayItemId}
            onConsumeInitialActiveItem={() => setPendingPlayItemId(null)}
            onBackHome={() => setSelectedCategoryId(null)}
            onSelectCategory={(catId) => setSelectedCategoryId(catId)}
            onOpenUpload={(catId, mode = 'device') => {
              openUploadModal(mode, catId);
            }}
            onDeleteMedia={handleDeleteMedia}
            onDeleteFromArchive={handleDeleteFromArchive}
            onMoveMedia={handleMoveMedia}
            onDeleteCategory={!activeCategory.isDefault ? handleDeleteCustomCategory : undefined}
            onOpenBackup={() => setBackupModalOpen(true)}
            onToast={showToast}
            onRefresh={() => {
              refreshHomeData();
              if (selectedCategoryId) refreshCategoryItems(selectedCategoryId);
            }}
            />
          )
        ) : (
          <div className="space-y-6">
            {/* Search Bar at Top of Home Screen */}
            <section aria-label="البحث في جميع التصنيفات">
              <div className="relative">
                <Search className="w-5 h-5 text-stone-400 dark:text-stone-500 absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ابحث في عناوين المقاطع والأدعية والأذكار في جميع التصنيفات..."
                  aria-label="ابحث في جميع التصنيفات"
                  className="w-full min-h-[48px] pr-12 pl-12 rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#171F1B] text-sm text-[#1C2420] dark:text-[#EDF2EE] placeholder:text-stone-400 dark:placeholder:text-stone-500 shadow-xs focus:outline-none focus:ring-2 focus:ring-[#15803D]/30 focus:border-[#15803D]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      handleSearchStop();
                    }}
                    aria-label="مسح البحث"
                    className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-200 absolute left-1.5 top-1/2 -translate-y-1/2"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {/* Search Results */}
              {trimmedQuery && (
                <div className="mt-3 rounded-3xl border border-stone-200/90 dark:border-stone-800 bg-white dark:bg-[#171F1B] overflow-hidden shadow-sm">
                  <div className="px-4 py-3 border-b border-stone-100 dark:border-stone-800 flex items-center justify-between text-xs text-stone-500 dark:text-stone-400 tabular-nums">
                    <span>نتائج البحث ({searchResults.length})</span>
                    {searchActiveId && searchPlaying && (
                      <button
                        type="button"
                        onClick={handleSearchStop}
                        className="text-[#156C36] dark:text-[#6EE79D] font-medium flex items-center gap-1"
                      >
                        <Square className="w-3 h-3" />
                        <span>إيقاف التشغيل</span>
                      </button>
                    )}
                  </div>

                  {searchResults.length === 0 ? (
                    <div className="p-8 text-center text-sm text-stone-500 dark:text-stone-400">
                      لم يتم العثور على مقاطع أو أذكار أو أدعية مطابقة لعبارة «{searchQuery}».
                    </div>
                  ) : (
                    <div className="divide-y divide-stone-100 dark:divide-stone-800">
                      {searchResults.map((item) => {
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
                                onClick={() => handleSearchPlayToggle(item)}
                                className={`w-14 h-14 rounded-2xl overflow-hidden shrink-0 ${theme.iconBg} flex items-center justify-center border ${theme.cardBorder}`}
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
                                  <FileVideo className={`w-6 h-6 ${theme.accentText}`} />
                                ) : item.mediaType === 'image' ? (
                                  <ImageIcon className={`w-6 h-6 ${theme.accentText}`} />
                                ) : (
                                  <FileAudio className={`w-6 h-6 ${theme.accentText}`} />
                                )}
                              </button>

                              <div className="min-w-0 flex-1">
                                <div className="text-sm font-semibold text-[#1C2420] dark:text-[#EDF2EE] truncate">
                                  {item.title}
                                </div>
                                <div className="mt-0.5 text-xs text-stone-500 dark:text-stone-400 flex items-center gap-2 tabular-nums">
                                  <button
                                    type="button"
                                    onClick={() => setSelectedCategoryId(item.categoryId)}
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

                            {/* Action Buttons: Play/Stop, Save, Move, Share, Delete */}
                            <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                              <button
                                type="button"
                                onClick={() =>
                                  isPlayingThis
                                    ? handleSearchStop()
                                    : handleSearchPlayToggle(item)
                                }
                                className={`min-h-[40px] px-3 rounded-xl text-xs font-medium flex items-center gap-1.5 transition-colors ${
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
                                onClick={() => handleSearchSave(item)}
                                className="min-h-[40px] px-3 rounded-xl bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-200 hover:bg-stone-200 dark:hover:bg-stone-700 text-xs font-medium flex items-center gap-1.5"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>حفظ</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => setSearchMovingItem(item)}
                                className="min-h-[40px] px-3 rounded-xl bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-200 hover:bg-stone-200 dark:hover:bg-stone-700 text-xs font-medium flex items-center gap-1.5"
                              >
                                <ArrowLeftRight className="w-3.5 h-3.5" />
                                <span>تحويل</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => handleSearchShare(item)}
                                className="min-h-[40px] px-3 rounded-xl bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-200 hover:bg-stone-200 dark:hover:bg-stone-700 text-xs font-medium flex items-center gap-1.5"
                              >
                                <Share2 className="w-3.5 h-3.5" />
                                <span>مشاركة</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => setSearchPendingDelete(item)}
                                className="min-h-[40px] px-3 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-950/60 text-xs font-medium flex items-center gap-1.5"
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
              )}
            </section>

            {/* Attached Serene Calligraphy Welcome Card at Beginning of App */}
            <section className="rounded-3xl border border-stone-200/80 dark:border-stone-800 bg-white dark:bg-[#171F1B] overflow-hidden shadow-xs">
              <div className="grid grid-cols-1 md:grid-cols-12 items-stretch">
                <div className="md:col-span-5 bg-[#0B2239] flex items-center justify-center overflow-hidden relative min-h-[300px] sm:min-h-[340px] md:min-h-[340px]">
                  {!heroImgFailed ? (
                    <img
                      src={HERO_IMAGE_PATH}
                      alt="الذين آمنوا وتطمئن قلوبهم بذكر الله"
                      referrerPolicy="no-referrer"
                      onError={() => setHeroImgFailed(true)}
                      className="w-full h-[300px] sm:h-[340px] md:h-full md:absolute md:inset-0 object-cover object-[50%_62%]"
                    />
                  ) : (
                    <div className="w-full h-full min-h-[260px] bg-[#0B2239] flex items-center justify-center p-6 text-center">
                      <p className="font-display text-2xl font-bold text-white">
                        الَّذِينَ آمَنُوا وَتَطْمَئِنُّ قُلُوبُهُمْ بِذِكْرِ اللَّهِ
                      </p>
                    </div>
                  )}
                </div>

                <div className="md:col-span-7 p-5 sm:p-7 flex flex-col justify-center gap-4">
                  <div className="space-y-2">
                    <h1 className="font-display text-2xl sm:text-4xl font-bold text-[#1C2420] dark:text-[#EDF2EE] leading-tight">
                      واحتك الهادئة للذكر والطمأنينة
                    </h1>
                    <p className="text-sm sm:text-base text-stone-600 dark:text-stone-300 leading-relaxed">
                      احفظ واستمع إلى الأذكار والأدعية والحكم والأحاديث والمقاطع الهادئة منظمة في مكان واحد، مع إمكانية رفع الملفات من جهازك أو استيراد الروابط من يوتيوب وفيسبوك والمواقع المختلفة.
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-3 flex-wrap pt-1">
                    <div className="flex items-center gap-3 text-xs sm:text-sm text-stone-500 dark:text-stone-400 tabular-nums">
                      <span>{categories.length} أقسام</span>
                      <span aria-hidden="true">·</span>
                      <span>{totalFilesCount} مقطع محفوظ</span>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => void handleToggleOpeningAyah()}
                        className={`min-h-[42px] px-3.5 rounded-xl border text-xs sm:text-sm font-medium transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                          openingPlaying
                            ? 'border-[#156C36] bg-[#156C36] text-white'
                            : 'border-[#CFE7D6] dark:border-[#244230] bg-[#F2F9F4] dark:bg-[#132219] text-[#156C36] dark:text-[#6EE79D] hover:opacity-90'
                        }`}
                      >
                        {openingPlaying ? (
                          <Pause className="w-4 h-4" />
                        ) : (
                          <Volume2 className="w-4 h-4" />
                        )}
                        <span>{openingPlaying ? 'إيقاف الآية' : 'استمع للآية'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => openUploadModal('link')}
                        className="min-h-[42px] px-3.5 rounded-xl border border-[#0B5C8E]/30 dark:border-[#7DD3FC]/30 bg-[#F1F8FC] dark:bg-[#121F2A] text-xs sm:text-sm font-medium text-[#0B5C8E] dark:text-[#7DD3FC] hover:opacity-90 transition-colors flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Globe className="w-4 h-4" />
                        <span>إضافة رابط / موقع</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setSelectedCategoryId('archive')}
                        className="min-h-[42px] px-3.5 rounded-xl border border-[#156C36]/30 dark:border-[#6EE79D]/30 bg-[#F2F9F4] dark:bg-[#132219] text-xs sm:text-sm font-medium text-[#156C36] dark:text-[#6EE79D] hover:opacity-90 transition-colors flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Database className="w-4 h-4" />
                        <span>عرض الأرشيف</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setNewCategoryOpen(true)}
                        className="min-h-[42px] px-3.5 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#1E2823] text-xs sm:text-sm font-medium text-[#1C2420] dark:text-[#EDF2EE] hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <FolderPlus className="w-4 h-4" />
                        <span>إضافة قسم آخر</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* Colorful Category Cards Grid */}
            <section aria-label="التصنيفات الروحانية">
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-5">
                {categories.map((cat) => {
                  const theme = CATEGORY_THEMES[cat.color];
                  const count = counts[cat.id] || 0;

                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setSelectedCategoryId(cat.id)}
                      className={`group text-right rounded-3xl border ${theme.cardBg} ${theme.cardBorder} p-4 sm:p-5 flex flex-col justify-between gap-4 min-h-[168px] sm:min-h-[188px] shadow-xs hover:shadow-md active:scale-[0.98] transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#156C36]`}
                    >
                      <div className="flex items-start justify-between gap-3 w-full">
                        <CategoryIcon category={cat} size="md" />
                        <span className={`text-xs font-medium tabular-nums ${theme.accentText}`}>
                          {cat.id === 'reflections'
                            ? `${reflectionsCount} خاطرة`
                            : cat.id === 'adhkar_prayers'
                              ? `${ADHKAR_TOTAL_COUNT} ذكر`
                              : cat.id === 'allah_names'
                                ? `${NAMES_TOTAL_COUNT} اسم`
                                : isHadithsCategory(cat)
                                  ? count > 0
                                    ? `${HADITHS_TOTAL_COUNT} حديث · ${count} مقطع`
                                    : `${HADITHS_TOTAL_COUNT} حديث`
                                  : isWisdomCategory(cat)
                                    ? count > 0
                                      ? `${WISDOM_TOTAL_COUNT} حكمة · ${count} مقطع`
                                      : `${WISDOM_TOTAL_COUNT} حكمة`
                                    : isTeachingsCategory(cat)
                                      ? count > 0
                                        ? `${TEACHINGS_TOTAL_COUNT} بطاقات · ${count} مقطع`
                                        : `${TEACHINGS_TOTAL_COUNT} بطاقات`
                                      : cat.id === 'sad_peaceful_audio'
                                        ? count > 0
                                          ? `${ELEGY_TOTAL_COUNT} بطاقات · ${count} مقطع`
                                          : `${ELEGY_TOTAL_COUNT} بطاقات`
                                        : cat.id === 'quran_duas'
                                          ? `${QURAN_DUAS_TOTAL_COUNT} دعاء`
                                          : count === 0
                                            ? 'فارغ'
                                            : `${count} مقطع`}
                        </span>
                      </div>

                      <div className="space-y-1 w-full">
                        <h2 className="text-base sm:text-lg font-bold text-[#1C2420] dark:text-[#EDF2EE] truncate">
                          {cat.name}
                        </h2>
                        <p className="text-xs text-stone-600 dark:text-stone-300 line-clamp-2 leading-relaxed">
                          {cat.subtitle}
                        </p>
                      </div>
                    </button>
                  );
                })}

                {/* Create Custom Category Card */}
                <button
                  type="button"
                  onClick={() => setNewCategoryOpen(true)}
                  className="text-right rounded-3xl border border-dashed border-stone-300 dark:border-stone-700 bg-white/75 dark:bg-[#171F1B]/80 hover:bg-white dark:hover:bg-[#171F1B] hover:border-stone-400 dark:hover:border-stone-600 p-4 sm:p-5 flex flex-col justify-between gap-4 min-h-[168px] sm:min-h-[188px] active:scale-[0.98] transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#156C36]"
                >
                  <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300 flex items-center justify-center">
                    <FolderPlus className="w-7 h-7" />
                  </div>
                  <div className="space-y-1 w-full">
                    <h2 className="text-base sm:text-lg font-bold text-[#1C2420] dark:text-[#EDF2EE]">
                      إضافة قسم جديد
                    </h2>
                    <p className="text-xs text-stone-500 dark:text-stone-400 leading-relaxed">
                      أضف قسماً جديداً باللون الذي تفضله
                    </p>
                  </div>
                </button>
              </div>
            </section>
          </div>
        )}
      </main>

      {/* Always-Visible Bottom Bar (Home + Upload Files + Upload Link) */}
      <nav
        aria-label="التنقل الرئيسي"
        className="fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-[#141A17]/95 backdrop-blur-md border-t border-stone-200/80 dark:border-stone-800 pb-safe"
      >
        <div className="max-w-5xl mx-auto h-[60px] px-3 sm:px-6 flex items-center justify-around gap-2 sm:gap-3">
          <button
            type="button"
            onClick={() => setSelectedCategoryId(null)}
            className={`min-h-[44px] flex-1 sm:flex-none sm:min-w-[140px] px-3 sm:px-4 rounded-2xl flex items-center justify-center gap-1.5 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap ${
              !selectedCategoryId
                ? 'bg-[#F2F9F4] dark:bg-[#132219] text-[#156C36] dark:text-[#6EE79D]'
                : 'text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 hover:text-[#1C2420] dark:hover:text-[#EDF2EE]'
            }`}
          >
            <Home className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
            <span>الرئيسية</span>
          </button>

          <button
            type="button"
            onClick={() => openUploadModal('link')}
            aria-label="رفع من رابط أو موقع"
            className="min-h-[44px] flex-1 sm:flex-none sm:min-w-[160px] px-3 sm:px-4 rounded-2xl border border-[#0B5C8E]/30 dark:border-[#7DD3FC]/30 bg-[#F1F8FC] dark:bg-[#121F2A] text-[#0B5C8E] dark:text-[#7DD3FC] text-xs sm:text-sm font-semibold hover:opacity-90 active:scale-[0.98] transition-all flex items-center justify-center gap-1.5 whitespace-nowrap"
          >
            <Globe className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
            <span>رفع رابط / موقع</span>
          </button>

          <button
            type="button"
            onClick={() => openUploadModal('device')}
            aria-label="إضافة ملفات من الجهاز"
            className="min-h-[44px] flex-1 sm:flex-none sm:min-w-[160px] px-3 sm:px-5 rounded-2xl bg-[#156C36] text-white text-xs sm:text-sm font-semibold shadow-sm hover:bg-[#11572B] active:scale-[0.98] transition-all flex items-center justify-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
            <span>إضافة ملفات</span>
          </button>
        </div>
      </nav>

      {/* Batch Upload Flow Modal */}
      <UploadModal
        open={uploadOpen}
        categories={categories}
        initialCategoryId={selectedCategoryId}
        initialMode={uploadMode}
        onClose={() => setUploadOpen(false)}
        onOpenNewCategory={() => {
          setUploadOpen(false);
          setNewCategoryOpen(true);
        }}
        onUnsavedChange={handleUploadUnsavedChange}
        onSaveBatch={handleSaveBatch}
      />

      {/* New Custom Category Modal */}
      <NewCategoryModal
        open={newCategoryOpen}
        onClose={() => setNewCategoryOpen(false)}
        onCreate={handleCreateCategory}
      />

      {/* Backup & Restore Modal */}
      <BackupRestoreModal
        open={backupModalOpen}
        onClose={() => setBackupModalOpen(false)}
        onRestored={() => {
          void refreshHomeData();
          if (selectedCategoryId) {
            void refreshCategoryItems(selectedCategoryId);
          }
        }}
        onToast={showToast}
      />

      {/* Move to Another Section Modal from Home Search */}
      <MoveCategoryModal
        open={!!searchMovingItem}
        item={searchMovingItem}
        categories={categories}
        onClose={() => setSearchMovingItem(null)}
        onMove={handleMoveMedia}
      />

      {/* Delete Confirmation from Home Search */}
      <ConfirmDialog
        open={!!searchPendingDelete}
        title="تأكيد حذف المقطع من القسم"
        description={
          searchPendingDelete
            ? `سيتم حذف «${searchPendingDelete.title}» من قسمه مع الاحتفاظ بنسخة كاملة منه داخل الأرشيف للاسترجاع في أي وقت.`
            : ''
        }
        onConfirm={confirmDeleteFromSearch}
        onCancel={() => setSearchPendingDelete(null)}
        isBusy={searchDeleting}
      />

      {/* Non-intrusive Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-2xl bg-[#1C2420] dark:bg-stone-100 text-white dark:text-[#1C2420] text-xs sm:text-sm font-medium shadow-lg whitespace-nowrap"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}
