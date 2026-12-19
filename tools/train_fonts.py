"""Fit the optional typeface estimator on generated text, entirely in memory.

Example: python -B tools/train_fonts.py --fonts path/to/Fonts --out local-fonts.mjs
Needs NumPy, Pillow, Matplotlib and PyTorch. No slide, chart or font file is exported.
"""

import argparse
import base64
from concurrent.futures import ProcessPoolExecutor
from functools import lru_cache
import json
from pathlib import Path
import random
from string import ascii_letters
import time

import numpy as np
from PIL import Image, ImageFont, ImageDraw, features

FACES = [
    ("Arial", "arial.ttf", "arialbd.ttf"),
    ("Calibri", "calibri.ttf", "calibrib.ttf"),
    ("Cambria", "cambria.ttc", "cambriab.ttf"),
    ("Segoe UI", "segoeui.ttf", "segoeuib.ttf"),
    ("Times New Roman", "times.ttf", "timesbd.ttf"),
    ("Tahoma", "tahoma.ttf", "tahomabd.ttf"),
    ("Georgia", "georgia.ttf", "georgiab.ttf"),
    ("Verdana", "verdana.ttf", "verdanab.ttf"),
    ("Trebuchet MS", "trebuc.ttf", "trebucbd.ttf"),
    ("Consolas", "consola.ttf", "consolab.ttf"),
    ("DejaVu Sans", "DejaVuSans.ttf", "DejaVuSans-Bold.ttf"),
]
DIMS = [1, 12, 20, 32, 48]


@lru_cache(180)
def face(file, size, basic):
    engine = (
        ImageFont.Layout.BASIC
        if basic or not features.check("raqm")
        else ImageFont.Layout.RAQM
    )
    return ImageFont.truetype(file, size, layout_engine=engine)


def label(r):
    k = r.random()
    if k < 0.45:
        val = str(
            r.choice(
                [
                    r.randrange(0, 16) * 10,
                    r.randint(1, 999),
                    r.randint(1990, 2040),
                    r.randrange(1, 23) * 5,
                ]
            )
        )
        if r.random() < 0.12:
            val += "." + str(r.randint(0, 9))
        return r.choice(["", "", "", "", "-", "$"]) + val + r.choice(["", "", "", "%"])
    if k < 0.64:
        return r.choice(
            "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec Mon Tue Wed Thu Fri Sat Sun Q1 Q2 Q3 Q4 East West South North Total Cost Volume India USA China France Germany Europe".split()
        )
    text = "".join(r.choices(ascii_letters, k=r.randint(2, 9)))
    return r.choice([text, text.lower(), text.title(), text.upper()])


