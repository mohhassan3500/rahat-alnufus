export type ReflectionCategory =
  | 'tawheed'
  | 'rida'
  | 'quran'
  | 'sabr'
  | 'tawbah';

export interface ReflectionCategoryMeta {
  id: ReflectionCategory;
  label: string;
  badgeClasses: string;
}

export const REFLECTION_CATEGORY_META: Record<ReflectionCategory, ReflectionCategoryMeta> = {
  tawheed: {
    id: 'tawheed',
    label: 'التوحيد واليقين والقدرة الإلهية',
    badgeClasses:
      'bg-[#F3ECE0] dark:bg-[#2A2319] text-[#8A6530] dark:text-[#E5C185] border-[#DFCFBA] dark:border-[#493A27]',
  },
  rida: {
    id: 'rida',
    label: 'الرضا بالقضاء والقدر والفرج',
    badgeClasses:
      'bg-[#EEF5F0] dark:bg-[#16241C] text-[#1D6B42] dark:text-[#7CDDA2] border-[#CBE0D2] dark:border-[#274432]',
  },
  quran: {
    id: 'quran',
    label: 'القرآن وتدبره والإعجاز',
    badgeClasses:
      'bg-[#EEF4F7] dark:bg-[#16222B] text-[#1E5C80] dark:text-[#86C9EE] border-[#C9DCE8] dark:border-[#283F52]',
  },
  sabr: {
    id: 'sabr',
    label: 'الصبر والتوكل والاستعانة',
    badgeClasses:
      'bg-[#F5EFE4] dark:bg-[#262018] text-[#9A5B1A] dark:text-[#F0BD80] border-[#E4D1B8] dark:border-[#4A3622]',
  },
  tawbah: {
    id: 'tawbah',
    label: 'التوبة والاستغفار والرحمة',
    badgeClasses:
      'bg-[#F6EEF0] dark:bg-[#28191D] text-[#8F354C] dark:text-[#F5A8BA] border-[#E5CCD2] dark:border-[#4A2932]',
  },
};

export interface ReflectionItem {
  id: string;
  category: ReflectionCategory;
  title: string;
  surah?: string;
  sourceType: 'ayah' | 'hadith';
  verseOrHadith: string;
  reference: string;
  coreIdea: string;
  coreIdeaLabel?: string;
  simplification: string;
  practicalStep: string;
  alternativeReflection: {
    scholar: string;
    text: string;
  };
  isCustom?: boolean;
  createdAt: number;
}

export const REFLECTIONS_FAVORITES_KEY = 'raha_reflections_favorites_v1';
export const REFLECTIONS_CUSTOM_KEY = 'raha_reflections_custom_v1';

interface RawReflectionEntry {
  id: number;
  category: ReflectionCategory;
  title: string;
  surah: string;
  ayah: string;
  sha_rawi: string;
  simplify: string;
  action: string;
  alt_scholar: string;
  alt_reflection: string;
}

function splitAyahAndReference(rawAyah: string, surah: string): {
  text: string;
  reference: string;
} {
  const match = rawAyah.match(/^(.*?)\s*\[([^\]]+)\]\s*$/);
  if (match) {
    return {
      text: match[1].trim(),
      reference: `سورة ${match[2].trim()}`,
    };
  }
  return {
    text: rawAyah.trim(),
    reference: surah ? `سورة ${surah}` : 'القرآن الكريم',
  };
}

