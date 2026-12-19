"""Draw typography for the optional local reader training recipe.
No chart data or chart annotations are used. Requires Pillow, NumPy and Matplotlib.
Supply extra font directories locally for wider font coverage.
"""

from pathlib import Path
import argparse
from functools import lru_cache
import random
import string

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

DIGITS = "_0123456789.,-%$+ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz/&():"
ALPHABET = DIGITS + "* '!"
WIDE = ALPHABET + "#@?"
WORDS = (
    "Jan Feb Mar Apr May Jun Jul Aug Sep Sept Oct Nov Dec Mon Tue Wed Thu Fri Sat Sun "
    "January February March April June July August September October November December "
    "Q1 Q2 Q3 Q4 FY GDP EU UK US USA UK Canada China Germany Brazil Spain Africa India "
    "Japan Europe Paris Berlin Rome Seoul Mexico Australia London Sydney France Italy "
    "Yes No Male Female Total Other Average All None North South East West Adults Women Men "
    "Age City Cars Bikes Bus Rail Water Electricity Internet Data Value Price Year Sales "
    "Index Growth Revenue Profit Riders Museum Park Week Month Test Control Group Urban Rural "
    "trillion billion million thousand thousands millions billions percent per capita kg km hr "
    "MWh GWh USD EUR Tax Energy Gas Oil Wind Solar Coal China March April May June July"
).split()


@lru_cache(maxsize=160)
def font(path, size):
    return ImageFont.truetype(path, size, layout_engine=ImageFont.Layout.BASIC)


def phrase(r, numeric, wide):
    q = r.random()
    if wide and q < 0.055:
        prefix = r.choice(["C", "G", "J", "I", "T", "C", "G", "U", "J", "C", "G"])
        word = prefix + "".join(r.choices(string.ascii_lowercase, k=r.randint(2, 9)))
        return r.choice(
            [word, word, "@" + word, word + "+", word + "s", word + "'s", word + "*"]
        )
    if not numeric and q < (0.25 if wide else 0.22):
        y = r.randint(1940, 2080)
        words = WORDS[:24]
        return r.choice(
            [
                f"{y}*",
                f"{y}**",
                f"{y}/{(y + 1) % 100:02d}",
                f"{y}-{(y + 1) % 100:02d}",
                f"Q{r.randint(1, 4)} '{y % 100:02d}",
                f"Q{r.randint(1, 4)} {y}",
                f"FY {y}",
                r.choice(words) + " '" + str(y)[-2:],
                r.choice(words) + " " + str(y),
                str(y),
                str(y)[2:] + "/" + str(y + 1)[2:],
            ]
        )
    if wide and q < 0.30:
        fields = [
            "".join(r.choices(string.ascii_uppercase, k=1)) + "."
            for _ in range(r.randint(1, 4))
        ]
        return r.choice(
            [
                "".join(fields),
                r.choice(WORDS) + "s",
                r.choice(WORDS) + "-" + r.choice(WORDS),
                r.choice(WORDS) + ".com",
                r.choice(WORDS) + "'s",
                r.choice(WORDS) + " " + str(r.randint(0, 100)) + "%",
                r.choice(["#", "@"]) + r.choice(WORDS),
            ]
        )
    if not numeric and q < (0.36 if wide else 0.32):
        return r.choice(WORDS) + r.choice([" ", " ", " ", "-", "/"]) + r.choice(WORDS)
    if q < (0.42 if numeric else 0.53 if wide else 0.60):
        v = r.random()
        if v < 0.14:
            return str(r.randint(1920, 2040))
        if v < 0.30:
            x = r.choice(
                [
                    "0",
                    "00",
                    "100",
                    "25",
                    "50",
                    "75",
                    "80",
                    "60",
                    "40",
                    "20",
                    "10",
                    "30",
                    "90",
                    "70",
                    "150",
                    "200",
                    "500",
                    "1000",
                    "0.5",
                    "1.0",
                ]
            )
        elif v < 0.55:
            x = str(r.randint(0, 30) * r.choice([1, 2, 5, 10, 100, 1000]))
        elif v < 0.94:
            a = r.randint(0, r.choice([10, 99, 999, 10000, 1000000]))
            x = f"{a:,}" if r.random() < 0.65 else str(a)
        else:
            x = str(r.randint(1, 9)) * r.randint(2, 4)
        if "." not in x and r.random() < 0.34:
            x += "." + str(r.randint(0, r.choice([9, 9, 99, 999])))
        return (
            r.choice([""] * 12 + ["-", "-", "$", "+"])
            + x
            + r.choice([""] * 14 + ["%"] * 5 + list("kKMB"))
        )
    if numeric and q < 0.60:
        return r.choice(WORDS)
    if not numeric and q < 0.69:
        return r.choice(WORDS) + r.choice([""] * 12 + ["*", "**"])
    if q < (0.63 if numeric else 0.71 if wide else 0.72):
        return str(r.randint(1, 40)) + "-" + str(r.randint(41, 90))
    if q < (0.68 if numeric else 0.73 if wide else 0.74):
        return r.choice(list("QSHABC")) + str(r.randint(0, 9))
    n = r.choices(
        [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], [5, 10, 12, 16, 14, 14, 11, 8, 6, 4]
    )[0]
    chars = r.choice(
        [string.ascii_lowercase] * 5
        + [string.ascii_uppercase] * 2
        + [
            string.ascii_letters + string.digits,
            (DIGITS if numeric else WIDE if wide else ALPHABET)[1:],
        ]
    )
    x = "".join(r.choices(chars, k=n))
    if chars == string.ascii_lowercase and r.random() < 0.68:
        x = x.capitalize()
    return x.strip() or "A"


