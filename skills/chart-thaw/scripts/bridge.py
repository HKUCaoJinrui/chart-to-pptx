"""Run the bundled Node helper on data without creating intermediate files."""

from pathlib import Path
import io
import json
import subprocess


def node(op, data):
    tool = Path(__file__).resolve().with_name("bridge.mjs")
    raw = (
        data
        if isinstance(data, bytes)
        else json.dumps(data, allow_nan=False).encode("utf8")
    )
    try:
        result = subprocess.run(
            ["node", str(tool), op], input=raw, capture_output=True, timeout=50
        )
    except FileNotFoundError as e:
        raise RuntimeError("Install Node.js 20+ or open the offline editor.") from e
    except subprocess.TimeoutExpired as e:
        raise ValueError("Reader timed out. Try a smaller crop.") from e
    if result.returncode:
        error = result.stderr.decode("utf-8", errors="replace").strip()
        if "\n" in error or error.startswith("file:"):
            raise RuntimeError(
                "Reader failed to start. Check Node.js and the installed skill files."
            )
        raise ValueError(error[:400] or "Image could not be read.")
    return result.stdout


def image_png(raw):
    if raw.startswith(b"\x89PNG\r\n\x1a\n"):
        return raw
    if not raw.startswith(b"\xff\xd8\xff"):
        raise ValueError("Expected PNG or JPEG.")
    try:
        from PIL import Image, ImageOps
    except ImportError as e:
        raise ValueError(
            "Install Pillow for JPEG input or use the offline editor."
        ) from e
    buf = io.BytesIO()
    with Image.open(io.BytesIO(raw), formats=["JPEG"]) as im:
        if im.width * im.height > 6_000_000:
            raise ValueError("JPEG exceeds 6 megapixels.")
        im = ImageOps.exif_transpose(im).convert("RGB")
        im.info.clear()
        im.save(buf, "PNG")
    return buf.getvalue()
