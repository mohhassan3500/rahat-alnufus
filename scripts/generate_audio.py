#!/usr/bin/env python3
"""Generate local Arabic MP3 narration files for card sections.

Engine order (gTTS removed):
1. Primary: edge-tts (default: ar-EG-ShakirNeural; selectable: ar-EG-SalmaNeural)
2. Primary fallback: StreamElements ar-SA-HamedNeural
3. Secondary fallback: StreamElements ar-AE-HamdanNeural
4. Tertiary fallback: VoiceRSS hl=ar-sa (male Salim) via VITE_VOICERSS_API_KEY env var
"""

import asyncio
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Optional

try:
    import edge_tts
except ImportError:
    edge_tts = None  # type: ignore[assignment]

ROOT_DIR = Path(__file__).resolve().parent.parent
OUTPUT_DIR = ROOT_DIR / "public" / "audio"

DEFAULT_VOICE = "ar-EG-ShakirNeural"
ALLOWED_VOICES = {
    "ar-EG-ShakirNeural",
    "ar-EG-SalmaNeural",
}

STREAMELEMENTS_BASE = "https://api.streamelements.com/kappa/v2/speech"
STREAMELEMENTS_FALLBACK_VOICES = [
    "ar-SA-HamedNeural",
    "ar-AE-HamdanNeural",
]
STREAMELEMENTS_MAX_CHUNK = 180

VOICERSS_BASE = "https://api.voicerss.org/"
VOICERSS_LANG = "ar-sa"
# Keep chunks short because UTF-8 Arabic percent-encoding expands ~6x per character
VOICERSS_MAX_CHUNK = 280

EDGE_MAX_RETRIES = 2
EDGE_TIMEOUT_SECONDS = 45
EDGE_CONSECUTIVE_FAIL_LIMIT = 2
HTTP_TIMEOUT_SECONDS = 30
REQUEST_DELAY_SECONDS = 0.35

# All card collections that use /audio/card-{id}.mp3
SOURCES = [
    ("src/data/hadiths.json", "standard"),
    ("src/data/wisdom.json", "standard"),
    ("src/data/teachings.json", "teaching"),
    ("src/data/elegy.json", "standard"),
]

# Keep Arabic letters, Arabic diacritics, digits, whitespace, and basic punctuation
ALLOWED_CHARS_RE = re.compile(
    r"[^\u0600-\u06FF\u064B-\u065F\u0670\u0660-\u06690-9a-zA-Z\s.,!?؟؛:،\-()\"'«»]"
)
LIST_PREFIX_RE = re.compile(r"(?m)^\s*(?:\d+|[٠-٩]+)\s*[.\-)\]]\s*")
MULTI_SPACE_RE = re.compile(r"\s+")
MULTI_DOT_RE = re.compile(r"(?:\.\s*){2,}")
SENTENCE_SPLIT_RE = re.compile(r"(?:(?<=(?<!\d)\.)|(?<=[!?؟؛:]))\s+")


def clean_text_for_speech(raw_text: str) -> str:
    text = raw_text.replace("ﷺ", "صلى الله عليه وسلم")
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = LIST_PREFIX_RE.sub("", text)
    text = text.replace("\n", ". ")
    text = ALLOWED_CHARS_RE.sub(" ", text)
    text = MULTI_DOT_RE.sub(". ", text)
    text = MULTI_SPACE_RE.sub(" ", text).strip()
    return text


def split_into_chunks(text: str, max_len: int) -> list[str]:
    cleaned = text.strip()
    if not cleaned:
        return []
    if len(cleaned) <= max_len:
        return [cleaned]

    sentences = [s.strip() for s in SENTENCE_SPLIT_RE.split(cleaned) if s.strip()]
    chunks: list[str] = []
    current = ""

    def push_long_piece(piece: str) -> None:
        words = piece.split()
        buf = ""
        for word in words:
            candidate = f"{buf} {word}".strip() if buf else word
            if len(candidate) <= max_len:
                buf = candidate
            else:
                if buf:
                    chunks.append(buf)
                # Hard slice only if a single token exceeds max_len
                while len(word) > max_len:
                    chunks.append(word[:max_len])
                    word = word[max_len:]
                buf = word
        if buf:
            chunks.append(buf)

    for sentence in sentences:
        if len(sentence) > max_len:
            if current:
                chunks.append(current)
                current = ""
            push_long_piece(sentence)
            continue

        candidate = f"{current} {sentence}".strip() if current else sentence
        if len(candidate) <= max_len:
            current = candidate
        else:
            if current:
                chunks.append(current)
            current = sentence

    if current:
        chunks.append(current)

    return chunks