def draw(r, available, numeric, wide):
    while True:
        text = phrase(r, numeric, wide)
        path = r.choice(available)
        size = r.choice([11, 12, 13, 14, 16, 17, 18, 20, 23, 26, 29, 34, 42])
        if r.random() < 0.35:
            size = r.choice([28, 34, 42])
        f = font(path, size)
        shown = text.replace("-", "−") if r.random() < 0.45 else text
        rect = f.getbbox(shown)
        width = rect[2] - rect[0]
        height = rect[3] - rect[1]
        if min(width, height) < 2:
            continue
        im = Image.new("L", (width + 8, height + 8))
        ImageDraw.Draw(im).text((4 - rect[0], 4 - rect[1]), shown, fill=255, font=f)
        if size >= 26 and r.random() < (0.72 if numeric else 0.87):
            k = r.uniform(8, 19) / height
            im = im.resize(
                (max(3, round(im.width * k)), max(3, round(im.height * k))),
                r.choice([1, 2, 3]),
            )
        if not numeric and r.random() < (0.19 if wide else 0.24):
            im = im.rotate(45, resample=2, expand=True).rotate(
                -45, resample=2, expand=True
            )
        elif r.random() < (0.22 if numeric else 0.21):
            im = im.filter(ImageFilter.GaussianBlur(r.uniform(0.22, 0.70)))
        if wide and r.random() < 0.27:
            # Uneven rasterization and light antialiasing on colored text.
            gamma = r.uniform(0.57, 1.48)
            im = im.point([round((i / 255) ** gamma * 255) for i in range(256)])
        cutoff = r.randint(36, 118) if numeric else r.randint(52, 115)
        box = im.point([0] * cutoff + [255] * (256 - cutoff)).getbbox()
        if not box:
            continue
        left, top, right, bottom = box
        if r.random() < 0.36:
            top = max(0, top + r.choice([-1, -1, 0, 1]))
        if r.random() < 0.36:
            bottom = min(im.height, bottom + r.choice([-1, 0, 1, 1]))
        if bottom - top < 4:
            continue
        w = round((right - left) * 16 / (bottom - top) * r.uniform(0.88, 1.10))
        if w > 142 or w < 2 or len(text) > 15:
            continue
        char = im.crop((left, top, right, bottom)).resize(
            (w, 16), r.choice([2, 2, 2, 3])
        )
        pixels = np.asarray(char, dtype=np.uint8)
        return text, pixels


def generate(args):
    seed, n, paths, numeric, wide = args
    r = random.Random(seed)
    result = np.zeros((n, 16, 160), dtype="uint8")
    sizes = np.zeros(n, dtype="int32")
    targets = np.zeros((n, 16), dtype="int32")
    for i in range(n):
        text, pixels = draw(r, paths, numeric, wide)
        start = r.randint(3, 6)
        result[i, :, start : start + pixels.shape[1]] = pixels
        sizes[i] = len(text)
        targets[i, : len(text)] = [WIDE.index(t) for t in text]
    return result, targets, sizes


if __name__ == "__main__":
    import concurrent.futures
    import matplotlib

    p = argparse.ArgumentParser()
    p.add_argument("output", type=Path)
    p.add_argument("--fonts", type=Path, nargs="*", default=[])
    p.add_argument("--chunks", type=int, default=390)
    p.add_argument("--jobs", type=int, default=4)
    modes = p.add_mutually_exclusive_group()
    modes.add_argument("--numeric", action="store_true")
    modes.add_argument(
        "--wide",
        action="store_true",
        help="Second text reader with more fonts and punctuation.",
    )
    a = p.parse_args()
    families = [
        "arial",
        "arialbd",
        "arialn",
        "calibri",
        "calibrib",
        "calibril",
        "segoeui",
        "segoeuib",
        "tahoma",
        "tahomabd",
        "verdana",
        "verdanab",
        "times",
        "timesbd",
        "cambria",
        "opensans-regular",
        "lato-regular",
        "roboto-regular",
        "liberationsans-regular",
        "aptos",
    ]
    if a.wide:
        families += [
            "segoeuil",
            "corbel",
            "corbelb",
            "trebuc",
            "trebucbd",
            "candara",
            "candarab",
            "arialnb",
            "georgia",
            "georgiab",
        ]
    regular = {
        "arial",
        "calibri",
        "segoeui",
        "dejavusans",
        "opensans-regular",
        "roboto-regular",
    }
    paths = sorted(
        x
        for x in (Path(matplotlib.get_data_path()) / "fonts/ttf").glob("DejaVu*.ttf")
        if x.stem in ["DejaVuSans", "DejaVuSans-Bold", "DejaVuSerif", "DejaVuSansMono"]
    )
    for folder in a.fonts:
        paths.extend(
            sorted(
                x
                for x in folder.iterdir()
                if x.stem.lower() in families and x.suffix.lower() in (".ttf", ".ttc")
            )
        )
    paths = [
        str(f) for f in paths for i in range(3 if f.stem.lower() in regular else 1)
    ]
    a.output.mkdir(exist_ok=False, parents=True)
    print("Fonts:", sorted({Path(x).name for x in paths}), flush=True)
    with concurrent.futures.ProcessPoolExecutor(a.jobs) as pool:
        calls = [
            ((140432 if a.wide else 70200) + i, 640, paths, a.numeric, a.wide)
            for i in range(a.chunks)
        ]
        for i, (images, labels, sizes) in enumerate(pool.map(generate, calls)):
            np.savez(a.output / ("%04d" % i), images=images, labels=labels, sizes=sizes)
            if i % 20 == 0:
                print("drew", (i + 1) * len(images), "samples", flush=True)
