export const maxDuration = 60;

// Strictly locked to Male Egyptian Neural voice via Nutq.online
const LOCKED_VOICE = 'ar-EG-ShakirNeural';
const NUTQ_API_URL = 'https://nutq.online/api/generate';
const MAX_TEXT_LENGTH = 120;
const FETCH_TIMEOUT_MS = 55000;

// In-memory LRU-style cache for fast repeat playback and minimal upstream requests
const MAX_CACHE_ENTRIES = 500;
const ttsCache = new Map();
const inFlightRequests = new Map();

/**
 * Cleans Arabic text before synthesis:
 * - Replaces ﷺ with صلى الله عليه وسلم and ﷻ with جل جلاله
 * - Replaces ۝ and replacement chars with ،
 * - Strips all Arabic tashkeel/diacritics (\u064B-\u065F, \u0670, \u0640, \u06D6-\u06ED)
 * - Removes emojis, brackets, asterisks, quotes, English letters, and list numbers
 * - Replaces newlines with a single space and collapses multiple spaces
 */
function cleanAndStripArabicText(raw) {
  return String(raw || '')
    .replace(/ﷺ/g, 'صلى الله عليه وسلم')
    .replace(/ﷻ/g, 'جل جلاله')
    .replace(/[۝\uFFFD…]/g, '، ')
    // Strip all Arabic tashkeel/diacritics & Quranic annotation signs
    .replace(/[\u064B-\u065F\u0670\u0640\u06D6-\u06ED]/g, '')
    // Remove list markers like "1.", "2-", "1)", "١.", "١-"
    .replace(/(?:^|\n)\s*(?:\d+|[٠-٩]+)\s*[.\-)\]:]+\s*/g, ' ')
    // Replace newlines with space
    .replace(/\r?\n+/g, ' ')
    // Remove inline numbered list markers after punctuation
    .replace(/([.،؛:!?؟])\s*(?:\d+|[٠-٩]+)\s*[.\-)\]:]+\s*/g, '$1 ')
    // Remove emojis & pictographs
    .replace(/\p{Extended_Pictographic}|\uFE0F|\u200D/gu, ' ')
    // Remove English letters
    .replace(/[A-Za-z]+/g, ' ')
    // Replace ampersand with Arabic "and"
    .replace(/&/g, ' و ')
    // Remove brackets, asterisks, quotes, bullets, math and decorative symbols
    .replace(/[()[\]{}<>«»""“”‘’'"•▪︎▸▹►—–_~`^*#|\\/+=@$%]/g, ' ')
    // Normalize punctuation spacing and collapse duplicates
    .replace(/\s*([.,،؛:!?؟])\s*/g, '$1 ')
    .replace(/([.,،؛:!?؟])(?:\s*[.,،؛:!?؟])+/g, '$1 ')
    .replace(/\s+/g, ' ')
    .replace(/^[.,،؛:\s]+|[.,،؛:\s]+$/g, '')
    .trim();
}

function isValidMp3(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 64) return false;
  if (buffer.subarray(0, 6).toString('utf8') === 'ERROR:') return false;
  const hasId3 = buffer[0] === 0x49 && buffer[1] === 0x44 && buffer[2] === 0x33;
  const hasMpegSync = buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0;
  return hasId3 || hasMpegSync;
}

function setCachedAudio(key, entry) {
  if (ttsCache.has(key)) ttsCache.delete(key);
  ttsCache.set(key, entry);
  while (ttsCache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = ttsCache.keys().next().value;
    if (oldestKey === undefined) break;
    ttsCache.delete(oldestKey);
  }
}

function getCachedAudio(key) {
  const hit = ttsCache.get(key);
  if (!hit) return null;
  ttsCache.delete(key);
  ttsCache.set(key, hit);
  return hit;
}

async function synthesizeViaNutq(text) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const resp = await fetch(NUTQ_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'audio/mpeg, */*',
        Origin: 'https://nutq.online',
        Referer: 'https://nutq.online/',
      },
      body: JSON.stringify({
        text,
        voice: LOCKED_VOICE,
        speed: 0,
        pitch: 0,
      }),
      signal: controller.signal,
    });

    if (!resp.ok) {
      throw new Error(`Nutq TTS API responded with status ${resp.status}`);
    }

    const arrayBuf = await resp.arrayBuffer();
    const buffer = Buffer.from(arrayBuf);
    if (!isValidMp3(buffer)) {
      throw new Error('Invalid MP3 audio buffer received from Nutq.online');
    }

    return { buffer, engine: `nutq-${LOCKED_VOICE}` };
  } finally {
    clearTimeout(timer);
  }
}

function sendAudioResponse(req, res, buffer, engine, isHit) {
  const cacheHeader = 'public, max-age=86400';
  const totalLength = buffer.length;

  res.setHeader('Content-Type', 'audio/mpeg');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', cacheHeader);
  res.setHeader('X-TTS-Voice', LOCKED_VOICE);
  res.setHeader('X-TTS-Engine', engine);
  res.setHeader('X-TTS-Cache', isHit ? 'HIT' : 'MISS');

  // Support HTTP Range requests (Safari sends bytes=0-1 / bytes=0- for audio playback)
  const range = req.headers.range;
  if (range && range.startsWith('bytes=')) {
    const parts = range.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10) || 0;
    const end = parts[1] ? Math.min(parseInt(parts[1], 10), totalLength - 1) : totalLength - 1;

    if (start >= totalLength || start < 0 || start > end) {
      res.setHeader('Content-Range', `bytes */${totalLength}`);
      res.status(416).end();
      return;
    }

    const chunk = buffer.subarray(start, end + 1);
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${totalLength}`);
    res.setHeader('Content-Length', String(chunk.length));
    if (req.method === 'HEAD') {
      res.end();
    } else {
      res.send(chunk);
    }
    return;
  }

  res.setHeader('Content-Length', String(totalLength));
  if (req.method === 'HEAD') {
    res.status(200).end();
  } else {
    res.status(200).send(buffer);
  }
}

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const rawQuery = req.query?.text;
  const rawText = Array.isArray(rawQuery) ? rawQuery[0] : rawQuery;

  if (typeof rawText !== 'string' || !rawText.trim()) {
    res.status(400).json({ error: 'Missing required text parameter' });
    return;
  }

  const cleaned = cleanAndStripArabicText(rawText).slice(0, MAX_TEXT_LENGTH).trim();
  if (!cleaned) {
    res.status(400).json({ error: 'Text contains no speakable content' });
    return;
  }

  const cacheKey = `${LOCKED_VOICE}:${cleaned}`;

  const cached = getCachedAudio(cacheKey);
  if (cached) {
    sendAudioResponse(req, res, cached.buffer, cached.engine, true);
    return;
  }

  let pending = inFlightRequests.get(cacheKey);
  if (!pending) {
    pending = synthesizeViaNutq(cleaned)
      .then((result) => {
        setCachedAudio(cacheKey, result);
        return result;
      })
      .finally(() => {
        inFlightRequests.delete(cacheKey);
      });
    inFlightRequests.set(cacheKey, pending);
  }

  try {
    const { buffer, engine } = await pending;
    sendAudioResponse(req, res, buffer, engine, false);
  } catch (err) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(500).json({
      error: 'TTS synthesis failed',
      message: err instanceof Error ? err.message : 'Unknown TTS error',
    });
  }
}




