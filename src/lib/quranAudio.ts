import type { ReflectionItem } from '../data/reflections';

const EVERYAYAH_MAHER_BASE = 'https://everyayah.com/data/Maher_AlMuaiqly_64kbps';

const ORDERED_SURAHS: readonly string[] = [
  'الفاتحة',
  'البقرة',
  'آل عمران',
  'النساء',
  'المائدة',
  'الأنعام',
  'الأعراف',
  'الأنفال',
  'التوبة',
  'يونس',
  'هود',
  'يوسف',
  'الرعد',
  'إبراهيم',
  'الحجر',
  'النحل',
  'الإسراء',
  'الكهف',
  'مريم',
  'طه',
  'الأنبياء',
  'الحج',
  'المؤمنون',
  'النور',
  'الفرقان',
  'الشعراء',
  'النمل',
  'القصص',
  'العنكبوت',
  'الروم',
  'لقمان',
  'السجدة',
  'الأحزاب',
  'سبأ',
  'فاطر',
  'يس',
  'الصافات',
  'ص',
  'الزمر',
  'غافر',
  'فصلت',
  'الشورى',
  'الزخرف',
  'الدخان',
  'الجاثية',
  'الأحقاف',
  'محمد',
  'الفتح',
  'الحجرات',
  'ق',
  'الذاريات',
  'الطور',
  'النجم',
  'القمر',
  'الرحمن',
  'الواقعة',
  'الحديد',
  'المجادلة',
  'الحشر',
  'الممتحنة',
  'الصف',
  'الجمعة',
  'المنافقون',
  'التغابن',
  'الطلاق',
  'التحريم',
  'الملك',
  'القلم',
  'الحاقة',
  'المعارج',
  'نوح',
  'الجن',
  'المزمل',
  'المدثر',
  'القيامة',
  'الإنسان',
  'المرسلات',
  'النبأ',
  'النازعات',
  'عبس',
  'التكوير',
  'الانفطار',
  'المطففين',
  'الانشقاق',
  'البروج',
  'الطارق',
  'الأعلى',
  'الغاشية',
  'الفجر',
  'البلد',
  'الشمس',
  'الليل',
  'الضحى',
  'الشرح',
  'التين',
  'العلق',
  'القدر',
  'البينة',
  'الزلزلة',
  'العاديات',
  'القارعة',
  'التكاثر',
  'العصر',
  'الهمزة',
  'الفيل',
  'قريش',
  'الماعون',
  'الكوثر',
  'الكافرون',
  'النصر',
  'المسد',
  'الإخلاص',
  'الفلق',
  'الناس',
];

function normalizeArabicDigits(input: string): string {
  return input
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

function normalizeSurahName(name: string): string {
  return name
    .trim()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // Strip diacritics & tatweel
    .replace(/^(سورة|سوره)\s+/, '')
    .replace(/[إأآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim();
}

const SURAH_LOOKUP: Record<string, number> = (() => {
  const map: Record<string, number> = {};
  ORDERED_SURAHS.forEach((name, idx) => {
    map[normalizeSurahName(name)] = idx + 1;
  });
  // Common alternate spellings
  map[normalizeSurahName('بني إسرائيل')] = 17;
  map[normalizeSurahName('المؤمن')] = 40;
  map[normalizeSurahName('تبارك')] = 67;
  map[normalizeSurahName('الدهر')] = 76;
  map[normalizeSurahName('ألم نشرح')] = 94;
  map[normalizeSurahName('الانشراح')] = 94;
  map[normalizeSurahName('تبت')] = 111;
  map[normalizeSurahName('التوحيد')] = 112;
  return map;
})();

export function getSurahNumber(surahName: string | undefined): number | null {
  if (!surahName) return null;
  const normalized = normalizeSurahName(surahName);
  if (!normalized) return null;
  return SURAH_LOOKUP[normalized] ?? null;
}

export function buildAyahAudioUrl(surahNumber: number, ayahNumber: number): string {
  const s = String(surahNumber).padStart(3, '0');
  const a = String(ayahNumber).padStart(3, '0');
  return `${EVERYAYAH_MAHER_BASE}/${s}${a}.mp3`;
}

export interface AyahAudioInfo {
  surahNumber: number;
  ayahNumber: number;
  endAyahNumber?: number;
  surahName: string;
  url: string;
}

function extractAyahRange(text: string): { start: number; end?: number } | null {
  const clean = normalizeArabicDigits(text);
  // Match e.g. ": 78" or ": 10-11" or ": 1-2" or "آية 78"
  const colonMatch = clean.match(/[:：]\s*(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?/);
  if (colonMatch) {
    const start = Number(colonMatch[1]);
    const end = colonMatch[2] ? Number(colonMatch[2]) : undefined;
    if (Number.isInteger(start) && start >= 1 && start <= 286) {
      return {
        start,
        end: end && Number.isInteger(end) && end > start ? end : undefined,
      };
    }
  }
  const wordMatch = clean.match(/(?:آية|اية|الآية|الاية)\s*(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?/);
  if (wordMatch) {
    const start = Number(wordMatch[1]);
    const end = wordMatch[2] ? Number(wordMatch[2]) : undefined;
    if (Number.isInteger(start) && start >= 1 && start <= 286) {
      return {
        start,
        end: end && Number.isInteger(end) && end > start ? end : undefined,
      };
    }
  }
  return null;
}

function extractSurahFromReference(ref: string): string | null {
  const bracketMatch = ref.match(/\[([^:\]：]+)[:：]/);
  if (bracketMatch) return bracketMatch[1].trim();
  const colonMatch = ref.match(/^(?:سورة|سوره)?\s*([^:\]：]+)[:：]/);
  if (colonMatch) return colonMatch[1].trim();
  return null;
}

export function getReflectionAyahAudio(item: ReflectionItem): AyahAudioInfo | null {
  if (item.sourceType !== 'ayah') return null;

  const surahCandidate =
    (item.surah && item.surah.trim()) ||
    extractSurahFromReference(item.reference || '') ||
    extractSurahFromReference(item.verseOrHadith || '');

  const surahNumber = getSurahNumber(surahCandidate || undefined);
  if (!surahNumber) return null;

  const ayahRange =
    extractAyahRange(item.reference || '') ||
    extractAyahRange(item.verseOrHadith || '');
  if (!ayahRange) return null;

  return {
    surahNumber,
    ayahNumber: ayahRange.start,
    endAyahNumber: ayahRange.end,
    surahName: ORDERED_SURAHS[surahNumber - 1],
    url: buildAyahAudioUrl(surahNumber, ayahRange.start),
  };
}
