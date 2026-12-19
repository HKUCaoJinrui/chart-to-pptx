"""Runtime tests for reading images, PDF crops and selected pictures in one deck."""

from __future__ import annotations

import base64
from copy import deepcopy
from hashlib import sha256
from importlib.util import find_spec
import io
import json
from pathlib import Path
import re
import sys
import tempfile
import unittest

from test_office import (
    BIN,
    ROOT,
    NS,
    audit,
    deck,
    fake_picture,
    inventory,
    pack,
    read_package,
    run,
    sheets,
    thaw,
    xml,
)
from batch import apply_plan, digest, prepare

FIX = ROOT / "examples"
PAIR = FIX / "two-pictures.pptx"
ACCESS = FIX / "access.png"
RIDES = FIX / "rides.png"
PDF = FIX / "figures.pdf"
PILLOW = find_spec("PIL") is not None
PDF_READER = PILLOW and find_spec("pypdfium2") is not None


def read_plan(path):
    return json.loads(path.read_text("utf-8"))


def initial(path):
    page = path.read_text("utf8")
    match = re.search(r'id="initial" data-chart="([^"]+)" data-image="([^"]*)"', page)
    return json.loads(base64.b64decode(match[1])), base64.b64decode(match[2])


def batch(*args, **kw):
    return run(sys.executable, "-B", BIN / "batch.py", *args, **kw)


def paper(*args, **kw):
    return run(sys.executable, "-B", BIN / "paper.py", PDF, *args, **kw)


class NewOutput(unittest.TestCase):
    def setUp(self):
        context = tempfile.TemporaryDirectory()
        self.addCleanup(context.cleanup)
        self.root = Path(context.name)


class AutoTests(NewOutput):
    def test_pixels_to_native_chart_without_map(self):
        draft = self.root / "draft.json"
        svg = self.root / "overlay.svg"
        report = thaw(
            "auto", RIDES, "--out", draft, "--overlay", svg, "--source", "Test crop"
        )
        data = read_plan(draft)
        self.assertEqual(data["labels"], ["Jan", "Feb", "Mar", "Apr", "May", "Jun"])
        self.assertEqual(
            [q["name"] for q in data["series"]], ["River trail", "Canal path"]
        )
        self.assertEqual(report["counts"]["estimate"], 12)
        self.assertEqual(report["auto"]["basis"], "ticks")
        self.assertGreaterEqual(len(report["auto"]["anchors"]), 3)
        self.assertEqual(data["series"][0]["values"], [29, 45, 38, 65, 59, 89])
        self.assertEqual(data["series"][1]["values"], [17, 26, 52, 41, 37, 58])
        self.assertEqual(data["scan"]["sha256"], sha256(RIDES.read_bytes()).hexdigest())
        self.assertIn(base64.b64encode(RIDES.read_bytes()), svg.read_bytes())
        self.assertEqual(svg.read_bytes().count(b"<circle "), 12)
        wrong = self.root / "wrong.pptx"
        self.assertIn(
            "same PNG",
            thaw("build", draft, "--out", wrong, "--compare", ACCESS, success=False),
        )
        self.assertFalse(wrong.exists())
        # A changed estimate cannot silently keep its machine-read origin.
        data["series"][0]["values"][2] = 72
        edited = self.root / "edited.json"
        edited.write_text(json.dumps(data), "utf8")
        slide = self.root / "out.pptx"
        chart = self.root / "out.xlsx"
        thaw("build", edited, "--out", slide, "--xlsx", chart)
        parts = read_package(slide)
        audit_result = audit(parts, expected=data)
        self.assertEqual(audit_result["counts"], {"estimate": 11, "manual": 1})
        self.assertEqual(parts[audit_result["workbook"]], chart.read_bytes())
        cells, evidence = sheets(read_package(chart))
        self.assertEqual((cells["B4"], evidence["B4"]), (72, "Manual edit"))
        self.assertIn("Scale marks", evidence.values())
        self.assertFalse(any(name.startswith("ppt/media") for name in parts))

    def test_bar_percentages_and_new_review(self):
        draft = self.root / "fractions.json"
        thaw("auto", ACCESS, "--out", draft)
        spec = read_plan(draft)
        self.assertEqual(spec["kind"], "bar")
        self.assertEqual(spec["labels"], ["Train", "Tram", "Ferry", "Bus", "Metro"])
        self.assertEqual(spec["series"][0]["values"], [0.85, 0.72, 0.56, 0.41, 0.23])
        self.assertTrue(spec["series"][0]["format"].endswith("%"))
        self.assertEqual(spec["series"][0]["origins"], ["estimate"] * 5)
        self.assertEqual(spec["scan"]["auto"]["printed"], 5)
        out = self.root / "new.html"
        thaw("review", draft, "--image", ACCESS, "--out", out)
        snapshot, bitmap = initial(out)
        self.assertEqual(snapshot["spec"], spec)
        self.assertEqual(bitmap, ACCESS.read_bytes())
        self.assertIn(
            "already exists", thaw("auto", RIDES, "--out", draft, success=False)
        )

    @unittest.skipUnless(PILLOW, "Pillow is optional")
    def test_unscaled_rectangles_and_blank_images_need_manual_work(self):
        from PIL import Image, ImageDraw

        im = Image.new("RGB", (700, 360), "white")
        for i in range(2):
            png = self.root / f"bad-{i}.png"
            im.save(png)
            result = self.root / f"bad-{i}.json"
            err = thaw("auto", png, "--out", result, success=False)
            self.assertIn("scale", err)
            self.assertFalse(result.exists())
            for j in range(6):
                ImageDraw.Draw(im).rectangle(
                    (75 + 100 * j, 50 + 25 * j, 121 + 100 * j, 300), "#2A69DD"
                )


