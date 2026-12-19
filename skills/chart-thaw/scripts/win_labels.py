"""Optional second reading of horizontal category names on Windows.
Requires Windows PowerShell 5.1, a local OCR language and Pillow.
Only small label crops go to the installed text recognizer. Chart numbers,
scale, order, series and the source image are never edited by this module.
"""

from __future__ import annotations
import argparse
import base64
from collections import Counter
from io import BytesIO
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import unicodedata

from bridge import node
from package_io import require, write_new, MB

LANGUAGE = r"[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8}){0,3}"
SIZES = (22, 30, 40)


def system_read(language=None, pages=None):
    if os.name != "nt":
        raise RuntimeError(
            "Windows OCR is optional and requires Windows. Omit it or use Check labels."
        )
    executable = (
        Path(os.environ["SystemRoot"])
        / "System32/WindowsPowerShell/v1.0/powershell.exe"
    )
    script = Path(__file__).with_name("win_text.ps1")
    argv = [
        str(executable),
        "-NoLogo",
        "-NoProfile",
        "-NonInteractive",
        "-File",
        str(script),
    ]
    if language:
        require(re.fullmatch(LANGUAGE, language), "Choose a language tag from --list.")
        argv.extend(["-Language", language])
    data = json.dumps({"sheets": pages or []}).encode("ascii")
    require(len(data) <= 20 * MB, "Too many crops. Try Check labels in the editor.")
    try:
        result = subprocess.run(argv, input=data, capture_output=True, timeout=75)
    except (OSError, subprocess.TimeoutExpired) as exc:
        raise RuntimeError(
            "Windows text recognition is unavailable. Use Check labels instead."
        ) from exc
    if result.returncode:
        if b"not installed" in result.stderr:
            raise RuntimeError(
                "This language is unavailable. Use --list to see installed languages."
            )
        raise RuntimeError(
            "Windows OCR could not run. Check local script permissions and language availability. You can always use Check labels in the editor."
        )
    return json.loads(result.stdout)


