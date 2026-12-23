#!/usr/bin/env node
/**
 * Build-time static MP3 generator for Arabic card narration.
 * Uses msedge-tts with male Egyptian neural voice: ar-EG-ShakirNeural.
 *
 * Covers:
 * - Names of Allah (title + meaning + simplify + action) -> card-{id}.mp3
 * - Adhkar (title + text + virtue + action) -> card-{id}.mp3
 * - Hadith, Wisdom, Teachings, Ritha/Elegy (title + text + benefit/simplify + action) -> card-{id}.mp3
 * - Reflections explanations (title + sha_rawi + simplify + action) -> card-{10000 + id}.mp3
 * - Quranic dua explanations (title + benefit + action) -> card-{15000 + id}.mp3
 *
 * - Skips already-existing non-empty files in public/audio/card-{id}.mp3
 * - Skips Quranic dua ayah audio (EveryAyah Maher Al-Muaiqly)
 * - Runs with concurrency = 6
 * - Never fails the build if Edge TTS fails on any card (/api/tts handles it at runtime)
 */

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const OUTPUT_DIR = path.join(ROOT_DIR, 'public', 'audio');

const EDGE_VOICE = 'ar-EG-ShakirNeural';
const EDGE_LOCALE = 'ar-EG';
const CONCURRENCY = 6;
const MAX_RETRIES = 1;
const ATTEMPT_TIMEOUT_MS = 10_000;
const MAX_RUN_MS = 35_000;
const MAX_TEXT_CHARS = 950;

const JSON_SOURCES = [
  { file: 'src/data/names.json', kind: 'name', force: false },
  { file: 'src/data/adhkar.json', kind: 'dhikr', force: false },
  { file: 'src/data/hadiths.json', kind: 'standard', force: false },
  { file: 'src/data/wisdom.json', kind: 'standard', force: true },
  { file: 'src/data/teachings.json', kind: 'standard', force: false },
  { file: 'src/data/elegy.json', kind: 'standard', force: true },
];