class BatchTests(NewOutput):
    @classmethod
    def setUpClass(cls):
        cls.parts = read_package(PAIR)
        cls.stamp = digest(PAIR.read_bytes())
        cls.plan = prepare(cls.parts, cls.stamp)

    def test_title_can_replace_text_that_existed_only_in_the_picture(self):
        plan = deepcopy(self.plan)
        one, two = plan["items"]
        one["draft"]["title"] = "Q2 & Q3 <Trips>"
        two["draft"]["title"] = "A title already on the slide"
        self.assertIs(one["titleOnSlide"], False)
        one["titleOnSlide"] = True
        data, report = apply_plan(self.parts, self.stamp, plan, ["1:4", "2:4"], False)
        parts = read_package(data)

        def headings(key):
            chart = xml(parts[report["updated"][key]["chart"]])
            return [q.text for q in chart.findall(".//c:title//a:t", NS)]

        self.assertEqual(
            headings("1:4"), ["Q2 & Q3 <Trips>", "Includes image estimates"]
        )
        self.assertFalse(any("already" in q for q in headings("2:4")))
        one["titleOnSlide"] = "false"
        with self.assertRaisesRegex(ValueError, "titleOnSlide"):
            apply_plan(self.parts, self.stamp, plan, ["1:4"], False)

    def test_apply_exactly_selected_pictures_once(self):
        plan = deepcopy(self.plan)
        self.assertEqual([q["status"] for q in plan["items"]], ["review", "review"])
        self.assertEqual(plan["nativeChartsLeftAlone"], 1)
        one, two = plan["items"]
        one["draft"]["labels"][2] = "March"
        one["draft"]["series"][0]["values"][2] = 72
        two["draft"]["series"][0]["values"][4] = None
        original = PAIR.read_bytes()
        data, report = apply_plan(self.parts, self.stamp, plan, ["2:4", "1:4"], False)
        self.assertEqual(PAIR.read_bytes(), original)
        result = read_package(data)
        self.assertEqual(report["sha256"], digest(data))
        self.assertEqual(
            report["updated"]["1:4"]["counts"], {"estimate": 11, "manual": 1}
        )
        self.assertEqual(
            report["updated"]["2:4"]["counts"], {"estimate": 4, "missing": 1}
        )
        self.assertEqual([r["kind"] for r in inventory(result)], ["native chart"] * 3)
        self.assertEqual(
            set(report["changedOriginalParts"]),
            {
                "[Content_Types].xml",
                "ppt/slides/slide1.xml",
                "ppt/slides/slide2.xml",
                "ppt/slides/_rels/slide1.xml.rels",
                "ppt/slides/_rels/slide2.xml.rels",
            },
        )
        for k, v in self.parts.items():
            if k not in report["changedOriginalParts"]:
                self.assertEqual(result[k], v, k)
        cells, _ = sheets(read_package(result[report["updated"]["1:4"]["workbook"]]))
        self.assertEqual((cells["A4"], cells["B4"]), ("March", 72))
        for j in (1, 2):
            key = f"ppt/slides/slide{j}.xml"
            for tag in ["a:off", "a:ext"]:
                old = xml(self.parts[key]).find(".//p:pic/p:spPr/a:xfrm/" + tag, NS)
                new = xml(result[key]).find(".//p:graphicFrame/p:xfrm/" + tag, NS)
                self.assertEqual(old.attrib, new.attrib)

    def test_cli_can_apply_one_or_all(self):
        plan = self.root / "plan.json"
        report = batch("prepare", PAIR, "--out", plan)
        self.assertEqual(report["review"], ["1:4", "2:4"])
        first = self.root / "first.pptx"
        batch("apply", PAIR, "--plan", plan, "--select", "1:4", "--out", first)
        self.assertEqual(
            read_package(first)["ppt/slides/slide2.xml"],
            self.parts["ppt/slides/slide2.xml"],
        )
        self.assertEqual(
            deck("check", first, "--slide", 1, "--id", 4)["counts"], {"estimate": 12}
        )
        final = self.root / "both.pptx"
        batch("apply", PAIR, "--plan", plan, "--all-reviewed", "--out", final)
        self.assertEqual(
            deck("check", final, "--slide", 2, "--id", 4)["counts"], {"estimate": 5}
        )
        self.assertIn(
            "fresh",
            batch(
                "apply",
                PAIR,
                "--plan",
                plan,
                "--all-reviewed",
                "--out",
                final,
                success=False,
            ),
        )

    def test_repeat_media_on_one_slide_has_two_independent_workbooks(self):
        parts, _ = fake_picture()
        key = "ppt/slides/slide1.xml"
        another = re.search(b"<p:pic>.*?</p:pic>", parts[key], re.S)[0].replace(
            b'id="9"', b'id="10"'
        )
        parts[key] = parts[key].replace(b"</p:spTree>", another + b"</p:spTree>")
        stamp = digest(pack(parts))
        plan = prepare(parts, stamp)
        plan["items"][0]["draft"]["title"] = "First picture"
        plan["items"][1]["draft"]["series"][0]["values"][0] = 74
        result, report = apply_plan(parts, stamp, plan, None, True)
        one, two = report["updated"].values()
        self.assertNotEqual(one["workbook"], two["workbook"])
        values = [
            sheets(read_package(read_package(result)[q["workbook"]]))[0]["B2"]
            for q in (one, two)
        ]
        self.assertEqual(values, [29, 74])

    def test_reject_stale_or_inconsistent_plans_before_writing(self):
        for field in [
            "deck",
            "picture",
            "scan",
            "repeated",
            "changed",
            "duplicate",
            "unknown",
            "missing",
        ]:
            plan = deepcopy(self.plan)
            row = plan["items"][0]
            keys = ["1:4"]
            if field == "deck":
                plan["deckSHA256"] = "1" * 64
            if field == "picture":
                row["pictureSHA256"] = "1" * 64
            if field == "scan":
                row["draft"]["scan"]["sha256"] = "1" * 64
            if field == "repeated":
                keys.append("1:4")
            if field == "changed":
                row["id"] = "99"
            if field == "duplicate":
                plan["items"].append(row)
            if field == "unknown":
                keys = ["3:4"]
            if field == "missing":
                row["draft"].pop("scan")
            with self.subTest(field=field), self.assertRaises(ValueError):
                apply_plan(self.parts, self.stamp, plan, keys, False)

    def test_hidden_crop_is_never_read(self):
        parts = dict(self.parts)
        path = "ppt/slides/slide1.xml"
        parts[path] = parts[path].replace(
            b"<a:stretch>", b'<a:srcRect l="3000"/><a:stretch>'
        )
        stamp = digest(pack(parts))
        plan = prepare(parts, stamp, ["1:4"])
        item = plan["items"][0]
        self.assertEqual(item["status"], "skipped")
        self.assertNotIn("draft", item)
        with self.assertRaises(ValueError):
            apply_plan(parts, stamp, plan, ["1:4"], False)
        with self.assertRaises(ValueError):
            prepare(parts, stamp, ["1:4", "1:4"])

    @unittest.skipUnless(PILLOW, "Pillow is optional")
    def test_jpeg_decode_and_retention(self):
        from PIL import Image

        buf = io.BytesIO()
        with Image.open(ACCESS) as image:
            image.convert("RGB").save(buf, "JPEG", quality=92)
        jpeg = buf.getvalue()
        parts = dict(self.parts)
        k = "ppt/media/chart-picture-2.png"
        parts[k.replace(".png", ".jpg")] = jpeg
        rel = "ppt/slides/_rels/slide2.xml.rels"
        parts[rel] = parts[rel].replace(b".png", b".jpg")
        parts["[Content_Types].xml"] = parts["[Content_Types].xml"].replace(
            b"</Types>", b'<Default Extension="jpg" ContentType="image/jpeg"/></Types>'
        )
        stamp = digest(pack(parts))
        plan = prepare(parts, stamp, ["2:4"])
        self.assertEqual(plan["items"][0]["status"], "review")
        data, report = apply_plan(parts, stamp, plan, None, True)
        self.assertEqual(read_package(data)[k.replace(".png", ".jpg")], jpeg)
        self.assertEqual(report["updated"]["2:4"]["rows"], 5)


