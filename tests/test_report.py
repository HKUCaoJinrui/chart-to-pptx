"""Exercise the all-charts report on the CLI without Excel, external links or network access."""

from __future__ import annotations

import hashlib
from pathlib import Path
import re
import tempfile
import unittest

from test_office import ROOT, deck, pack, read_package, xml
from test_recovery import SAMPLE, CACHE, absent_cache, linked


def read_report(source: Path):
    parts = read_package(source)
    expected = {
        "[Content_Types].xml",
        "_rels/.rels",
        "xl/workbook.xml",
        "xl/_rels/workbook.xml.rels",
        "xl/styles.xml",
    }
    expected.update(f"xl/worksheets/sheet{i}.xml" for i in range(1, 4))
    if set(parts) != expected or any(
        b'TargetMode="External"' in v for v in parts.values()
    ):
        raise AssertionError("Unexpected workbook parts or external links.")
    sheets = []
    for i in range(1, 4):
        root = xml(parts[f"xl/worksheets/sheet{i}.xml"])
        if root.findall(".//{*}f") or root.findall(".//{*}hyperlink"):
            raise AssertionError(
                "The generated report must contain only static values."
            )
        rows = [
            ["".join(c.itertext()) for c in row] for row in root.findall(".//{*}row")
        ]
        if len(rows) > 3:
            assert root.find("{*}autoFilter").get("ref").endswith(str(len(rows)))
        assert root.find(".//{*}pane").get("state") == "frozen"
        sheets.append(rows[3:])
    return sheets


class ExportReport(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.out = self.folder / "review.xlsx"

    def export(self, parts):
        path = self.folder / "test.pptx"
        path.write_bytes(pack(parts))
        return deck("diagnose", path, "--xlsx", self.out)

    def test_both_sources_no_changes_to_deck(self):
        raw = SAMPLE.read_bytes()
        result = deck("diagnose", SAMPLE, "--xlsx", self.out)
        self.assertEqual(SAMPLE.read_bytes(), raw)
        self.assertEqual(
            result["report"]["sha256"],
            hashlib.sha256(self.out.read_bytes()).hexdigest(),
        )
        self.assertNotIn("comparison", str(result["objects"]))
        overview, diff, values = read_report(self.out)
        self.assertEqual([r[2] for r in overview], ["No workbook", "Picture", "Review"])
        self.assertEqual(
            diff,
            [
                [
                    "3",
                    "4",
                    "Data!B4",
                    "Value",
                    "84",
                    "48",
                    "Completed",
                    "Mar",
                    "3",
                    "Dock inspections",
                ]
            ],
        )
        self.assertEqual(len(values), 18)
        self.assertEqual(values[1][4:7], ["0", "", ""])
        self.assertEqual(values[3][4:7], ["", "", ""])
        self.assertEqual(values[14][4:8], ["84", "48", "Data!B4", "Review"])
        self.assertEqual(
            self.out.read_bytes(), (ROOT / "examples/deck-report.xlsx").read_bytes()
        )
        self.assertIn(
            "fresh", deck("diagnose", SAMPLE, "--xlsx", self.out, success=False)
        )
        self.assertIn("--xlsx", deck("diagnose", SAMPLE, "--zh", success=False))
        self.assertEqual(
            result["report"]["sha256"],
            hashlib.sha256(self.out.read_bytes()).hexdigest(),
        )

    def test_localized_all_match_including_percentages(self):
        deck("diagnose", ROOT / "examples/edited.pptx", "--zh", "--xlsx", self.out)
        overview, diff, values = read_report(self.out)
        self.assertFalse(diff)
        self.assertEqual([r[2] for r in overview], ["一致"] * 3)
        self.assertEqual(overview[1][3], "Step-free access by mode")
        self.assertEqual(len(values), 23)
        self.assertEqual(values[14][4:8], ["0.56", "0.56", "Data!B4", "一致"])
        table = xml(read_package(self.out)["xl/worksheets/sheet3.xml"])
        self.assertEqual(table.find(".//{*}c[@r='E18']").get("s"), "8")

    def test_more_than_twelve_changes_and_non_formula_text(self):
        parts = read_package(ROOT / "examples/rides.pptx")
        original = parts[CACHE]

        def change_values(m):
            return re.sub(rb"<c:v>[^<]*</c:v>", b"<c:v>99</c:v>", m.group())

        parts[CACHE] = (
            re.sub(
                rb"<c:numCache>.*?</c:numCache>", change_values, original, flags=re.S
            )
            .replace(b"<c:v>Jan</c:v>", b"<c:v>=2+2</c:v>")
            .replace(b"<c:v>River trail</c:v>", b"<c:v>@Other</c:v>")
        )
        result = self.export(parts)
        changes = result["objects"][0]["changes"]
        self.assertEqual(len(changes["examples"]), 12)
        self.assertEqual(changes["count"], 14)
        _, diff, values = read_report(self.out)
        self.assertEqual(len(diff), 14)
        self.assertEqual({r[3] for r in diff}, {"Series", "Category", "Value"})
        self.assertEqual(values[0][2:6], ["@Other", "=2+2", "99", "29"])
        self.assertEqual(len({r[2] for r in diff}), 14)
        self.assertEqual(values[0][10:12], ["River trail", "Jan"])

    def test_missing_cache_is_never_claimed_as_a_match(self):
        self.export(absent_cache(read_package(ROOT / "examples/rides.pptx")))
        overview, diff, values = read_report(self.out)
        self.assertEqual(overview[0][2], "Excel only")
        self.assertFalse(diff)
        self.assertEqual(values[0][4:8], ["", "29", "Data!B2", "Excel only"])

    def test_external_link_is_omitted(self):
        self.export(linked(read_package(SAMPLE)))
        overview, diff, values = read_report(self.out)
        self.assertEqual(overview[0][2], "External link")
        self.assertEqual(values[0][4:8], ["18.5", "", "", "External link"])
        self.assertNotIn(b"never-open.xlsx", self.out.read_bytes())
        self.assertNotIn(b"workbook.invalid", self.out.read_bytes())


if __name__ == "__main__":
    unittest.main()
