import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

export const maxDuration = 10;

// Strictly locked to Male Egyptian Neural voice
const LOCKED_VOICE = {
  name: 'ar-EG-ShakirNeural',
  locale: 'ar-EG',
  tag: 'edge-ar-EG-ShakirNeural',
};

const MAX_TEXT_LENGTH = 90;
const EDGE_TIMEOUT_MS = 5000;

// In-memory LRU-style cache for fast repeat playback
const MAX_CACHE_ENTRIES = 500;
const ttsCache = new Map();
const inFlightRequests = new Map();

/**
 * Cleans Arabic text before TTS:
 * - Replaces ﷺ with صلى الله عليه وسلم and ﷻ with جل جلاله
 * - Strips all Arabic tashkeel/diacritics (\u064B-\u065F, \u0670, \u0640, \u06D6-\u06ED)
 * - Removes brackets, emojis, pictographs, list numbers, English letters
 * - Replaces newlines with a single space
 * - Collapses whitespace
 */
function cleanAndStripArabicText(raw) {
  return String(raw || '')
    .replace(/ﷺ/g, 'صلى الله عليه وسلم')
    .replace(/ﷻ/g, 'جل جلاله')
    .replace(/\uFFFD/g, '، ')
    .replace(/…/g, '، ')
    // Strip Arabic diacritics / tashkeel & Quranic annotation signs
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

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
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

async function synthesizeWithEdge(text, timeoutMs) {
  const tts = new MsEdgeTTS();
  let timer = null;
  const safeText = escapeXml(text);
  try {
    await tts.setMetadata(
      LOCKED_VOICE.name,
      OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3,
      { voiceLocale: LOCKED_VOICE.locale },
    );

    const audioBuffer = await new Promise((resolve, reject) => {
      const chunks = [];
      let settled = false;

      const finish = (err, result) => {
        if (settled) return;
        settled = true;
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        if (err) reject(err);
        else resolve(result);
      };

      timer = setTimeout(() => {
        finish(new Error(`${LOCKED_VOICE.name} timeout after ${timeoutMs}ms`));
      }, timeoutMs);

      let audioStream;
      try {
        ({ audioStream } = tts.toStream(safeText));
      } catch (err) {
        finish(err);
        return;
      }

      audioStream.on('data', (chunk) => {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      });
      audioStream.on('end', () => {
        finish(null, Buffer.concat(chunks));
      });
      audioStream.on('error', (err) => {
        finish(err);
      });
    });

    if (isValidMp3(audioBuffer)) {
      return audioBuffer;
    }
    throw new Error('Invalid MP3 buffer from Edge TTS');
  } finally {
    if (timer) clearTimeout(timer);
    try {
      if (typeof tts.close === 'function') tts.close();
    } catch {
      // Ignore close error
    }
  }
}

async function synthesizeGoogleTTS(text) {
  const url = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=ar&q=${encodeURIComponent(text)}`;
  const resp = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      Referer: 'https://translate.google.com/',
    },
  });
  if (!resp.ok) {
    throw new Error(`Google TTS failed with status ${resp.status}`);
  }
  const arrayBuf = await resp.arrayBuffer();
  const buffer = Buffer.from(arrayBuf);
  if (!isValidMp3(buffer)) {
    throw new Error('Google TTS returned invalid MP3 buffer');
  }
  return buffer;
}

async function synthesizeAudio(text, forceFallback = false) {
  if (forceFallback) {
    const buffer = await synthesizeGoogleTTS(text);
    return { buffer, engine: 'google-translate-ar' };
  }

  // 1. Try Edge TTS (ar-EG-ShakirNeural) with strict 5-second timeout
  try {
    const buffer = await synthesizeWithEdge(text, EDGE_TIMEOUT_MS);
    return { buffer, engine: LOCKED_VOICE.tag };
  } catch (_edgeErr) {
    // 2. Immediately fallback to fast HTTP Google Translate TTS (tl=ar) so it never hangs
    const buffer = await synthesizeGoogleTTS(text);
    return { buffer, engine: 'google-translate-ar' };
  }
}

function sendAudioResponse(req, res, buffer, engine, isHit) {
  const cacheHeader = 'public, max-age=86400';
  const totalLength = buffer.length;

  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', 'audio/mpeg');
  res.setHeader('Cache-Control', cacheHeader);
  res.setHeader('X-TTS-Engine', engine);
  res.setHeader('X-TTS-Cache', isHit ? 'HIT' : 'MISS');

  // Handle Safari HTTP Range requests (crucial for native iOS Safari <audio src="...">)
  const range = req.headers.range;
  if (range && range.startsWith('bytes=')) {
    const parts = range.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10) || 0;
    const end = parts[1] ? parseInt(parts[1], 10) : totalLength - 1;

    if (start >= totalLength || end >= totalLength || start > end) {
      res.setHeader('Content-Range', `bytes */${totalLength}`);
      res.status(416).end();
      return;
    }

    const chunk = buffer.subarray(start, end + 1);
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${totalLength}`);
    res.setHeader('Content-Length', String(chunk.length));
    res.send(chunk);
    return;
  }

  res.setHeader('Content-Length', String(totalLength));
  res.status(200).send(buffer);
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const rawQuery = req.query?.text;
  const rawText = Array.isArray(rawQuery) ? rawQuery[0] : rawQuery;
  const forceFallback = req.query?.fallback === '1' || req.query?.fallback === 'true';

  if (typeof rawText !== 'string' || !rawText.trim()) {
    res.status(400).json({ error: 'Missing required text parameter' });
    return;
  }

  const cleaned = cleanAndStripArabicText(rawText).slice(0, MAX_TEXT_LENGTH);
  if (!cleaned) {
    res.status(400).json({ error: 'Text contains no speakable content' });
    return;
  }

  const cacheKey = `${forceFallback ? 'fallback' : LOCKED_VOICE.name}:${cleaned}`;

  const cached = getCachedAudio(cacheKey);
  if (cached) {
    sendAudioResponse(req, res, cached.buffer, cached.engine, true);
    return;
  }

  let pending = inFlightRequests.get(cacheKey);
  if (!pending) {
    pending = synthesizeAudio(cleaned, forceFallback)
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
  } catch (_err) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(500).json({ error: 'TTS synthesis failed' });
  }
}


