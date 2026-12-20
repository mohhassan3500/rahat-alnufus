import { useState } from 'react';
import { Category, CATEGORY_THEMES } from '../types/media';

const ICON_PATHS: Record<Category['iconKey'], string> = {
  remembrances: '/src/assets/images/icon_remembrances_1796594029955.jpg',
  supplications: '/src/assets/images/icon_supplications_1796594029976.jpg',
  wisdom: '/src/assets/images/icon_wisdom_1796594030685.jpg',
  hadiths: '/src/assets/images/icon_hadiths_1796594031372.jpg',
  reflections: '/icon-192.png',
  adhkar: '/icon-192.png',
  names: '/icon-192.png',
  quran_duas: '/icon-192.png',
  custom: '/src/assets/images/icon_custom_1796594031378.jpg',
};

interface CategoryIconProps {
  category: Category;
  size?: 'sm' | 'md' | 'lg';
}

export function CategoryIcon({ category, size = 'md' }: CategoryIconProps) {
  const [failed, setFailed] = useState(false);
  const theme = CATEGORY_THEMES[category.color];
  const src = ICON_PATHS[category.iconKey];

  const sizeClass =
    size === 'sm'
      ? 'w-12 h-12 rounded-xl'
      : size === 'lg'
        ? 'w-20 h-20 rounded-2xl'
        : 'w-16 h-16 sm:w-20 sm:h-20 rounded-2xl';

  // For custom categories with colors other than teal, tint a clean 3D geometric seal SVG
  // or apply subtle hue harmonizing around the generated celadon star seal.
  const useTintedSvgFallback =
    failed ||
    category.iconKey === 'adhkar' ||
    category.iconKey === 'names' ||
    category.iconKey === 'quran_duas' ||
    (category.iconKey === 'custom' && category.color !== 'teal');

  return (
    <div
      className={`${sizeClass} ${theme.iconBg} overflow-hidden shrink-0 flex items-center justify-center shadow-sm ring-1 ring-black/5`}
    >
      {!useTintedSvgFallback ? (
        <img
          src={src}
          alt={category.name}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="w-full h-full object-cover select-none"
        />
      ) : (
        <svg
          viewBox="0 0 64 64"
          className="w-3/4 h-3/4 drop-shadow-sm"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={`grad-${category.id}`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor={theme.swatchHex} stopOpacity="0.9" />
              <stop offset="100%" stopColor={theme.swatchHex} stopOpacity="0.55" />
            </linearGradient>
          </defs>
          {/* 3D layered Islamic 8-pointed star seal */}
          <rect
            x="16"
            y="16"
            width="32"
            height="32"
            rx="4"
            fill={`url(#grad-${category.id})`}
            transform="translate(0 2)"
            opacity="0.35"
          />
          <rect
            x="16"
            y="16"
            width="32"
            height="32"
            rx="4"
            fill={`url(#grad-${category.id})`}
            transform="rotate(45 32 32)"
          />
          <rect
            x="16"
            y="16"
            width="32"
            height="32"
            rx="4"
            fill={`url(#grad-${category.id})`}
          />
          <circle cx="32" cy="32" r="8" fill="#FFFFFF" fillOpacity="0.88" />
        </svg>
      )}
    </div>
  );
}
