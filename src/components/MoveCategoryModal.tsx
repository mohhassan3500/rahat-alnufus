import { useState } from 'react';
import { ArrowLeftRight, X } from 'lucide-react';
import { Category, CATEGORY_THEMES, MediaItem } from '../types/media';
import { CategoryIcon } from './CategoryIcon';

interface MoveCategoryModalProps {
  open: boolean;
  item: MediaItem | null;
  categories: Category[];
  onClose: () => void;
  onMove: (mediaId: string, targetCategoryId: string) => Promise<void>;
}

export function MoveCategoryModal({
  open,
  item,
  categories,
  onClose,
  onMove,
}: MoveCategoryModalProps) {
  const [moving, setMoving] = useState(false);

  if (!open || !item) return null;

  const destinationCategories = categories.filter(
    (c) =>
      c.id !== item.categoryId &&
      c.id !== 'archive' &&
      c.id !== 'reflections' &&
      c.id !== 'adhkar_prayers' &&
      c.id !== 'allah_names' &&
      c.id !== 'quran_duas',
  );

  const handleSelectTarget = async (targetCategoryId: string) => {
    if (moving) return;
    setMoving(true);
    try {
      await onMove(item.id, targetCategoryId);
      onClose();
    } finally {
      setMoving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="move-category-title"
    >
      <div className="w-full sm:max-w-lg bg-white dark:bg-[#171F1B] rounded-t-3xl sm:rounded-3xl shadow-xl border border-stone-200/80 dark:border-stone-800 p-5 sm:p-6 pb-8 sm:pb-6 max-h-[88vh] overflow-y-auto">
        <div className="w-10 h-1.5 bg-stone-200 dark:bg-stone-700 rounded-full mx-auto mb-4 sm:hidden" />

        <div className="flex items-center justify-between gap-3 pb-4 border-b border-stone-100 dark:border-stone-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#F2F9F4] dark:bg-[#132219] text-[#156C36] dark:text-[#6EE79D] flex items-center justify-center shrink-0">
              <ArrowLeftRight className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="move-category-title"
                className="text-lg font-bold text-[#1C2420] dark:text-[#EDF2EE] truncate"
              >
                تحويل المقطع إلى قسم آخر
              </h2>
              <p className="text-xs text-stone-500 dark:text-stone-400 truncate mt-0.5">
                اختر القسم الذي تود نقل المقطع إليه
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={moving}
            aria-label="إغلاق"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-stone-500 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
          {destinationCategories.map((cat) => {
            const theme = CATEGORY_THEMES[cat.color];
            return (
              <button
                key={cat.id}
                type="button"
                disabled={moving}
                onClick={() => handleSelectTarget(cat.id)}
                className={`min-h-[68px] p-3 rounded-2xl border text-right flex items-center gap-3 transition-all active:scale-[0.98] ${theme.cardBg} ${theme.cardBorder} hover:shadow-sm disabled:opacity-60`}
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
        </div>
      </div>
    </div>
  );
}