const RAW_REFLECTIONS: RawReflectionEntry[] = [
  {
    id: 1,
    category: 'tawheed',
    title: 'من يحيي العظام؟',
    surah: 'يس',
    ayah: 'وَضَرَبَ لَنَا مَثَلًا وَنَسِيَ خَلْقَهُ ۖ قَالَ مَنْ يُحْيِي الْعِظَامَ وَهِيَ رَمِيمٌ [يس: 78]',
    sha_rawi:
      'الذي يشك في قدرة الله على إحياء الموتى نسي خلق نفسه. الله خلقك من العدم، فالإعادة من موجود أهون من الإيجاد من العدم.',
    simplify:
      'من خلقك أول مرة قادر أن يعيدك. لا تشك في قدرة الله فأنت نفسك دليل عليها.',
    action: 'عندما يسيطر عليك الشك أو القلق قل: الذي بدأ أمري قادر أن يتمه.',
    alt_scholar: 'ابن عثيمين',
    alt_reflection:
      'خلق السماوات والأرض أعظم من إحياء العظام، فمن قدر على الأعظم فهو قادر على ما دونه.',
  },
  {
    id: 2,
    category: 'tawheed',
    title: 'كن فيكون',
    surah: 'يس',
    ayah: 'إِنَّمَا أَمْرُهُ إِذَا أَرَادَ شَيْئًا أَن يَقُولَ لَهُ كُن فَيَكُونُ [يس: 82]',
    sha_rawi:
      'أمر الله إذا توجه لشيء فإنه يكون كما أمر، لا يستعصي عليه شيء.',
    simplify:
      'إذا أراد الله شيئاً فإنه يحدث فوراً، فلا تيأس من أمر تراه مستحيلاً.',
    action: 'اختر أمراً تراه مستحيلاً في حياتك وقل: يا رب قل له كن فيكون.',
    alt_scholar: 'ابن القيم',
    alt_reflection:
      'أمر الله التكويني إذا توجه لشيء كان في الحال لا يتخلف عنه.',
  },
  {
    id: 3,
    category: 'tawheed',
    title: 'فاطر السماوات والأرض',
    surah: 'فاطر',
    ayah: 'الْحَمْدُ لِلَّهِ فَاطِرِ السَّمَاوَاتِ وَالْأَرْضِ [فاطر: 1]',
    sha_rawi:
      'فاطر تعني الخالق والمنشئ من العدم على غير مثال سابق، خلقك بلا مثيل.',
    simplify:
      'الذي خلق هذا الكون من العدم بلا نموذج قادر أن يخلق لك فرجاً من العدم.',
    action:
      'انظر إلى السماء وقل: الحمد لله فاطر السماوات والأرض يا من خلقتني من العدم.',
    alt_scholar: 'ابن عثيمين',
    alt_reflection:
      'الفطر هو الإيجاد والابتداء، والله فاطر كل شيء أي خالقه ومبدعه.',
  },
  {
    id: 4,
    category: 'tawheed',
    title: 'الحي القيوم',
    surah: 'البقرة',
    ayah: 'اللَّهُ لَا إِلَٰهَ إِلَّا هُوَ الْحَيُّ الْقَيُّومُ [البقرة: 255]',
    sha_rawi:
      'الحي الذي لا يموت والقيوم الذي يقوم بنفسه ويقوم بغيره، كل شيء قائم بالله.',
    simplify: 'الله هو الذي يحفظك ويقيمك ليس أنت، فلماذا تقلق؟',
    action: 'قبل النوم قل: يا حي يا قيوم برحمتك أستغيث، ثلاث مرات.',
    alt_scholar: 'ابن القيم',
    alt_reflection:
      'اسم الحي القيوم أصل أسماء الله، ومن دعا به توجه إلى كمال الغنى والقدرة.',
  },
  {
    id: 5,
    category: 'rida',
    title: 'لماذا يحدث ما نكره؟',
    surah: 'البقرة',
    ayah: 'وَعَسَىٰ أَن تَكْرَهُوا شَيْئًا وَهُوَ خَيْرٌ لَّكُمْ [البقرة: 216]',
    sha_rawi:
      'النظرة السطحية ترى شراً، والنظرة المتأملة ترى حكمة الله وتدبيره.',
    simplify:
      'ما تكرهه اليوم قد يكون نجاة لك غداً، الله يدبر أمرك بحكمة لا تدركها.',
    action:
      'عندما تواجه موقفاً مزعجاً اليوم توقف وقل: ربي اختار لي الخير وأنا راض.',
    alt_scholar: 'ابن القيم',
    alt_reflection:
      'للمصائب حكم عظيمة: ذنب يمحى أو حسنات ترفع أو كبر يذلل أو باب يفتح للدعاء.',
  },
  {
    id: 6,
    category: 'rida',
    title: 'الرضا بقضاء الله',
    surah: 'الأحقاف',
    ayah: 'فَاصْبِرْ كَمَا صَبَرَ أُولُو الْعَزْمِ مِنَ الرُّسُلِ [الأحقاف: 35]',
    sha_rawi:
      'أغلق باب الحزن بمسامير الرضا والتسليم، فمن رضي بقدري أعطيته على قدري.',
    simplify:
      'رضاك بما قسمه الله هو الذي يرفع عنك البلاء لا الجزع والتسخط.',
    action:
      'في أول ضيق اليوم قل: رضيت بقضاء الله وأسلمت أمري لله ثم توقف عن الشكوى.',
    alt_scholar: 'ابن القيم',
    alt_reflection:
      'الرضا بالقضاء أعلى مقامات التوكل وهو راحة القلب من التبرم والقلق.',
  },
  {
    id: 7,
    category: 'rida',
    title: 'من اليأس إلى بداية الفرج',
    surah: 'يوسف',
    ayah: 'وَلَا تَيْأَسُوا مِن رَّوْحِ اللَّهِ ۖ إِنَّهُ لَا يَيْأَسُ مِن رَّوْحِ اللَّهِ إِلَّا الْقَوْمُ الْكَافِرُونَ [يوسف: 87]',
    sha_rawi: 'اليأس من رحمة الله سوء ظن بالله، وقمة الضيق بداية الفرج.',
    simplify:
      'مهما وصلت الأمور لطريق مسدود، تذكر أن الله يفتح أبواباً لم تكن في حسبانك.',
    action:
      'عندما تشعر أن الأبواب أغلقت ارفع يديك وقل: يا مفرج الكروب فرج همي بيقين.',
    alt_scholar: 'ابن القيم',
    alt_reflection:
      'الله يفرح بتوبة عبده ورجوعه إليه، فكيف يترك من لجأ إليه؟',
  },
  {
    id: 8,
    category: 'rida',
    title: 'صبر يعقوب: تحويل الحزن إلى يقين',
    surah: 'يوسف',
    ayah: 'إِنَّمَا أَشْكُو بَثِّي وَحُزْنِي إِلَى اللَّهِ [يوسف: 86]',
    sha_rawi:
      'يعقوب لم يشك من الله بل شكا حزنه إلى الله، فالشكوى إلى الله عبادة.',
    simplify:
      'إذا اشتد الحزن فاشتك إلى الله لا إلى الناس، فهو وحده يفرج الهم.',
    action:
      'بدل أن تشتكي همك لصديق اليوم ارفع يديك وقل: يا رب إنما أشكو همي إليك.',
    alt_scholar: 'السعدي',
    alt_reflection:
      'الشكوى إلى الله من أعظم العبادات لأنها اعتراف بالعجز والافتقار إليه وحده.',
  },
  {
    id: 9,
    category: 'quran',
    title: 'القرآن ليس كتاباً صعباً',
    surah: 'الكهف',
    ayah: 'الْحَمْدُ لِلَّهِ الَّذِي أَنزَلَ عَلَىٰ عَبْدِهِ الْكِتَابَ وَلَمْ يَجْعَل لَّهُ عِوَجًا [الكهف: 1]',
    sha_rawi:
      'الحمد هنا على أن الكتاب جاء مستقيماً بلا اعوجاج، والله خلق الإنسان للقيم والدين.',
    simplify:
      'القرآن أنزله الله مستقيماً وواضحاً ليرشدك، فلا تحتاج لتشويهه أو تأويله لتفهمه.',
    action:
      'اقرأ اليوم آية واحدة فقط واسأل نفسك: ماذا تريد هذه الآية أن تقول لي اليوم؟',
    alt_scholar: 'السعدي',
    alt_reflection:
      'أثنى الله على نفسه بإنزال الكتاب المستقيم الذي لا اختلاف فيه ولا تناقض.',
  },
  {
    id: 10,
    category: 'quran',
    title: 'سر الحروف المقطعة',
    surah: 'البقرة',
    ayah: 'الم  ذَٰلِكَ الْكِتَابُ لَا رَيْبَ ۛ فِيهِ [البقرة: 1-2]',
    sha_rawi:
      'جاءهم القرآن من نفس حروفهم ليقول لهم: من هذه الحروف أنزلنا كتاباً لا تستطيعون محاكاته.',
    simplify:
      'الله يتحدى العرب بأدواتهم نفسها، فالإعجاز في النظم الإلهي لا في الحروف الغريبة.',
    action: 'تأمل اليوم آية واحدة وقل: هذا كلام رب لا يشبه كلام البشر.',
    alt_scholar: 'ابن كثير',
    alt_reflection:
      'الحروف المقطعة تدل على أن القرآن منزل بحروف العرب ومع ذلك هم عاجزون عن الإتيان بمثله.',
  },
  {
    id: 11,
    category: 'quran',
    title: 'لماذا نزل القرآن عربياً؟',
    surah: 'يوسف',
    ayah: 'إِنَّا أَنزَلْنَاهُ قُرْآنًا عَرَبِيًّا لَّعَلَّكُمْ تَعْقِلُونَ [يوسف: 2]',
    sha_rawi:
      'العربية أوسع اللغات وأقدرها على حمل المعاني الدقيقة، والقرآن للناس جميعاً بمعانيه.',
    simplify:
      'العربية كانت الوعاء المناسب لأدق كلام، والقرآن للعالم كله لكن نزل بلسان قومه الأولين ليُفهم أولاً.',
    action: 'تعلم اليوم معنى كلمة قرآنية واحدة كنت تمر عليها دون فهم.',
    alt_scholar: 'ابن كثير',
    alt_reflection: 'نزول القرآن بلسان العرب أوضح وأبلغ في إقامة الحجة عليهم.',
  },
  {
    id: 12,
    category: 'quran',
    title: 'أحسن القصص',
    surah: 'يوسف',
    ayah: 'نَحْنُ نَقُصُّ عَلَيْكَ أَحْسَنَ الْقَصَصِ [يوسف: 3]',
    sha_rawi:
      'أحسن القصص ليس لأنه أجمل حكاية بل لأنه يحمل عبرة لكل من يقرأه.',
    simplify:
      'قصص القرآن ليست للتسلية بل لتثبيت قلبك، والفرج يأتي بعد أطول ليل.',
    action: 'اقرأ جزءاً من سورة يوسف وتوقف عند أول موقف أثر فيك.',
    alt_scholar: 'السعدي',
    alt_reflection:
      'أحسن القصص ما كان أصدق خبراً وأعظم عبرة وأبين هداية.',
  },
  {
    id: 13,
    category: 'quran',
    title: 'المتشابه اختبار للإيمان',
    surah: 'آل عمران',
    ayah: 'مِنْهُ آيَاتٌ مُّحْكَمَاتٌ هُنَّ أُمُّ الْكِتَابِ وَأُخَرُ مُتَشَابِهَاتٌ [آل عمران: 7]',
    sha_rawi: 'إدراكاتك لها حدود، فجاء المتشابه ليختبر إيمانك.',
    simplify:
      'ليس كل ما في القرآن تفهمه بعقلك، والمؤمن يقول: آمنت به كله من عند ربي.',
    action: 'اقرأ آية لم تفهمها وقل: آمنت بها لأنها من عندك يا رب.',
    alt_scholar: 'ابن القيم',
    alt_reflection:
      'الإيمان بالغيب أساس الإيمان كله، ولو كان لا يكون إلا بما نراه لما كان إيماناً.',
  },
  {
    id: 14,
    category: 'sabr',
    title: 'استعينوا بالصبر والصلاة',
    surah: 'البقرة',
    ayah: 'يَا أَيُّهَا الَّذِينَ آمَنُوا اسْتَعِينُوا بِالصَّبْرِ وَالصَّلَاةِ ۚ إِنَّ اللَّهَ مَعَ الصَّابِرِينَ [البقرة: 153]',
    sha_rawi: 'الصبر ليس السلبية بل الثبات على الطاعة، والصلاة صلة بالله.',
    simplify:
      'إذا ضاقت بك الأمور لا تجلس تنتظر بل اصبر وصلِّ، فالله مع من يصبر.',
    action: 'في أول ضيق اليوم صلِّ ركعتين قبل أن تشتكي لأحد.',
    alt_scholar: 'السعدي',
    alt_reflection:
      'الصبر ثلاثة: صبر على الطاعة وصبر عن المعصية وصبر على الأقدار.',
  },
  {
    id: 15,
    category: 'sabr',
    title: 'التوكل مع الأخذ بالأسباب',
    surah: 'الطلاق',
    ayah: 'وَمَن يَتَوَكَّلْ عَلَى اللَّهِ فَهُوَ حَسْبُهُ [الطلاق: 3]',
    sha_rawi:
      'التوكل ليس ترك الأسباب بل الأخذ بها مع اعتماد القلب على الله، فمن جعل الله كافيه كفاه.',
    simplify: 'اعمل بالأسباب ثم اطمئن، الله كافيك فلا تحمل هم ما لا تملك.',
    action:
      'بعد أن تفعل ما تستطيع في أمر يقلقك قل: توكلت على الله وهو حسبي.',
    alt_scholar: 'ابن القيم',
    alt_reflection:
      'التوكل نصف الدين والنصف الآخر الإنابة، ومن ترك الأسباب فقد عجز لا توكل.',
  },
  {
    id: 16,
    category: 'sabr',
    title: 'دروس من الهجرة النبوية',
    surah: 'التوبة',
    ayah: 'إِذْ يَقُولُ لِصَاحِبِهِ لَا تَحْزَنْ إِنَّ اللَّهَ مَعَنَا [التوبة: 40]',
    sha_rawi:
      'النبي ﷺ في الهجرة أخذ بكل الأسباب ثم توكل على الله في الغار.',
    simplify:
      'التوكل ليس تواكلاً، خطط واجتهد ثم اطمئن أن الله لن يضيعك.',
    action:
      'في أمر تخافه اليوم ضع خطة عملية واضحة ثم قل: توكلت على الحي القيوم.',
    alt_scholar: 'ابن القيم',
    alt_reflection: 'الأخذ بالأسباب من تمام التوكل وليس منافياً له.',
  },
  {
    id: 17,
    category: 'sabr',
    title: 'الصبر عند البلاء',
    surah: 'النحل',
    ayah: 'وَاصْبِرْ وَمَا صَبْرُكَ إِلَّا بِاللَّهِ [النحل: 127]',
    sha_rawi:
      'الصبر عند البلاء والشكر عند الرخاء مرتبة من مراتب الإيمان واليقين.',
    simplify:
      'الصبر ليس ضعفاً بل قوة تمنعك من الانتقام حين تغضب، والله مع الصابرين.',
    action:
      'في أول موقف يغضبك اليوم أمهل نفسك دقيقة قبل الرد وقل: اللهم أعني على الصبر.',
    alt_scholar: 'السعدي',
    alt_reflection:
      'الصبر على الأذى في سبيل الله من أعظم العبادات وبه يثبت القلب.',
  },
  {
    id: 18,
    category: 'tawbah',
    title: 'لا تقنطوا من رحمة الله',
    surah: 'الزمر',
    ayah: 'قُلْ يَا عِبَادِيَ الَّذِينَ أَسْرَفُوا عَلَىٰ أَنفُسِهِمْ لَا تَقْنَطُوا مِن رَّحْمَةِ اللَّهِ ۚ إِنَّ اللَّهَ يَغْفِرُ الذُّنُوبَ جَمِيعًا [الزمر: 53]',
    sha_rawi:
      'الله ينسب العباد إليه رغم إسرافهم وهذا تكريم، والمغفرة مشروطة بالتوبة.',
    simplify:
      'مهما أخطأت فباب الله مفتوح، واليأس من الرحمة أكبر من الذنب نفسه.',
    action:
      'قل اليوم: اللهم إنك عفو تحب العفو فاعف عني، وتب عن ذنب تعرفه في نفسك.',
    alt_scholar: 'ابن عثيمين',
    alt_reflection:
      'هذه الآية من أوسع آيات الرحمة، فدلت أن الرحمة تسع كل أحد.',
  },
];

