"""Local category names. These tests never launch PowerShell or require Windows."""

from copy import deepcopy
from importlib.util import find_spec
from pathlib import Path
import json
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from test_office import BIN, ROOT, thaw, run, sheets, read_package, audit
from test_automatic import initial
from win_labels import consensus, single_run, add_names
from bridge import node
from batch import prepare, digest


def word(name, left, width=26):
    return dict(l=left, w=width, t=11, h=26, text=name)


def response(words):
    return dict(lines=[dict(words=words)])


class LabelChecks(unittest.TestCase):
    def test_do_not_send_rotated_labels_to_the_horizontal_reader(self):
        spec = {
            "labels": ["One", "Two"],
            "scan": {"auto": {"angle": -45, "labelBoxes": [None, None]}},
        }
        with patch("win_labels.system_read") as system:
            self.assertEqual(add_names(spec, b"", "zh-Hans-CN"), 0)
            self.assertEqual(spec["labels"], ["One", "Two"])
            system.assert_not_called()

    def test_partial_overlapping_or_single_reading_cannot_shift_names(self):
        full = [word("香", 31), word("港", 59), word("Q1", 121), word("2026", 154, 50)]
        places = [(30, [(1, 30, 86), (4, 120, 205)])] * 3
        a, b, c = response(full), response(full[2:]), response(full[:2])
        self.assertEqual(consensus([a, b, c], places), {1: "香港", 4: "Q1 2026"})
        self.assertEqual(consensus([a, c, c], places), {1: "香港"})
        self.assertFalse(consensus([a, response([]), response([])], places))
        self.assertIsNone(
            single_run(
                [word("杭", 30), word("少", 56, 12), word("卪", 68, 12)], 30, 83, 30
            )
        )
        self.assertIsNone(single_run([word("Too short", 30)], 30, 115, 30))
        self.assertIsNone(single_run([word("Move", 18, 75)], 30, 86, 30))
        self.assertIsNone(
            single_run([word("A", 30), word("B", 57) | {"t": 44}], 30, 86, 30)
        )
        self.assertIsNone(single_run([word("A\u0000", 30)], 30, 56, 30))

    @unittest.skipUnless(find_spec("PIL"), "Pillow is optional")
    def test_name_only_replacement_keeps_every_number(self):
        picture = ROOT / "examples/access.png"
        png = picture.read_bytes()
        raw = json.loads(node("picture", png))
        spec = deepcopy(raw)
        with (
            patch("win_labels.system_read", return_value=dict(sheets=[])),
            patch("win_labels.consensus", return_value={2: "渡轮"}),
        ):
            self.assertEqual(add_names(spec, png, "zh-Hans-CN"), 1)
        self.assertEqual(spec["labels"][2], "渡轮")
        self.assertEqual(spec["series"], raw["series"])
        self.assertEqual(spec["scan"]["traces"], raw["scan"]["traces"])
        with TemporaryDirectory() as name:
            folder = Path(name)
            data = folder / "draft.json"
            review = folder / "review.html"
            out = folder / "copy.pptx"
            data.write_text(json.dumps(spec), "utf8")
            thaw("review", data, "--image", picture, "--out", review)
            payload, bitmap = initial(review)
            self.assertEqual(payload["spec"], spec)
            self.assertEqual(bitmap, png)
            thaw("build", data, "--out", out)
            parts = read_package(out)
            evidence = sheets(
                read_package(parts[audit(parts, expected=spec)["workbook"]])
            )[1]
            self.assertIn("Windows OCR · zh-Hans-CN", evidence.values())

    @unittest.skipUnless(find_spec("PIL"), "Pillow is optional")
    def test_selective_batch_calls_the_optional_reader_once(self):
        raw = (ROOT / "examples/two-pictures.pptx").read_bytes()
        response1 = dict(sheets=[])
        with (
            patch("win_labels.system_read", return_value=response1) as local,
            patch("win_labels.consensus", return_value={3: "巴士"}),
        ):
            plan = prepare(read_package(raw), digest(raw), ["2:4"], "zh-Hans-CN")
        self.assertEqual(len(plan["items"]), 1)
        self.assertEqual(plan["items"][0]["draft"]["labels"][3], "巴士")
        self.assertEqual(local.call_count, 1)

    def test_invalid_language_never_reaches_an_external_command(self):
        with patch("win_labels.system_read") as system:
            with self.assertRaises(ValueError):
                add_names({}, b"", "other language")
            system.assert_not_called()
        self.assertIn(
            "on its own",
            run(
                sys.executable,
                "-B",
                BIN / "win_labels.py",
                "--list",
                "--out",
                "anything",
                success=False,
            ),
        )


if __name__ == "__main__":
    unittest.main()
