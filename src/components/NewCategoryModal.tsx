import { FormEvent, useState } from 'react';
import { Check, X } from 'lucide-react';
import { CATEGORY_THEMES, CategoryColorKey } from '../types/media';

interface NewCategoryModalProps {
  open: boolean;
  onClose: () => void;
  onCreate: (name: string, subtitle: string, color: CategoryColorKey) => Promise<void>;
}

const CUSTOM_COLOR_CHOICES: CategoryColorKey[] = [
  'teal',
  'rose',
  'indigo',
  'olive',
  'green',
  'blue',
  'purple',
  'orange',
];

export function NewCategoryModal({ open, onClose, onCreate }: NewCategoryModalProps) {
  const [name, setName] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [color, setColor] = useState<CategoryColorKey>('teal');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('يرجى كتابة اسم القسم');
      return;
    }

    setError('');
    setSubmitting(true);
    try {
      await onCreate(trimmed, subtitle.trim(), color);
      setName('');
      setSubtitle('');
      setColor('teal');
      onClose();
    } catch {
      setError('حدث خطأ أثناء إنشاء القسم، حاول مرة أخرى');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-cat-title"
    >
      <div className="w-full sm:max-w-lg bg-white dark:bg-[#171F1B] rounded-t-3xl sm:rounded-3xl shadow-xl border border-stone-200/80 dark:border-stone-800 p-6 pb-8 sm:pb-6 max-h-[90vh] overflow-y-auto">
        <div className="w-10 h-1.5 bg-stone-200 dark:bg-stone-700 rounded-full mx-auto mb-4 sm:hidden" />

        <div className="flex items-center justify-between gap-4 pb-4 border-b border-stone-100 dark:border-stone-800">
          <div>
            <h2 id="new-cat-title" className="text-xl font-bold text-[#1C2420] dark:text-[#EDF2EE]">
              إضافة قسم جديد
            </h2>
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
              أنشئ قسماً خاصاً لترتيب صوتياتك ومقاطعك الروحانية
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-stone-500 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800 hover:text-stone-800 dark:hover:text-stone-200 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-5">
          <div>
            <label
              htmlFor="cat-name"
              className="block text-sm font-medium text-[#1C2420] dark:text-[#EDF2EE] mb-1.5"
            >
              اسم القسم
            </label>
            <input
              id="cat-name"
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError('');
              }}
              placeholder="مثال: تلاوات خاشعة، رقية شرعية، سيرة..."
              maxLength={40}
              className="w-full min-h-[46px] px-4 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#F9FAF8] dark:bg-[#111714] text-sm text-[#1C2420] dark:text-[#EDF2EE] placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:outline-none focus:ring-2 focus:ring-[#15803D]/30 focus:border-[#15803D]"
            />
          </div>

          <div>
            <label
              htmlFor="cat-subtitle"
              className="block text-sm font-medium text-[#1C2420] dark:text-[#EDF2EE] mb-1.5"
            >
              وصف مختصر (اختياري)
            </label>
            <input
              id="cat-subtitle"
              type="text"
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
              placeholder="وصف بسيط لمحتوى هذا القسم"
              maxLength={65}
              className="w-full min-h-[46px] px-4 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#F9FAF8] dark:bg-[#111714] text-sm text-[#1C2420] dark:text-[#EDF2EE] placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:outline-none focus:ring-2 focus:ring-[#15803D]/30 focus:border-[#15803D]"
            />
          </div>

          <div>
            <span className="block text-sm font-medium text-[#1C2420] dark:text-[#EDF2EE] mb-2.5">
              اختر لون القسم
            </span>
            <div className="grid grid-cols-4 gap-2.5">
              {CUSTOM_COLOR_CHOICES.map((key) => {
                const theme = CATEGORY_THEMES[key];
                const selected = color === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setColor(key)}
                    className={`min-h-[48px] px-2.5 py-2 rounded-xl border flex items-center justify-center gap-2 text-xs font-medium transition-all ${
                      selected
                        ? `${theme.cardBg} ${theme.cardBorder} ${theme.accentText} ring-2 ring-offset-1 ring-current`
                        : 'bg-white dark:bg-[#1E2823] border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-800'
                    }`}
                  >
                    <span
                      className="w-4 h-4 rounded-full shrink-0 flex items-center justify-center text-white"
                      style={{ backgroundColor: theme.swatchHex }}
                    >
                      {selected && <Check className="w-2.5 h-2.5" />}
                    </span>
                    <span className="truncate">{theme.labelAr.split(' ')[0]}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {error && (
            <p className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-xl px-3.5 py-2.5">
              {error}
            </p>
          )}

          <div className="flex items-center gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 text-sm font-medium hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors whitespace-nowrap"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-[#156C36] text-white text-sm font-medium hover:bg-[#11572B] active:scale-[0.98] transition-all whitespace-nowrap disabled:opacity-60"
            >
              {submitting ? 'جارٍ الحفظ...' : 'حفظ القسم'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