export const CURATED_REFLECTIONS: ReflectionItem[] = RAW_REFLECTIONS.map((entry) => {
  const parsed = splitAyahAndReference(entry.ayah, entry.surah);
  return {
    id: `sha_rawi_ref_${entry.id}`,
    category: entry.category,
    title: entry.title,
    surah: entry.surah,
    sourceType: 'ayah',
    verseOrHadith: parsed.text,
    reference: parsed.reference,
    coreIdea: entry.sha_rawi,
    coreIdeaLabel: 'الفكرة الأساسية (الشيخ الشعراوي)',
    simplification: entry.simplify,
    practicalStep: entry.action,
    alternativeReflection: {
      scholar: entry.alt_scholar,
      text: entry.alt_reflection,
    },
    createdAt: entry.id,
  };
});

export function loadFavoriteReflectionIds(): Set<string> {
  try {
    const raw = localStorage.getItem(REFLECTIONS_FAVORITES_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return new Set(Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

export function saveFavoriteReflectionIds(ids: Set<string>): void {
  try {
    localStorage.setItem(REFLECTIONS_FAVORITES_KEY, JSON.stringify(Array.from(ids)));
  } catch {
    // Ignore storage errors
  }
}

export function loadCustomReflections(): ReflectionItem[] {
  try {
    const raw = localStorage.getItem(REFLECTIONS_CUSTOM_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is ReflectionItem =>
          Boolean(item && typeof item.id === 'string' && typeof item.title === 'string'),
      )
      .map((item) => ({
        ...item,
        category:
          item.category in REFLECTION_CATEGORY_META ? item.category : 'quran',
      }));
  } catch {
    return [];
  }
}

export function saveCustomReflections(items: ReflectionItem[]): void {
  try {
    localStorage.setItem(REFLECTIONS_CUSTOM_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage errors
  }
}

export function getTotalReflectionsCount(): number {
  return CURATED_REFLECTIONS.length + loadCustomReflections().length;
}
