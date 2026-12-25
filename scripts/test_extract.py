#!/usr/bin/env python3
"""ชุดทดสอบข้อมูลกลาง: ยอดสำคัญ, ความสอดคล้องของโครงสร้าง, ความขัดแย้งที่ต้องตรวจพบ
รัน: python scripts/test_extract.py
"""
from __future__ import annotations

import hashlib
import json
import subprocess
import sys
import unittest
from pathlib import Path

# คอนโซล Windows อาจเป็น cp1252 — กัน crash ตอนพิมพ์ผลทดสอบภาษาไทย
for _stream in (sys.stdout, sys.stderr):
    if hasattr(_stream, "reconfigure"):
        _stream.reconfigure(encoding="utf-8")

ROOT = Path(__file__).resolve().parent.parent
DATA_FILE = ROOT / "apps" / "web" / "src" / "data" / "dataset.json"
QUALITY_FILE = ROOT / "apps" / "web" / "src" / "data" / "quality.json"


def load():
    return (
        json.loads(DATA_FILE.read_text(encoding="utf-8")),
        json.loads(QUALITY_FILE.read_text(encoding="utf-8")),
    )


DATA, QUALITY = load()
ROWS = DATA["rows"]
METRICS = {m["id"]: m for m in DATA["metrics"]}
UNITS = {u["id"] for u in DATA["units"]}
STATUSES = {"ok", "zero", "awaiting", "no_data", "na", "check", "unparsed"}
INDEX = {(r[1], r[2], r[0]): r[3] for r in ROWS}


def sum_months(unit, metric, months):
    values = [INDEX.get((unit, metric, f"2026-{m:02d}")) for m in months]
    assert all(v is not None for v in values), (unit, metric, months, values)
    return sum(values)


class DataShapeTests(unittest.TestCase):
    def test_rows_unique_key(self):
        keys = [(r[0], r[1], r[2]) for r in ROWS]
        self.assertEqual(len(keys), len(set(keys)), "มีแถวซ้ำ (ช่วงเวลา × หน่วยงาน × ตัวชี้วัด)")

    def test_rows_reference_valid_dictionary(self):
        for period, unit, metric, value, status, source in ROWS:
            self.assertIn(unit, UNITS, f"หน่วยงานไม่รู้จัก: {unit}")
            self.assertIn(metric, METRICS, f"ตัวชี้วัดไม่รู้จัก: {metric}")
            self.assertIn(status, STATUSES, f"สถานะไม่รู้จัก: {status}")
            self.assertLess(source, len(DATA["sources"]))
            self.assertTrue(
                (isinstance(value, (int, float)) and status in {"ok", "zero"})
                or (value is None and status not in {"ok", "zero"}),
                f"ค่าและสถานะไม่สอดคล้อง: {(period, unit, metric, value, status)}",
            )

    def test_no_total_column_imported(self):
        for row in ROWS:
            self.assertRegex(row[0], r"^\d{4}-\d{2}$", "ช่วงเวลาต้องเป็นเดือน ไม่ใช่แถวรวม")

    def test_expected_month_coverage(self):
        for unit in ("OPD1", "OPD2", "ER", "W5", "W6", "NS", "LR", "KT", "ICU"):
            months = {r[0] for r in ROWS if r[1] == unit and r[0].startswith("2026-")}
            self.assertEqual(len(months), 10, f"{unit} ควรมี 10 เดือน")
        self.assertNotIn("2026-11", {r[0] for r in ROWS})

    def test_ward4_not_opened_is_not_zero(self):
        row = next(r for r in ROWS if r[1] == "W4" and r[2] == "w4_patients" and r[0] == "2026-01")
        self.assertEqual(row[4], "na")
        self.assertIsNone(row[3])

    def test_statuses_are_not_zero(self):
        statuses = {r[4] for r in ROWS}
        self.assertIn("na", statuses)
        self.assertIn("no_data", statuses)
        for row in ROWS:
            if row[4] in {"no_data", "na", "awaiting"}:
                self.assertIsNone(row[3])


class GoldenNumberTests(unittest.TestCase):
    def test_quarter_and_month_figures(self):
        self.assertEqual(sum_months("OPD2", "service_person", [4, 5, 6]), 1861)
        self.assertEqual(sum_months("W6", "new_admit", [1, 2, 3]), 304)
        self.assertEqual(sum_months("KT", "kt_patients_person", [1, 2, 3]), 220)
        self.assertEqual(sum_months("HOSP", "hosp_inpatients", [7, 8, 9]), 787)
        self.assertEqual(sum_months("HOSP", "hosp_visitors_visit", [4, 5, 6]), 13406)
        self.assertEqual(INDEX[("W5", "new_admit", "2026-07")], 109)
        self.assertEqual(INDEX[("HOSP", "hosp_visitors_visit", "2026-05")], 4557)
        self.assertEqual(INDEX[("KT", "kt_patients_person", "2026-10")], 79)

    def test_known_source_anomalies_are_preserved(self):
        self.assertEqual(INDEX[("ICU", "ward_bed_days", "2026-07")], 1)
        icu_total = sum(INDEX[("ICU", "ward_bed_days", f"2026-{m:02d}")] for m in range(1, 11))
        self.assertEqual(icu_total, 11)
        self.assertIsNone(INDEX[("W5", "discharge", "2026-06")])
        self.assertIsNone(INDEX[("W6", "discharge", "2026-01")])
        # วันนอนเฉลี่ย ICU = วันนอน ÷ จำนวนผู้ป่วยทั้งหมด (มิ.ย. 2 วัน / 2 ราย = 1)
        self.assertEqual(INDEX[("ICU", "icu_avg_bed_days", "2026-06")], 1)
        for mi in range(1, 11):
            per = f"2026-{mi:02d}"
            bed = INDEX.get(("ICU", "icu_bed_days", per))
            patients = INDEX.get(("ICU", "icu_patients_total", per))
            avg = INDEX.get(("ICU", "icu_avg_bed_days", per))
            if bed is not None and patients:
                self.assertIsNotNone(avg, per)
                self.assertAlmostEqual(avg, round(bed / patients, 2), places=2, msg=per)

    def test_nonsummable_metric_has_no_imported_total(self):
        self.assertIsNone(INDEX.get(("KT", "kt_patients_person", "2026-12")))
        self.assertEqual(METRICS["kt_patients_person"]["agg"], "no_month_sum")
        self.assertEqual(METRICS["satisfaction"]["agg"], "rate")


