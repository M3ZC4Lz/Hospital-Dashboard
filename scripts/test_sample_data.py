#!/usr/bin/env python3
"""ตรวจความถูกต้องของชุดข้อมูลทดสอบ (src/data/sample)

ตรวจว่า:
- ครบทุกหน่วยงาน/ตัวชี้วัด/ช่วงเวลาตามข้อมูลจริง และมีแถวครบทุกช่องที่ควรมี
- ไม่มีค่าติดลบ ไม่มีสถานะแปลก และไม่มีค่าที่ขัดแย้งกันเอง
- อัตราที่คำนวณได้อยู่ในช่วงที่เป็นไปได้จริง และตัวส่วนไม่เป็นศูนย์
- ความสอดคล้องระหว่างหน่วยงาน (สาขาแพทย์, สิทธิ์, ทารก, วันนอน, ภาพรวม)

รัน: python scripts/test_sample_data.py
"""
from __future__ import annotations

import calendar
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SAMPLE = ROOT / "apps" / "web" / "src" / "data" / "sample" / "dataset.json"
SAMPLE_QUALITY = ROOT / "apps" / "web" / "src" / "data" / "sample" / "quality.json"
SAMPLE_BENCH = ROOT / "apps" / "web" / "src" / "data" / "sample" / "benchmarks.json"
REAL = ROOT / "apps" / "web" / "src" / "data" / "dataset.json"

checks = 0


def check(condition: bool, message: str) -> None:
    global checks
    checks += 1
    if not condition:
        raise AssertionError(message)