def build_card_narration(item: dict, kind: str) -> str:
    title = str(item.get("title") or "").strip()
    body = str(item.get("text") or "").strip()
    benefit = str(item.get("benefit") or "").strip()

    if kind == "teaching":
        subcategory = str(item.get("subcategory") or "").strip()
        parts = [title]
        if subcategory:
            parts.append(f"التصنيف: {subcategory}")
        if body:
            parts.append(body)
        if benefit:
            parts.append(f"الفائدة المبسطة: {benefit}")
        raw = ". ".join(p for p in parts if p)
    else:
        parts = [title, body]
        if benefit:
            parts.append(f"الفائدة: {benefit}")
        raw = ". ".join(p for p in parts if p)

    return clean_text_for_speech(raw)


def _is_non_empty_file(path: Path) -> bool:
    return path.exists() and path.is_file() and path.stat().st_size > 0


async def _generate_with_edge(text: str, voice: str, tmp_path: Path) -> None:
    if edge_tts is None:
        raise RuntimeError("edge-tts package is not installed")
    communicate = edge_tts.Communicate(text=text, voice=voice)
    await asyncio.wait_for(
        communicate.save(str(tmp_path)),
        timeout=EDGE_TIMEOUT_SECONDS,
    )
    if not _is_non_empty_file(tmp_path):
        raise RuntimeError("edge-tts produced an empty audio file")


def _http_fetch_mp3(url: str) -> bytes:
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "Mozilla/5.0",
            "Accept": "audio/mpeg, audio/*;q=0.9, */*;q=0.1",
        },
        method="GET",
    )
    with urllib.request.urlopen(req, timeout=HTTP_TIMEOUT_SECONDS) as resp:
        status = getattr(resp, "status", 200)
        if status != 200:
            raise RuntimeError(f"HTTP {status}")
        content_type = (resp.headers.get("Content-Type") or "").lower()
        data = resp.read()

    if not data:
        raise RuntimeError("Empty audio response")

    if "json" in content_type or "text/" in content_type:
        snippet = data[:160].decode("utf-8", errors="replace").strip()
        raise RuntimeError(f"Non-audio response ({content_type}): {snippet}")

    if data.startswith(b"ERROR:"):
        snippet = data[:160].decode("utf-8", errors="replace").strip()
        raise RuntimeError(f"TTS API error: {snippet}")

    has_id3 = data.startswith(b"ID3")
    has_mpeg_sync = len(data) >= 2 and data[0] == 0xFF and (data[1] & 0xE0) == 0xE0
    if not (has_id3 or has_mpeg_sync):
        snippet = data[:120].decode("utf-8", errors="replace").strip()
        raise RuntimeError(f"Invalid MP3 payload header: {snippet}")

    return data


def _generate_with_streamelements_sync(text: str, voice: str, tmp_path: Path) -> None:
    chunks = split_into_chunks(text, STREAMELEMENTS_MAX_CHUNK)
    if not chunks:
        raise RuntimeError("No text chunks for StreamElements")

    parts: list[bytes] = []
    for chunk in chunks:
        encoded = urllib.parse.quote(chunk, safe="")
        url = f"{STREAMELEMENTS_BASE}?voice={urllib.parse.quote(voice, safe='')}&text={encoded}"
        parts.append(_http_fetch_mp3(url))

    audio_bytes = b"".join(parts)
    if not audio_bytes:
        raise RuntimeError("StreamElements returned empty audio")
    tmp_path.write_bytes(audio_bytes)


