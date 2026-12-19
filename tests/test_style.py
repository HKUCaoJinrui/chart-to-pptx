"""Black-box tests for the offline skill's visual modes and review trail."""

from pathlib import Path
import json
import sys
import tempfile
import unittest

from test_office import (
    ROOT,
    BIN,
    audit,
    fake_picture,
    pack,
    read_package,
    run,
    sheets,
    swap,
    thaw,
    xml,
    NS,
)
from batch import prepare, apply_plan, digest
from style_source import StyleSource

EX = ROOT / "examples"


class Styles(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.dest = Path(self.tmp.name)

    def calibrated(self):
        spec = self.dest / "measured.json"
        thaw("scan", EX / "rides.png", "--map", EX / "ticks.json", "--out", spec)
        return spec

    def export(self, spec, stem, *args):
        pptx = self.dest / (stem + ".pptx")
        book = self.dest / (stem + ".xlsx")
        json_file = self.dest / (stem + ".json")
        info = thaw(
            "build", spec, "--out", pptx, "--json", json_file, "--xlsx", book, *args
        )
        parts = read_package(pptx)
        expected = json.loads(json_file.read_bytes())
        result = audit(parts, expected=expected)
        self.assertEqual(book.read_bytes(), parts[result["workbook"]])
        return parts, expected, info["style"]

    def test_title_and_canvas_leave_a_single_editable_object_with_the_same_data(self):
        original = self.calibrated()
        parts, first, report = self.export(
            original, "picture", "--canvas", "image", "--heading", "show"
        )
        self.assertTrue(report["visibleTitle"])
        self.assertEqual(report["scale"], [0, 100, 20])
        page = xml(parts["ppt/slides/slide1.xml"])
        self.assertEqual(len(page.findall(".//p:graphicFrame", NS)), 1)
        self.assertFalse(page.findall(".//p:sp", NS))
        self.assertFalse(page.findall(".//p:pic", NS))
        self.assertIn(b"<c:title>", parts["ppt/charts/chart1.xml"])
        self.assertFalse(any(k.startswith("ppt/media/") for k in parts))
        changed, other, summary = self.export(
            original,
            "hidden",
            "--canvas",
            "image",
            "--style",
            "polished",
            "--heading",
            "hide",
        )
        self.assertFalse(summary["visibleTitle"])
        self.assertNotIn(b"<c:title>", changed["ppt/charts/chart1.xml"])
        self.assertEqual(first["series"], other["series"])
        self.assertEqual(first["scan"], other["scan"])
        self.assertEqual(
            sheets(read_package(parts["ppt/embeddings/Data.xlsx"]))[0],
            sheets(read_package(changed["ppt/embeddings/Data.xlsx"]))[0],
        )
        source, h = fake_picture()
        updated, status = swap(source, parts, 1, "9", h, True)
        new = updated[status["chart"]]
        self.assertIn(b"Includes image estimates", new)
        self.assertEqual(new.count(b"Weekend trips by route"), 1)
        self.assertEqual(status["counts"], {"estimate": 12})
        dirty = dict(parts)
        dirty["ppt/charts/chart1.xml"] = dirty["ppt/charts/chart1.xml"].replace(
            b"Weekend trips", b"Something else"
        )
        with self.assertRaisesRegex(ValueError, "title"):
            swap(source, dirty, 1, "9", h, True)

    def test_custom_limits_font_and_a_typed_edit_are_traceable(self):
        raw = json.loads(self.calibrated().read_bytes())
        raw["series"][0]["values"][2] = 121
        p = self.dest / "change.json"
        p.write_text(json.dumps(raw), encoding="utf-8")
        parts, checked, report = self.export(
            p, "corrected", "--scale", "0,100,10", "--font", "Trebuchet MS"
        )
        self.assertTrue(report["expanded"])
        self.assertEqual(report["scale"], [0, 130, 10])
        self.assertEqual(checked["series"][0]["origins"][2], "manual")
        data, log = sheets(read_package(parts["ppt/embeddings/Data.xlsx"]))
        self.assertEqual(data["B4"], 121)
        self.assertEqual(log["B4"], "Manual edit")
        header = next(
            int(k[1:]) for k, v in log.items() if v == "Original measurements"
        )
        self.assertEqual(log["B" + str(header + 4)], 38)
        self.assertIn(b"Trebuchet MS", parts["ppt/charts/chart1.xml"])
        self.assertIn(b'<c:max val="130"', parts["ppt/charts/chart1.xml"])
        auto, _, summary = self.export(p, "elastic", "--scale", "auto")
        self.assertEqual(summary["scale"], "automatic")
        self.assertNotIn(b"<c:max ", auto["ppt/charts/chart1.xml"])

    def test_style_reference_from_another_file_imports_no_names_or_numbers(self):
        config = dict(
            kind="line",
            title="Private title",
            axis="Private header",
            source="Private source",
            origin="source",
            labels=["Private label", "Private week", "Private month"],
            series=[
                dict(
                    name="Private group",
                    values=[456321, 888922, 112233],
                    color="#987654",
                )
            ],
            style=dict(
                mode="polished",
                override=dict(
                    font="Georgia",
                    grid="dash",
                    scale=[0, 900000, 100000],
                    marker="square",
                    centered=True,
                ),
            ),
        )
        path = self.dest / "secret.json"
        path.write_text(json.dumps(config), encoding="utf8")
        design = self.dest / "secret.pptx"
        thaw("build", path, "--out", design)
        original = digest(design.read_bytes())
        ref = StyleSource(read_package(design))
        reduced = ref.tree("line")
        for v in ["Private", "888922", "900000", "112233", "Data!"]:
            self.assertNotIn(v, json.dumps(reduced))
        profile = ref.preset("line")
        self.assertEqual(profile["font"], "Georgia")
        self.assertEqual(profile["marker"], "square")
        self.assertTrue(profile["centered"])
        self.assertEqual(profile["reference"], "1:4")
        self.assertNotIn("scale", profile)
        self.assertEqual(ref.preset("column")["reference"], "theme")
        saved = self.dest / "look.json"
        helper = [
            sys.executable,
            "-B",
            "-X",
            "utf8",
            BIN / "style_source.py",
            design,
            "--kind",
            "line",
        ]
        self.assertEqual(run(*helper), profile)
        saved.write_text(json.dumps(profile), encoding="utf-8")
        first, raw, info = self.export(
            EX / "rides.json",
            "ref",
            "--style",
            "template",
            "--template",
            design,
            "--reference",
            "1:4",
        )
        second, _, _ = self.export(EX / "rides.json", "preset", "--template", saved)
        self.assertEqual(first, second)
        self.assertEqual(
            raw["series"], json.loads((EX / "rides.json").read_bytes())["series"]
        )
        self.assertEqual(info["reference"], "1:4")
        self.assertEqual(info["scale"], "automatic")
        self.assertEqual(digest(design.read_bytes()), original)
        self.assertIn(b"987654", first["ppt/charts/chart1.xml"])
        self.assertIn(b"Georgia", first["ppt/charts/chart1.xml"])
        self.assertNotIn(b"<c:lineChart", first["ppt/charts/chart1.xml"])
        for chunk in first.values():
            for text in [
                b"Private",
                b"888922",
                b"secret.pptx",
                b'TargetMode="External"',
            ]:
                self.assertNotIn(text, chunk)

    def test_deck_styles_are_local_to_each_selected_picture(self):
        p = EX / "two-pictures.pptx"
        base = read_package(p)
        stamp = digest(p.read_bytes())
        original = prepare(base, stamp, style="template")
        items = original["items"]
        self.assertEqual(len(items), 2)
        for q in items:
            self.assertEqual(q["status"], "review")
            self.assertEqual(q["draft"]["style"]["template"]["reference"], "theme")
        items[0]["draft"]["style"]["mode"] = "faithful"
        items[0]["draft"]["series"][0]["values"][2] = 72
        out, result = apply_plan(base, stamp, original, ["1:4", "2:4"], False)
        self.assertEqual(
            result["updated"]["1:4"]["counts"], {"estimate": 11, "manual": 1}
        )
        parts = read_package(out)
        self.assertEqual(parts["ppt/slides/slide3.xml"], base["ppt/slides/slide3.xml"])
        primary = parts[result["updated"]["1:4"]["chart"]]
        themed = parts[result["updated"]["2:4"]["chart"]]
        self.assertIn(b'<c:majorUnit val="20"', primary)
        self.assertNotIn(b"<c:majorUnit", themed)
        self.assertEqual(digest(p.read_bytes()), stamp)
        specified = prepare(
            base, stamp, targets=["1:4"], style="template", reference="3:4"
        )
        self.assertEqual(
            specified["items"][0]["draft"]["style"]["template"]["reference"], "3:4"
        )
        external = prepare(
            base, stamp, targets=["2:4"], style="template", template=EX / "rides.pptx"
        )
        self.assertEqual(
            external["items"][0]["draft"]["style"]["template"]["reference"], "theme"
        )

    def test_invalid_references_and_incompatible_flags_write_nothing(self):
        failure = self.dest / "no.pptx"
        for flags in [
            ["--style", "invalid"],
            ["--style", "faithful"],
            ["--style", "template"],
            ["--canvas", "image"],
            ["--heading", "hide"],
            ["--reference", "1:4"],
            ["--font", "Arial; color:red"],
            ["--scale", "0,20,0"],
            ["--scale", "0,1,0.0001"],
            ["--template", EX / "rides.pptx", "--reference", "1:9"],
            ["--style", "polished", "--template", EX / "rides.pptx"],
        ]:
            with self.subTest(flags=flags):
                thaw(
                    "build", EX / "rides.json", "--out", failure, *flags, success=False
                )
                self.assertFalse(failure.exists())

    def test_template_never_uses_a_linked_chart(self):
        data = read_package(EX / "rides.pptx")
        rel = "ppt/slides/_rels/slide1.xml.rels"
        needle = b'Target="../charts/chart1.xml"'
        self.assertIn(needle, data[rel])
        data[rel] = data[rel].replace(
            needle, b'Target="https://example.invalid/chart.xml" TargetMode="External"'
        )
        src = StyleSource(data)
        self.assertEqual(src.charts, [])
        with self.assertRaisesRegex(ValueError, "unique"):
            src.preset("column", "1:4")
        self.assertEqual(src.preset("column")["reference"], "theme")
        data["ppt/vbaProject.bin"] = b"fictional"
        with self.assertRaisesRegex(ValueError, "active"):
            StyleSource(read_package(pack(data)))


if __name__ == "__main__":
    unittest.main()
