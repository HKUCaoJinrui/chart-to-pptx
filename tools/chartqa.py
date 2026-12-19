"""Read public ChartQA test data into a separate, local research folder.

Python 3.10+. Downloads only the ZIP directory and the requested split.
Alternative: supply a local copy of the original archive with --archive.
No files from the dataset are shipped with ChartThaw.
"""

import argparse
import hashlib
import io
import time
import zipfile
from pathlib import Path
from urllib.request import Request, urlopen
from collections import Counter

REV = "af8b6f5c08c95085271561c2a3f9d15f2b5a9031"
URL = (
    "https://huggingface.co/datasets/ahmed-masry/ChartQA/resolve/"
    + REV
    + "/ChartQA%20Dataset.zip"
)
SIZE = 875370872
START = 867292265
SHA = "1bf310e5a51101681495c4a24f4f29d22c4f70b52df24e2e4feb0d79cae3c160"
CONTENTS = {
    "test": (4527, "f1289b9f62e14057c2f07aa94b48d5be1ba35fd1e484d6968ab1566354924b6f"),
    "val": (3168, "baf06686bce1d29a73cbc18324b3d5e892eaa5417f59acdb54d44656c1cb56a6"),
}


def verify(root, split):
    digest = hashlib.sha256()
    folder = root / split
    files = sorted(folder.glob("*/*"), key=lambda p: p.relative_to(folder).as_posix())
    if len(files) != CONTENTS[split][0]:
        raise ValueError("Incomplete input folder or unexpected files.")
    for file in files:
        filename = file.relative_to(folder).as_posix()
        code = hashlib.sha256(file.read_bytes()).hexdigest()
        digest.update((filename + " " + code + "\n").encode())
    if digest.hexdigest() != CONTENTS[split][1]:
        raise ValueError("Input files differ from the pinned ChartQA split.")
    print("Checked", len(files), "files in", split, digest.hexdigest())


def fetch(a, b, folder):
    name = folder / f"{a}-{b}.chunk"
    size = b - a
    if name.is_file() and name.stat().st_size == size:
        return name.read_bytes()
    area = f"bytes={a}-{b - 1}"
    for i in range(4):
        try:
            req = Request(
                URL + f"?range={a}-{b}-{i}",
                headers={
                    "Range": area,
                    "User-Agent": "Chart evaluation/1.0",
                    "Accept-Encoding": "identity",
                },
            )
            with urlopen(req, timeout=80) as r:
                if (
                    r.status != 206
                    or r.headers.get("Content-Range") != f"bytes {a}-{b - 1}/{SIZE}"
                ):
                    raise ValueError(
                        f"Unexpected range response {r.status}. Use --archive with an official local copy."
                    )
                data = r.read(size + 1)
            if len(data) != size:
                raise IOError("short read")
            with name.open("xb") as f:
                f.write(data)
            return data
        except (OSError, ValueError) as e:
            if i == 3:
                raise
            print(type(e).__name__, str(e)[:110], flush=True)
            time.sleep(2**i)


class Remote(io.RawIOBase):
    def __init__(self, root):
        self.pos = 0
        self.root = root
        self.ranges = {}
        self.load(START, SIZE)

    def load(self, first, end):
        print("Reading", first, end, flush=True)
        self.ranges[first] = fetch(first, end, self.root)

    def read(self, n=-1):
        end = min(SIZE, self.pos + n) if n >= 0 else SIZE
        for a, data in self.ranges.items():
            if a <= self.pos and end <= a + len(data):
                out = data[self.pos - a : end - a]
                self.pos = end
                return out
        raise ValueError(f"Unexpected offset {self.pos}-{end}")

    def seek(self, offset, whence=0):
        self.pos = [0, self.pos, SIZE][whence] + offset
        return self.pos

    def tell(self):
        return self.pos

    def seekable(self):
        return True


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("out", type=Path)
    p.add_argument("--archive", type=Path)
    p.add_argument("--split", choices=["val", "test"], default="test")
    p.add_argument("--list", action="store_true")
    p.add_argument(
        "--check",
        action="store_true",
        help="Verify a previously extracted split offline.",
    )
    args = p.parse_args()
    if args.check:
        verify(args.out, args.split)
        return
    args.out.mkdir(exist_ok=True, parents=True)
    if args.archive:
        h = hashlib.sha256()
        with args.archive.open("rb") as f:
            for part in iter(lambda: f.read(1024 * 1024), b""):
                h.update(part)
        if h.hexdigest() != SHA:
            raise ValueError("Archive differs from the pinned source")
        src = args.archive
    else:
        src = Remote(args.out)
    with zipfile.ZipFile(src) as z:
        files = sorted(z.infolist(), key=lambda f: f.header_offset)
        items = {}
        for i, f in enumerate(files):
            name = f.filename.split("/")
            if f.is_dir() or args.split not in name or "__MACOSX" in name:
                continue
            if name[-2] not in ("png", "tables", "annotations"):
                continue
            if not name[-1].lower().endswith((".csv", ".json", ".png")):
                continue
            if any(c in name[-1] for c in '<>:"/\\|?*') or name[-1].startswith("."):
                raise ValueError("Unexpected name")
            target = Path(args.split) / name[-2] / name[-1]
            if target in items:
                raise ValueError("Duplicate input")
            items[target] = (
                f,
                files[i + 1].header_offset if i + 1 < len(files) else START,
            )
        print(len(files), [x.filename for x in files[:4]], flush=True)
        print(
            Counter(p.parts[1] for p in items),
            sum(f.compress_size for f, end in items.values()),
            flush=True,
        )
        if (
            len(items) != CONTENTS[args.split][0]
            or sum(f.file_size for f, end in items.values()) >= 200 * 1024 * 1024
        ):
            raise ValueError("Unexpected dataset layout or size.")
        spans = []
        for f, end in items.values():
            a = f.header_offset
            if spans and a - spans[-1][1] < 8000 and end - spans[-1][0] < 14500000:
                spans[-1][1] = end
            else:
                spans.append([a, end])
        print(len(spans), "ranges", spans[:6], flush=True)
        if args.list:
            return
        if isinstance(src, Remote):
            if len(spans) > 20:
                raise ValueError("Use --archive to read from disk.")
            for a, b in spans:
                src.load(a, b)
        for name, (f, _) in items.items():
            out = args.out / name
            data = z.read(f)
            if out.exists() and out.read_bytes() == data:
                continue
            out.parent.mkdir(parents=True, exist_ok=True)
            with out.open("xb") as dest:
                dest.write(data)
        print("Verified member CRC and extracted", len(items), "records.")
        verify(args.out, args.split)


if __name__ == "__main__":
    main()