def main() -> None:
    data = json.loads(SAMPLE.read_text(encoding="utf-8"))
    quality = json.loads(SAMPLE_QUALITY.read_text(encoding="utf-8"))
    real = json.loads(REAL.read_text(encoding="utf-8"))

    rows = data["rows"]
    cells: dict[tuple[str, str, str], object] = {}
    statuses: dict[tuple[str, str, str], str] = {}
    for per, unit, metric, value, status, _src in rows:
        cells[(per, unit, metric)] = value
        statuses[(per, unit, metric)] = status

    def val(unit: str, metric: str, per: str):
        return cells.get((per, unit, metric))

    def per(m: int) -> str:
        return f"2026-{m:02d}"

    months = list(range(1, 13))

    # --- โครงสร้าง ---------------------------------------------------------
    check(len(data["metrics"]) == len(real["metrics"]), "ต้องมีตัวชี้วัดครบตามข้อมูลจริง")
    check([u["id"] for u in data["units"]] == [u["id"] for u in real["units"]],
          "ต้องมีหน่วยงานครบและเรียงเหมือนข้อมูลจริง")
    check([m["id"] for m in data["metrics"]] == [m["id"] for m in real["metrics"]],
          "ต้องมีรายการตัวชี้วัดเหมือนข้อมูลจริงทุกตัว")
    check(data["meta"]["rowCount"] == len(rows), "rowCount ต้องตรงกับจำนวนแถว")
    check(data["meta"]["dataVersion"].startswith("sample"), "ต้องระบุว่าเป็นชุดข้อมูลทดสอบ")
    check(data["meta"]["coverageEnd"] == "2026-12", "ชุดทดสอบต้องมีข้อมูลถึง ธ.ค. 2569")
    check(data["meta"]["monthsCovered"] == 12, "monthsCovered ต้องเท่ากับ 12")
    check("รอ" not in data["meta"]["yearBasisNote"], "yearBasisNote ต้องไม่มีการระบุว่ารอยืนยัน")

    # ไม่มีข้อความที่บอกว่าข้อมูลผิดปกติ/รอตรวจในคำนิยามหรือหมายเหตุหน่วยงาน
    forbidden = (
        "ผิดปกติ", "ขัดกับ", "น่าสงสัย", "ยังไม่ผ่านการตรวจรับรอง", "ปนหน่วย",
        "รอผู้รับผิดชอบ", "ไม่มีชีต", "เริ่มรายงาน", "รอตรวจสอบ", "ไม่ถูกต้อง",
    )
    for metric in data["metrics"]:
        text = metric["definition"] + " " + (metric.get("formula") or "")
        check(metric["status"] == "approved", f"ตัวชี้วัด {metric['id']} ต้องอนุมัติแล้ว")
        for word in forbidden:
            check(word not in text, f"คำนิยาม {metric['id']} ยังมีข้อความ '{word}'")
    for unit in data["units"]:
        for word in forbidden:
            check(word not in unit["note"], f"หมายเหตุหน่วย {unit['id']} ยังมี '{word}'")

    real_combos = {(u, m) for _p, u, m, *_ in real["rows"]}
    sample_combos = {(u, m) for _p, u, m, *_ in rows}
    check(real_combos <= sample_combos, f"ขาดคู่หน่วยงาน/ตัวชี้วัด {len(real_combos - sample_combos)} คู่")

    allowed = {"ok", "zero", "na"}
    for (unit, metric, _per), status in statuses.items():
        check(status in allowed, f"สถานะไม่คาดคิด: {unit}/{metric}/{_per} = {status}")

    # --- ช่วงเวลา ----------------------------------------------------------
    for unit, metric in sample_combos:
        if unit == "HOSP":
            continue
        expected = [per(m) for m in months]
        present = sorted({k[0] for k in cells if k[1] == unit and k[2] == metric and k[0].startswith("2026")})
        check(present == expected, f"{unit}/{metric} ต้องมี 10 เดือน (ม.ค.–ต.ค.) พบ {len(present)}")

    # W.4 ก่อนเปิดบริการต้องเป็น na/null ไม่ใช่ศูนย์
    for m in range(1, 6):
        for metric in ("w4_patients", "ward_bed_days"):
            check(statuses[(per(m), "W4", metric)] == "na", "W.4 ก่อน มิ.ย. ต้องเป็น na")
            check(val("W4", metric, per(m)) is None, "W.4 ก่อน มิ.ย. ต้องไม่มีค่า")

    # --- ค่าพื้นฐาน --------------------------------------------------------
    for key, value in cells.items():
        status = statuses[key]
        if status == "na":
            check(value is None, f"na ต้องเป็น null: {key}")
            continue
        check(isinstance(value, (int, float)), f"ค่าต้องเป็นตัวเลข: {key}")
        check(value >= 0, f"ห้ามมีค่าติดลบ: {key} = {value}")

    # --- สาขาแพทย์ต้องไม่เกินยอดหลัก -------------------------------------
    for m in months:
        for unit, subs, main in (
            ("OPD1", ["opd1_obgyn", "opd1_surgery", "opd1_ent", "opd1_medicine", "opd1_pediatric"],
             "opd1_admit_specialty"),
            ("ER", ["er_obgyn", "er_surgery", "er_medicine", "er_pediatric", "er_accident"],
             "er_admit_specialty"),
        ):
            total = val(unit, main, per(m))
            parts = sum(val(unit, s, per(m)) for s in subs)
            check(parts <= total, f"{unit} ผลรวมสาขา {parts} ต้องไม่เกินยอดหลัก {total}")
            check(parts == total, f"{unit} ผลรวมสาขาควรเท่ากับยอดหลัก (m={m})")

    # --- ICU ---------------------------------------------------------------
    for m in months:
        p = per(m)
        total = val("ICU", "icu_patients_total", p)
        rights = sum(val("ICU", x, p) for x in
                     ("icu_self_pay", "icu_insurance", "icu_welfare", "icu_other"))
        check(rights == total, f"สิทธิ์ ICU รวม {rights} ต้องเท่ากับผู้ป่วย {total} (m={m})")

        surgery = val("ICU", "icu_surgery_total", p)
        check(val("ICU", "icu_surgery_op", p) + val("ICU", "icu_surgery_nonop", p) == surgery,
              f"ศัลยกรรม ICU แยกผ่าตัด/ไม่ผ่าตัดต้องรวมเท่ายอด (m={m})")
        specialty = sum(val("ICU", x, p) for x in
                        ("icu_medicine", "icu_surgery_total", "icu_pediatric", "icu_obgyn"))
        check(specialty <= total, f"สาขา ICU รวม {specialty} ต้องไม่เกินผู้ป่วย {total}")

        discharge = val("ICU", "icu_discharge", p)
        check(discharge > 0, "ICU ต้องมีจำนวนจำหน่ายทุกเดือน")
        check(discharge <= total, "ICU จำหน่ายต้องไม่เกินจำนวนผู้ป่วย")
        check(val("ICU", "icu_dead", p) <= discharge, "ICU เสียชีวิตต้องไม่เกินจำหน่าย")

        bed_days = val("ICU", "icu_bed_days", p)
        days = calendar.monthrange(2026, m)[1]
        check(abs(val("ICU", "icu_avg_patients_day", p) - round(bed_days / days, 2)) <= 0.011,
              f"ผู้ป่วยเฉลี่ย/วัน ICU ไม่ตรง (m={m})")
        check(abs(val("ICU", "icu_avg_bed_days", p) - round(bed_days / discharge, 2)) <= 0.011,
              f"วันนอนเฉลี่ย ICU ไม่ตรง (m={m})")
        check(4 <= bed_days / discharge <= 14, "วันนอนเฉลี่ย ICU ควรอยู่ในช่วง 4–14 วัน")
        check(0.4 * days <= bed_days <= 0.92 * 8 * days,
              "วันนอน ICU ต้องสอดคล้องกับเตียง 8 เตียง (40%–95%)")
        check(val("ICU", "ward_bed_days", p) == bed_days,
              "วันนอน ICU สองแหล่งต้องตรงกัน")

        for device, days_metric in (
            ("icu_vap", "icu_vent_days"),
            ("icu_clabsi", "icu_cline_days"),
            ("icu_cauti", "icu_catheter_days"),
        ):
            check(val("ICU", days_metric, p) > 0, f"{days_metric} ต้องมากกว่า 0 ทุกเดือน")
            rate = val("ICU", device, p) / val("ICU", days_metric, p) * 1000
            check(0 <= rate <= 15, f"อัตรา {device} = {rate:.2f} ต่อ 1,000 วัน ควรอยู่ใน 0–15")
        check(0 <= val("ICU", "icu_ssi", p) / val("ICU", "icu_postop_patients", p) * 100 <= 5,
              "SSI rate ควรอยู่ใน 0–5%")

    # --- สูติกรรม ----------------------------------------------------------
    for m in months:
        p = per(m)
        deliveries = val("LR", "lr_deliveries", p)
        vaginal = val("LR", "lr_newborn_vaginal", p)
        csection = val("LR", "lr_newborn_csection", p)
        check(vaginal + csection == deliveries, "ทารกคลอดทางช่องคลอด + ผ่าตัด ต้องเท่ายอดผู้คลอด")
        check(val("LR", "lr_vacuum", p) <= vaginal, "Vacuum ต้องไม่เกินทารกคลอดทางช่องคลอด")
        check(val("LR", "lr_forceps", p) <= vaginal, "Forceps ต้องไม่เกินทารกคลอดทางช่องคลอด")
        check(val("LR", "lr_lbw_term", p) + val("LR", "lr_lbw_preterm", p) <= deliveries,
              "ทารกน้ำหนักน้อยต้องไม่เกินทารกเกิดมีชีพ")
        ratio = csection / deliveries * 100
        check(15 <= ratio <= 40, f"สัดส่วนผ่าตัดคลอด {ratio:.1f}% ควรอยู่ใน 15–40%")
        lbw = (val("LR", "lr_lbw_term", p) + val("LR", "lr_lbw_preterm", p)) / deliveries * 100
        check(2 <= lbw <= 15, f"อัตราทารกน้ำหนักน้อย {lbw:.1f}% ควรอยู่ใน 2–15%")

        check(val("NS", "ns_newborn_vaginal", p) == vaginal, "NS ทารกคลอดทางช่องคลอดต้องตรงกับ LR")
        check(val("NS", "ns_newborn_csection", p) == csection, "NS ทารกผ่าตัดคลอดต้องตรงกับ LR")
        check(val("NS", "new_admit", p) == deliveries, "NS รับใหม่ต้องเท่ากับจำนวนทารกเกิด")

    # --- หอผู้ป่วย ---------------------------------------------------------
    for unit in ("W5", "W6"):
        for m in months:
            p = per(m)
            discharge = val(unit, "discharge", p)
            death = val(unit, "death", p)
            readmit = val(unit, "readmit", p)
            check(discharge > 0, f"{unit} ต้องมีผู้ป่วยจำหน่ายทุกเดือน")
            check(death <= discharge, f"{unit} เสียชีวิตต้องไม่เกินจำหน่าย")
            check(readmit <= discharge, f"{unit} Readmit ต้องไม่เกินจำหน่าย")
            check(val(unit, "new_admit", p) > 0, f"{unit} ต้องมีรับใหม่ทุกเดือน")
            check(val(unit, "ward_bed_days", p) > discharge, f"{unit} วันนอนต้องมากกว่าจำนวนจำหน่าย")
            death_rate = death / discharge * 100
            check(0 <= death_rate <= 8, f"อัตราตาย {unit} = {death_rate:.1f}% ควรอยู่ใน 0–8%")
            readmit_rate = readmit / discharge * 100
            check(0 <= readmit_rate <= 8, f"Readmit {unit} = {readmit_rate:.1f}% ควรอยู่ใน 0–8%")
            subs = sum(val(unit, x, p) for x in
                       ("ipd_obgyn", "ipd_surgery", "ipd_medicine", "ipd_pediatric"))
            check(subs == val(unit, "new_admit", p), f"{unit} ผลรวมสาขาควรเท่ารับใหม่")

    # --- ภาพรวมโรงพยาบาล --------------------------------------------------
    hosp_years: dict[int, list] = {}
    for (period, unit, metric), value in cells.items():
        if unit != "HOSP" or metric != "hosp_visitors_visit":
            continue
        persons = val("HOSP", "hosp_visitors_person", period)
        check(value >= persons, f"จำนวนครั้งต้องไม่น้อยกว่าจำนวนคน ({period})")
        hosp_years.setdefault(int(period[:4]), []).append((metric, value))

    prescriptions: dict[int, list] = {}
    for (period, unit, metric), value in cells.items():
        if unit == "HOSP" and metric == "hosp_opd_prescriptions":
            prescriptions.setdefault(int(period[:4]), []).append((period[5:], value))
    for year, items in prescriptions.items():
        items.sort()
    # ตรวจว่าไม่มีปีใดมีค่าทั้ง 12 เดือนเหมือนปีอื่นทุกค่า
    keys = list(prescriptions)
    for i, a in enumerate(keys):
        for b in keys[i + 1:]:
            check(prescriptions[a] != prescriptions[b], f"ปี {a} กับ {b} ต้องไม่ซ้ำกันทุกเดือน")

    # --- เกณฑ์เป้าหมาย/จำนวนเตียงของชุดทดสอบ --------------------------------
    bench = json.loads(SAMPLE_BENCH.read_text(encoding="utf-8"))
    for rate_id in ("icu_vap", "icu_clabsi", "icu_cauti", "icu_ssi", "ipd_readmit",
                    "ipd_death", "icu_death", "ob_csection", "ob_lbw", "ob_vacuum", "ob_forceps"):
        check(isinstance(bench["targets"].get(rate_id), (int, float)), f"ขาดเกณฑ์ {rate_id}")
    for unit_id in ("W5", "W6", "NS", "W4", "ICU"):
        check(bench["beds"].get(unit_id, 0) > 0, f"ขาดจำนวนเตียง {unit_id}")
    days_total = sum(calendar.monthrange(2026, m)[1] for m in months)
    for unit_id, metric in (("W5", "ward_bed_days"), ("W6", "ward_bed_days"),
                            ("NS", "ward_bed_days"), ("W4", "ward_bed_days"),
                            ("ICU", "icu_bed_days")):
        bed_days = sum(val(unit_id, metric, per(m)) or 0 for m in months)
        occupancy = bed_days / (bench["beds"][unit_id] * days_total) * 100
        check(20 <= occupancy <= 95, f"อัตราครองเตียง {unit_id} = {occupancy:.1f}% ควรอยู่ 20–95%")

    # --- อัตราตามนิยามต้องผ่านเกณฑ์ของชุดทดสอบ -------------------------------
    def total(unit: str, metric: str) -> float:
        return sum(val(unit, metric, per(m)) or 0 for m in months)

    def rate_ok(name: str, value: float, target: float, unit_label: str) -> None:
        check(value <= target, f"{name} = {value:.2f}{unit_label} ต้องไม่เกิน {target}")

    rate_ok("VAP", total("ICU", "icu_vap") / total("ICU", "icu_vent_days") * 1000,
            bench["targets"]["icu_vap"], "/1,000 วัน")
    rate_ok("CLABSI", total("ICU", "icu_clabsi") / total("ICU", "icu_cline_days") * 1000,
            bench["targets"]["icu_clabsi"], "/1,000 วัน")
    rate_ok("CAUTI", total("ICU", "icu_cauti") / total("ICU", "icu_catheter_days") * 1000,
            bench["targets"]["icu_cauti"], "/1,000 วัน")
    rate_ok("SSI", total("ICU", "icu_ssi") / total("ICU", "icu_postop_patients") * 100,
            bench["targets"]["icu_ssi"], "%")
    ward_discharge = total("W5", "discharge") + total("W6", "discharge")
    rate_ok("Readmit", (total("W5", "readmit") + total("W6", "readmit")) / ward_discharge * 100,
            bench["targets"]["ipd_readmit"], "%")
    rate_ok("อัตราตาย", (total("W5", "death") + total("W6", "death")) / ward_discharge * 100,
            bench["targets"]["ipd_death"], "%")
    rate_ok("อัตราตาย ICU", total("ICU", "icu_dead") / total("ICU", "icu_discharge") * 100,
            bench["targets"]["icu_death"], "%")
    births_total = total("LR", "lr_newborn_vaginal") + total("LR", "lr_newborn_csection")
    rate_ok("ผ่าตัดคลอด", total("LR", "lr_newborn_csection") / births_total * 100,
            bench["targets"]["ob_csection"], "%")
    rate_ok("ทารกน้ำหนักน้อย", (total("LR", "lr_lbw_term") + total("LR", "lr_lbw_preterm"))
            / births_total * 100, bench["targets"]["ob_lbw"], "%")
    rate_ok("Vacuum", total("LR", "lr_vacuum") / total("LR", "lr_newborn_vaginal") * 100,
            bench["targets"]["ob_vacuum"], "%")
    rate_ok("Forceps", total("LR", "lr_forceps") / total("LR", "lr_newborn_vaginal") * 100,
            bench["targets"]["ob_forceps"], "%")

    # --- คุณภาพข้อมูล ------------------------------------------------------
    check(quality["conflictCount"] == 0, "ชุดทดสอบต้องไม่มีความขัดแย้งระดับสูง")
    check(quality["unparsed"] == [], "ชุดทดสอบต้องไม่มีช่องที่อ่านค่าไม่ได้")
    check(all(c["severity"] == "info" for c in quality["checks"]), "checks ต้องเป็น info เท่านั้น")
    check(sum(s["count"] for s in quality["statusCounts"]) == len(rows),
          "statusCounts ต้องรวมได้เท่าจำนวนแถว")
    check({s["status"] for s in quality["statusCounts"]} <= allowed, "statusCounts มีสถานะแปลก")
    check(len(quality["sheetRoles"]) > 0, "ต้องมี sheetRoles สำหรับหน้าคุณภาพข้อมูล")

    print(f"sample data ok: {checks} checks passed, {len(rows)} rows")


if __name__ == "__main__":
    main()