@unittest.skipUnless(
    PDF_READER, "Install pypdfium2 and Pillow for these optional checks."
)
class PaperTests(NewOutput):
    def test_selectable_category_text_uses_only_the_selected_region(self):
        pdf = FIX / "cities.pdf"
        result = self.root / "names.json"
        picture = self.root / "names.png"
        report = run(
            sys.executable,
            "-B",
            BIN / "paper.py",
            pdf,
            "--page",
            1,
            "--box",
            0.035,
            0.1,
            0.985,
            0.92,
            "--text-labels",
            "--out",
            result,
            "--png",
            picture,
        )
        spec = read_plan(result)
        self.assertEqual(report["pdfTextLabels"], 5)
        self.assertEqual(
            spec["labels"], ["Montréal", "São Paulo", "Genève", "Zürich", "Kraków"]
        )
        self.assertEqual(spec["scan"]["paper"]["textLabelIndices"], list(range(5)))
        self.assertEqual(spec["series"][0]["values"], [0.84, 0.72, 0.57, 0.49, 0.34])
        self.assertNotIn("Fictional example", str(spec))
        self.assertNotIn("Weekday trips", str(spec))
        review = self.root / "names.html"
        thaw("review", result, "--image", picture, "--out", review)
        session, image = initial(review)
        self.assertEqual(session["spec"]["scan"]["paper"], spec["scan"]["paper"])
        self.assertEqual(image, picture.read_bytes())
        out = self.root / "chart.pptx"
        thaw("build", result, "--out", out)
        parts = read_package(out)
        written = audit(parts, expected=spec)
        cells, evidence = sheets(read_package(parts[written["workbook"]]))
        self.assertEqual([cells["A" + str(i)] for i in range(2, 7)], spec["labels"])
        self.assertIn("PDF text labels", evidence.values())
        self.assertTrue(
            any(str(value).startswith("5 at import") for value in evidence.values())
        )

    def test_scanned_images_have_no_pdf_text_and_picker_gets_no_text_layer(self):
        report = paper(
            "--page",
            1,
            "--image",
            2,
            "--text-labels",
            "--out",
            self.root / "chart.json",
        )
        self.assertEqual(report["pdfTextLabels"], 0)
        self.assertEqual(report["labels"], ["Train", "Tram", "Ferry", "Bus", "Metro"])
        target = self.root / "picker.html"
        self.assertIn(
            "JSON output only",
            paper("--page", 1, "--text-labels", "--out", target, success=False),
        )
        self.assertFalse(target.exists())

    def test_nonprinting_glyphs_cannot_supply_names(self):
        from pdf_names import category_text
        from paper import crop_page

        raw = (FIX / "cities.pdf").read_bytes()
        png, info = crop_page(raw, 1, (0, 0, 1, 1), 180)
        # Pin the dark visible pixels independently. Invisible text in the
        # same location must still fail the text rendering mode check.
        old = b"0.13 0.19 0.27 rg\nBT /R 11 Tf 75"
        new = b"0 0 0 rg\nBT 3 Tr /R 11 Tf 75".rjust(len(old))
        self.assertEqual(raw.count(old), 1)
        box = [[187, 237, 292, 259]]
        self.assertEqual(category_text(raw, info, png, box), {0: "Montréal"})
        self.assertFalse(category_text(raw.replace(old, new), info, png, box))
        self.assertFalse(category_text(raw, info, png, box * 2))

    def test_paper_region_and_review_provenance(self):
        self.assertEqual(len(paper("--list-images")["images"]), 2)
        draft = self.root / "figure.json"
        shot = self.root / "figure.png"
        paper(
            "--page",
            1,
            "--image",
            2,
            "--source",
            "Survey figure 2",
            "--out",
            draft,
            "--png",
            shot,
        )
        spec = read_plan(draft)
        self.assertEqual(spec["series"][0]["values"], [0.85, 0.72, 0.56, 0.41, 0.23])
        self.assertEqual(spec["source"], "Survey figure 2, p. 1")
        self.assertEqual(spec["scan"]["sha256"], digest(shot.read_bytes()))
        self.assertEqual(spec["scan"]["paper"]["pdfSHA256"], digest(PDF.read_bytes()))
        self.assertEqual(spec["scan"]["paper"]["box"], [0.1, 0.565, 0.9, 0.87])
        slide = self.root / "presentation.pptx"
        thaw("build", draft, "--out", slide)
        parts = read_package(slide)
        report = audit(parts, expected=spec)
        evidence = sheets(read_package(parts[report["workbook"]]))[1]
        self.assertIn("PDF page", evidence.values())
        self.assertIn(digest(PDF.read_bytes()), evidence.values())
        check = self.root / "attached.html"
        thaw("review", draft, "--out", check, "--image", shot)
        payload, image = initial(check)
        self.assertEqual(image, shot.read_bytes())
        self.assertEqual(payload["spec"]["scan"]["paper"], spec["scan"]["paper"])
        html = self.root / "select.html"
        paper("--page", 1, "--box", 0.1, 0.565, 0.9, 0.87, "--out", html)
        payload, image = initial(html)
        self.assertEqual(image, shot.read_bytes())
        self.assertIn("paper", payload)
        self.assertNotIn(str(self.root), str(payload))
        self.assertNotIn(base64.b64encode(PDF.read_bytes()), html.read_bytes())

    def test_impossible_selections_have_no_output(self):
        path = self.root / "invalid.png"
        for args in [
            ("--page", 2),
            ("--page", 1, "--image", 8),
            ("--page", 1, "--box", 0.5, 0, 0.3, 1),
            ("--page", 1, "--dpi", 1200),
        ]:
            paper(*args, "--out", path, success=False)
            self.assertFalse(path.exists())


if __name__ == "__main__":
    unittest.main()
