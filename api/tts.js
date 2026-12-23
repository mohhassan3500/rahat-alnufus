import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

// Primary: Male Egyptian Neural voice
const PRIMARY_VOICE = { name: 'ar-EG-ShakirNeural', locale: 'ar-EG', tag: 'edge-ar-EG-ShakirNeural' };
// Fallback 1 & 2: Male Gulf Neural voices (NEVER female)
const FALLBACK_VOICES = [
  { name: 'ar-SA-HamedNeural', locale: 'ar-SA', tag: 'edge-ar-SA-HamedNeural' },
  { name: 'ar-AE-HamdanNeural', locale: 'ar-AE', tag: 'edge-ar-AE-HamdanNeural' },
];

// Compact timeouts so worst-case primary attempt + male fallback finishes within client's 8s timeout
const PRIMARY_TIMEOUT_MS = 3800;
const FALLBACK_TIMEOUT_MS = 5500;
const HTTP_TIMEOUT_MS = 5000;
const MAX_TEXT_LENGTH = 500;

// In-memory circuit breaker when ShakirNeural drops connections upstream
const SHAKIR_COOLDOWN_MS = 5 * 60_000;
let shakirCooldownUntil = 0;

// Small in-memory LRU-style cache (insertion order) for fast repeat playback
const MAX_CACHE_ENTRIES = 200;
const ttsCache = new Map();
const inFlightRequests = new Map();

function cleanArabicText(raw) {
  return String(raw || '')
    // Strip Arabic tashkeel / diacritics / tatweel for clearer synthesis & fewer Edge drops
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    // Strip HTML/SSML-sensitive chars and decorative quotes/symbols
    .replace(/[<>]/g, ' ')
    .replace(/&/g, ' و ')
    .replace(/[«»""“”‘’•▪︎▸▹►…—–_~`^*#()[\]{}]/g, ' ')
    // Normalize repeated punctuation & whitespace
    .replace(/\s*([.,،؛:!?؟])\s*/g, '$1 ')
    .replace(/\.{2,}/g, '.')
    .replace(/\s+/g, ' ')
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
  // Refresh recency
  ttsCache.delete(key);
  ttsCache.set(key, hit);
  return hit;
}

async function synthesizeWithEdgeVoice(text, voice, timeoutMs, maxAttempts = 2) {
  let lastError = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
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
      lastError = new Error(`${voice.name} returned invalid MP3`);
    } catch (err) {
      lastError = err;
    } finally {
      if (timer) clearTimeout(timer);
      try {
        if (typeof tts.close === 'function') tts.close();
      } catch {
        // Ignore close errors
      }
    }
  }
  throw lastError || new Error(`${voice.name} synthesis failed`);
}

async function fetchWithTimeout(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HTTP_TIMEOUT_MS);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

// Optional male Saudi VoiceRSS fallback (Salim) — only if env key is configured.
// NEVER uses ar-eg (Oda / female).
async function synthesizeWithVoiceRssMale(text) {
  const apiKey = process.env.VOICERSS_API_KEY || process.env.VITE_VOICERSS_API_KEY || '';
  if (!apiKey) {
    throw new Error('VoiceRSS API key not configured');
  }

  const params = new URLSearchParams({
    key: apiKey,
    hl: 'ar-sa',
    v: 'Salim',
    src: text,
    c: 'MP3',
    f: '24khz_16bit_mono',
  });

  const upstream = await fetchWithTimeout(`https://api.voicerss.org/?${params.toString()}`, {
    method: 'GET',
  });

  if (!upstream.ok) {
    throw new Error(`VoiceRSS HTTP ${upstream.status}`);
  }

  const buf = Buffer.from(await upstream.arrayBuffer());
  if (!isValidMp3(buf)) {
    throw new Error('VoiceRSS returned invalid MP3');
  }
  return buf;
}

async function synthesizeMaleArabic(text) {
  const now = Date.now();
  const shakirAvailable = now >= shakirCooldownUntil;

  // 1. Primary: Male Egyptian Neural (ar-EG-ShakirNeural) — single fast attempt so fallback fits inside 8s
  if (shakirAvailable) {
    try {
      const buffer = await synthesizeWithEdgeVoice(text, PRIMARY_VOICE, PRIMARY_TIMEOUT_MS, 1);
      shakirCooldownUntil = 0;
      return { buffer, engine: PRIMARY_VOICE.tag };
    } catch {
      shakirCooldownUntil = Date.now() + SHAKIR_COOLDOWN_MS;
      console.info(
        'TTS fallback: ar-EG-ShakirNeural unavailable upstream, serving male ar-SA-HamedNeural.',
      );
    }
  }

  // 2. Fallbacks: Male Saudi & Emirati Neural voices (never female)
  for (const voice of FALLBACK_VOICES) {
    try {
      const buffer = await synthesizeWithEdgeVoice(text, voice, FALLBACK_TIMEOUT_MS, 1);
      return { buffer, engine: voice.tag };
    } catch {
      console.info(`TTS fallback: ${voice.name} unavailable, trying next male engine.`);
    }
  }

  // 3. Last resort: Male Saudi VoiceRSS (Salim) only if env key is configured
  const buffer = await synthesizeWithVoiceRssMale(text);
  return { buffer, engine: 'voicerss-ar-sa-Salim' };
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

  // Return cached MP3 immediately if present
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

  // Deduplicate concurrent identical synthesis requests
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
    console.warn('All male TTS engines failed:', err?.message || err);
    res.status(502).json({ error: 'Failed to synthesize male Arabic audio' });
  }
}
