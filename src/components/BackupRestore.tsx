import { useRef, useState } from 'react';
import { Database, Download, RefreshCw, X } from 'lucide-react';
import {
  getAllArchiveItems,
  getAllCategories,
  getAllMediaItems,
  recoverAllLocalData,
  restoreArchivedFiles,
  saveMediaFile,
} from '../lib/storage';

interface BackupRestoreModalProps {
  open: boolean;
  onClose: () => void;
  onRestored: () => void;
  onToast: (msg: string) => void;
}

export function BackupRestoreModal({
  open,
  onClose,
  onRestored,
  onToast,
}: BackupRestoreModalProps) {
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!open) return null;

  const handleExportBackup = async () => {
    setExporting(true);
    try {
      const [cats, mediaItems, archiveItems] = await Promise.all([
        getAllCategories(),
        getAllMediaItems(),
        getAllArchiveItems(),
      ]);

      // Merge active media and Archive backup so nothing is missed
      const mergedMap = new Map<string, typeof mediaItems[number]>();
      for (const item of archiveItems) mergedMap.set(item.id, item);
      for (const item of mediaItems) mergedMap.set(item.id, item);
      const allUnique = Array.from(mergedMap.values());

      // Serialize media blobs to base64 data URLs for robust JSON export
      const serializedItems = await Promise.all(
        allUnique.map(async (item) => {
          let dataUrl = '';
          try {
            if (item.blob instanceof Blob && item.blob.size > 0) {
              dataUrl = await new Promise<string>((resolve) => {
                const reader = new FileReader();
                reader.onload = () => resolve((reader.result as string) || '');
                reader.onerror = () => resolve('');
                reader.readAsDataURL(item.blob);
              });
            }
          } catch {
            // ignore
          }
          return {
            id: item.id,
            categoryId: item.categoryId,
            originalCategoryId: item.originalCategoryId || item.categoryId,
            originalCategoryName: item.originalCategoryName,
            mediaType: item.mediaType,
            title: item.title,
            description: item.description,
            fileName: item.fileName,
            mimeType: item.mimeType,
            size: item.size,
            duration: item.duration,
            thumbnailDataUrl: item.thumbnailDataUrl,
            externalUrl: item.externalUrl,
            sourcePlatform: item.sourcePlatform,
            base64Data: dataUrl,
            createdAt: item.createdAt,
          };
        }),
      );

      const backupPayload = {
        version: 2,
        appName: 'raha_spiritual_media_backup',
        createdAt: Date.now(),
        categories: cats.filter((c) => !c.isDefault),
        mediaItems: serializedItems,
      };

      const jsonStr = JSON.stringify(backupPayload, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `raha_spiritual_backup_${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      onToast(`تم تصدير نسخة احتياطية كاملة (${serializedItems.length} مقطع) بنجاح`);
    } catch {
      onToast('تعذر تصدير النسخة الاحتياطية');
    } finally {
      setExporting(false);
    }
  };

  const handleFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    setImporting(true);
    try {
      const text = await file.text();
      const data = JSON.parse(text);

      if (!data || !Array.isArray(data.mediaItems)) {
        throw new Error('INVALID_FORMAT');
      }

      let restoredCount = 0;
      for (const rec of data.mediaItems) {
        if (!rec || !rec.mediaType) continue;
        const hasBinary = typeof rec.base64Data === 'string' && rec.base64Data.length > 0;
        const hasLink = typeof rec.externalUrl === 'string' && rec.externalUrl.trim().length > 0;
        if (!hasBinary && !hasLink) continue;

        try {
          let restoredFile: File | undefined;
          if (hasBinary) {
            const res = await fetch(rec.base64Data);
            const blob = await res.blob();
            restoredFile = new File([blob], rec.fileName || 'restored_media', {
              type: rec.mimeType || blob.type,
            });
          }

          await saveMediaFile({
            id: typeof rec.id === 'string' ? rec.id : undefined,
            categoryId: rec.originalCategoryId || rec.categoryId || 'remembrances',
            mediaType: rec.mediaType,
            title: rec.title,
            description: rec.description,
            file: restoredFile,
            thumbnailDataUrl: rec.thumbnailDataUrl,
            externalUrl: hasLink ? rec.externalUrl.trim() : undefined,
            sourcePlatform: rec.sourcePlatform,
          });
          restoredCount++;
        } catch {
          // Skip invalid item
        }
      }

      onToast(`تمت استعادة عدد (${restoredCount}) من الملفات والروابط بنجاح`);
      onRestored();
      onClose();
    } catch {
      onToast('ملف النسخة الاحتياطية غير صالح أو تالف');
    } finally {
      setImporting(false);
    }
  };

  const handleRestoreFromArchive = async () => {
    setImporting(true);
    try {
      const localRec = await recoverAllLocalData();
      const res = await restoreArchivedFiles();
      const totalRecovered =
        localRec.recoveredFromArchive +
        localRec.recoveredFromMirror +
        localRec.recoveredFromOtherDbs +
        res.restoredCount;

      if (totalRecovered > 0) {
        onToast(`تم استرجاع عدد (${totalRecovered}) ملفاً إلى أقسامها الأصلية بنجاح`);
        onRestored();
        onClose();
      } else if (res.totalArchived > 0) {
        onToast(`جميع الملفات المحفوظة (${res.totalArchived}) موجودة بالفعل في أقسامها الأصلية`);
      } else {
        onToast('لا توجد ملفات سابقة محفوظة في أرشيف هذا المتصفح حالياً');
      }
    } catch {
      onToast('تعذر استعادة الملفات من الأرشيف');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="backup-restore-title"
    >
      <div className="w-full sm:max-w-md bg-white dark:bg-[#171F1B] rounded-t-3xl sm:rounded-3xl shadow-xl border border-stone-200/80 dark:border-stone-800 p-6 pb-8 sm:pb-6">
        <div className="w-10 h-1.5 bg-stone-200 dark:bg-stone-700 rounded-full mx-auto mb-5 sm:hidden" />

        <div className="flex items-center justify-between gap-4 pb-4 border-b border-stone-100 dark:border-stone-800">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[#F2F9F4] dark:bg-[#132219] text-[#156C36] dark:text-[#6EE79D] flex items-center justify-center shrink-0">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <h2
                id="backup-restore-title"
                className="text-lg font-bold text-[#1C2420] dark:text-[#EDF2EE]"
              >
                النسخ الاحتياطي والأرشيف
              </h2>
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                استعادة جميع ما تم تحميله وحفظه بأمان
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={exporting || importing}
            aria-label="إغلاق"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-stone-500 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-5 space-y-3">
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            onChange={handleFileImport}
            className="hidden"
          />

          <button
            type="button"
            onClick={handleRestoreFromArchive}
            disabled={exporting || importing}
            className="w-full min-h-[52px] px-4 py-3 rounded-2xl border border-[#156C36]/30 dark:border-[#6EE79D]/30 bg-[#F2F9F4] dark:bg-[#132219] text-[#156C36] dark:text-[#6EE79D] hover:opacity-90 transition-all flex items-center justify-between text-sm font-semibold shadow-xs disabled:opacity-50"
          >
            <div className="flex items-center gap-3">
              <RefreshCw className="w-5 h-5" />
              <span>استعادة من أرشيف التطبيق التلقائي</span>
            </div>
            <span className="text-xs opacity-80 font-normal">أرشيف داخلي</span>
          </button>

          <button
            type="button"
            onClick={handleExportBackup}
            disabled={exporting || importing}
            className="w-full min-h-[52px] px-4 py-3 rounded-2xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#1E2823] text-stone-800 dark:text-stone-100 hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors flex items-center justify-between text-sm font-semibold shadow-xs disabled:opacity-50"
          >
            <div className="flex items-center gap-3">
              <Download className="w-5 h-5 text-[#156C36] dark:text-[#6EE79D]" />
              <span>تصدير نسخة احتياطية</span>
            </div>
            <span className="text-xs text-stone-500 font-normal">JSON</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={exporting || importing}
            className="w-full min-h-[52px] px-4 py-3 rounded-2xl bg-[#156C36] text-white hover:bg-[#11572B] transition-all flex items-center justify-between text-sm font-semibold shadow-sm active:scale-[0.98] disabled:opacity-50"
          >
            <div className="flex items-center gap-3">
              <RefreshCw className={`w-5 h-5 ${importing ? 'animate-spin' : ''}`} />
              <span>{importing ? 'جارٍ الاستعادة...' : 'استعادة ملف نسخة احتياطية'}</span>
            </div>
            <span className="text-xs opacity-80 font-normal">ملف JSON</span>
          </button>

          <p className="text-xs text-stone-500 dark:text-stone-400 leading-relaxed pt-1 text-center">
            تضمن لك هذه الميزة استعادة كافة الملفات والصوتيات والفيديوهات المحفوظة حتى عند إفراغ الأقسام أو تغيير الجهاز.
          </p>
        </div>
      </div>
    </div>
  );
}
