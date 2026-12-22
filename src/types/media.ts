export type MediaType = 'audio' | 'video' | 'image';

export type CategoryColorKey =
  | 'green'
  | 'blue'
  | 'purple'
  | 'orange'
  | 'teal'
  | 'rose'
  | 'indigo'
  | 'olive'
  | 'gold';

export interface CategoryTheme {
  key: CategoryColorKey;
  labelAr: string;
  cardBg: string;
  cardBorder: string;
  iconBg: string;
  accentText: string;
  accentBg: string;
  accentBorder: string;
  swatchHex: string;
}

export const CATEGORY_THEMES: Record<CategoryColorKey, CategoryTheme> = {
  green: {
    key: 'green',
    labelAr: 'أخضر زمردي',
    cardBg: 'bg-[#F2F9F4] dark:bg-[#132219]',
    cardBorder: 'border-[#CFE7D6] dark:border-[#244230]',
    iconBg: 'bg-[#E6F4EC] dark:bg-[#1A2F22]',
    accentText: 'text-[#156C36] dark:text-[#6EE79D]',
    accentBg: 'bg-[#156C36] dark:bg-[#1F8B49]',
    accentBorder: 'border-[#156C36]/20 dark:border-[#6EE79D]/25',
    swatchHex: '#15803D',
  },
  blue: {
    key: 'blue',
    labelAr: 'أزرق سماوي',
    cardBg: 'bg-[#F1F8FC] dark:bg-[#121F2A]',
    cardBorder: 'border-[#CCE3F2] dark:border-[#233B4F]',
    iconBg: 'bg-[#E6F2FA] dark:bg-[#182B3A]',
    accentText: 'text-[#0B5C8E] dark:text-[#7DD3FC]',
    accentBg: 'bg-[#0B5C8E] dark:bg-[#0E74B4]',
    accentBorder: 'border-[#0B5C8E]/20 dark:border-[#7DD3FC]/25',
    swatchHex: '#0369A1',
  },
  purple: {
    key: 'purple',
    labelAr: 'بنفسجي هادئ',
    cardBg: 'bg-[#F6F3FC] dark:bg-[#1C1628]',
    cardBorder: 'border-[#DED4F2] dark:border-[#34284B]',
    iconBg: 'bg-[#EFEAFB] dark:bg-[#251D36]',
    accentText: 'text-[#5B21B6] dark:text-[#C4B5FD]',
    accentBg: 'bg-[#5B21B6] dark:bg-[#7C3AED]',
    accentBorder: 'border-[#5B21B6]/20 dark:border-[#C4B5FD]/25',
    swatchHex: '#6D28D9',
  },
  orange: {
    key: 'orange',
    labelAr: 'كهرماني دافئ',
    cardBg: 'bg-[#FDF7EE] dark:bg-[#241B12]',
    cardBorder: 'border-[#F2DEC0] dark:border-[#46331F]',
    iconBg: 'bg-[#FDF1E2] dark:bg-[#2E2216]',
    accentText: 'text-[#9A4A08] dark:text-[#FDBA74]',
    accentBg: 'bg-[#9A4A08] dark:bg-[#C25E0C]',
    accentBorder: 'border-[#9A4A08]/20 dark:border-[#FDBA74]/25',
    swatchHex: '#B45309',
  },
  teal: {
    key: 'teal',
    labelAr: 'تركواز هادئ',
    cardBg: 'bg-[#F0F9F7] dark:bg-[#122220]',
    cardBorder: 'border-[#C7E5DF] dark:border-[#22423D]',
    iconBg: 'bg-[#E5F4F2] dark:bg-[#182E2B]',
    accentText: 'text-[#0F665D] dark:text-[#5EEAD4]',
    accentBg: 'bg-[#0F665D] dark:bg-[#0F766E]',
    accentBorder: 'border-[#0F665D]/20 dark:border-[#5EEAD4]/25',
    swatchHex: '#0F766E',
  },
  rose: {
    key: 'rose',
    labelAr: 'وردي ناعم',
    cardBg: 'bg-[#FCF3F5] dark:bg-[#251419]',
    cardBorder: 'border-[#F0D1D8] dark:border-[#4A2530]',
    iconBg: 'bg-[#F8E7EB] dark:bg-[#311A21]',
    accentText: 'text-[#9F2D49] dark:text-[#FDA4AF]',
    accentBg: 'bg-[#9F2D49] dark:bg-[#BE123C]',
    accentBorder: 'border-[#9F2D49]/20 dark:border-[#FDA4AF]/25',
    swatchHex: '#BE123C',
  },
  indigo: {
    key: 'indigo',
    labelAr: 'نيلي عميق',
    cardBg: 'bg-[#F3F4FC] dark:bg-[#151829]',
    cardBorder: 'border-[#D2D6F2] dark:border-[#293052]',
    iconBg: 'bg-[#E9ECFA] dark:bg-[#1D223B]',
    accentText: 'text-[#3730A3] dark:text-[#A5B4FC]',
    accentBg: 'bg-[#3730A3] dark:bg-[#4338CA]',
    accentBorder: 'border-[#3730A3]/20 dark:border-[#A5B4FC]/25',
    swatchHex: '#4338CA',
  },
  olive: {
    key: 'olive',
    labelAr: 'زيتوني طبيعي',
    cardBg: 'bg-[#F6F8F0] dark:bg-[#1B2013]',
    cardBorder: 'border-[#DCE3C8] dark:border-[#343E22]',
    iconBg: 'bg-[#EEF2E1] dark:bg-[#242B18]',
    accentText: 'text-[#4D5E22] dark:text-[#BEF264]',
    accentBg: 'bg-[#4D5E22] dark:bg-[#65A30D]',
    accentBorder: 'border-[#4D5E22]/20 dark:border-[#BEF264]/25',
    swatchHex: '#4D7C0F',
  },
  gold: {
    key: 'gold',
    labelAr: 'ذهبي كريمي دافئ',
    cardBg: 'bg-[#FAF6F0] dark:bg-[#1E1A14]',
    cardBorder: 'border-[#E5D7C2] dark:border-[#3E3325]',
    iconBg: 'bg-[#F3EADF] dark:bg-[#2A231A]',
    accentText: 'text-[#8A6530] dark:text-[#E5C185]',
    accentBg: 'bg-[#9B7238] dark:bg-[#C59B5F]',
    accentBorder: 'border-[#C59B5F]/30 dark:border-[#E5C185]/30',
    swatchHex: '#C59B5F',
  },
};

