import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

const EDGE_VOICE = 'ar-EG-ShakirNeural';
const EDGE_LOCALE = 'ar-EG';
const EDGE_MAX_RETRIES = 2;
const EDGE_TIMEOUT_MS = 10000;

const GOOGLE_TTS_BASE = 'https://translate.google.com/translate_tts';
const VOICERSS_BASE = 'https://api.voicerss.org/';
const VOICERSS_LANG = 'ar-eg';

const MAX_TEXT_LENGTH = 240;
const HTTP_TIMEOUT_MS = 8000;

function isValidMp3(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 128) return false;
  if (buffer.subarray(0, 6).toString('utf8') === 'ERROR:') return false;
  const hasId3 =
    buffer[0] === 0x49 && buffer[1] === 0x44 && buffer[2] === 0x33; // "ID3"
  const hasMpegSync = buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0;
  return hasId3 || hasMpegSync;
}

async function synthesizeWithEdgeAttempt(text) {
  const tts = new MsEdgeTTS();
  let timer = null;

  try {
    await tts.setMetadata(
      EDGE_VOICE,
      OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3,
      { voiceLocale: EDGE_LOCALE },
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
        finish(new Error('Edge TTS synthesis timed out'));
      }, EDGE_TIMEOUT_MS);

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

    if (!isValidMp3(audioBuffer)) {
      throw new Error('Edge TTS returned invalid or empty MP3');
    }
    return audioBuffer;
  } finally {
    if (timer) clearTimeout(timer);
    try {
      if (typeof tts.close === 'function') {
        tts.close();
      }
    } catch {
      // Ignore close errors
    }
  }
}

async function synthesizeWithEdge(text) {
  let lastError = null;
  for (let attempt = 1; attempt <= EDGE_MAX_RETRIES; attempt += 1) {
    try {
      return await synthesizeWithEdgeAttempt(text);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError || new Error('Edge TTS failed');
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

async function synthesizeWithGoogle(text) {
  const url = `${GOOGLE_TTS_BASE}?ie=UTF-8&client=tw-ob&tl=ar&q=${encodeURIComponent(text)}`;
  const upstream = await fetchWithTimeout(url, {
    method: 'GET',
    headers: {
      'User-Agent': 'Mozilla/5.0',
      Referer: 'https://translate.google.com/',
    },
  });

  if (!upstream.ok) {
    throw new Error(`Google TTS HTTP ${upstream.status}`);
  }

  const audioBuffer = Buffer.from(await upstream.arrayBuffer());
  if (!isValidMp3(audioBuffer)) {
    throw new Error('Google TTS returned invalid MP3');
  }
  return audioBuffer;
}

async function synthesizeWithVoiceRssEgyptian(text) {
  const apiKey = (
    process.env.VOICERSS_API_KEY ||
    process.env.VITE_VOICERSS_API_KEY ||
    ''
  ).trim();
  if (!apiKey) {
    throw new Error('VoiceRSS API key is not configured');
  }

  const url =
    `${VOICERSS_BASE}?key=${encodeURIComponent(apiKey)}` +
    `&hl=${VOICERSS_LANG}&c=MP3&f=16khz_16bit_mono&src=${encodeURIComponent(text)}`;

  const upstream = await fetchWithTimeout(url, {
    method: 'GET',
    headers: { 'User-Agent': 'Mozilla/5.0' },
  });

  if (!upstream.ok) {
    throw new Error(`VoiceRSS HTTP ${upstream.status}`);
  }

  const contentType = (upstream.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('text/') || contentType.includes('json')) {
    throw new Error('VoiceRSS returned non-audio response');
  }

  const audioBuffer = Buffer.from(await upstream.arrayBuffer());
  if (!isValidMp3(audioBuffer)) {
    throw new Error('VoiceRSS returned invalid MP3');
  }
  return audioBuffer;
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

  const safeText = rawText.trim().slice(0, MAX_TEXT_LENGTH);

  let audioBuffer = null;
  let engine = '';

  try {
    audioBuffer = await synthesizeWithEdge(safeText);
    engine = 'edge-ar-EG-ShakirNeural';
  } catch (edgeErr) {
    console.warn('Edge TTS failed, trying Google Translate TTS:', edgeErr?.message || edgeErr);
  }

  if (!audioBuffer) {
    try {
      audioBuffer = await synthesizeWithGoogle(safeText);
      engine = 'google-ar';
    } catch (googleErr) {
      console.warn('Google TTS failed, trying VoiceRSS ar-eg:', googleErr?.message || googleErr);
    }
  }

  if (!audioBuffer) {
    try {
      audioBuffer = await synthesizeWithVoiceRssEgyptian(safeText);
      engine = 'voicerss-ar-eg';
    } catch (voiceRssErr) {
      console.warn('VoiceRSS ar-eg fallback unavailable/failed:', voiceRssErr?.message || voiceRssErr);
    }
  }

  if (!audioBuffer) {
    res.status(500).json({ error: 'Failed to synthesize Arabic audio' });
    return;
  }

  res.setHeader('Content-Type', 'audio/mpeg');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.setHeader('Content-Length', String(audioBuffer.length));
  res.setHeader('X-TTS-Engine', engine);
  res.status(200).send(audioBuffer);
}
