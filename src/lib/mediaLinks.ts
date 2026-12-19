import { MediaType } from '../types/media';

export type LinkPlatform = 'youtube' | 'facebook' | 'vimeo' | 'soundcloud' | 'direct' | 'web';

export interface ParsedExternalLink {
  valid: boolean;
  normalizedUrl: string;
  platform: LinkPlatform;
  platformLabel: string;
  inferredMediaType: MediaType;
  embedUrl?: string;
  thumbnailUrl?: string;
  suggestedTitle: string;
  isDirectMedia: boolean;
}

export function normalizeUrlInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export function extractYouTubeId(urlStr: string): string | null {
  try {
    const url = new URL(urlStr);
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    if (host === 'youtu.be') {
      const id = url.pathname.split('/').filter(Boolean)[0];
      return id || null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
      const v = url.searchParams.get('v');
      if (v) return v;
      const parts = url.pathname.split('/').filter(Boolean);
      if (parts.length >= 2 && (parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live' || parts[0] === 'v')) {
        return parts[1];
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function extractVimeoId(urlStr: string): string | null {
  try {
    const url = new URL(urlStr);
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    if (host === 'vimeo.com' || host === 'player.vimeo.com') {
      const parts = url.pathname.split('/').filter(Boolean);
      const numeric = parts.find((p) => /^\d+$/.test(p));
      return numeric || null;
    }
  } catch {
    return null;
  }
  return null;
}

export function parseExternalMediaUrl(rawUrl: string): ParsedExternalLink {
  const normalizedUrl = normalizeUrlInput(rawUrl);
  if (!normalizedUrl) {
    return {
      valid: false,
      normalizedUrl: '',
      platform: 'web',
      platformLabel: 'رابط',
      inferredMediaType: 'audio',
      suggestedTitle: '',
      isDirectMedia: false,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(normalizedUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('UNSUPPORTED_PROTOCOL');
    }
  } catch {
    return {
      valid: false,
      normalizedUrl,
      platform: 'web',
      platformLabel: 'رابط',
      inferredMediaType: 'audio',
      suggestedTitle: '',
      isDirectMedia: false,
    };
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const pathLower = parsed.pathname.toLowerCase();

  // 1. YouTube
  const ytId = extractYouTubeId(normalizedUrl);
  if (ytId) {
    return {
      valid: true,
      normalizedUrl,
      platform: 'youtube',
      platformLabel: 'يوتيوب',
      inferredMediaType: 'video',
      embedUrl: `https://www.youtube.com/embed/${ytId}?autoplay=1&rel=0`,
      thumbnailUrl: `https://img.youtube.com/vi/${ytId}/hqdefault.jpg`,
      suggestedTitle: `مقطع يوتيوب (${ytId})`,
      isDirectMedia: false,
    };
  }

  // 2. Facebook (posts, videos, reels, watch, fb.watch)
  if (
    host === 'fb.watch' ||
    host === 'facebook.com' ||
    host.endsWith('.facebook.com')
  ) {
    return {
      valid: true,
      normalizedUrl,
      platform: 'facebook',
      platformLabel: 'فيسبوك',
      inferredMediaType: 'video',
      embedUrl: `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(normalizedUrl)}&show_text=false&autoplay=true`,
      suggestedTitle: 'مقطع من فيسبوك',
      isDirectMedia: false,
    };
  }

  // 3. Vimeo
  const vimeoId = extractVimeoId(normalizedUrl);
  if (vimeoId) {
    return {
      valid: true,
      normalizedUrl,
      platform: 'vimeo',
      platformLabel: 'فيميو',
      inferredMediaType: 'video',
      embedUrl: `https://player.vimeo.com/video/${vimeoId}?autoplay=1`,
      suggestedTitle: `فيديو فيميو (${vimeoId})`,
      isDirectMedia: false,
    };
  }

  // 4. SoundCloud
  if (host === 'soundcloud.com' || host.endsWith('.soundcloud.com')) {
    return {
      valid: true,
      normalizedUrl,
      platform: 'soundcloud',
      platformLabel: 'ساوند كلاود',
      inferredMediaType: 'audio',
      embedUrl: `https://w.soundcloud.com/player/?url=${encodeURIComponent(normalizedUrl)}&color=%23156C36&auto_play=true&show_teaser=true`,
      suggestedTitle: 'مقطع صوتي من ساوند كلاود',
      isDirectMedia: false,
    };
  }

  // 5. Direct Media File URLs
  const lastSegment = decodeURIComponent(parsed.pathname.split('/').filter(Boolean).pop() || '');
  const cleanName = lastSegment.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim();

  if (/\.(mp3|m4a|aac|wav|ogg|oga|opus|flac|amr)$/i.test(pathLower)) {
    return {
      valid: true,
      normalizedUrl,
      platform: 'direct',
      platformLabel: 'رابط صوتي مباشر',
      inferredMediaType: 'audio',
      suggestedTitle: cleanName || `ملف صوتي من ${host}`,
      isDirectMedia: true,
    };
  }

  if (/\.(mp4|m4v|webm|mov|mkv|ogv|3gp)$/i.test(pathLower)) {
    return {
      valid: true,
      normalizedUrl,
      platform: 'direct',
      platformLabel: 'رابط فيديو مباشر',
      inferredMediaType: 'video',
      suggestedTitle: cleanName || `فيديو من ${host}`,
      isDirectMedia: true,
    };
  }

  if (/\.(jpg|jpeg|png|webp|gif|bmp|svg|avif)$/i.test(pathLower)) {
    return {
      valid: true,
      normalizedUrl,
      platform: 'direct',
      platformLabel: 'رابط صورة مباشر',
      inferredMediaType: 'image',
      thumbnailUrl: normalizedUrl,
      suggestedTitle: cleanName || `صورة من ${host}`,
      isDirectMedia: true,
    };
  }

  // 6. General Webpage / Other Social Platforms (Instagram, TikTok, Telegram, Islamic portals, etc.)
  let platformLabel = host;
  if (host.includes('instagram.com')) platformLabel = 'إنستغرام';
  else if (host.includes('tiktok.com')) platformLabel = 'تيك توك';
  else if (host.includes('t.me') || host.includes('telegram')) platformLabel = 'تيليجرام';
  else if (host.includes('archive.org')) platformLabel = 'أرشيف الإنترنت';

  return {
    valid: true,
    normalizedUrl,
    platform: 'web',
    platformLabel,
    inferredMediaType: 'audio',
    suggestedTitle: cleanName || `مقطع من ${platformLabel}`,
    isDirectMedia: false,
  };
}
