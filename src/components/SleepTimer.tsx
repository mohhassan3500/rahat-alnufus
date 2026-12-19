import { useEffect, useState } from 'react';
import { Moon, Timer, X } from 'lucide-react';

interface SleepTimerModalProps {
  open: boolean;
  activeTimerMinutes: number | null;
  onClose: () => void;
  onSetTimer: (minutes: number | null) => void;
}

const TIMER_OPTIONS = [
  { label: '5 دقائق', minutes: 5 },
  { label: '15 دقيقة', minutes: 15 },
  { label: '30 دقيقة', minutes: 30 },
  { label: '45 دقيقة', minutes: 45 },
  { label: '60 دقيقة (ساعة)', minutes: 60 },
  { label: '90 دقيقة', minutes: 90 },
];

export function SleepTimerModal({
  open,
  activeTimerMinutes,
  onClose,
  onSetTimer,
}: SleepTimerModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sleep-timer-title"
    >
      <div className="w-full sm:max-w-md bg-white dark:bg-[#171F1B] rounded-t-3xl sm:rounded-3xl shadow-xl border border-stone-200/80 dark:border-stone-800 p-6 pb-8 sm:pb-6">
        <div className="w-10 h-1.5 bg-stone-200 dark:bg-stone-700 rounded-full mx-auto mb-5 sm:hidden" />

        <div className="flex items-center justify-between gap-4 pb-4 border-b border-stone-100 dark:border-stone-800">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[#F6F3FC] dark:bg-[#251D36] text-[#5B21B6] dark:text-[#C4B5FD] flex items-center justify-center shrink-0">
              <Moon className="w-5 h-5" />
            </div>
            <div>
              <h2
                id="sleep-timer-title"
                className="text-lg font-bold text-[#1C2420] dark:text-[#EDF2EE]"
              >
                مؤقت النوم
              </h2>
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                إيقاف التشغيل تلقائياً لمساعدة على الاسترخاء
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-stone-500 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-5 space-y-2.5">
          {TIMER_OPTIONS.map((opt) => {
            const isSelected = activeTimerMinutes === opt.minutes;
            return (
              <button
                key={opt.minutes}
                type="button"
                onClick={() => {
                  onSetTimer(opt.minutes);
                  onClose();
                }}
                className={`w-full min-h-[48px] px-4 py-3 rounded-2xl border text-right flex items-center justify-between text-sm font-medium transition-all ${
                  isSelected
                    ? 'bg-[#F6F3FC] dark:bg-[#251D36] border-[#5B21B6] dark:border-[#7C3AED] text-[#5B21B6] dark:text-[#C4B5FD]'
                    : 'bg-white dark:bg-[#1E2823] border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800'
                }`}
              >
                <span>{opt.label}</span>
                {isSelected && <span className="text-xs font-bold">مفعل</span>}
              </button>
            );
          })}

          {activeTimerMinutes !== null && (
            <button
              type="button"
              onClick={() => {
                onSetTimer(null);
                onClose();
              }}
              className="w-full min-h-[48px] px-4 py-3 rounded-2xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-400 text-sm font-medium hover:bg-red-100 dark:hover:bg-red-950/60 transition-colors text-center"
            >
              إلغاء المؤقت الحالي
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

interface SleepCountdownBannerProps {
  remainingSeconds: number | null;
  onCancel: () => void;
}

export function SleepCountdownBanner({
  remainingSeconds,
  onCancel,
}: SleepCountdownBannerProps) {
  const [displaySecs, setDisplaySecs] = useState<number | null>(remainingSeconds);

  useEffect(() => {
    setDisplaySecs(remainingSeconds);
  }, [remainingSeconds]);

  if (displaySecs === null || displaySecs <= 0) return null;

  const mins = Math.floor(displaySecs / 60);
  const secs = displaySecs % 60;
  const timeStr = `${mins}:${String(secs).padStart(2, '0')}`;

  return (
    <div className="fixed top-16 left-1/2 -translate-x-1/2 z-40 bg-[#5B21B6] text-white px-4 py-2 rounded-2xl shadow-lg flex items-center gap-3 text-xs sm:text-sm font-medium">
      <Timer className="w-4 h-4 animate-pulse" />
      <span>سينطفئ الصوت خلال {timeStr}</span>
      <button
        type="button"
        onClick={onCancel}
        aria-label="إلغاء مؤقت النوم"
        className="underline hover:opacity-80 pr-1"
      >
        إلغاء
      </button>
    </div>
  );
}
