"""A closed loop on the public CLI and the practice file, with deliberate failure cases."""

from __future__ import annotations
from pathlib import Path
import json
import re
import tempfile
import unittest
from test_office import ROOT, deck, thaw, pack, read_package, xml, NS, R, audit, sheets

SAMPLE = ROOT / "examples/try-me.pptx"
CACHE = "ppt/charts/chart1.xml"
REL = "ppt/charts/_rels/chart1.xml.rels"
BOOK = "ppt/embeddings/Data.xlsx"
TYPES = "[Content_Types].xml"
FIRST = "ppt/slides/slide1.xml"
THIRD = "ppt/slides/slide3.xml"


def linked(parts):
    parts[CACHE] = (
        parts[CACHE]
        .replace(
            b"</c:chartSpace>", b'<c:externalData r:id="workbook"/></c:chartSpace>'
        )
        .replace(b"Data!", b"'[never-open.xlsx]Sales'!")
    )
    parts[REL] = (
        f'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        f'<Relationship Id="workbook" TargetMode="External" Type="{R}/oleObject" Target="https://workbook.invalid/never-open.xlsx"/>'
        "</Relationships>"
    ).encode()
    return parts


def absent_cache(parts):
    parts[CACHE] = re.sub(
        rb"<c:(?:str|num)Cache>.*?</c:(?:str|num)Cache>", b"", parts[CACHE], flags=re.S
    )
    return parts


