import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

// Primary: Male Egyptian Neural voice
const PRIMARY_VOICE = { name: 'ar-EG-ShakirNeural', locale: 'ar-EG', tag: 'edge-ar-EG-ShakirNeural' };
// Male Edge Neural fallbacks only (no VoiceRSS, no gTTS, no StreamElements, no female voices)
const FALLBACK_VOICES = [
  { name: 'ar-SA-HamedNeural', locale: 'ar-SA', tag: 'edge-ar-SA-HamedNeural' },
  { name: 'ar-AE-HamdanNeural', locale: 'ar-AE', tag: 'edge-ar-AE-HamdanNeural' },
];

// Compact timeouts so primary attempt + male fallback finishes within client's 8s timeout
const PRIMARY_TIMEOUT_MS = 3800;
const FALLBACK_TIMEOUT_MS = 5500;
const MAX_TEXT_LENGTH = 500;

// In-memory circuit breaker when ShakirNeural drops connections upstream
const SHAKIR_COOLDOWN_MS = 5 * 60_000;
let shakirCooldownUntil = 0;

// In-memory LRU-style cache (insertion order) for fast repeat playback
const MAX_CACHE_ENTRIES = 200;
const ttsCache = new Map();
const inFlightRequests = new Map();

function cleanArabicText(raw) {
  return String(raw || '')
    .replace(/ﷺ/g, 'صلى الله عليه وسلم')
    .replace(/ﷻ/g, 'جل جلاله')
    .replace(/\r\n?/g, '\n')
    // Remove leading list markers like "1.", "2)", "1-", "١.", "١-"
    .replace(/(?:^|\n)\s*(?:\d+|[٠-٩]+)\s*[.\-)\]:]+\s*/g, '\n')
    // Replace newlines with ". "
    .replace(/\n+/g, '. ')
    // Remove inline numbered list bullets after sentence punctuation like ". 1-" or ". 2."
    .replace(/([.،؛:!?؟])\s*(?:\d+|[٠-٩]+)\s*[.\-)\]:]+\s*/g, '$1 ')
    // Strip emojis & pictographs
    .replace(/\p{Extended_Pictographic}|\uFE0F|\u200D/gu, ' ')
    // Strip Arabic tashkeel / diacritics / tatweel
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    // Replace ampersand with Arabic "and"
    .replace(/&/g, ' و ')
    // Strip brackets, quotes, bullets, and excessive symbols
    .replace(/[()[\]{}<>«»""“”‘’'"•▪︎▸▹►…—–_~`^*#|\\/+=@]/g, ' ')
    // Normalize repeated punctuation & whitespace
    .replace(/\s*([.,،؛:!?؟])\s*/g, '$1 ')
    .replace(/([.,،؛:!?؟])(?:\s*[.,،؛:!?؟])+/g, '$1 ')
    .replace(/\s+/g, ' ')
    .replace(/^[.,،؛:\s]+|[.,،؛:\s]+$/g, '')
    .trim();
}

function isValidMp3(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 64) return false;
  if (buffer.subarray(0, 6).toString('utf8') === 'ERROR:') return false;
  const hasId3 =
    buffer[0] === 0x49 && buffer[1] === 0x44 && buffer[2] === 0x33; // "ID3"
  const hasMpegSync = buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0;
  return hasId3 || hasMpegSync;
}

function setCachedAudio(key, entry) {
  if (ttsCache.has(key)) {
    ttsCache.delete(key);
  }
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

async function synthesizeWithEdgeVoice(text, voice, timeoutMs) {
  const tts = new MsEdgeTTS();
  let timer = null;
  try {
    await tts.setMetadata(
      voice.name,
      OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3,
      { voiceLocale: voice.locale },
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
        finish(new Error(`${voice.name} timeout after ${timeoutMs}ms`));
      }, timeoutMs);

      let audioStream;
      try {
        ({ audioStream } = tts.toStream(text));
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
    throw new Error(`${voice.name} returned invalid MP3`);
  } finally {
    if (timer) clearTimeout(timer);
    try {
      if (typeof tts.close === 'function') tts.close();
    } catch {
      // Ignore close errors
    }
  }
}

async function synthesizeMaleArabic(text) {
  const now = Date.now();
  const shakirAvailable = now >= shakirCooldownUntil;

  // 1. Primary: Male Egyptian Neural (ar-EG-ShakirNeural)
  if (shakirAvailable) {
    try {
      const buffer = await synthesizeWithEdgeVoice(text, PRIMARY_VOICE, PRIMARY_TIMEOUT_MS);
      shakirCooldownUntil = 0;
      return { buffer, engine: PRIMARY_VOICE.tag };
    } catch {
      shakirCooldownUntil = Date.now() + SHAKIR_COOLDOWN_MS;
      console.info(
        'TTS fallback: ar-EG-ShakirNeural unavailable upstream, serving male ar-SA-HamedNeural.',
      );
    }
  }

  // 2. Fallbacks: Male Saudi & Emirati Edge Neural voices only
  let lastError = null;
  for (const voice of FALLBACK_VOICES) {
    try {
      const buffer = await synthesizeWithEdgeVoice(text, voice, FALLBACK_TIMEOUT_MS);
      return { buffer, engine: voice.tag };
    } catch (err) {
      lastError = err;
      console.info(`TTS fallback: ${voice.name} unavailable, trying next male engine.`);
    }
  }

  throw lastError || new Error('All male Edge TTS engines failed');
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const rawQuery = req.query?.text;
  const rawText = Array.isArray(rawQuery) ? rawQuery[0] : rawQuery;

  if (typeof rawText !== 'string' || !rawText.trim()) {
    res.status(400).json({ error: 'Missing required text query parameter' });
    return;
  }

  const rawIdQuery = req.query?.id;
  const rawId = Array.isArray(rawIdQuery) ? rawIdQuery[0] : rawIdQuery;
  const safeId =
    typeof rawId === 'string' && rawId.trim()
      ? rawId.trim().replace(/[^a-zA-Z0-9:_-]/g, '').slice(0, 64)
      : '';

  const cleaned = cleanArabicText(rawText).slice(0, MAX_TEXT_LENGTH);
  if (!cleaned) {
    res.status(400).json({ error: 'Text contains no speakable content' });
    return;
  }

  const cacheKey = safeId ? `${safeId}:${cleaned}` : cleaned;
  const cacheHeader = 'public, max-age=31536000, s-maxage=31536000, immutable';

  const cached = getCachedAudio(cacheKey);
  if (cached) {
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Cache-Control', cacheHeader);
    res.setHeader('Content-Length', String(cached.buffer.length));
    res.setHeader('X-TTS-Engine', cached.engine);
    res.setHeader('X-TTS-Cache', 'HIT');
    if (safeId) res.setHeader('X-TTS-Id', safeId);
    res.status(200).send(cached.buffer);
    return;
  }

  let pending = inFlightRequests.get(cacheKey);
  if (!pending) {
    pending = synthesizeMaleArabic(cleaned)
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
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Cache-Control', cacheHeader);
    res.setHeader('Content-Length', String(buffer.length));
    res.setHeader('X-TTS-Engine', engine);
    res.setHeader('X-TTS-Cache', 'MISS');
    if (safeId) res.setHeader('X-TTS-Id', safeId);
    res.status(200).send(buffer);
  } catch (err) {
    console.warn('All male Edge TTS engines failed:', err?.message || err);
    res.status(502).json({ error: 'Failed to synthesize male Arabic audio' });
  }
}
