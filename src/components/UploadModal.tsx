import { ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  FileAudio,
  FileVideo,
  FolderPlus,
  Globe,
  Image as ImageIcon,
  Link2,
  Play,
  Plus,
  Save,
  Smartphone,
  Upload,
  X,
} from 'lucide-react';
import { Category, CATEGORY_THEMES, MediaType } from '../types/media';
import {
  generateMediaThumbnail,
  inferCategoryFromFilename,
  validatePickedFile,
} from '../lib/storage';
import { parseExternalMediaUrl } from '../lib/mediaLinks';
import { CategoryIcon } from './CategoryIcon';

export interface BatchUploadEntry {
  categoryId: string;
  mediaType: MediaType;
  title?: string;
  description?: string;
  file?: File;
  thumbnailDataUrl?: string;
  externalUrl?: string;
  sourcePlatform?: string;
}

interface PendingFilePreview {
  localId: string;
  file?: File;
  mediaType: MediaType;
  categoryId: string;
  customTitle: string;
  customDescription: string;
  thumbnailDataUrl?: string;
  externalUrl?: string;
  sourcePlatform?: string;
}

export type UploadModalMode = 'device' | 'link';

interface UploadModalProps {
  open: boolean;
  categories: Category[];
  initialCategoryId?: string | null;
  initialMode?: UploadModalMode;
  onClose: () => void;
  onOpenNewCategory: () => void;
  onUnsavedChange?: (hasUnsaved: boolean, isSaving: boolean) => void;
  onSaveBatch: (
    entries: BatchUploadEntry[],
    onProgress?: (done: number, total: number) => void,
    options?: { autoPlayFirst?: boolean },
  ) => Promise<void>;
}

const MEDIA_TYPES: Array<{
  type: MediaType;
  label: string;
  shortLabel: string;
  hint: string;
  accept: string;
  icon: typeof FileAudio;
}> = [
  {
    type: 'audio',
    label: 'ملفات صوتية',
    shortLabel: 'صوتيات',
    hint: 'اختر مقطعاً أو مجموعة مقاطع صوتية من ألبوم الهاتف أو الملفات',
    accept: 'audio/*,*/*',
    icon: FileAudio,
  },
  {
    type: 'video',
    label: 'مقاطع فيديو',
    shortLabel: 'فيديو',
    hint: 'اختر فيديو واحداً أو مجموعة فيديوهات من ألبوم الهاتف',
    accept: 'video/*,*/*',
    icon: FileVideo,
  },
  {
    type: 'image',
    label: 'صور وبطاقات',
    shortLabel: 'صور',
    hint: 'اختر صورة واحدة أو مجموعة صور من ألبوم الهاتف',
    accept: 'image/*,*/*',
    icon: ImageIcon,
  },
];

