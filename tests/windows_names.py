"""Optional Windows and PDF name checks with synthetic text. No fonts or rendered input files are distributed.
Use Python with Pillow, pypdfium2, NumPy and Matplotlib. Needs local Simplified Chinese OCR.
"""

from __future__ import annotations
from pathlib import Path
from hashlib import sha256
import sys
import os
import argparse
import json
import subprocess

import matplotlib
from matplotlib.backends.backend_agg import FigureCanvasAgg
from matplotlib.figure import Figure
from matplotlib.font_manager import FontProperties
import numpy as np

BASE = Path(__file__).resolve().parents[1]
BIN = BASE / "skills/chart-thaw/scripts"
sys.path.insert(0, str(BIN))
from win_labels import system_read, add_names  # noqa: E402
from bridge import node  # noqa: E402
from paper import crop_page  # noqa: E402
from pdf_names import category_text  # noqa: E402

NAMES = [
    ["上海", "杭州", "广州", "北京", "香港"],
    ["图书馆", "实验室", "体育馆", "教学楼", "食堂"],
    ["能源", "消费", "通信", "医疗", "运输"],
    ["模型训练", "样本清理", "数据标注", "对照实验", "结果分析"],
]
# A second set of names and fonts for a transfer check. Both splits use
# the same plot recipe. This is not a population estimate for Chinese OCR.
EXTRA = [
    ["火车", "地铁", "公交", "轮渡", "步行"],
    ["华南地区", "东北地区", "西南地区", "华北地区", "华东地区"],
    ["计算机", "物理学", "社会学", "经济学", "数学"],
    ["小麦", "水稻", "玉米", "大豆", "棉花"],
]
values = [85, 71, 68, 57, 44]


def draw(font, names, bar, dpi):
    fig = Figure(figsize=(10, 6), dpi=dpi, facecolor="white")
    FigureCanvasAgg(fig)
    ax = fig.add_axes([0.19, 0.16, 0.74, 0.77])
    ax.spines[:].set_visible(False)
    ax.tick_params(length=0, pad=9, labelsize=14, labelcolor="#263753")
    x = np.arange(len(names))
    if bar:
        ax.barh(x, values, height=0.62, color="#0E69CC")
        ax.set_xlim(0, 100)
        ax.set_ylim(4.5, -0.5)
        ax.set_yticks(x, names, fontproperties=font)
        ax.set_xticks(range(0, 101, 20))
    else:
        ax.bar(x, values, width=0.62, color="#0E69CC")
        ax.set_ylim(0, 100)
        ax.set_xlim(-0.5, 4.5)
        ax.set_xticks(x, names, fontproperties=font)
        ax.set_yticks(range(0, 101, 20))
    ax.set_axisbelow(True)
    ax.grid(axis="x" if bar else "y", color="#d9e1e9", linewidth=1)
    return fig


def main():
    p = argparse.ArgumentParser()
    p.add_argument("dest", type=Path)
    p.add_argument("--language", default="zh-Hans-CN")
    p.add_argument("--extra", action="store_true")
    args = p.parse_args()
    args.dest.mkdir(parents=True, exist_ok=False)
    assert args.language in system_read()["languages"]
    results = []
    fonts = (
        ["msyhl.ttc", "Dengb.ttf", "simfang.ttf", "simkai.ttf"]
        if args.extra
        else ["msyh.ttc", "Deng.ttf", "simhei.ttf", "simsun.ttc"]
    )
    for i, filename in enumerate(fonts):
        face = Path(os.environ["SystemRoot"]) / "Fonts" / filename
        label = FontProperties(fname=face, size=15)
        for bar in [True, False]:
            names = (EXTRA if args.extra else NAMES)[(i + int(not bar)) % len(NAMES)]
            dpi = 144 if bar else 108
            fig = draw(label, names, bar, dpi)
            stem = args.dest / (face.stem + ("-bar" if bar else "-column"))
            with matplotlib.rc_context({"pdf.fonttype": 42}):
                fig.savefig(stem.with_suffix(".pdf"))
                fig.savefig(stem.with_suffix(".png"))
            raw = stem.with_suffix(".pdf").read_bytes()
            png = stem.with_suffix(".png").read_bytes()
            result = dict(
                face=filename,
                bar=bar,
                dpi=dpi,
                sha256=sha256(png).hexdigest(),
                expected=len(names),
                pdf=0,
                windows=0,
                baseline=0,
            )
            results.append(result)
            try:
                draft = json.loads(node("picture", png))
                result["baseline"] = sum(a == b for a, b in zip(names, draft["labels"]))
                before = json.dumps(draft["series"])
                result["imported"] = add_names(draft, png, args.language)
                assert before == json.dumps(draft["series"])
                result["windows"] = sum(a == b for a, b in zip(names, draft["labels"]))
                result["allNumbers"] = len(draft["labels"]) == len(names) and all(
                    v is not None and abs(v - t) < 1
                    for v, t in zip(draft["series"][0]["values"], values)
                )
                print(
                    stem.name,
                    result["windows"],
                    result["imported"],
                    draft["labels"],
                    flush=True,
                )
                if i == 0 and bar:
                    # Full CLI with the same synthetic input, through the native chart checker.
                    path = stem.with_suffix(".json")
                    subprocess.check_output(
                        [
                            sys.executable,
                            "-B",
                            str(BIN / "win_labels.py"),
                            str(stem.with_suffix(".png")),
                            "--language",
                            args.language,
                            "--out",
                            str(path),
                        ]
                    )
                    assert json.loads(path.read_text("utf8")) == draft
                    subprocess.check_output(
                        [
                            "node",
                            str(BIN / "thaw.mjs"),
                            "review",
                            str(path),
                            "--image",
                            str(stem.with_suffix(".png")),
                            "--out",
                            str(stem.with_suffix(".html")),
                        ]
                    )
                    out = stem.with_suffix(".pptx")
                    subprocess.check_output(
                        [
                            "node",
                            str(BIN / "thaw.mjs"),
                            "build",
                            str(path),
                            "--out",
                            str(out),
                            "--xlsx",
                            str(stem.with_suffix(".xlsx")),
                        ]
                    )
                    subprocess.check_output(
                        [
                            sys.executable,
                            "-B",
                            str(BIN / "deck.py"),
                            "check",
                            str(out),
                            "--spec",
                            str(path),
                        ]
                    )
            except ValueError:
                result["imageManual"] = True
            pic, info = crop_page(raw, 1, [0, 0, 1, 1], dpi)
            try:
                spec = json.loads(node("picture", pic))
                imported = category_text(
                    raw, info, pic, spec["scan"]["auto"]["labelBoxes"]
                )
                result["pdf"] = sum(
                    imported.get(k) == word for k, word in enumerate(names)
                )
            except ValueError:
                result["pdfManual"] = True
    data = {"language": args.language, "cases": results}
    data["totals"] = {
        k: sum(r.get(k, 0) for r in results)
        for k in ["expected", "baseline", "imported", "windows", "pdf", "allNumbers"]
    }
    print(data["totals"])
    (args.dest / "summary.json").write_text(json.dumps(data, indent=2), "utf8")


if __name__ == "__main__":
    main()
