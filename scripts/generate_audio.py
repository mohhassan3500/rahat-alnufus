#!/usr/bin/env python3
"""Generate local Arabic MP3 narration files for card sections using edge-tts."""

import asyncio
import json
import os
import re
from pathlib import Path

import edge_tts

DEFAULT_VOICE = "ar-EG-ShakirNeural"
OUTPUT_DIR = Path("public/audio")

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
    title = str(item.get("title", "")).strip()
    body = str(item.get("text", "")).strip()
    benefit = str(item.get("benefit", "")).strip()

    if kind == "teaching":
        subcategory = str(item.get("subcategory", "")).strip()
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


async def generate_one(card_id: int, text: str, voice: str, out_path: Path) -> None:
    communicate = edge_tts.Communicate(text=text, voice=voice)
    await communicate.save(str(out_path))


async def main() -> None:
    voice = os.environ.get("VOICE", DEFAULT_VOICE).strip() or DEFAULT_VOICE
    force = os.environ.get("FORCE_REGENERATE", "0").strip() in ("1", "true", "yes")

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    total = 0
    generated = 0
    skipped = 0

    for rel_path, kind in SOURCES:
        data_path = Path(rel_path)
        if not data_path.exists():
            print(f"Skipping missing file: {rel_path}")
            continue

        items = json.loads(data_path.read_text(encoding="utf-8"))
        for item in items:
            card_id = item.get("id")
            if card_id is None:
                continue

            total += 1
            out_path = OUTPUT_DIR / f"card-{card_id}.mp3"

            if out_path.exists() and out_path.stat().st_size > 0 and not force:
                skipped += 1
                continue

            narration = build_card_narration(item, kind)
            if not narration:
                print(f"Skipping empty narration for card {card_id}")
                continue

            print(f"Generating {out_path} ({voice})...")
            await generate_one(card_id, narration, voice, out_path)
            generated += 1

    print(
        f"Done. total={total}, generated={generated}, skipped={skipped}, voice={voice}"
    )


if __name__ == "__main__":
    asyncio.run(main())