export interface Category {
  id: string;
  name: string;
  subtitle: string;
  color: CategoryColorKey;
  iconKey:
    | 'remembrances'
    | 'supplications'
    | 'wisdom'
    | 'hadiths'
    | 'reflections'
    | 'adhkar'
    | 'names'
    | 'quran_duas'
    | 'custom';
  isDefault: boolean;
  createdAt: number;
}

export const DEFAULT_CATEGORIES: Category[] = [
  {
    id: 'reflections',
    name: 'خواطر وتدبر',
    subtitle: 'تأملات قرآنية ونبوية مع خطوات عملية وأقوال العلماء',
    color: 'gold',
    iconKey: 'reflections',
    isDefault: true,
    createdAt: 1,
  },
  {
    id: 'quran_duas',
    name: 'أدعية قرآنية',
    subtitle: 'أدعية من كتاب الله مرتبة حسب ترتيب المصحف بصوت الشيخ ماهر المعيقلي',
    color: 'teal',
    iconKey: 'quran_duas',
    isDefault: true,
    createdAt: 2,
  },
  {
    id: 'allah_names',
    name: 'أسماء الله الحسنى',
    subtitle: 'تأمل معاني أسماء الله الحسنى بخط ذهبي مع التبسيط والخطوات العملية',
    color: 'gold',
    iconKey: 'names',
    isDefault: true,
    createdAt: 3,
  },
  {
    id: 'hadiths',
    name: 'أحاديث',
    subtitle: 'من نور السنة النبوية الشريفة',
    color: 'orange',
    iconKey: 'hadiths',
    isDefault: true,
    createdAt: 4,
  },
  {
    id: 'wisdom',
    name: 'حكم ومواعظ',
    subtitle: 'دروس ومواعظ تزكي النفس',
    color: 'purple',
    iconKey: 'wisdom',
    isDefault: true,
    createdAt: 5,
  },
  {
    id: 'teachings',
    name: 'تعاليم',
    subtitle: 'تعاليم إسلامية وأخلاق نبوية',
    color: 'indigo',
    iconKey: 'custom',
    isDefault: true,
    createdAt: 6,
  },
  {
    id: 'sad_peaceful_audio',
    name: 'رثاء',
    subtitle: 'ألحان وناي هادئ ومؤثر للاسترخاء',
    color: 'purple',
    iconKey: 'custom',
    isDefault: true,
    createdAt: 7,
  },
  {
    id: 'adhkar_prayers',
    name: 'الأذكار والأدعية',
    subtitle: 'أذكار الصباح والمساء وبعد الصلوات وأوقات وأدعية مستجابة مع عدّاد تسبيح',
    color: 'green',
    iconKey: 'adhkar',
    isDefault: true,
    createdAt: 8,
  },
];

export const REMOVED_CATEGORY_IDS = new Set([
  'archive',
  'supplications',
  'quran_verses',
  'remembrances',
]);