export function UploadModal({
  open,
  categories,
  initialCategoryId,
  initialMode = 'device',
  onClose,
  onOpenNewCategory,
  onUnsavedChange,
  onSaveBatch,
}: UploadModalProps) {
  const [mode, setMode] = useState<UploadModalMode>('device');
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('archive');
  const [selectedMediaType, setSelectedMediaType] = useState<MediaType | null>(null);
  const [pendingFiles, setPendingFiles] = useState<PendingFilePreview[]>([]);
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const thumbQueueTokenRef = useRef(0);

  // Link/Website import state
  const [urlInput, setUrlInput] = useState('');
  const [linkMediaType, setLinkMediaType] = useState<MediaType>('video');
  const [linkTitle, setLinkTitle] = useState('');
  const [linkDescription, setLinkDescription] = useState('');
  const [importingUrl, setImportingUrl] = useState(false);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);

  const TEXT_ONLY_IDS = useMemo(
    () => new Set(['reflections', 'adhkar_prayers', 'allah_names', 'quran_duas']),
    [],
  );

  const uploadableCategories = useMemo(
    () => categories.filter((c) => !TEXT_ONLY_IDS.has(c.id)),
    [categories, TEXT_ONLY_IDS],
  );

  useEffect(() => {
    if (open) {
      thumbQueueTokenRef.current += 1;
      setMode(initialMode);
      setStep(1);
      const safeInitial =
        initialCategoryId && !TEXT_ONLY_IDS.has(initialCategoryId)
          ? initialCategoryId
          : 'archive';
      setSelectedCategoryId(safeInitial);
      setSelectedMediaType(null);
      setPendingFiles([]);
      setError('');
      setSaving(false);
      setProgress(null);
      setUrlInput('');
      setLinkTitle('');
      setLinkDescription('');
      setLinkMediaType('video');
    }
  }, [open, initialCategoryId, initialMode]);

  const parsedUrlPreview = useMemo(() => {
    if (!urlInput.trim()) return null;
    return parseExternalMediaUrl(urlInput);
  }, [urlInput]);

  useEffect(() => {
    if (parsedUrlPreview?.valid) {
      setLinkMediaType(parsedUrlPreview.inferredMediaType);
    }
  }, [parsedUrlPreview?.valid, parsedUrlPreview?.inferredMediaType]);

  const hasUnsavedContent = open && (pendingFiles.length > 0 || urlInput.trim().length > 0);
  const isBusySaving = open && (saving || importingUrl);

  useEffect(() => {
    onUnsavedChange?.(hasUnsavedContent, isBusySaving);
  }, [onUnsavedChange, hasUnsavedContent, isBusySaving]);

  useEffect(() => {
    if (!open) {
      setConfirmDiscardOpen(false);
    }
  }, [open]);

  if (!open) return null;

  const requestClose = () => {
    if (saving || importingUrl) {
      setError('يرجى الانتظار حتى يكتمل تأكيد حفظ جميع الملفات قبل إغلاق النافذة.');
      return;
    }
    if (pendingFiles.length > 0) {
      setConfirmDiscardOpen(true);
      return;
    }
    onClose();
  };

  const selectedCategory =
    uploadableCategories.find((c) => c.id === selectedCategoryId) ||
    uploadableCategories[0] ||
    categories[0];
  const selectedTypeMeta = MEDIA_TYPES.find((m) => m.type === selectedMediaType);

  const handleCategorySelect = (catId: string) => {
    setSelectedCategoryId(catId);
    setError('');
    setStep(2);
  };

  const handleMediaTypeSelect = (type: MediaType) => {
    thumbQueueTokenRef.current += 1;
    setSelectedMediaType(type);
    setPendingFiles([]);
    setError('');
    setStep(3);
  };

  const handleFilesChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0 || !selectedMediaType) return;

    const filesArray = Array.from(fileList);
    e.target.value = '';
    setError('');

    const validEntries: PendingFilePreview[] = [];
    let skippedReason = '';

    for (let idx = 0; idx < filesArray.length; idx++) {
      const file = filesArray[idx];
      const check = validatePickedFile(file, selectedMediaType);
      if (!check.valid) {
        skippedReason = check.reason;
        continue;
      }
      const inferredCat = selectedCategoryId || 'archive';

      validEntries.push({
        localId: `pending_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        file,
        mediaType: selectedMediaType,
        categoryId: inferredCat,
        customTitle: '',
        customDescription: '',
      });
    }

    if (skippedReason) {
      setError(skippedReason);
    }

    if (validEntries.length === 0) return;

    setPendingFiles((prev) => [...prev, ...validEntries]);

    const token = ++thumbQueueTokenRef.current;
    for (const entry of validEntries) {
      if (thumbQueueTokenRef.current !== token || !entry.file) break;
      const thumb = await generateMediaThumbnail(entry.file, selectedMediaType);
      if (thumbQueueTokenRef.current !== token) break;
      if (thumb) {
        setPendingFiles((prev) =>
          prev.map((p) => (p.localId === entry.localId ? { ...p, thumbnailDataUrl: thumb } : p)),
        );
      }
    }
  };

  const handleRemovePending = (localId: string) => {
    setPendingFiles((prev) => prev.filter((p) => p.localId !== localId));
  };

  const buildEntryFromUrl = async (): Promise<BatchUploadEntry | null> => {
    const parsed = parseExternalMediaUrl(urlInput);
    if (!parsed.valid) {
      setError(
        'يرجى إدخال رابط صالح يبدأ بـ https:// أو اسم الموقع (مثل رابط يوتيوب، فيسبوك، ساوند كلاود، أو رابط MP3/MP4 مباشر).',
      );
      return null;
    }

    const chosenType = linkMediaType;
    const finalTitle = linkTitle.trim() || parsed.suggestedTitle;
    const finalDesc =
      linkDescription.trim() || `مصدر الرابط: ${parsed.platformLabel}`;

    const targetCategory = selectedCategoryId || 'archive';

    let downloadedFile: File | undefined;
    let thumbUrl = parsed.thumbnailUrl;

    // Try fetching direct media bytes if it's a direct file URL with CORS enabled
    if (parsed.isDirectMedia) {
      try {
        const controller = new AbortController();
        const timeoutId = window.setTimeout(() => controller.abort(), 5000);
        const res = await fetch(parsed.normalizedUrl, {
          mode: 'cors',
          signal: controller.signal,
        });
        window.clearTimeout(timeoutId);
        if (res.ok) {
          const blob = await res.blob();
          if (blob && blob.size > 32) {
            const ext = chosenType === 'audio' ? 'mp3' : chosenType === 'video' ? 'mp4' : 'jpg';
            downloadedFile = new File([blob], `${finalTitle}.${ext}`, {
              type: blob.type || undefined,
            });
          }
        }
      } catch {
        // Fallback smoothly to streaming via externalUrl
      }
    }

    return {
      categoryId: targetCategory,
      mediaType: chosenType,
      title: finalTitle,
      description: finalDesc,
      file: downloadedFile,
      thumbnailDataUrl: thumbUrl,
      externalUrl: parsed.normalizedUrl,
      sourcePlatform: parsed.platformLabel,
    };
  };

  const handleSaveLinkNow = async (autoPlayFirst: boolean) => {
    setError('');
    setImportingUrl(true);
    try {
      const entry = await buildEntryFromUrl();
      if (!entry) return;
      setSaving(true);
      await onSaveBatch([entry], undefined, { autoPlayFirst });
      onClose();
    } catch {
      setError('تعذر حفظ الرابط، يرجى التحقق من صحة الرابط والمحاولة مجدداً.');
    } finally {
      setImportingUrl(false);
      setSaving(false);
    }
  };

  const handleAddLinkToQueue = async () => {
    setError('');
    setImportingUrl(true);
    try {
      const entry = await buildEntryFromUrl();
      if (!entry) return;

      const preview: PendingFilePreview = {
        localId: `pending_url_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        file: entry.file,
        mediaType: entry.mediaType,
        categoryId: entry.categoryId,
        customTitle: entry.title || '',
        customDescription: entry.description || '',
        thumbnailDataUrl: entry.thumbnailDataUrl,
        externalUrl: entry.externalUrl,
        sourcePlatform: entry.sourcePlatform,
      };

      setPendingFiles((prev) => [...prev, preview]);
      setUrlInput('');
      setLinkTitle('');
      setLinkDescription('');
      if (mode === 'link') {
        setSelectedMediaType(entry.mediaType);
        setMode('device');
        setStep(3);
      }
    } finally {
      setImportingUrl(false);
    }
  };

  const handleItemCategoryChange = (localId: string, newCategoryId: string) => {
    setPendingFiles((prev) =>
      prev.map((p) => (p.localId === localId ? { ...p, categoryId: newCategoryId } : p)),
    );
  };

  const handleItemTitleChange = (localId: string, customTitle: string) => {
    setPendingFiles((prev) =>
      prev.map((p) => (p.localId === localId ? { ...p, customTitle } : p)),
    );
  };

  const handleItemDescriptionChange = (localId: string, customDescription: string) => {
    setPendingFiles((prev) =>
      prev.map((p) => (p.localId === localId ? { ...p, customDescription } : p)),
    );
  };

  const handleConfirmSave = async (autoPlayFirst = false) => {
    if (pendingFiles.length === 0) {
      setError('يرجى اختيار ملف أو إضافة رابط أولاً');
      return;
    }

    setSaving(true);
    setError('');
    setProgress({ done: 0, total: pendingFiles.length });

    try {
      const entries: BatchUploadEntry[] = pendingFiles.map((item) => ({
        categoryId: item.categoryId || selectedCategoryId || 'archive',
        mediaType: item.mediaType,
        title: item.customTitle.trim() || undefined,
        description: item.customDescription.trim() || undefined,
        file: item.file,
        thumbnailDataUrl: item.thumbnailDataUrl,
        externalUrl: item.externalUrl,
        sourcePlatform: item.sourcePlatform,
      }));
      await onSaveBatch(entries, (done, total) => setProgress({ done, total }), {
        autoPlayFirst,
      });
      onClose();
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      if (code === 'QUOTA_EXCEEDED') {
        setError('مساحة التخزين في المتصفح ممتلئة، يرجى حذف بعض المقاطع القديمة أو اختيار ملفات أصغر.');
      } else if (code === 'EMPTY_FILE' || code === 'FILE_READ_EMPTY') {
        setError('تعذر قراءة الملف المختار من ذاكرة الجهاز، يرجى اختيار ملف صالح.');
      } else if (code === 'SAVE_VERIFICATION_FAILED') {
        setError('لم يتم تأكيد حفظ أحد الملفات على الجهاز، يرجى المحاولة مرة أخرى قبل الخروج.');
      } else {
        setError('تعذر حفظ بعض الملفات، يرجى التأكد من صلاحية الملف وتوفر مساحة كافية.');
      }
    } finally {
      setSaving(false);
      setProgress(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="upload-flow-title"
    >
      <div className="w-full sm:max-w-2xl bg-white dark:bg-[#171F1B] rounded-t-3xl sm:rounded-3xl shadow-xl border border-stone-200/80 dark:border-stone-800 p-5 sm:p-6 pb-8 sm:pb-6 max-h-[92vh] overflow-y-auto">
        <div className="w-10 h-1.5 bg-stone-200 dark:bg-stone-700 rounded-full mx-auto mb-4 sm:hidden" />

        {/* Header */}
        <div className="flex items-center justify-between gap-3 pb-4 border-b border-stone-100 dark:border-stone-800">
          <div className="flex items-center gap-2.5 min-w-0">
            {mode === 'device' && step > 1 && (
              <button
                type="button"
                onClick={() => setStep((prev) => (prev === 3 ? 2 : 1))}
                aria-label="الخطوة السابقة"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors shrink-0"
              >
                <ArrowRight className="w-5 h-5" />
              </button>
            )}
            <div className="min-w-0">
              <h2
                id="upload-flow-title"
                className="text-lg sm:text-xl font-bold text-[#1C2420] dark:text-[#EDF2EE] truncate"
              >
                إضافة محتوى روحاني
              </h2>
              <p className="text-xs text-stone-500 dark:text-stone-400 tabular-nums mt-0.5">
                {mode === 'link'
                  ? 'استيراد مباشر من روابط يوتيوب وفيسبوك والمواقع المختلفة'
                  : step === 1
                    ? 'الخطوة ١ من ٣ · اختر القسم المناسب لحفظ الملفات'
                    : step === 2
                      ? `الخطوة ٢ من ٣ · القسم: ${selectedCategory?.name ?? ''}`
                      : `الخطوة ٣ من ٣ · ${selectedCategory?.name ?? ''} / ${selectedTypeMeta?.label ?? ''}`}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={requestClose}
            disabled={saving || importingUrl}
            aria-label="إغلاق"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-stone-500 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800 hover:text-stone-800 dark:hover:text-stone-200 transition-colors shrink-0 disabled:opacity-40"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {confirmDiscardOpen && (
          <div className="mt-3 p-3.5 rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs sm:text-sm font-medium text-amber-900 dark:text-amber-200 leading-relaxed">
              لديك ({pendingFiles.length}) ملف لم يُحفظ بعد. هل تريد العودة لإكمال الحفظ أم الإغلاق وتجاهلها؟
            </p>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setConfirmDiscardOpen(false)}
                className="min-h-[38px] px-3.5 rounded-xl bg-[#156C36] text-white text-xs font-semibold hover:bg-[#11572B] transition-colors whitespace-nowrap"
              >
                العودة للحفظ
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmDiscardOpen(false);
                  onClose();
                }}
                className="min-h-[38px] px-3 rounded-xl border border-amber-300 dark:border-amber-700 bg-white dark:bg-[#1E2823] text-amber-900 dark:text-amber-200 text-xs font-medium hover:bg-amber-100/70 dark:hover:bg-amber-900/40 transition-colors whitespace-nowrap"
              >
                إغلاق بدون حفظ
              </button>
            </div>
          </div>
        )}

        {/* Always-Visible Mode Switcher: Device Files vs Links & Websites */}
        <div
          className="mt-4 grid grid-cols-2 gap-2 p-1.5 rounded-2xl bg-stone-100 dark:bg-[#111714]"
          role="tablist"
          aria-label="طريقة الإضافة"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'device'}
            onClick={() => {
              setMode('device');
              setError('');
            }}
            className={`min-h-[44px] px-3 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-all ${
              mode === 'device'
                ? 'bg-white dark:bg-[#1E2823] text-[#156C36] dark:text-[#6EE79D] shadow-xs'
                : 'text-stone-600 dark:text-stone-400 hover:text-[#1C2420] dark:hover:text-stone-200'
            }`}
          >
            <Smartphone className="w-4 h-4 shrink-0" />
            <span>ملفات من الهاتف / الجهاز</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={mode === 'link'}
            onClick={() => {
              setMode('link');
              setError('');
            }}
            className={`min-h-[44px] px-3 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-all ${
              mode === 'link'
                ? 'bg-white dark:bg-[#1E2823] text-[#0B5C8E] dark:text-[#7DD3FC] shadow-xs'
                : 'text-stone-600 dark:text-stone-400 hover:text-[#1C2420] dark:hover:text-stone-200'
            }`}
          >
            <Globe className="w-4 h-4 shrink-0" />
            <span>روابط ومواقع (فيسبوك / يوتيوب)</span>
          </button>
        </div>

        {/* MODE 2: Dedicated Links & Websites Screen */}
        {mode === 'link' ? (
          <div className="mt-5 space-y-4">
            <div className="p-4 rounded-2xl border border-[#CCE3F2] dark:border-[#233B4F] bg-[#F1F8FC] dark:bg-[#121F2A] space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 text-sm font-bold text-[#0B5C8E] dark:text-[#7DD3FC]">
                  <Link2 className="w-4 h-4" />
                  <span>الصق رابط المقطع أو الموقع</span>
                </div>
                <span className="text-[11px] text-stone-600 dark:text-stone-300">
                  يدعم: يوتيوب · فيسبوك · ساوند كلاود · روابط MP3 / MP4 / الصور
                </span>
              </div>

              <input
                type="url"
                dir="ltr"
                value={urlInput}
                onChange={(e) => {
                  setUrlInput(e.target.value);
                  if (error) setError('');
                }}
                placeholder="https://www.youtube.com/watch?v=... أو رابط فيسبوك أو ملف صوتي"
                aria-label="رابط المقطع أو الموقع"
                className="w-full min-h-[48px] px-4 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#111714] text-sm text-[#1C2420] dark:text-[#EDF2EE] placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-[#0B5C8E]/30"
              />

              {parsedUrlPreview?.valid && (
                <div className="flex items-center gap-2 text-xs text-[#156C36] dark:text-[#6EE79D] font-medium">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>تم التعرف على المصدر: {parsedUrlPreview.platformLabel}</span>
                </div>
              )}
            </div>

            {/* Category & Media Type Selection */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="link-category-select"
                  className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5"
                >
                  حفظ في قسم
                </label>
                <select
                  id="link-category-select"
                  value={selectedCategoryId}
                  onChange={(e) => setSelectedCategoryId(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#FAFBF9] dark:bg-[#111714] text-sm font-medium text-[#1C2420] dark:text-[#EDF2EE] focus:outline-none focus:ring-2 focus:ring-[#15803D]/30"
                >
                  {uploadableCategories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <span className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5">
                  نوع المقطع
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {MEDIA_TYPES.map((mt) => {
                    const Icon = mt.icon;
                    const active = linkMediaType === mt.type;
                    return (
                      <button
                        key={mt.type}
                        type="button"
                        onClick={() => setLinkMediaType(mt.type)}
                        className={`min-h-[44px] px-2 rounded-xl border text-xs font-medium flex items-center justify-center gap-1 transition-colors ${
                          active
                            ? 'bg-[#156C36] text-white border-transparent'
                            : 'bg-[#FAFBF9] dark:bg-[#1E2823] border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span>{mt.shortLabel}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Optional Custom Title & Notes */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={linkTitle}
                onChange={(e) => setLinkTitle(e.target.value)}
                placeholder="عنوان المقطع (اختياري)"
                aria-label="عنوان المقطع"
                maxLength={60}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#FAFBF9] dark:bg-[#111714] text-xs sm:text-sm text-[#1C2420] dark:text-[#EDF2EE] placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-[#15803D]/30"
              />
              <input
                type="text"
                value={linkDescription}
                onChange={(e) => setLinkDescription(e.target.value)}
                placeholder="معلومة أو وصف مختصر (اختياري)"
                aria-label="وصف المقطع"
                maxLength={120}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#FAFBF9] dark:bg-[#111714] text-xs sm:text-sm text-[#1C2420] dark:text-[#EDF2EE] placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-[#15803D]/30"
              />
            </div>

            {error && (
              <p className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-xl px-3.5 py-2.5">
                {error}
              </p>
            )}

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => handleSaveLinkNow(true)}
                disabled={saving || importingUrl || !urlInput.trim()}
                className="flex-1 min-h-[48px] px-5 py-2.5 rounded-xl bg-[#156C36] text-white text-sm font-semibold hover:bg-[#11572B] active:scale-[0.98] transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                <Play className="w-4 h-4" />
                <span>{saving || importingUrl ? 'جارٍ الحفظ...' : 'حفظ وتشغيل مباشر'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleSaveLinkNow(false)}
                disabled={saving || importingUrl || !urlInput.trim()}
                className="min-h-[48px] px-4 py-2.5 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#1E2823] text-stone-700 dark:text-stone-200 text-sm font-medium hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors disabled:opacity-50 flex items-center justify-center gap-2 whitespace-nowrap"
              >
                <Save className="w-4 h-4" />
                <span>حفظ في القسم فقط</span>
              </button>

              <button
                type="button"
                onClick={handleAddLinkToQueue}
                disabled={saving || importingUrl || !urlInput.trim()}
                className="min-h-[48px] px-3.5 py-2.5 rounded-xl border border-dashed border-stone-300 dark:border-stone-700 text-stone-600 dark:text-stone-300 text-xs font-medium hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors disabled:opacity-50 flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>إضافة للقائمة</span>
              </button>
            </div>
          </div>
        ) : (
          /* MODE 1: Device & Album Files (3-step flow) */
          <>
            {/* Step Indicator Bar */}
            <div className="grid grid-cols-3 gap-2 mt-4" aria-hidden="true">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className={`h-1.5 rounded-full transition-colors ${
                    step >= n ? 'bg-[#156C36] dark:bg-[#22A855]' : 'bg-stone-200 dark:bg-stone-700'
                  }`}
                />
              ))}
            </div>

            {/* Step 1: Choose Category */}
            {step === 1 && (
              <div className="mt-5">
                <p className="text-sm font-medium text-[#1C2420] dark:text-[#EDF2EE] mb-3">
                  في أي قسم تود حفظ هذه الملفات؟
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {uploadableCategories.map((cat) => {
                    const theme = CATEGORY_THEMES[cat.color];
                    const isPreselected = selectedCategoryId === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => handleCategorySelect(cat.id)}
                        className={`min-h-[68px] p-3 rounded-2xl border text-right flex items-center gap-3 transition-all active:scale-[0.98] ${
                          isPreselected
                            ? `${theme.cardBg} ${theme.cardBorder} ring-2 ring-[#156C36]/30`
                            : 'bg-[#FAFBF9] dark:bg-[#1E2823] border-stone-200/90 dark:border-stone-700/80 hover:border-stone-300 dark:hover:border-stone-600'
                        }`}
                      >
                        <CategoryIcon category={cat} size="sm" />
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-semibold text-[#1C2420] dark:text-[#EDF2EE] truncate">
                            {cat.name}
                          </div>
                          <div className="text-xs text-stone-500 dark:text-stone-400 truncate mt-0.5">
                            {cat.subtitle}
                          </div>
                        </div>
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    onClick={onOpenNewCategory}
                    className="min-h-[68px] p-3 rounded-2xl border border-dashed border-stone-300 dark:border-stone-700 bg-stone-50/70 dark:bg-[#141A17] hover:bg-stone-100/80 dark:hover:bg-[#1C2420] text-right flex items-center gap-3 transition-colors"
                  >
                    <div className="w-12 h-12 rounded-xl bg-white dark:bg-[#1E2823] border border-stone-200 dark:border-stone-700 flex items-center justify-center text-stone-600 dark:text-stone-300 shrink-0">
                      <FolderPlus className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#1C2420] dark:text-[#EDF2EE]">
                        إضافة قسم جديد
                      </div>
                      <div className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                        أنشئ قسماً مخصصاً
                      </div>
                    </div>
                  </button>
                </div>
              </div>
            )}

            {/* Step 2: Select Media Type */}
            {step === 2 && (
              <div className="mt-5 space-y-3">
                <p className="text-sm font-medium text-[#1C2420] dark:text-[#EDF2EE] mb-3">
                  اختر نوع الوسائط التي تود إضافتها من جهازك
                </p>

                {MEDIA_TYPES.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.type}
                      type="button"
                      onClick={() => handleMediaTypeSelect(item.type)}
                      className="w-full min-h-[72px] p-4 rounded-2xl border border-stone-200 dark:border-stone-700 bg-[#FAFBF9] dark:bg-[#1E2823] hover:bg-[#F2F9F4] dark:hover:bg-[#14261B] hover:border-[#CFE7D6] dark:hover:border-[#244230] text-right flex items-center gap-4 transition-all active:scale-[0.99]"
                    >
                      <div className="w-12 h-12 rounded-xl bg-white dark:bg-[#111714] border border-stone-200/80 dark:border-stone-700 text-[#156C36] dark:text-[#6EE79D] flex items-center justify-center shrink-0">
                        <Icon className="w-6 h-6" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-base font-semibold text-[#1C2420] dark:text-[#EDF2EE]">
                          {item.label}
                        </div>
                        <div className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                          {item.hint}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Step 3: Pick Single or Multiple Files & Optional Link Addition */}
            {step === 3 && (
              <div className="mt-5 space-y-4">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={selectedTypeMeta?.accept || '*/*'}
                  multiple
                  onChange={handleFilesChange}
                  className="hidden"
                />

                {pendingFiles.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full p-6 rounded-2xl border-2 border-dashed border-stone-300 dark:border-stone-700 bg-[#FAFBF9] dark:bg-[#141A17] hover:bg-[#F2F9F4] dark:hover:bg-[#132219] hover:border-[#156C36]/40 transition-colors flex flex-col items-center justify-center text-center gap-2.5 min-h-[150px]"
                  >
                    <div className="w-12 h-12 rounded-2xl bg-white dark:bg-[#1E2823] border border-stone-200 dark:border-stone-700 text-[#156C36] dark:text-[#6EE79D] flex items-center justify-center shadow-xs">
                      <Upload className="w-6 h-6" />
                    </div>
                    <div className="space-y-1">
                      <div className="text-sm font-semibold text-[#1C2420] dark:text-[#EDF2EE]">
                        اختر ملفات من ألبوم الهاتف أو جهازك
                      </div>
                      <div className="text-xs text-stone-500 dark:text-stone-400">
                        صوتيات، فيديوهات، صور، ومقاطع متنوعة (يمكنك اختيار أكثر من ملف)
                      </div>
                    </div>
                  </button>
                ) : (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-xs sm:text-sm font-medium text-[#1C2420] dark:text-[#EDF2EE] tabular-nums">
                        تم تجهيز {pendingFiles.length} {pendingFiles.length === 1 ? 'مقطع' : 'مقاطع'}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setMode('link')}
                          disabled={saving}
                          className="min-h-[40px] px-3 py-1.5 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#1E2823] text-xs font-medium text-[#0B5C8E] dark:text-[#7DD3FC] hover:bg-[#F1F8FC] dark:hover:bg-[#121F2A] transition-colors flex items-center gap-1.5"
                        >
                          <Link2 className="w-3.5 h-3.5" />
                          <span>إضافة رابط</span>
                        </button>

                        {selectedTypeMeta && (
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            disabled={saving}
                            className="min-h-[40px] px-3 py-1.5 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#1E2823] text-xs font-medium text-[#156C36] dark:text-[#6EE79D] hover:bg-[#F2F9F4] dark:hover:bg-[#132219] transition-colors flex items-center gap-1.5"
                          >
                            <Plus className="w-4 h-4" />
                            <span>إضافة ملفات</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[42vh] overflow-y-auto p-0.5">
                      {pendingFiles.map((item) => {
                        const itemCat =
                          uploadableCategories.find((c) => c.id === item.categoryId) ??
                          selectedCategory;
                        const itemTheme = CATEGORY_THEMES[itemCat?.color ?? 'green'];

                        return (
                          <div
                            key={item.localId}
                            className="rounded-2xl border border-stone-200 dark:border-stone-700 bg-[#FAFBF9] dark:bg-[#1E2823] overflow-hidden flex flex-col p-3 gap-3"
                          >
                            <div className="flex items-center gap-3">
                              <div
                                className={`relative w-14 h-14 rounded-xl ${itemTheme.iconBg} flex items-center justify-center overflow-hidden shrink-0`}
                              >
                                {item.thumbnailDataUrl ? (
                                  <img
                                    src={item.thumbnailDataUrl}
                                    alt="معاينة"
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover"
                                  />
                                ) : item.externalUrl ? (
                                  <Globe className={`w-6 h-6 ${itemTheme.accentText}`} />
                                ) : itemCat ? (
                                  <CategoryIcon category={itemCat} size="sm" />
                                ) : (
                                  <FileAudio className="w-6 h-6 text-stone-400" />
                                )}
                              </div>

                              <div className="min-w-0 flex-1 space-y-1">
                                <select
                                  aria-label="القسم المخصص للمقطع"
                                  value={item.categoryId}
                                  disabled={saving}
                                  onChange={(e) =>
                                    handleItemCategoryChange(item.localId, e.target.value)
                                  }
                                  className="w-full min-h-[36px] px-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-[#F9FAF8] dark:bg-[#111714] text-xs font-medium text-[#1C2420] dark:text-[#EDF2EE] focus:outline-none focus:ring-2 focus:ring-[#15803D]/30"
                                >
                                  {uploadableCategories.map((cat) => (
                                    <option key={cat.id} value={cat.id}>
                                      {cat.name}
                                    </option>
                                  ))}
                                </select>
                                {item.sourcePlatform && (
                                  <div className="text-[11px] text-[#0B5C8E] dark:text-[#7DD3FC] truncate">
                                    مصدر: {item.sourcePlatform}
                                  </div>
                                )}
                              </div>

                              <button
                                type="button"
                                onClick={() => handleRemovePending(item.localId)}
                                disabled={saving}
                                aria-label="إزالة من القائمة"
                                className="w-8 h-8 rounded-full bg-stone-200 dark:bg-stone-700 text-stone-700 dark:text-stone-200 hover:bg-red-700 hover:text-white flex items-center justify-center transition-colors shrink-0"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </div>

                            <div className="space-y-2">
                              <input
                                type="text"
                                value={item.customTitle}
                                disabled={saving}
                                onChange={(e) =>
                                  handleItemTitleChange(item.localId, e.target.value)
                                }
                                placeholder="عنوان المقطع (اختياري)"
                                aria-label="عنوان المقطع"
                                maxLength={60}
                                className="w-full min-h-[38px] px-3 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#111714] text-xs text-[#1C2420] dark:text-[#EDF2EE] placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:outline-none focus:ring-2 focus:ring-[#15803D]/30"
                              />

                              <input
                                type="text"
                                value={item.customDescription}
                                disabled={saving}
                                onChange={(e) =>
                                  handleItemDescriptionChange(item.localId, e.target.value)
                                }
                                placeholder="معلومة أو وصف عن المقطع لتسهيل البحث لاحقاً..."
                                aria-label="معلومة أو وصف عن المقطع"
                                maxLength={120}
                                className="w-full min-h-[38px] px-3 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#111714] text-xs text-[#1C2420] dark:text-[#EDF2EE] placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:outline-none focus:ring-2 focus:ring-[#15803D]/30"
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {progress && (
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs text-stone-600 dark:text-stone-300 tabular-nums">
                      <span>جارٍ الحفظ الدائم مع المعلومات...</span>
                      <span>
                        {progress.done} / {progress.total}
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-stone-200 dark:bg-stone-700 overflow-hidden">
                      <div
                        className="h-full bg-[#156C36] dark:bg-[#22A855] transition-all duration-150"
                        style={{
                          width: `${Math.round((progress.done / Math.max(1, progress.total)) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>
                )}

                {error && (
                  <p className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-xl px-3.5 py-2.5">
                    {error}
                  </p>
                )}

                <div className="flex items-center gap-2.5 pt-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setStep(2)}
                    disabled={saving}
                    className="min-h-[46px] px-4 py-2.5 rounded-xl border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 text-sm font-medium hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors whitespace-nowrap"
                  >
                    رجوع
                  </button>
                  <button
                    type="button"
                    onClick={() => handleConfirmSave(true)}
                    disabled={pendingFiles.length === 0 || saving}
                    className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-[#156C36] text-white text-sm font-medium hover:bg-[#11572B] active:scale-[0.98] transition-all whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                  >
                    <Play className="w-4 h-4" />
                    <span>
                      {saving
                        ? 'جارٍ الحفظ...'
                        : `حفظ وتشغيل مباشر ${pendingFiles.length > 1 ? `(${pendingFiles.length})` : ''}`}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleConfirmSave(false)}
                    disabled={pendingFiles.length === 0 || saving}
                    className="min-h-[46px] px-4 py-2.5 rounded-xl border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 text-sm font-medium hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors whitespace-nowrap disabled:opacity-50 flex items-center justify-center gap-1.5"
                  >
                    <Save className="w-4 h-4" />
                    <span>حفظ فقط</span>
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