def _generate_with_voicerss_sync(text: str, api_key: str, tmp_path: Path) -> None:
    if not api_key:
        raise RuntimeError("VITE_VOICERSS_API_KEY is not set")

    chunks = split_into_chunks(text, VOICERSS_MAX_CHUNK)
    if not chunks:
        raise RuntimeError("No text chunks for VoiceRSS")

    parts: list[bytes] = []
    for chunk in chunks:
        encoded = urllib.parse.quote(chunk, safe="")
        url = (
            f"{VOICERSS_BASE}?key={urllib.parse.quote(api_key, safe='')}"
            f"&hl={VOICERSS_LANG}&c=MP3&f=16khz_16bit_mono&src={encoded}"
        )
        parts.append(_http_fetch_mp3(url))

    audio_bytes = b"".join(parts)
    if not audio_bytes:
        raise RuntimeError("VoiceRSS returned empty audio")
    tmp_path.write_bytes(audio_bytes)


def _is_hard_auth_or_block(exc: Exception) -> bool:
    if isinstance(exc, urllib.error.HTTPError) and exc.code in (401, 403):
        return True
    msg = str(exc).lower()
    return any(
        token in msg
        for token in (
            "401",
            "403",
            "unauthorized",
            "forbidden",
            "invalid response status",
            "wsserverhandshakeerror",
            "api key is not available",
            "subscription",
            "name or service not known",
            "cannot connect",
            "nodename nor servname",
        )
    )


async def generate_card_mp3(
    card_id: int,
    text: str,
    voice: str,
    out_path: Path,
    voicerss_api_key: str,
    disabled_engines: set[str],
) -> tuple[Optional[str], set[str]]:
    """Generate MP3 for one card atomically across the configured fallback chain."""
    tmp_path = out_path.with_suffix(".mp3.tmp")
    next_disabled = set(disabled_engines)

    def cleanup_tmp() -> None:
        if tmp_path.exists():
            try:
                tmp_path.unlink()
            except OSError:
                pass

    # 1. Primary: edge-tts (ar-EG-ShakirNeural or selected Egyptian voice)
    if "edge-tts" not in next_disabled and edge_tts is not None:
        last_edge_err: Optional[Exception] = None
        for attempt in range(1, EDGE_MAX_RETRIES + 1):
            cleanup_tmp()
            try:
                await _generate_with_edge(text, voice, tmp_path)
                tmp_path.replace(out_path)
                return (f"edge-tts:{voice}", next_disabled)
            except Exception as exc:
                last_edge_err = exc
                cleanup_tmp()
                print(
                    f"[warn] card-{card_id}: edge-tts ({voice}) attempt {attempt}/{EDGE_MAX_RETRIES} failed: {exc}",
                    flush=True,
                )
                if _is_hard_auth_or_block(exc):
                    break
                if attempt < EDGE_MAX_RETRIES:
                    await asyncio.sleep(1.0 * attempt)

        if last_edge_err is not None and _is_hard_auth_or_block(last_edge_err):
            print(
                "[info] Disabling edge-tts for remaining cards due to auth/block error.",
                flush=True,
            )
            next_disabled.add("edge-tts")

    # 2 & 3. Primary & Secondary Fallback: StreamElements Male Arabic Neural Voices
    for se_voice in STREAMELEMENTS_FALLBACK_VOICES:
        engine_key = f"streamelements:{se_voice}"
        if engine_key in next_disabled:
            continue
        cleanup_tmp()
        try:
            await asyncio.to_thread(
                _generate_with_streamelements_sync, text, se_voice, tmp_path
            )
            tmp_path.replace(out_path)
            return (engine_key, next_disabled)
        except Exception as exc:
            cleanup_tmp()
            print(
                f"[warn] card-{card_id}: StreamElements ({se_voice}) failed: {exc}",
                flush=True,
            )
            if _is_hard_auth_or_block(exc):
                print(
                    f"[info] Disabling {engine_key} for remaining cards due to auth/block error.",
                    flush=True,
                )
                next_disabled.add(engine_key)

    # 4. Tertiary Fallback: VoiceRSS hl=ar-sa (male Salim) via VITE_VOICERSS_API_KEY
    if "voicerss" not in next_disabled and voicerss_api_key:
        cleanup_tmp()
        try:
            await asyncio.to_thread(
                _generate_with_voicerss_sync, text, voicerss_api_key, tmp_path
            )
            tmp_path.replace(out_path)
            return (f"voicerss:{VOICERSS_LANG}", next_disabled)
        except Exception as exc:
            cleanup_tmp()
            print(
                f"[warn] card-{card_id}: VoiceRSS ({VOICERSS_LANG}) failed: {exc}",
                flush=True,
            )
            if _is_hard_auth_or_block(exc):
                print(
                    "[info] Disabling voicerss for remaining cards due to auth/key error.",
                    flush=True,
                )
                next_disabled.add("voicerss")

    cleanup_tmp()
    return (None, next_disabled)