class Recovery(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name)
        self.orig = read_package(SAMPLE)
        self.ppt = self.tmp / "copy.pptx"
        self.xlsx = self.tmp / "new.xlsx"
        self.json = self.tmp / "new.json"

    def put(self, parts):
        path = self.tmp / "source file with spaces.pptx"
        path.write_bytes(pack(parts))
        return path

    def do(self, source, *args, slide=1, success=True):
        return deck(
            "recover", source, "--slide", slide, "--id", 4, *args, success=success
        )

    def spec(self):
        return json.loads(self.json.read_text(encoding="utf-8"))

    def reject_out(self, parts):
        error = self.do(self.put(parts), "--out", self.ppt, success=False)
        self.assertNotIn("Traceback", error)
        self.assertFalse(self.ppt.exists())
        return error

    def test_read_only_diagnosis(self):
        raw = SAMPLE.read_bytes()
        status = deck("diagnose", SAMPLE)
        self.assertEqual(
            status["counts"], {"missing": 1, "picture": 1, "disagreement": 1}
        )
        self.assertEqual(
            status["objects"][2]["changes"],
            {
                "count": 1,
                "examples": [
                    {
                        "field": "value",
                        "series": 1,
                        "row": 3,
                        "chart": 84,
                        "cell": 48,
                        "seriesName": "Completed",
                        "category": "Mar",
                        "address": "Data!B4",
                    }
                ],
            },
        )
        self.assertEqual(SAMPLE.read_bytes(), raw)

    def test_missing_rebuild_preserves_position_slide_order_and_other_media(self):
        rec = self.do(
            SAMPLE, "--out", self.ppt, "--xlsx", self.xlsx, "--json", self.json
        )
        self.assertEqual(rec["counts"], {"cache": 11, "missing": 1})
        spec = self.spec()
        self.assertEqual(spec["series"][0]["values"], [18.5, 0, 30.75, None, 42, 56])
        self.assertEqual(spec["series"][0]["origins"][3], "missing")
        self.assertEqual(spec["title"], "Weekday bike rentals")
        rebuilt = read_package(self.ppt)
        status = audit(rebuilt, 1, 4, spec)
        self.assertEqual(rebuilt[status["workbook"]], self.xlsx.read_bytes())
        self.assertEqual(
            {p for p, b in self.orig.items() if b != rebuilt[p]}, {TYPES, CACHE}
        )
        self.assertTrue(rec["allSlideXMLUnchanged"])
        self.assertEqual(
            deck("diagnose", self.ppt)["counts"],
            {"match": 1, "picture": 1, "disagreement": 1},
        )

    def test_saved_chart_and_cell_sources_are_separate(self):
        a = self.tmp / "chart.json"
        r = self.do(SAMPLE, "--json", a, slide=3)
        self.assertTrue(r["discrepancy"])
        self.assertEqual(
            json.loads(a.read_text(encoding="utf-8"))["series"][0]["values"][2], 84
        )
        r = self.do(SAMPLE, "--json", self.json, "--cells", slide=3)
        self.assertEqual(self.spec()["series"][0]["values"][2], 48)
        self.assertEqual(r["counts"], {"cell": 6})
        self.assertTrue(r["discrepancy"])
        self.do(SAMPLE, "--out", self.ppt, slide=3, success=False)
        self.assertFalse(self.ppt.exists())

    def test_static_only_fallback_and_hidden_or_formula_refusal(self):
        source = absent_cache(read_package(ROOT / "examples/rides.pptx"))
        result = self.do(self.put(source), "--json", self.json)
        self.assertEqual(result["basis"], "embedded workbook cells")
        self.assertEqual(self.spec()["series"][0]["values"], [29, 45, 38, 65, 59, 89])
        for old, new in [
            (b"<v>29</v>", b"<f>1+28</f><v>29</v>"),
            (b'<row r="2"', b'<row hidden="1" r="2"'),
        ]:
            temp = dict(source)
            book = read_package(temp[BOOK])
            sheet = "xl/worksheets/sheet1.xml"
            self.assertIn(old, book[sheet])
            book[sheet] = book[sheet].replace(old, new, 1)
            temp[BOOK] = pack(book)
            self.reject_out(temp)
            self.do(self.put(temp), "--cells", "--xlsx", self.xlsx, success=False)
            self.assertFalse(self.xlsx.exists())

    def test_external_link_replaced_without_copying_link_or_formula(self):
        original = linked(self.orig)
        source = self.put(original)
        result = self.do(
            source, "--out", self.ppt, "--xlsx", self.xlsx, "--json", self.json
        )
        self.assertEqual(result["inputWorkbook"], "linked")
        self.assertNotIn("never-open", json.dumps(result))
        for data in [
            self.json.read_bytes(),
            self.xlsx.read_bytes(),
            *read_package(self.ppt).values(),
        ]:
            self.assertNotIn(b"never-open", data)
        self.assertEqual(read_package(source), original)
        self.assertEqual(
            audit(read_package(self.ppt), 1, 4, self.spec())["counts"]["cache"], 11
        )
        self.do(
            source, "--cells", "--xlsx", self.tmp / "alternative.xlsx", success=False
        )

    def test_missing_target_with_existing_relationship_allocates_fresh_name(self):
        p = read_package(ROOT / "examples/rides.pptx")
        del p[BOOK]
        p["ppt/embeddings/Recovered1.xlsx"] = self.orig[BOOK]
        result = self.do(self.put(p), "--out", self.ppt)
        self.assertEqual(result["inputWorkbook"], "missing")
        self.assertIn("ppt/embeddings/Recovered2.xlsx", result["added"])
        self.assertEqual(
            read_package(self.ppt)["ppt/embeddings/Recovered1.xlsx"], self.orig[BOOK]
        )

    def test_shared_chart_or_ambiguous_id_blocks_in_deck_repair(self):
        rel = "ppt/slides/_rels/slide3.xml.rels"
        shared = dict(self.orig)
        shared[rel] = shared[rel].replace(b"chart2.xml", b"chart1.xml")
        self.assertIn("shared", self.reject_out(shared))
        self.assertTrue(self.do(self.put(shared), "--xlsx", self.xlsx)["files"])
        self.orig[FIRST] = self.orig[FIRST].replace(b'id="3"', b'id="4"')
        self.assertIn("Ambiguous", self.reject_out(self.orig))

    def test_unsafe_charts_are_skipped_or_read_only(self):
        cases = [
            (b'val="standard"', b'val="stacked"'),
            (b"<c:catAx>", b"<c:dateAx>"),
            (b"<c:plotArea>", b"<c:plotArea><c:pieChart/>"),
            (b'<c:pt idx="1">', b'<c:pt idx="0">'),
            (b'<c:pt idx="1">', b'<c:pt idx="1000">'),
            (b'<c:ptCount val="6"/>', b'<c:ptCount val="501"/>'),
            (
                b"<c:chart>",
                b"<c:chart><c:title><c:tx><c:strRef><c:f>Data!$A$1</c:f></c:strRef></c:tx></c:title>",
            ),
            (
                b"<c:chart>",
                b'<c:chart><c:extLst><c:ext uri="a"><c:externalReference/></c:ext></c:extLst>',
            ),
            (b"<c:v>18.5</c:v>", b"<c:v>NaN</c:v>"),
            (b"<c:v>Jan</c:v>", b"<c:v>Other</c:v>"),
        ]
        for old, new in cases:
            with self.subTest(old=old, new=new):
                p = dict(self.orig)
                self.assertIn(old, p[CACHE])
                p[CACHE] = p[CACHE].replace(old, new, 1)
                if b"dateAx" in new:
                    p[CACHE] = p[CACHE].replace(b"</c:catAx>", b"</c:dateAx>")
                self.reject_out(p)

    def test_missing_or_bad_values_do_not_become_zeros(self):
        p = dict(self.orig)
        p[CACHE] = p[CACHE].replace(b"<c:v>18.5</c:v>", b"<c:v>#N/A</c:v>", 1)
        r = self.do(self.put(p), "--json", self.json)
        self.assertEqual(r["counts"]["missing"], 2)
        self.assertIsNone(self.spec()["series"][0]["values"][0])
        self.assertEqual(self.spec()["series"][0]["values"][1], 0)

    def test_style_choice_and_notes_can_survive(self):
        p = dict(self.orig)
        style = b'<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice xmlns:c14="http://schemas.microsoft.com/office/drawing/2007/8/2/chart" Requires="c14"><c14:style val="102"/></mc:Choice><mc:Fallback><c:style val="2"/></mc:Fallback></mc:AlternateContent>'
        p[CACHE] = p[CACHE].replace(b"<c:chart>", style + b"<c:chart>")
        p["ppt/notesSlides/notesSlide1.xml"] = b"<note>Original speaker note</note>"
        self.do(self.put(p), "--out", self.ppt)
        fresh = read_package(self.ppt)
        self.assertIn(b"c14:style", fresh[CACHE])
        self.assertEqual(
            p["ppt/notesSlides/notesSlide1.xml"],
            fresh["ppt/notesSlides/notesSlide1.xml"],
        )
        p[CACHE] = p[CACHE].replace(b'<c14:style val="102"/>', b"<c14:datalink/>")
        self.ppt = self.tmp / "no.pptx"
        self.reject_out(p)

    def test_active_signed_and_second_link_refused(self):
        for name in [
            "ppt/vbaProject.bin",
            "_xmlsignatures/sig1.xml",
            "ppt/activeX/item1.xml",
        ]:
            self.reject_out({**self.orig, name: b"ignored"})
        p = linked(dict(self.orig))
        p[REL] = p[REL].replace(
            b"</Relationships>",
            f'<Relationship Id="other" TargetMode="External" Type="{R}/package" Target="https://example.invalid/extra.xlsx"/></Relationships>'.encode(),
        )
        self.reject_out(p)

    def test_no_overwrite_and_no_partial_output_on_path_error(self):
        self.xlsx.write_bytes(b"leave this alone")
        self.do(
            SAMPLE,
            "--out",
            self.ppt,
            "--json",
            self.json,
            "--xlsx",
            self.xlsx,
            success=False,
        )
        self.assertFalse(self.json.exists() or self.ppt.exists())
        self.assertEqual(self.xlsx.read_bytes(), b"leave this alone")
        self.do(SAMPLE, "--out", SAMPLE, success=False)
        self.do(SAMPLE, success=False)

    def test_equal_with_excel_roundoff_but_never_turn_small_real_number_into_zero(self):
        p = read_package(ROOT / "examples/rides.pptx")
        p[CACHE] = p[CACHE].replace(
            b"<c:v>29</c:v>", b"<c:v>29.000000000000004</c:v>", 1
        )
        self.assertEqual(deck("diagnose", self.put(p))["counts"], {"match": 1})
        p[CACHE] = p[CACHE].replace(
            b"<c:v>29.000000000000004</c:v>", b"<c:v>29.000001</c:v>", 1
        )
        self.assertEqual(deck("diagnose", self.put(p))["counts"], {"disagreement": 1})
        p = read_package(ROOT / "examples/rides.pptx")
        book = read_package(p[BOOK])
        path = "xl/worksheets/sheet1.xml"
        book[path] = book[path].replace(b"<v>29</v>", b"<v>0</v>", 1)
        p[BOOK] = pack(book)
        p[CACHE] = p[CACHE].replace(b"<c:v>29</c:v>", b"<c:v>1e-50</c:v>", 1)
        self.assertEqual(deck("diagnose", self.put(p))["counts"], {"disagreement": 1})

    def test_multiple_calendar_scales_and_stacked_bars(self):
        for i, (kind, stacked, system, scale) in enumerate(
            [
                ("line", False, 1900, "calendar"),
                ("line", False, 1904, "calendar"),
                ("bar", True, 1900, "category"),
                ("column", "percent", 1900, "category"),
            ]
        ):
            with self.subTest(kind=kind, system=system, scale=scale):
                data = dict(
                    title="Calendar",
                    kind=kind,
                    stacked=stacked,
                    source="Illustrative data",
                    dates=dict(system=system, scale=scale),
                    labels=["2024-02-28", "2024-02-29", "2024-03-05"],
                    series=[
                        dict(name="S" + str(j), values=[j, j + 1, 8], origin="source")
                        for j in range(12 if i == 0 else 2)
                    ],
                )
                original = self.tmp / f"in{i}.json"
                original.write_text(json.dumps(data), encoding="utf-8")
                source = self.tmp / f"rates{i}.pptx"
                thaw("build", original, "--out", source)
                p = read_package(source)
                original_data, _ = sheets(read_package(p.pop(BOOK)))
                self.assertEqual(
                    original_data["A3"], 45351 if system == 1900 else 43889
                )
                restored = self.tmp / f"fixed{i}.pptx"
                out = self.tmp / f"fixed{i}.json"
                self.do(self.put(p), "--out", restored, "--json", out)
                recovered = json.loads(out.read_text(encoding="utf-8"))
                self.assertEqual(recovered["labels"], data["labels"])
                self.assertEqual(recovered.get("stacked", False), stacked)
                self.assertEqual(recovered["dates"], data["dates"])
                self.assertEqual(deck("diagnose", restored)["counts"], {"match": 1})

    def test_single_category_level_and_multiline_header(self):
        p = read_package(ROOT / "examples/rides.pptx")

        def make_levels(m):
            return (
                b"<c:cat><c:multiLvlStrRef>"
                + m[1]
                + b"<c:multiLvlStrCache>"
                + m[2]
                + b"<c:lvl>"
                + m[3].replace(b"<c:v>Jan</c:v>", b"<c:v>Early\nJan</c:v>")
                + b"</c:lvl></c:multiLvlStrCache></c:multiLvlStrRef></c:cat>"
            )

        p[CACHE] = re.sub(
            rb"<c:cat><c:strRef>(.*?)<c:strCache>(<c:ptCount[^>]+>)(.*?)</c:strCache></c:strRef></c:cat>",
            make_levels,
            p[CACHE],
            flags=re.S,
        )
        del p[BOOK]
        r = self.do(self.put(p), "--out", self.ppt, "--json", self.json)
        self.assertTrue(any("Line breaks" in msg for msg in r["hints"]))
        self.assertEqual(self.spec()["labels"][0], "Early Jan")
        p[CACHE] = p[CACHE].replace(b"</c:lvl>", b"</c:lvl><c:lvl/>")
        self.ppt = self.tmp / "second.pptx"
        self.reject_out(p)

    def test_formatted_percentages_roundtrip_as_numbers(self):
        table = self.tmp / "rates.csv"
        table.write_text(
            "Period,Rate\nA,12.5%\nB,0.0%\nC,\nD,-1.5%\n", encoding="utf-8"
        )
        source = self.tmp / "rates.pptx"
        thaw("build", table, "--source", "Example", "--title", "Rate", "--out", source)
        p = read_package(source)
        del p[BOOK]
        self.do(
            self.put(p), "--out", self.ppt, "--json", self.json, "--xlsx", self.xlsx
        )
        spec = self.spec()
        self.assertEqual(spec["series"][0]["format"], "0.0%")
        self.assertEqual(spec["series"][0]["values"], [0.125, 0, None, -0.015])
        data, _ = sheets(read_package(self.xlsx))
        self.assertEqual(data["B2"], 0.125)
        self.assertEqual(
            xml(read_package(self.ppt)[CACHE])
            .find(".//c:valAx/c:numFmt", NS)
            .get("formatCode"),
            "0.0%",
        )
        self.assertEqual(deck("diagnose", self.ppt)["counts"], {"match": 1})


if __name__ == "__main__":
    unittest.main()
