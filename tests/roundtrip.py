"""Check every draft returned by the four ChartQA scoring programs.

Only digests and counts leave this run. Presentations and workbook contents
stay in memory. This tests export fidelity, not recognition accuracy.
"""

import argparse
import base64
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "skills/chart-thaw/scripts"))

from audit import audit  # noqa: E402
from package_io import read_package, require  # noqa: E402

GROUPS = ["single", "accent", "group", "line"]


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--root", type=Path, required=True)
    cli.add_argument("--split", choices=["test", "val"], default="test")
    cli.add_argument(
        "--files",
        nargs=4,
        type=Path,
        help="Single, varied, grouped/stacked and line results, in that order.",
    )
    cli.add_argument(
        "--limit", type=int, help="Smoke test with up to this many drafts per group."
    )
    cli.add_argument("--out", type=Path, required=True)
    cli.add_argument(
        "--paired-dir",
        type=Path,
        help="Also save chart-only pairs for desktop appearance scoring.",
    )
    args = cli.parse_args()
    require(not args.out.exists(), "Choose a new output file.")
    files = args.files or [HERE / (s + "-results.json") for s in GROUPS]
    tables = {}
    inputs = []
    for group, path in zip(GROUPS, files):
        record = json.loads(path.read_bytes())
        require(record["split"] == args.split, "Check the split.")
        rows = record.get("rows") or record["result"]
        if group == "line":
            rows = [r for r in rows if r["expected"]]
        drafts = [r for r in rows if r["status"] != "manual"]
        tables[group] = {
            "eligible": len(rows),
            "drafts": len(drafts),
            "checked": 0,
            "slots": 0,
            "gaps": 0,
        }
        inputs.extend(
            {"id": r["id"], "digest": r["digest"], "group": group}
            for r in drafts[: args.limit]
        )
    require(
        inputs and len({r["digest"] for r in inputs}) == len(inputs),
        "Missing or repeated images.",
    )
    digest = sha256()
    previous = sha256()
    with subprocess.Popen(
        [
            "node",
            str(HERE / "roundtrip.mjs"),
            str(args.root / args.split / "png"),
            *([str(args.paired_dir)] if args.paired_dir else []),
        ],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
    ) as process:
        process.stdin.write(json.dumps(inputs).encode("utf8"))
        process.stdin.close()
        for i, row in enumerate(inputs, 1):
            encoded = process.stdout.readline()
            require(encoded, "Missing export for " + row["id"])
            msg = json.loads(encoded)
            require(msg["id"] == row["id"], "Unexpected response order.")
            blob = base64.b64decode(msg["pptx"], validate=True)
            try:
                report = audit(read_package(blob), expected=msg["spec"])
                require(
                    report["workbookSHA256"] == msg["xlsx"],
                    "Standalone and embedded workbooks differ.",
                )
            except Exception as exc:
                raise ValueError("Export check failed for " + row["id"]) from exc
            totals = tables[row["group"]]
            totals["checked"] += 1
            totals["slots"] += report["rows"] * len(report["series"])
            totals["gaps"] += report["counts"].get("missing", 0)
            previous.update(
                (
                    row["id"] + " " + msg["baseline"] + " " + msg["baselineBook"] + "\n"
                ).encode("ascii")
            )
            digest.update(
                (
                    row["id"]
                    + " "
                    + sha256(blob).hexdigest()
                    + " "
                    + msg["xlsx"]
                    + "\n"
                ).encode("ascii")
            )
            if i % 100 == 0:
                print("Verified", i, "of", len(inputs), flush=True)
        require(
            not process.stdout.read() and process.wait() == 0,
            "Incomplete verification.",
        )
    results = dict(
        split=args.split,
        limit=args.limit,
        groups=tables,
        sha256=digest.hexdigest(),
        unstyledSHA256=previous.hexdigest(),
    )
    if args.split == "test" and not args.limit and not args.files:
        require(
            previous.hexdigest()
            == "edfafc171a0fe8458b8034ea8baca84929c7eba36d0e130028c9f00de4bacdc1",
            "Unstyled outputs differ from the original scored run.",
        )
    with args.out.open("x", encoding="utf8", newline="\n") as f:
        json.dump(results, f, indent=2)
        f.write("\n")
    print(json.dumps(results, indent=2))


if __name__ == "__main__":
    main()
