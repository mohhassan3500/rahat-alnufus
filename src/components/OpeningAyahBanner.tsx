import { Pause, Play, Volume2, X } from 'lucide-react';

export const OPENING_AYAH_STORAGE_KEY = 'raha_opening_ayah_played_v1';
export const OPENING_AYAH_TEXT =
  'الَّذِينَ آمَنُوا وَتَطْمَئِنُّ قُلُوبُهُم بِذِكْرِ اللَّهِ ۗ أَلَا بِذِكْرِ اللَّهِ تَطْمَئِنُّ الْقُلُوبُ';
export const OPENING_AYAH_SOURCES = [
  'https://everyayah.com/data/MaherAlMuaiqly128kbps/013028.mp3',
  'https://cdn.islamic.network/quran/audio/128/ar.mahermuaiqly/1735.mp3',
  'https://everyayah.com/data/Maher_AlMuaiqly_64kbps/013028.mp3',
];

interface OpeningAyahBannerProps {
  visible: boolean;
  isPlaying: boolean;
  autoplayBlocked: boolean;
  hasError: boolean;
  onTogglePlay: () => void;
  onDismiss: () => void;
}

export function OpeningAyahBanner({
  visible,
  isPlaying,
  autoplayBlocked,
  hasError,
  onTogglePlay,
  onDismiss,
}: OpeningAyahBannerProps) {
  if (!visible) return null;

  return (
    <section
      aria-label="تلاوة افتتاحية"
      className="mb-5 rounded-3xl border border-[#CFE7D6] dark:border-[#244230] bg-[#F2F9F4] dark:bg-[#132219] p-4 sm:p-5 shadow-xs"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <div className="w-11 h-11 rounded-2xl bg-[#156C36] text-white flex items-center justify-center shrink-0 mt-0.5">
            <Volume2 className={`w-5 h-5 ${isPlaying ? 'animate-pulse' : ''}`} />
          </div>

          <div className="min-w-0 flex-1 space-y-1.5">
            <p className="font-display text-base sm:text-xl font-bold text-[#1C2420] dark:text-[#EDF2EE] leading-relaxed">
              ﴿ {OPENING_AYAH_TEXT} ﴾
            </p>
            <p className="text-xs text-[#156C36] dark:text-[#6EE79D]">
              سورة الرعد: ٢٨ · بصوت الشيخ ماهر المعيقلي
            </p>
            {hasError ? (
              <p className="text-xs text-red-700 dark:text-red-300">
                تعذر تشغيل التلاوة حالياً، تأكد من الاتصال بالإنترنت ثم أعد المحاولة.
              </p>
            ) : autoplayBlocked && !isPlaying ? (
              <p className="text-xs text-stone-600 dark:text-stone-300">
                المتصفح ينتظر أول لمسة على الشاشة لتشغيل الآية تلقائياً، أو اضغط الزر أدناه للاستماع فوراً.
              </p>
            ) : null}
          </div>
        </div>

        <button
          type="button"
          data-opening-ayah-dismiss="true"
          onClick={onDismiss}
          aria-label="إغلاق التلاوة الافتتاحية"
          className="min-h-[40px] min-w-[40px] rounded-xl text-stone-500 dark:text-stone-400 hover:bg-white/70 dark:hover:bg-stone-800/70 flex items-center justify-center shrink-0 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="mt-3 flex items-center gap-2.5 flex-wrap pr-0 sm:pr-14">
        <button
          type="button"
          data-opening-ayah-toggle="true"
          onClick={onTogglePlay}
          className="min-h-[42px] px-4 rounded-xl bg-[#156C36] text-white text-xs sm:text-sm font-semibold hover:bg-[#11572B] active:scale-[0.98] transition-all flex items-center gap-2 whitespace-nowrap"
        >
          {isPlaying ? (
            <>
              <Pause className="w-4 h-4" />
              <span>إيقاف مؤقت</span>
            </>
          ) : (
            <>
              <Play className="w-4 h-4" />
              <span>{hasError ? 'إعادة المحاولة' : 'استمع للآية الكريمة'}</span>
            </>
          )}
        </button>

        <button
          type="button"
          data-opening-ayah-dismiss="true"
          onClick={onDismiss}
          className="min-h-[42px] px-3.5 rounded-xl border border-[#CFE7D6] dark:border-[#244230] bg-white/80 dark:bg-[#171F1B] text-stone-700 dark:text-stone-200 text-xs sm:text-sm font-medium hover:bg-white dark:hover:bg-[#1E2823] transition-colors whitespace-nowrap"
        >
          تخطي
        </button>
      </div>
    </section>
  );
}
