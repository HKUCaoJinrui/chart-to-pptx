"""Recreate the example from both pictures with one requested change to March."""

import argparse
from pathlib import Path
import sys

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / "skills/chart-thaw/scripts"))
from batch import prepare, apply_plan, digest  # noqa: E402
from package_io import read_package  # noqa: E402


def build():
    src = root / "examples/two-pictures.pptx"
    base = read_package(src)
    stamp = digest(src.read_bytes())
    plan = prepare(base, stamp)
    first, second = [item["draft"] for item in plan["items"]]
    # Verified against the two fictional input pictures. Keep estimates and
    # printed labels separate. The one requested edit is a manual origin.
    assert first["labels"] == ["Jan", "Feb", "Mar", "Apr", "May", "Jun"]
    assert [s["name"] for s in first["series"]] == ["River trail", "Canal path"]
    assert [s["values"] for s in first["series"]] == [
        [29, 45, 38, 65, 59, 89],
        [17, 26, 52, 41, 37, 58],
    ]
    assert second["labels"] == ["Train", "Tram", "Ferry", "Bus", "Metro"]
    assert second["series"][0]["values"] == [0.85, 0.72, 0.56, 0.41, 0.23]
    first.update(
        title="Weekend trips by route",
        axis="Month",
        unit="Trips per day",
        source="Fictional example, slide 1. River trail in March changed from 38 to 72.",
    )
    first["series"][0]["values"][2] = 72
    second.update(
        title="Step-free access by mode",
        axis="Mode",
        unit="Percent",
        source="Fictional example, slide 2. All five values checked against printed labels.",
    )
    second["series"][0].update(name="Share of trips", origins=["label"] * 5)
    data, report = apply_plan(base, stamp, plan, ["1:4", "2:4"], False)
    assert report["updated"]["1:4"]["counts"] == {"estimate": 11, "manual": 1}
    assert report["updated"]["2:4"]["counts"] == {"label": 5}
    assert read_package(data)["ppt/slides/slide3.xml"] == base["ppt/slides/slide3.xml"]
    return data


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--check", action="store_true")
    args = cli.parse_args()
    target = root / "examples/edited.pptx"
    output = build()
    if args.check:
        assert read_package(output) == read_package(target), (
            "Rebuild edited.pptx and verify the edits."
        )
        print("Both converted charts and the untouched original match.")
    else:
        with target.open("xb") as f:
            f.write(output)