class QualityChecksTests(unittest.TestCase):
    def test_opd2_percent_units_are_normalized(self):
        values = [
            row[3]
            for row in DATA["rows"]
            if row[1] == "OPD2" and row[2] in {"satisfaction", "productivity"} and row[0].startswith("2026")
        ]
        self.assertTrue(all(v is None or v > 1 for v in values), values)

    def test_required_checks_present(self):
        ids = {c["id"] for c in QUALITY["checks"]}
        required = {
            "quarter-conflicts",
            "month-values",
            "ward4-conflict",
            "invalid-totals",
            "status-markers",
            "subitem-overflow",
            "impossible-years",
            "duplicate-year",
            "coverage",
            "unit-changes",
            "er-equal-values",
            "rate-recompute",
            "pending-definitions",
            "trend-outliers",
        }
        self.assertTrue(required <= ids, f"ขาดตัวตรวจ: {required - ids}")

    def test_items_and_keys_aligned(self):
        all_keys = []
        for check in QUALITY["checks"]:
            self.assertEqual(len(check["items"]), len(check["keys"]), check["id"])
            self.assertEqual(len(check["items"]), len(check["metas"]), check["id"])
            all_keys.extend(check["keys"])
            for meta in check["metas"]:
                if meta:
                    self.assertIn(meta["unit"], UNITS)
                    self.assertIn(meta["metric"], METRICS)
        self.assertEqual(len(all_keys), len(set(all_keys)), "คีย์รายการขัดแย้งต้องไม่ซ้ำ")

    def test_trend_outliers_are_informational(self):
        by_id = {c["id"]: c for c in QUALITY["checks"]}
        check = by_id["trend-outliers"]
        self.assertEqual(check["severity"], "info")
        self.assertEqual(len(check["items"]), len(check["metas"]))
        for item in check["items"]:
            self.assertEqual(len(item), 7, "คอลัมน์ของ trend-outliers ต้องครบ 7")
            self.assertIn("ตรวจ", item[6])

    def test_known_conflicts_are_detected(self):
        by_id = {c["id"]: c for c in QUALITY["checks"]}
        quarter_total = by_id["quarter-conflicts"]["count"] + by_id.get("quarter-summary-errors", {}).get("count", 0)
        self.assertGreaterEqual(quarter_total, 5)
        self.assertGreaterEqual(by_id["quarter-conflicts"]["count"], 1)
        month_cells = " ".join(" ".join(row) for row in by_id["month-values"]["items"])
        self.assertIn("4,557", month_cells)
        self.assertIn("79", month_cells)
        self.assertGreaterEqual(by_id["er-equal-values"]["count"], 1)
        rate_cells = " ".join(" ".join(row) for row in by_id["rate-recompute"]["items"])
        self.assertIn("ตรงตามเกณฑ์", rate_cells)

    def test_status_marker_scan(self):
        check = next(c for c in QUALITY["checks"] if c["id"] == "status-markers")
        total = int(check["items"][-1][1])
        self.assertGreaterEqual(total, 34)


class DictionaryTests(unittest.TestCase):
    def test_metric_fields_complete(self):
        required = {
            "id", "name", "unit", "agg", "category", "definition", "status",
            "relationship", "numerator", "denominator", "formula",
        }
        for metric in DATA["metrics"]:
            self.assertTrue(required <= set(metric), metric["id"])
            self.assertIn(metric["agg"], {
                "sum", "no_month_sum", "no_unit_sum", "rate", "point", "pending",
            })

    def test_computable_rate_has_formula(self):
        rate = METRICS["icu_avg_patients_day"]
        self.assertEqual(rate["numerator"], "icu_bed_days")
        self.assertEqual(rate["denominator"], "days_in_month")
        self.assertTrue(rate["formula"])
        self.assertIsNone(METRICS["satisfaction"]["numerator"])


class DeterminismTests(unittest.TestCase):
    def test_rerun_produces_identical_files(self):
        def digest():
            return (
                hashlib.sha256(DATA_FILE.read_bytes()).hexdigest(),
                hashlib.sha256(QUALITY_FILE.read_bytes()).hexdigest(),
            )

        before = digest()
        subprocess.run([sys.executable, str(ROOT / "scripts" / "extract.py")], check=True,
                       stdout=subprocess.DEVNULL)
        self.assertEqual(before, digest(), "การนำเข้าเดิมซ้ำต้องได้ผลเหมือนเดิม (ไม่เพิ่มยอดซ้ำ)")


if __name__ == "__main__":
    unittest.main(verbosity=2)