def strips(png, boxes):
    try:
        from PIL import Image, ImageOps
    except ImportError as exc:
        raise RuntimeError("Install Pillow or use the standard reader.") from exc
    require(
        1 <= len(boxes) <= 100,
        "Use 1–100 horizontal categories for the Windows helper.",
    )
    with Image.open(BytesIO(png), formats=["PNG"]) as img:
        require(img.width * img.height <= 6_000_000, "Use a smaller crop.")
        white = Image.new("RGBA", img.size, "white")
        white.alpha_composite(img.convert("RGBA"))
        ink = white.convert("L")
    pages = []
    placements = []
    for height in SIZES:
        group = []
        x = height

        def finish():
            if not group:
                return
            sheet = Image.new("L", (max(x, 200), max(height * 3, 110)), 255)
            positions = []
            for index, left, pic in group:
                sheet.paste(pic, (left, (sheet.height - pic.height) // 2))
                positions.append((index, left, left + pic.width))
            pages.append(
                dict(
                    width=sheet.width,
                    height=sheet.height,
                    pixels=base64.b64encode(sheet.tobytes()).decode("ascii"),
                )
            )
            placements.append((height, positions))

        for i, box in enumerate(boxes):
            if not box:
                continue
            x_left, t, r, b = map(round, box)
            if not (
                0 <= x_left < r <= ink.width and 0 <= t < b <= ink.height and b - t >= 5
            ):
                continue
            # Keep only horizontal words. Diagonal and multiline crops are
            # best checked in the original. Never rescale the figure itself.
            tile = ink.crop(
                (
                    max(0, x_left - 2),
                    max(0, t - 2),
                    min(ink.width, r + 2),
                    min(ink.height, b + 2),
                )
            )
            width = round(tile.width * height / tile.height)
            if not 4 <= width <= 1450:
                continue
            if x + width + height > 1960:
                finish()
                group = []
                x = height
            pic = ImageOps.autocontrast(tile).resize(
                (width, height), Image.Resampling.LANCZOS
            )
            group.append((i, x, pic))
            x += width + height
        finish()
    return pages, placements


def single_run(words, left, right, height):
    if not words or len(words) > 80:
        return None
    words.sort(key=lambda item: item["l"])
    midpoints = [w["t"] + w["h"] * 0.5 for w in words]
    if max(midpoints) - min(midpoints) > height * 0.36:
        return None
    # Reject partial readings and words that cross into a neighboring label.
    if (
        abs(words[0]["l"] - left) > height * 0.44
        or abs(words[-1]["l"] + words[-1]["w"] - right) > height * 0.44
    ):
        return None
    value = ""
    asian = r"[\u3000-\u30ff\u3400-\u9fff\uac00-\ud7af\uff00-\uffef]"
    end = left
    for item in words:
        text = item["text"].strip()
        if (
            not text
            or item["l"] < left - height * 0.24
            or item["l"] + item["w"] > right + height * 0.24
        ):
            return None
        if (
            value
            and not (re.match(asian, value[-1]) or re.match(asian, text[0]))
            and item["l"] - end >= height * 0.08
        ):
            value += " "
        value += text
        end = item["l"] + item["w"]
    value = unicodedata.normalize("NFC", value).strip()
    # A run of full-width ideographs should be approximately square per
    # character. A split or omitted glyph can survive repeated readings.
    if re.fullmatch(r"[\u3400-\u9fff]{2,}", value):
        aspect = (right - left) / (height * len(value))
        if not 0.78 <= aspect <= 1.28:
            return None
    if (
        not 1 <= len(value) <= 80
        or "\ufffd" in value
        or any(unicodedata.category(c).startswith("C") for c in value)
    ):
        return None
    return value


def consensus(results, placements):
    require(
        len(results) == len(placements),
        "Missing OCR results. Check the labels manually.",
    )
    votes = {}
    for result, (height, positions) in zip(results, placements):
        words = [w for line in result["lines"] for w in line["words"]]
        for index, left, right in positions:
            local = [w for w in words if left <= w["l"] + w["w"] / 2 < right]
            name = single_run(local, left, right, height)
            if name:
                votes.setdefault(index, Counter())[name] += 1
    return {
        i: items.most_common(1)[0][0]
        for i, items in votes.items()
        if max(items.values()) >= 2
    }


def add_names(spec, png, language):
    require(re.fullmatch(LANGUAGE, language), "Choose a language tag from --list.")
    scan = spec["scan"]
    boxes = scan["auto"]["labelBoxes"]
    require(len(boxes) == len(spec["labels"]), "Check the original category count.")
    if scan["auto"].get("angle"):
        # An axis-aligned box can contain pieces of several adjacent names.
        scan["windows"] = {"language": language, "labelIndices": []}
        scan["auto"]["weakLabels"] = list(range(len(boxes)))
        return 0
    pages, placements = strips(png, boxes)
    if pages:
        response = system_read(language, pages)
        names = consensus(response["sheets"], placements)
    else:
        names = {}
    for i, name in names.items():
        spec["labels"][i] = name
    scan["windows"] = {"language": language, "labelIndices": sorted(names)}
    # Every second-pass reading still needs visual confirmation.
    scan["auto"]["weakLabels"] = list(range(len(boxes)))
    return len(names)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("png", nargs="?", type=Path)
    parser.add_argument(
        "--list",
        action="store_true",
        help="List locally installed recognition languages.",
    )
    parser.add_argument("--language", help="Exact tag from --list, such as zh-Hans-CN.")
    parser.add_argument(
        "--out", type=Path, help="New JSON reading from a PNG screenshot."
    )
    a = parser.parse_args()
    if a.list:
        require(not (a.png or a.language or a.out), "Use --list on its own.")
        print(json.dumps(system_read()))
        return
    require(
        a.png and a.language and a.out,
        "Give a PNG, --language and --out, or use --list.",
    )
    require(
        a.png.suffix.lower() == ".png" and a.png.stat().st_size <= 32 * MB,
        "Choose a PNG up to 32 MiB.",
    )
    require(
        a.out.suffix.lower() == ".json" and not a.out.exists(),
        "Choose a fresh JSON path.",
    )
    png = a.png.read_bytes()
    spec = json.loads(node("picture", png))
    n = add_names(spec, png, a.language)
    write_new(
        a.out,
        json.dumps(spec, indent=2, ensure_ascii=False, allow_nan=False).encode(),
        (".json",),
    )
    print(
        json.dumps(
            dict(
                labels=spec["labels"],
                matched=n,
                language=a.language,
                notice="A name is replaced only after two sizes agree. Check every label, value and unit.",
            )
        )
    )


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print("ChartThaw:", str(exc), file=sys.stderr)
        sys.exit(1)