function cleanTextForSpeech(raw) {
  return String(raw || '')
    .replace(/ﷺ/g, 'صلى الله عليه وسلم')
    .replace(/\r\n?/g, '\n')
    .replace(/^\s*(?:\d+|[٠-٩]+)\s*[.\-)\]]\s*/gm, '')
    .replace(/\n+/g, '. ')
    // Strip Arabic tashkeel / diacritics / tatweel for cleaner & more reliable synthesis
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    // Strip SSML-sensitive and decorative symbols
    .replace(/[<>]/g, ' ')
    .replace(/&/g, ' و ')
    .replace(/[«»""“”‘’•▪︎▸▹►…—–_~`^*#()[\]{}]/g, ' ')
    .replace(/\s*([.,،؛:!?؟])\s*/g, '$1 ')
    .replace(/(?:\.\s*){2,}/g, '. ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_TEXT_CHARS);
}

function buildNarration(item, kind) {
  if (kind === 'name') {
    const title = String(item.name ?? item.title ?? '').trim();
    const meaning = String(item.meaning ?? '').trim();
    const simplify = String(item.simplify ?? '').trim();
    const action = String(item.action ?? '').trim();
    return cleanTextForSpeech([title, meaning, simplify, action].filter(Boolean).join('. '));
  }

  if (kind === 'dhikr') {
    const title = String(item.title ?? '').trim();
    const text = String(item.text ?? '').trim();
    const virtue = String(item.virtue ?? '').trim();
    const action = String(item.action ?? '').trim();
    return cleanTextForSpeech([title, text, virtue, action].filter(Boolean).join('. '));
  }

  if (kind === 'reflection') {
    const title = String(item.title ?? '').trim();
    const shaRawi = String(item.sha_rawi ?? '').trim();
    const simplify = String(item.simplify ?? '').trim();
    const action = String(item.action ?? '').trim();
    return cleanTextForSpeech([title, shaRawi, simplify, action].filter(Boolean).join('. '));
  }

  if (kind === 'quran_dua_explain') {
    const title = String(item.title ?? '').trim();
    const benefit = String(item.benefit ?? '').trim();
    const action = String(item.action ?? '').trim();
    return cleanTextForSpeech([title, benefit, action].filter(Boolean).join('. '));
  }

  // standard: hadith, wisdom, teaching, elegy/ritha
  const title = String(item.title ?? '').trim();
  const text = String(item.text ?? '').trim();
  const explanation = String(item.benefit ?? item.simplify ?? '').trim();
  const action = String(item.action ?? '').trim();
  return cleanTextForSpeech([title, text, explanation, action].filter(Boolean).join('. '));
}

function extractReflectionEntriesFromTs(tsSource) {
  const entries = [];
  const blockRegex = /\{\s*id:\s*(\d+)[\s\S]*?\n\s*\}/g;
  const pickString = (block, field) => {
    const re = new RegExp(`${field}:\\s*'((?:\\\\'|[^'])*)'`);
    const m = block.match(re);
    return m ? m[1].replace(/\\'/g, "'").replace(/\\n/g, ' ') : '';
  };

  let match;
  while ((match = blockRegex.exec(tsSource)) !== null) {
    const rawId = Number(match[1]);
    const block = match[0];
    const sha_rawi = pickString(block, 'sha_rawi');
    if (!Number.isFinite(rawId) || !sha_rawi) continue;
    entries.push({
      id: 10000 + rawId,
      title: pickString(block, 'title'),
      sha_rawi,
      simplify: pickString(block, 'simplify'),
      action: pickString(block, 'action'),
    });
  }
  return entries;
}

function isValidMp3(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 256) return false;
  if (buffer.subarray(0, 6).toString('utf8') === 'ERROR:') return false;
  const hasId3 = buffer[0] === 0x49 && buffer[1] === 0x44 && buffer[2] === 0x33;
  const hasMpegSync = buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0;
  return hasId3 || hasMpegSync;
}

async function isNonEmptyFile(filePath) {
  try {
    const stat = await fsp.stat(filePath);
    return stat.isFile() && stat.size > 0;
  } catch {
    return false;
  }
}

async function synthesizeEdgeMp3(text) {
  let lastError = null;
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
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
          finish(new Error(`Timeout after ${ATTEMPT_TIMEOUT_MS}ms`));
        }, ATTEMPT_TIMEOUT_MS);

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
        audioStream.on('end', () => finish(null, Buffer.concat(chunks)));
        audioStream.on('error', (err) => finish(err));
      });

      if (isValidMp3(audioBuffer)) {
        return audioBuffer;
      }
      lastError = new Error('Invalid MP3 payload');
    } catch (err) {
      lastError = err;
    } finally {
      if (timer) clearTimeout(timer);
      try {
        if (typeof tts.close === 'function') tts.close();
      } catch {
        // Ignore
      }
    }

    if (attempt < MAX_RETRIES) {
      await new Promise((r) => setTimeout(r, 350 * attempt));
    }
  }

  throw lastError || new Error('Edge TTS failed');
}

async function runWithConcurrency(tasks, limit) {
  let cursor = 0;
  async function worker() {
    while (cursor < tasks.length) {
      const idx = cursor++;
      await tasks[idx]();
    }
  }
  const workers = Array.from({ length: Math.min(limit, tasks.length) }, () => worker());
  await Promise.all(workers);
}

async function main() {
  if (process.env.SKIP_AUDIO_BUILD === '1') {
    console.log('[build_audio] Skipped via SKIP_AUDIO_BUILD=1');
    return;
  }

  await fsp.mkdir(OUTPUT_DIR, { recursive: true });

  const jobs = [];

  for (const { file, kind, force } of JSON_SOURCES) {
    const fullPath = path.join(ROOT_DIR, file);
    if (!fs.existsSync(fullPath)) {
      console.warn(`[build_audio] Missing data file: ${file}`);
      continue;
    }

    const raw = await fsp.readFile(fullPath, 'utf8');
    const items = JSON.parse(raw);
    if (!Array.isArray(items)) continue;

    for (const item of items) {
      if (!item || typeof item !== 'object' || item.id === undefined || item.id === null) continue;
      if (item.type === 'quran_dua' || item.surah_num) continue;

      const cardId = Number(item.id);
      if (!Number.isFinite(cardId)) continue;

      const text = buildNarration(item, kind);
      if (!text) continue;

      jobs.push({
        cardId,
        kind,
        force: Boolean(force || item.type === 'wisdom'),
        text,
        outPath: path.join(OUTPUT_DIR, `card-${cardId}.mp3`),
      });
    }
  }

  // Reflections explanations (IDs 10001..10036, 10062..10081)
  const reflectionsPath = path.join(ROOT_DIR, 'src/data/reflections.ts');
  if (fs.existsSync(reflectionsPath)) {
    const reflectionsSource = await fsp.readFile(reflectionsPath, 'utf8');
    const reflectionEntries = extractReflectionEntriesFromTs(reflectionsSource);
    for (const entry of reflectionEntries) {
      const text = buildNarration(entry, 'reflection');
      if (!text) continue;
      jobs.push({
        cardId: entry.id,
        kind: 'reflection',
        text,
        outPath: path.join(OUTPUT_DIR, `card-${entry.id}.mp3`),
      });
    }
  }

  // Quranic dua explanations (IDs 15201..15240) — ayah audio stays on EveryAyah (Maher Al-Muaiqly)
  const quranDuasPath = path.join(ROOT_DIR, 'src/data/quranDuas.json');
  if (fs.existsSync(quranDuasPath)) {
    const raw = await fsp.readFile(quranDuasPath, 'utf8');
    const items = JSON.parse(raw);
    if (Array.isArray(items)) {
      for (const item of items) {
        if (!item || typeof item !== 'object' || item.id === undefined || item.id === null) continue;
        const rawId = Number(item.id);
        if (!Number.isFinite(rawId)) continue;
        const cardId = 15000 + rawId;
        const text = buildNarration(item, 'quran_dua_explain');
        if (!text) continue;
        jobs.push({
          cardId,
          kind: 'quran_dua_explain',
          force: false,
          text,
          outPath: path.join(OUTPUT_DIR, `card-${cardId}.mp3`),
        });
      }
    }
  }

  let skipped = 0;
  let generated = 0;
  let failed = 0;
  const pendingJobs = [];

  for (const job of jobs) {
    if (!job.force && (await isNonEmptyFile(job.outPath))) {
      skipped += 1;
    } else {
      pendingJobs.push(job);
    }
  }

  if (pendingJobs.length === 0) {
    console.log(
      `[build_audio] All ${jobs.length} card MP3 files already exist (skipped=${skipped}).`,
    );
    return;
  }

  console.log(
    `[build_audio] Generating ${pendingJobs.length} missing MP3 files (skipped=${skipped}, total=${jobs.length}, concurrency=${CONCURRENCY}, voice=${EDGE_VOICE})...`,
  );

  const startedAt = Date.now();
  const tasks = pendingJobs.map((job) => async () => {
    if (Date.now() - startedAt > MAX_RUN_MS) {
      failed += 1;
      return;
    }
    const tmpPath = `${job.outPath}.tmp`;
    try {
      const buffer = await synthesizeEdgeMp3(job.text);
      await fsp.writeFile(tmpPath, buffer);
      await fsp.rename(tmpPath, job.outPath);
      generated += 1;
      console.log(`[build_audio] OK card-${job.cardId}.mp3 (${buffer.length} bytes)`);
    } catch (err) {
      failed += 1;
      try {
        await fsp.unlink(tmpPath);
      } catch {
        // Ignore
      }
      console.warn(
        `[build_audio] SKIP card-${job.cardId}.mp3 (${err?.message || err}) — /api/tts will handle at runtime`,
      );
    }
  });

  await runWithConcurrency(tasks, CONCURRENCY);

  console.log(
    `[build_audio] Done. total=${jobs.length}, generated=${generated}, skipped=${skipped}, failed=${failed}`,
  );
}

main().catch((err) => {
  console.warn('[build_audio] Unexpected error (non-fatal):', err?.message || err);
});