async def main() -> int:
    raw_voice = os.environ.get("VOICE", DEFAULT_VOICE).strip()
    voice = raw_voice if raw_voice in ALLOWED_VOICES else DEFAULT_VOICE
    if raw_voice and raw_voice not in ALLOWED_VOICES:
        print(
            f"[warn] Unsupported VOICE='{raw_voice}'. Falling back to '{DEFAULT_VOICE}'.",
            flush=True,
        )

    # Force regenerate ALL cards by default so older weak audio files are replaced
    raw_force = os.environ.get("FORCE_REGENERATE", "1").strip().lower()
    force = raw_force not in ("0", "false", "no")

    voicerss_api_key = os.environ.get("VITE_VOICERSS_API_KEY", "").strip()

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    print(
        f"Starting MP3 generation | voice={voice} | force={force} | edge_tts={'ok' if edge_tts else 'missing'} | voicerss_key={'set' if voicerss_api_key else 'unset'} | output={OUTPUT_DIR}",
        flush=True,
    )

    total = 0
    skipped = 0
    failed = 0
    engine_counts: dict[str, int] = {}
    disabled_engines: set[str] = set()
    if edge_tts is None:
        disabled_engines.add("edge-tts")
    consecutive_edge_failures = 0

    for rel_path, kind in SOURCES:
        data_path = ROOT_DIR / rel_path
        if not data_path.exists():
            print(f"[warn] Skipping missing file: {rel_path}", flush=True)
            continue

        try:
            items = json.loads(data_path.read_text(encoding="utf-8"))
        except Exception as exc:
            print(f"[error] Failed to parse {rel_path}: {exc}", file=sys.stderr, flush=True)
            failed += 1
            continue

        if not isinstance(items, list):
            print(f"[error] Expected JSON array in {rel_path}", file=sys.stderr, flush=True)
            failed += 1
            continue

        for item in items:
            if not isinstance(item, dict):
                continue
            card_id = item.get("id")
            if card_id is None:
                continue

            total += 1
            out_path = OUTPUT_DIR / f"card-{card_id}.mp3"

            if _is_non_empty_file(out_path) and not force:
                skipped += 1
                continue

            narration = build_card_narration(item, kind)
            if not narration:
                print(f"[warn] Skipping empty narration for card {card_id}", flush=True)
                continue

            engine_used, disabled_engines = await generate_card_mp3(
                int(card_id),
                narration,
                voice,
                out_path,
                voicerss_api_key,
                disabled_engines,
            )

            if engine_used:
                engine_counts[engine_used] = engine_counts.get(engine_used, 0) + 1
                if engine_used.startswith("edge-tts:"):
                    consecutive_edge_failures = 0
                else:
                    consecutive_edge_failures += 1
                    if consecutive_edge_failures >= EDGE_CONSECUTIVE_FAIL_LIMIT:
                        disabled_engines.add("edge-tts")
                print(f"[ok] card-{card_id}.mp3 via {engine_used}", flush=True)
            else:
                failed += 1
                print(
                    f"[error] Could not generate card-{card_id}.mp3 with any male neural/VoiceRSS engine",
                    file=sys.stderr,
                    flush=True,
                )

            await asyncio.sleep(REQUEST_DELAY_SECONDS)

    summary = ", ".join(f"{k}={v}" for k, v in sorted(engine_counts.items())) or "none"
    print(
        f"Done. total={total}, generated={sum(engine_counts.values())} ({summary}), skipped={skipped}, failed={failed}, voice={voice}",
        flush=True,
    )
    return 1 if failed > 0 else 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