def synth(r, file):
    size = r.randint(11, 38)
    k = r.choice([1, 1, 1, 2, 2, 3, 4])
    font = face(file, k * size, r.random() < 0.5)
    text = label(r)
    bounds = font.getbbox(text)
    w, h = bounds[2] - bounds[0], bounds[3] - bounds[1]
    a = Image.new("L", (w + 6 * k, h + 6 * k))
    ImageDraw.Draw(a).text(
        (r.randint(2 * k, 4 * k) - bounds[0], r.randint(2 * k, 4 * k) - bounds[1]),
        text,
        255,
        font=font,
    )
    if k > 1:
        a = a.resize(
            (round(a.width / k), round(a.height / k)),
            r.choice(
                [
                    Image.Resampling.BOX,
                    Image.Resampling.LANCZOS,
                    Image.Resampling.BICUBIC,
                ]
            ),
        )
    buf = np.array(a, dtype=np.uint8)
    cutoff = r.randint(30, 100)
    yy, xx = np.where(buf > cutoff)
    if not len(yy):
        return synth(r, file)
    box = buf[yy.min() : yy.max() + 1, xx.min() : xx.max() + 1].copy()
    box[box < max(21, cutoff // 2)] = 0
    # Scale to 14 pixels high, preserving aspect and keeping the first 46 columns.
    width = max(
        2, round(min(300, 14 * box.shape[1] / box.shape[0]) * r.uniform(0.965, 1.035))
    )
    x = np.asarray(
        Image.fromarray(box).resize((width, 14), Image.Resampling.BILINEAR),
        dtype=np.float32,
    )[:, :46]
    x = (x / max(1, x.max())) ** r.uniform(0.65, 1.36)
    result = np.zeros((16, 48), dtype=np.uint8)
    result[1:15, 1 : x.shape[1] + 1] = np.rint(x * 255)
    return result


def block(request):
    paths, n, seed = request
    r = random.Random(seed)
    labels = np.repeat(np.arange(len(paths)), n)
    r.shuffle(labels)
    samples = np.stack([synth(r, paths[c]) for c in labels])
    return samples, labels


def main():
    opts = argparse.ArgumentParser(description=__doc__)
    opts.add_argument("--fonts", type=Path, required=True)
    opts.add_argument("--out", type=Path, required=True)
    opts.add_argument("--per-class", type=int, default=4608)
    opts.add_argument("--epochs", type=int, default=20)
    opts.add_argument("--workers", type=int, default=3)
    opts.add_argument("--device", default="cuda")
    args = opts.parse_args()
    if (
        args.out.exists()
        or args.per_class < 256
        or args.per_class % 128
        or args.epochs < 1
    ):
        opts.error("Choose a new output and a multiple of 128 samples per class.")
    import matplotlib
    import torch
    from torch import nn

    paths = []
    for name, *files in FACES:
        for file in files:
            folder = (
                Path(matplotlib.get_data_path()) / "fonts/ttf"
                if name == "DejaVu Sans"
                else args.fonts
            )
            path = folder / file
            if not path.is_file():
                opts.error("Missing " + file)
            paths.append(str(path))
    torch.manual_seed(84113)
    torch.set_num_threads(3)
    rows = []
    start = time.monotonic()
    n = args.per_class // 128
    with ProcessPoolExecutor(max_workers=args.workers) as pool:
        tasks = [(paths, 128, 84113 + j) for j in range(n)]
        for j, result in enumerate(pool.map(block, tasks)):
            rows.append(result)
            if j % 4 == 0 or j == n - 1:
                print(
                    "Typeset",
                    j + 1,
                    "of",
                    n,
                    round(time.monotonic() - start, 1),
                    flush=True,
                )
    pixels = torch.from_numpy(np.concatenate([row[0] for row in rows])).to(args.device)
    labels = torch.from_numpy(np.concatenate([row[1] for row in rows])).to(
        args.device, dtype=torch.long
    )
    del rows
    layers = []
    for a, b in zip(DIMS, DIMS[1:]):
        layers.extend(
            [
                nn.Conv2d(a, b, 3, padding=1, bias=False),
                nn.BatchNorm2d(b),
                nn.ReLU(),
                nn.MaxPool2d(2),
            ]
        )
    net = nn.Sequential(
        *layers,
        nn.Flatten(),
        nn.Linear(144, 80),
        nn.ReLU(),
        nn.Dropout(0.15),
        nn.Linear(80, len(paths)),
    ).to(args.device)
    opt = torch.optim.AdamW(net.parameters(), lr=0.002)
    sched = torch.optim.lr_scheduler.CosineAnnealingLR(
        opt, T_max=args.epochs, eta_min=0.0001
    )
    split = len(labels) - min(2, n // 2) * len(paths) * 128
    best = -1
    for epoch in range(1, args.epochs + 1):
        net.train()
        for group in torch.randperm(split, device=args.device).split(256):
            opt.zero_grad(set_to_none=True)
            x = pixels[group].unsqueeze(1).float().div_(255)
            x = x + torch.randn_like(x) * 0.015
            loss = nn.functional.cross_entropy(
                net(x), labels[group], label_smoothing=0.01
            )
            loss.backward()
            opt.step()
        sched.step()
        net.eval()
        with torch.no_grad():
            logits = torch.cat(
                [net(x.unsqueeze(1).float() / 255) for x in pixels[split:].split(256)]
            )
            y = labels[split:]
            score = (logits.argmax(1) == y).sum().item()
            family = (logits.argmax(1) // 2 == y // 2).sum().item()
            print(
                json.dumps(
                    dict(
                        epoch=epoch,
                        correct=score,
                        family=family,
                        total=len(y),
                        elapsed=round(time.monotonic() - start, 1),
                    )
                ),
                flush=True,
            )
            if score > best:
                best = score
                selected = epoch
                chunks = []

                def store(t):
                    a = t.cpu().numpy().astype("<f4")
                    if a.ndim == 1:
                        chunks.append(a.tobytes())
                    else:
                        a = a.reshape(len(a), -1)
                        scale = np.maximum(np.max(np.abs(a), axis=1), 1e-7) / 127
                        chunks.extend(
                            [
                                scale.astype("<f4").tobytes(),
                                np.rint(a / scale[:, None]).astype(np.int8).tobytes(),
                            ]
                        )

                for i in range(4):
                    cv, bn = net[4 * i], net[4 * i + 1]
                    scale = bn.weight / (bn.running_var + bn.eps).sqrt()
                    store((cv.weight * scale[:, None, None, None]).permute(0, 2, 3, 1))
                    store(bn.bias - scale * bn.running_mean)
                # The portable features have channels last.
                store(net[17].weight.reshape(80, 48, 3).transpose(1, 2))
                store(net[17].bias)
                store(net[20].weight)
                store(net[20].bias)
                best_net = b"".join(chunks)
    with args.out.open("x", encoding="utf8", newline="\n") as f:
        f.write(
            "// Numeric weights from tools/train_fonts.py. No typeface files are included.\n"
        )
        f.write("export const faceNames = " + json.dumps([a[0] for a in FACES]) + ";\n")
        f.write(
            "export const faceWeights = '"
            + base64.b64encode(best_net).decode("ascii")
            + "';\n"
        )
    print("Selected epoch", selected, "bytes", len(best_net), flush=True)


if __name__ == "__main__":
    main()
