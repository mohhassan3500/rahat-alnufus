#!/usr/bin/env python3
"""Generate local Arabic MP3 narration files for card sections.

Primary engine: edge-tts (Egyptian neural voices: ar-EG-ShakirNeural / ar-EG-SalmaNeural).
Automatic fallback: gTTS (lang='ar') when edge-tts fails with 403/network/handshake errors.
"""

import asyncio
import json
import os
import re
import sys
from pathlib import Path
from typing import Optional

try:
    import edge_tts
except ImportError:
    edge_tts = None  # type: ignore[assignment]

try:
    from gtts import gTTS
except ImportError:
    gTTS = None  # type: ignore[assignment]

ROOT_DIR = Path(__file__).resolve().parent.parent
OUTPUT_DIR = ROOT_DIR / "public" / "audio"

DEFAULT_VOICE = "ar-EG-ShakirNeural"
ALLOWED_VOICES = {
    "ar-EG-ShakirNeural",
    "ar-EG-SalmaNeural",
}

EDGE_MAX_RETRIES = 2
EDGE_TIMEOUT_SECONDS = 45
EDGE_CONSECUTIVE_FAIL_LIMIT = 2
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


def clean_text_for_speech(raw_text: str) -> str:
    text = raw_text.replace("ﷺ", "صلى الله عليه وسلم")
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = LIST_PREFIX_RE.sub("", text)
    text = text.replace("\n", ". ")
    text = ALLOWED_CHARS_RE.sub(" ", text)
    text = MULTI_DOT_RE.sub(". ", text)
    text = MULTI_SPACE_RE.sub(" ", text).strip()
    return text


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


def _generate_with_gtts_sync(text: str, tmp_path: Path) -> None:
    if gTTS is None:
        raise RuntimeError("gTTS package is not installed")
    tts = gTTS(text=text, lang="ar", slow=False)
    tts.save(str(tmp_path))
    if not _is_non_empty_file(tmp_path):
        raise RuntimeError("gTTS produced an empty audio file")


def _is_hard_edge_block(exc: Exception) -> bool:
    msg = str(exc).lower()
    return any(
        token in msg
        for token in (
            "403",
            "forbidden",
            "invalid response status",
            "wsserverhandshakeerror",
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
    edge_disabled: bool,
) -> tuple[Optional[str], bool]:
    """Generate MP3 for one card atomically.

    Returns (engine_used, should_disable_edge_for_rest).
    """
    tmp_path = out_path.with_suffix(".mp3.tmp")
    disable_edge = edge_disabled

    def cleanup_tmp() -> None:
        if tmp_path.exists():
            try:
                tmp_path.unlink()
            except OSError:
                pass

    # 1. Try primary engine: edge-tts
    if not disable_edge and edge_tts is not None:
        last_edge_err: Optional[Exception] = None
        for attempt in range(1, EDGE_MAX_RETRIES + 1):
            cleanup_tmp()
            try:
                await _generate_with_edge(text, voice, tmp_path)
                tmp_path.replace(out_path)
                return ("edge-tts", disable_edge)
            except Exception as exc:
                last_edge_err = exc
                cleanup_tmp()
                print(
                    f"[warn] card-{card_id}: edge-tts attempt {attempt}/{EDGE_MAX_RETRIES} failed: {exc}",
                    flush=True,
                )
                if _is_hard_edge_block(exc):
                    break
                if attempt < EDGE_MAX_RETRIES:
                    await asyncio.sleep(1.0 * attempt)

        if last_edge_err is not None and _is_hard_edge_block(last_edge_err):
            disable_edge = True

    # 2. Automatic fallback: gTTS
    if gTTS is not None:
        cleanup_tmp()
        try:
            await asyncio.to_thread(_generate_with_gtts_sync, text, tmp_path)
            tmp_path.replace(out_path)
            return ("gTTS", disable_edge)
        except Exception as exc:
            cleanup_tmp()
            print(
                f"[error] card-{card_id}: gTTS fallback failed: {exc}",
                flush=True,
            )

    cleanup_tmp()
    return (None, disable_edge)


async def main() -> int:
    raw_voice = os.environ.get("VOICE", DEFAULT_VOICE).strip()
    voice = raw_voice if raw_voice in ALLOWED_VOICES else DEFAULT_VOICE
    if raw_voice and raw_voice not in ALLOWED_VOICES:
        print(
            f"[warn] Unsupported VOICE='{raw_voice}'. Falling back to '{DEFAULT_VOICE}'.",
            flush=True,
        )

    force = os.environ.get("FORCE_REGENERATE", "0").strip().lower() in (
        "1",
        "true",
        "yes",
    )

    if edge_tts is None and gTTS is None:
        print(
            "[error] Neither edge-tts nor gTTS is installed. Install with: pip install -U edge-tts gTTS",
            file=sys.stderr,
            flush=True,
        )
        return 1

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    print(
        f"Starting MP3 generation | voice={voice} | force={force} | output={OUTPUT_DIR}",
        flush=True,
    )

    total = 0
    edge_count = 0
    gtts_count = 0
    skipped = 0
    failed = 0
    edge_disabled = edge_tts is None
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

            engine, hard_block = await generate_card_mp3(
                int(card_id), narration, voice, out_path, edge_disabled
            )

            if engine == "edge-tts":
                edge_count += 1
                consecutive_edge_failures = 0
                print(f"[ok] card-{card_id}.mp3 via edge-tts ({voice})", flush=True)
            elif engine == "gTTS":
                gtts_count += 1
                consecutive_edge_failures += 1
                if hard_block or consecutive_edge_failures >= EDGE_CONSECUTIVE_FAIL_LIMIT:
                    if not edge_disabled:
                        print(
                            "[info] Switching remaining cards to gTTS fallback due to repeated edge-tts errors.",
                            flush=True,
                        )
                    edge_disabled = True
                print(f"[ok] card-{card_id}.mp3 via gTTS fallback (lang=ar)", flush=True)
            else:
                failed += 1
                print(f"[error] Could not generate card-{card_id}.mp3", file=sys.stderr, flush=True)

            await asyncio.sleep(REQUEST_DELAY_SECONDS)

    print(
        f"Done. total={total}, edge_tts={edge_count}, gtts={gtts_count}, skipped={skipped}, failed={failed}, voice={voice}",
        flush=True,
    )
    return 1 if failed > 0 else 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
