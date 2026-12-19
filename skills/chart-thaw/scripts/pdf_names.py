"""Optional category text from a visible PDF region. No page text in the picker."""

from __future__ import annotations
import ctypes
from io import BytesIO
import math
import unicodedata


def category_text(raw, info, png, boxes):
    """Match a single horizontal run of selectable text to each detected crop.
    Preserve original estimates when the source is a scan, hidden or ambiguous.
    """
    import pypdfium2 as pdf
    from PIL import Image

    if not boxes:
        return {}
    with pdf.PdfDocument(raw) as doc:
        page = doc[info["page"] - 1]
        try:
            if page.get_rotation() != 0:
                return {}
            tp = page.get_textpage()
            try:
                if tp.count_chars() > 30000:
                    return {}
                if not hasattr(tp, "get_textobj"):
                    raise ValueError(
                        "Update pypdfium2 for --text-labels, or omit that option."
                    )
                x0, y0, x1, y1 = page.get_bbox()
                left, top, right, bottom = info["box"]
                ox = x0 + (x1 - x0) * left
                oy = y1 - (y1 - y0) * top
                scale = info["dpi"] / 72
                with Image.open(BytesIO(png)) as raster:
                    pixels = raster.convert("L")
                result = {i: [] for i, b in enumerate(boxes) if b}
                for index in range(tp.count_chars()):
                    point = pdf.raw.FPDFText_GetUnicode(tp, index)
                    if not 32 <= point <= 0x10FFFF:
                        continue
                    char = chr(point)
                    if char.isspace() or unicodedata.category(char)[0] == "C":
                        continue
                    a, d, c, b = tp.get_charbox(index)
                    bounds = (
                        (a - ox) * scale,
                        (oy - b) * scale,
                        (c - ox) * scale,
                        (oy - d) * scale,
                    )
                    x_left, t, r, z = bounds
                    if not (
                        0 <= x_left < r <= pixels.width and 0 <= t < z <= pixels.height
                    ):
                        continue
                    cx = (x_left + r) / 2
                    cy = (t + z) / 2
                    ids = [
                        i
                        for i in result
                        if boxes[i][0] - 2 <= cx <= boxes[i][2] + 2
                        and boxes[i][1] - 2 <= cy <= boxes[i][3] + 2
                    ]
                    if len(ids) != 1:
                        continue
                    key = ids[0]
                    # Render mode 0 is solid filled text. Ignore clipping,
                    # transparent layers, hidden OCR text and angled runs.
                    obj = tp.get_textobj(index)
                    if obj is None or pdf.raw.FPDFTextObj_GetTextRenderMode(obj) != 0:
                        continue
                    if abs(pdf.raw.FPDFText_GetCharAngle(tp, index)) > 0.02:
                        continue
                    rgba = [ctypes.c_uint() for _ in range(4)]
                    if not pdf.raw.FPDFText_GetFillColor(
                        tp, index, *map(ctypes.byref, rgba)
                    ):
                        continue
                    red, green, blue, alpha = [n.value for n in rgba]
                    if alpha < 224 or (red + green + blue) / 3 > 210:
                        continue
                    if r - x_left > pixels.width * 0.1 or z - t > pixels.height * 0.2:
                        continue
                    image = pixels.crop(
                        (math.floor(x_left), math.floor(t), math.ceil(r), math.ceil(z))
                    )
                    if image.getextrema()[0] > 200:
                        continue
                    result[key].append((index, char, x_left, r, t, z))
                return assemble(result, boxes, tp, pdf.raw)
            finally:
                tp.close()
        finally:
            page.close()


def assemble(groups, boxes, tp, api):
    accepted = {}
    for key, glyphs in groups.items():
        if not glyphs or len(glyphs) > 80:
            continue
        x_left, t, r, b = boxes[key]
        margin = max(4, (b - t) * 0.3)
        if abs(x_left - glyphs[0][2]) > margin or abs(r - glyphs[-1][3]) > margin:
            continue
        word = ""
        prev = None
        for idx, c, left, right, top, end in glyphs:
            if top < t - margin or end > b + margin:
                break
            if prev:
                j, old_l, old_r = prev
                if idx - j > 4 or left < old_l or left - old_r > b - t:
                    break
                if idx > j + 1:
                    skip = [api.FPDFText_GetUnicode(tp, x) for x in range(j + 1, idx)]
                    if not all(v in (9, 32, 160) for v in skip):
                        break
                    word += " "
                elif left - old_r > 0.33 * (b - t):
                    word += " "
            word += c
            prev = (idx, left, right)
        else:
            label = unicodedata.normalize("NFC", word).strip()
            if 0 < len(label) <= 80 and "\ufffd" not in label:
                accepted[key] = label
    return accepted