export function isRemovedCategory(cat: { id?: string; name?: string }): boolean {
  if (!cat) return false;
  if (cat.id && REMOVED_CATEGORY_IDS.has(cat.id)) return true;
  if (typeof cat.name === 'string') {
    const norm = normalizeArabicCategoryName(cat.name);
    return (
      norm === 'الارشيف' ||
      norm === 'ارشيف' ||
      norm === 'ايات قرانيه' ||
      norm === 'الايات القرانيه' ||
      norm === 'ادعيه' ||
      norm === 'الادعيه' ||
      norm === 'تلاوات خاشعه'
    );
  }
  return false;
}

export interface MediaItem {
  id: string;
  categoryId: string;
  originalCategoryId?: string;
  originalCategoryName?: string;
  mediaType: MediaType;
  title: string;
  description?: string;
  fileName: string;
  mimeType: string;
  size: number;
  duration?: number;
  thumbnailDataUrl?: string;
  externalUrl?: string;
  sourcePlatform?: string;
  blob: Blob;
  createdAt: number;
  isFavorite?: boolean;
}

export interface StoredMediaRecord {
  id: string;
  categoryId: string;
  originalCategoryId?: string;
  originalCategoryName?: string;
  mediaType: MediaType;
  title: string;
  description?: string;
  fileName: string;
  mimeType: string;
  size: number;
  duration?: number;
  thumbnailDataUrl?: string;
  externalUrl?: string;
  sourcePlatform?: string;
  data?: ArrayBuffer;
  blob?: Blob;
  createdAt: number;
  isFavorite?: boolean;
}

export function normalizeArabicCategoryName(value: string): string {
  return value
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

const LEGACY_GRIEF_NORMALIZED_NAMES = new Set([
  'رثاء الرحله',
  'رثاء الاحبه',
  'موسيقي حزينه',
  'رثاء',
]);

export function isLegacyGriefCategory(cat: { id?: string; name?: string }): boolean {
  if (!cat || cat.id === 'sad_peaceful_audio') return false;
  if (cat.id === 'grief_remembrance') return true;
  if (typeof cat.name === 'string') {
    const norm = normalizeArabicCategoryName(cat.name);
    if (LEGACY_GRIEF_NORMALIZED_NAMES.has(norm)) return true;
  }
  return false;
}

export function isHadithsCategory(cat: { id?: string; name?: string }): boolean {
  if (!cat) return false;
  if (cat.id === 'hadiths') return true;
  if (typeof cat.name === 'string') {
    const norm = normalizeArabicCategoryName(cat.name);
    return norm === 'احاديث' || norm === 'الاحاديث' || norm === 'احاديث نبويه';
  }
  return false;
}

export function isWisdomCategory(cat: { id?: string; name?: string }): boolean {
  if (!cat) return false;
  if (cat.id === 'wisdom') return true;
  if (typeof cat.name === 'string') {
    const norm = normalizeArabicCategoryName(cat.name);
    return norm === 'حكم ومواعظ' || norm === 'الحكم والمواعظ';
  }
  return false;
}

export function isTeachingsCategory(cat: { id?: string; name?: string }): boolean {
  if (!cat) return false;
  if (cat.id === 'teachings') return true;
  if (typeof cat.name === 'string') {
    const norm = normalizeArabicCategoryName(cat.name);
    return norm === 'تعاليم' || norm === 'التعاليم';
  }
  return false;
}

export function isQuranDuasCategory(cat: { id?: string; name?: string }): boolean {
  if (!cat) return false;
  if (cat.id === 'quran_duas') return true;
  if (typeof cat.name === 'string') {
    const norm = normalizeArabicCategoryName(cat.name);
    return (
      norm === 'ادعيه قرانيه' ||
      norm === 'الادعيه القرانيه' ||
      norm === 'ادعيه القران' ||
      norm === 'ادعيه قران كريم'
    );
  }
  return false;
}

export function isSupplicationsCategory(cat: { id?: string; name?: string }): boolean {
  if (!cat) return false;
  if (cat.id === 'supplications') return true;
  if (typeof cat.name === 'string') {
    const norm = normalizeArabicCategoryName(cat.name);
    return norm === 'ادعيه' || norm === 'الادعيه' || norm === 'دعاء';
  }
  return false;
}

export function isQuranVersesCategory(cat: { id?: string; name?: string }): boolean {
  if (!cat) return false;
  if (cat.id === 'quran_verses') return true;
  if (typeof cat.name === 'string') {
    const norm = normalizeArabicCategoryName(cat.name);
    return (
      norm === 'ايات قرانيه' ||
      norm === 'الايات القرانيه' ||
      norm === 'ايات القران' ||
      norm === 'ايات'
    );
  }
  return false;
}
