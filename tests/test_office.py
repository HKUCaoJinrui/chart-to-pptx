"""Exercise the actual CLI, Excel and PowerPoint package internals, and a targeted swap."""

from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
import zipfile

ROOT = Path(__file__).resolve().parents[1]
BIN = ROOT / "skills/chart-thaw/scripts"
sys.path.insert(0, str(BIN))
from package_io import NS, R, pack, read_package, xml  # noqa: E402
from audit import audit, sheets  # noqa: E402
from replace import swap, inventory  # noqa: E402


def run(*args, success=True):
    cmd = [str(x) for x in args]
    cp = subprocess.run(
        cmd,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        env={**os.environ, "PYTHONUTF8": "1"},
    )
    if (cp.returncode == 0) != success:
        raise AssertionError(cp.stdout + cp.stderr)
    if success:
        return json.loads(cp.stdout)
    return cp.stderr


def thaw(*args, **kw):
    return run("node", BIN / "thaw.mjs", *args, **kw)


def deck(*args, **kw):
    return run(sys.executable, "-B", BIN / "deck.py", *args, **kw)


def sample_deck():
    return read_package(ROOT / "examples/rides.pptx")


def fake_picture():
    parts = sample_deck()
    png = (ROOT / "examples/rides.png").read_bytes()
    parts["ppt/media/test.png"] = png
    parts["[Content_Types].xml"] = parts["[Content_Types].xml"].replace(
        b"</Types>", b'<Default Extension="png" ContentType="image/png"/></Types>'
    )
    parts["ppt/slides/_rels/slide1.xml.rels"] = parts[
        "ppt/slides/_rels/slide1.xml.rels"
    ].replace(
        b"</Relationships>",
        f'<Relationship Id="rId8" Type="{R}/image" Target="../media/test.png"/></Relationships>'.encode(),
    )
    picture = (
        '<p:pic><p:nvPicPr><p:cNvPr id="9" name="Embedded picture"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>'
        '<p:blipFill><a:blip r:embed="rId8"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>'
        '<p:spPr><a:xfrm><a:off x="9000" y="22000"/><a:ext cx="7700000" cy="3400000"/></a:xfrm>'
        '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>'
    )
    key = "ppt/slides/slide1.xml"
    parts[key] = parts[key].replace(b"</p:spTree>", picture.encode() + b"</p:spTree>")
    return parts, hashlib.sha256(png).hexdigest()


class ChartTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.out = Path(self.tmp.name)
        self.raw = json.loads((ROOT / "examples/rides.json").read_text("utf-8"))

    def test_example_binaries_match_source(self):
        original = sample_deck()
        self.assertEqual(audit(original, expected=self.raw)["counts"], {"estimate": 12})
        self.assertEqual(
            original["ppt/embeddings/Data.xlsx"],
            (ROOT / "examples/rides.xlsx").read_bytes(),
        )
        self.assertFalse(any(key.startswith("ppt/media/") for key in original))
        self.assertEqual(
            len(xml(original["ppt/slides/slide1.xml"]).findall(".//c:chart", NS)), 1
        )

    def test_comparison_embeds_only_the_matching_png_and_the_original_chart(self):
        dest = self.out / "compare.pptx"
        spec = ROOT / "examples/rides.json"
        png = ROOT / "examples/rides.png"
        result = thaw("build", spec, "--compare", png, "--out", dest)
        self.assertTrue(result["includesSourceImage"])
        self.assertEqual(
            dest.read_bytes(), (ROOT / "examples/compare.pptx").read_bytes()
        )
        parts = read_package(dest)
        base = sample_deck()
        self.assertEqual(parts["ppt/media/original.png"], png.read_bytes())
        for key in ["ppt/charts/chart1.xml", "ppt/embeddings/Data.xlsx"]:
            self.assertEqual(parts[key], base[key])
        self.assertEqual(audit(parts, expected=self.raw)["counts"], {"estimate": 12})
        self.assertEqual(
            [r["kind"] for r in inventory(parts)], ["picture", "native chart"]
        )
        other = self.out / "different.png"
        other.write_bytes(png.read_bytes() + b"x")
        wrong = self.out / "wrong.pptx"
        self.assertIn(
            "hash",
            thaw("build", spec, "--compare", other, "--out", wrong, success=False),
        )
        self.assertFalse(wrong.exists())

    def test_build_all_chart_kinds_and_compare_every_cell(self):
        for kind in ["column", "bar", "line", "scatter"]:
            with self.subTest(kind=kind):
                spec = self.out / (kind + ".json")
                output = self.out / (kind + ".pptx")
                data = self.out / (kind + ".xlsx")
                x = (
                    [1.0, 2.5, 4.0, 8.0]
                    if kind == "scatter"
                    else ["一", "A & B", "=2+3", "abc_x00ff_"]
                )
                source = dict(
                    title="A < B & C",
                    axis="Week",
                    unit="%",
                    source="Example",
                    labels=x,
                    kind=kind,
                    series=[
                        dict(
                            name="East 北",
                            values=[0, 10.5, -4, None],
                            origins=["manual", "estimate", "label", "missing"],
                        ),
                        dict(name="West", values=[4, 0, -2, 99], origin="source"),
                    ],
                )
                spec.write_text(json.dumps(source), encoding="utf-8")
                record = thaw("build", spec, "--out", output, "--xlsx", data)
                self.assertEqual(record["counts"]["source"], 4)
                status = deck("check", output, "--spec", spec)
                self.assertEqual(status["kind"], kind)
                self.assertEqual(
                    status["workbookSHA256"],
                    hashlib.sha256(data.read_bytes()).hexdigest(),
                )
                for package in [output, data]:
                    with zipfile.ZipFile(package) as z:
                        self.assertIsNone(z.testzip())
                        for name in z.namelist():
                            if name.endswith((".xml", ".rels")):
                                xml(z.read(name))

    def test_scan_overlay_and_portable_review(self):
        measured = self.out / "values.json"
        overlay = self.out / "overlay.svg"
        png = ROOT / "examples/rides.png"
        info = thaw(
            "scan",
            png,
            "--map",
            ROOT / "examples/ticks.json",
            "--out",
            measured,
            "--overlay",
            overlay,
        )
        self.assertEqual(info["counts"]["estimate"], 12)
        saved = json.loads(measured.read_text("utf8"))
        style = saved.pop("style")
        self.assertEqual(saved, self.raw)
        self.assertEqual(style["mode"], "faithful")
        self.assertEqual(style["image"]["kind"], self.raw["kind"])
        self.assertEqual(style["image"]["width"], self.raw["scan"]["width"])
        self.assertEqual(style["image"]["height"], self.raw["scan"]["height"])
        self.assertEqual(style["image"]["scale"], [0, 100, 20])
        self.assertEqual(
            len(
                xml(overlay.read_bytes()).findall("{http://www.w3.org/2000/svg}circle")
            ),
            12,
        )
        review = self.out / "review.html"
        self.assertTrue(
            thaw("review", measured, "--image", png, "--out", review)[
                "includesSourceImage"
            ]
        )
        self.assertIn("connect-src 'none'", review.read_text("utf-8"))
        self.assertFalse(
            thaw("review", measured, "--out", self.out / "table.html")[
                "includesSourceImage"
            ]
        )
        bad = self.out / "wrong.png"
        bad.write_bytes(b"other")
        self.assertIn(
            "hash",
            thaw(
                "review",
                measured,
                "--image",
                bad,
                "--out",
                self.out / "no.html",
                success=False,
            ),
        )
        self.assertFalse((self.out / "no.html").exists())

    def test_scanned_categories_can_be_relabelled_as_numeric_x(self):
        modified = self.out / "xy.json"
        self.raw["kind"] = "scatter"
        self.raw["labels"] = [1, 2, 3, 4, 5, 6]
        modified.write_text(json.dumps(self.raw), encoding="utf8")
        info = thaw(
            "review",
            modified,
            "--image",
            ROOT / "examples/rides.png",
            "--out",
            self.out / "xy.html",
        )
        self.assertTrue(info["includesSourceImage"])

    def test_editor_without_image_matches_site(self):
        out = self.out / "site.html"
        thaw("review", "--out", out)
        self.assertEqual(out.read_text("utf8"), (ROOT / "index.html").read_text("utf8"))

    def test_never_overwrite_multiple_destinations(self):
        existing = self.out / "keep.xlsx"
        existing.write_bytes(b"keep")
        other = self.out / "skip.pptx"
        thaw(
            "build",
            ROOT / "examples/rides.json",
            "--out",
            other,
            "--xlsx",
            existing,
            success=False,
        )
        self.assertEqual(existing.read_bytes(), b"keep")
        self.assertFalse(other.exists())

    def test_tsv_and_protected_labels(self):
        p = self.out / "input.tsv"
        p.write_text("Year\t=CALC\n@company\t-7\n2018\t0\n", encoding="utf8")
        path = self.out / "chart.pptx"
        thaw("build", p, "--title", "Example", "--source", "Table", "--out", path)
        book = read_package(read_package(path)["ppt/embeddings/Data.xlsx"])
        self.assertFalse(xml(book["xl/worksheets/sheet1.xml"]).findall(".//s:f", NS))
        self.assertEqual(sheets(book)[0]["A2"], "@company")
        self.assertEqual(sheets(book)[0]["B2"], -7)

    def test_mismatching_caches_in_either_application_are_detected(self):
        for target in ("ppt", "xl"):
            parts = sample_deck()
            book = read_package(parts["ppt/embeddings/Data.xlsx"])
            container = parts if target == "ppt" else book
            key = target + "/charts/chart1.xml"
            container[key] = container[key].replace(
                b"<c:v>29</c:v>", b"<c:v>129</c:v>", 1
            )
            parts["ppt/embeddings/Data.xlsx"] = pack(book)
            with self.assertRaisesRegex(ValueError, "mismatch|differs"):
                audit(parts)

    def test_bad_range_and_wrong_source_rejected(self):
        parts = sample_deck()
        self.raw["series"][1]["values"][0] = 180
        with self.assertRaisesRegex(ValueError, "supplied JSON"):
            audit(parts, expected=self.raw)
        parts["ppt/charts/chart1.xml"] = parts["ppt/charts/chart1.xml"].replace(
            b"Data!$B$2", b"Data!$D$2"
        )
        with self.assertRaisesRegex(ValueError, "Wrong data reference"):
            audit(parts)

    def test_corrupt_workbook_or_relationship_fails(self):
        parts = sample_deck()
        link = "ppt/charts/_rels/chart1.xml.rels"
        parts[link] = parts[link].replace(
            b"<Relationship Id=", b'<Relationship TargetMode="External" Id='
        )
        with self.assertRaisesRegex(ValueError, "embedded"):
            audit(parts)

    def test_suspicious_xml_and_ambiguous_packages_rejected(self):
        with self.assertRaises(ValueError):
            xml(b"<!DOCTYPE a><a/>")
        for names in [("a", "A"), ("../../bad",), ("/bad",), ("..\\bad",)]:
            with self.assertRaises(ValueError):
                read_package(
                    pack(
                        {
                            "[Content_Types].xml": b"<x/>",
                            **dict.fromkeys(names, b"test"),
                        }
                    )
                )

    def test_in_place_copy_preserves_existing_chart_and_media(self):
        parts, sha = fake_picture()
        before = self.out / "before.pptx"
        before.write_bytes(pack(parts))
        original = before.read_bytes()
        after = self.out / "after.pptx"
        self.assertEqual(deck("list", before)[-1]["sha256"], sha)
        pic = self.out / "old.png"
        self.assertEqual(
            deck("extract", before, "--slide", 1, "--id", 9, "--out", pic)["sha256"],
            sha,
        )
        result = deck(
            "replace",
            before,
            "--chart",
            ROOT / "examples/rides.pptx",
            "--slide",
            1,
            "--id",
            9,
            "--sha256",
            sha,
            "--out",
            after,
        )
        self.assertEqual(before.read_bytes(), original)
        self.assertEqual(len(result["changed"]), 3)
        self.assertEqual(len(result["added"]), 3)
        updated = read_package(after)
        for name, content in parts.items():
            if name not in result["changed"]:
                self.assertEqual(updated[name], content)
        self.assertEqual(audit(updated, 1, 9)["counts"], {"estimate": 12})
        self.assertEqual(audit(updated, 1, 4)["chart"], "ppt/charts/chart1.xml")
        frame = xml(updated["ppt/slides/slide1.xml"]).findall(".//p:graphicFrame", NS)[
            -1
        ]
        self.assertEqual(
            frame.find("p:xfrm/a:off", NS).attrib, {"x": "9000", "y": "22000"}
        )

    def test_declines_linked_masked_and_duplicate_pictures(self):
        parts, sha = fake_picture()
        key = "ppt/slides/slide1.xml"
        for old, new, reason in [
            (b'r:embed="rId8"', b'r:embed="rId8" r:link="rId9"', "Linked"),
            (
                b'prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>',
                b'prst="ellipse"><a:avLst/></a:prstGeom></p:spPr></p:pic>',
                "Masked",
            ),
            (b'id="2" name="Measure"', b'id="9" name="Measure"', "Ambiguous"),
        ]:
            case = dict(parts)
            case[key] = parts[key].replace(old, new)
            with self.assertRaisesRegex(ValueError, reason):
                swap(case, sample_deck(), 1, 9, sha)
            self.assertIn(reason, inventory(case)[-1]["skip"])

    def test_declines_wrong_hash_crops_and_active_content(self):
        parts, sha = fake_picture()
        self.assertEqual(inventory(parts)[1]["kind"], "picture")
        with self.assertRaisesRegex(ValueError, "hash mismatch"):
            swap(parts, sample_deck(), 1, 9, "wrong")
        key = "ppt/slides/slide1.xml"
        crop = dict(parts)
        crop[key] = parts[key].replace(
            b"<a:stretch>", b'<a:srcRect l="3000"/><a:stretch>'
        )
        with self.assertRaisesRegex(ValueError, "Cropped"):
            swap(crop, sample_deck(), 1, 9, sha)
        parts["ppt/vbaProject.bin"] = b""
        with self.assertRaises(ValueError):
            swap(parts, sample_deck(), 1, 9, sha)


if __name__ == "__main__":
    unittest.main()
