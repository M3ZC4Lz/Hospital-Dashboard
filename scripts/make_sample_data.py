#!/usr/bin/env python3
"""สร้างชุดข้อมูลทดสอบ (sample data) จากโครงสร้าง/หัวข้อของข้อมูลจริง

วัตถุประสงค์: ใช้ทดสอบการทำงานของเว็บไซต์โดยไม่ต้องใช้ตัวเลขจากไฟล์จริง
- คงหน่วยงาน ตัวชี้วัด หมวด และคำนิยามทั้งหมดตามข้อมูลจริง (src/data/dataset.json)
- ตัวเลขทุกค่าสร้างจากสูตรที่กำหนดไว้ มีความสอดคล้องภายใน ไม่มีค่าติดลบ
  ไม่มีช่องว่างที่ควรมีค่า และไม่มีความขัดแย้งระหว่างชีต
- เขียนออกที่ src/data/sample/dataset.json และ src/data/sample/quality.json
  โดยไม่แตะไฟล์ข้อมูลจริง

รัน: python scripts/make_sample_data.py
ตรวจ: python scripts/test_sample_data.py
"""
from __future__ import annotations

import calendar
import hashlib
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REAL = ROOT / "apps" / "web" / "src" / "data" / "dataset.json"
QUALITY = ROOT / "apps" / "web" / "src" / "data" / "quality.json"
OUT = ROOT / "apps" / "web" / "src" / "data" / "sample"

YEAR = 2026
MONTHS = list(range(1, 13))  # ม.ค.–ธ.ค. 2569 (ปีสมบูรณ์)
IMPORTED_AT = "2026-11-23"
SOURCE_FILE = "sample-data (ข้อมูลสร้างเพื่อทดสอบระบบ — ไม่ใช่สถิติจริง)"
DATA_VERSION = "sample-2569.1"
HOSPITAL = "โรงพยาบาลมิตรภาพสามัคคี"
DEPARTMENT = "ฝ่ายการพยาบาล"

# เกณฑ์เป้าหมายและจำนวนเตียงของชุดทดสอบ (แยกจาก benchmarks.json ของข้อมูลจริง)
SAMPLE_TARGETS = {
    "icu_vap": 5,
    "icu_clabsi": 3,
    "icu_cauti": 4,
    "icu_ssi": 5,
    "ipd_readmit": 5,
    "ipd_death": 2,
    "icu_death": 10,
    "ob_csection": 35,
    "ob_lbw": 10,
    "ob_vacuum": 10,
    "ob_forceps": 5,
}
SAMPLE_BEDS = {"W5": 28, "W6": 24, "NS": 10, "W4": 6, "ICU": 8}

# ข้อความที่อ้างถึงความผิดปกติของไฟล์จริง -> ใช้คำนิยามกลางที่ถูกต้องในชุดทดสอบ
DEFINITION_OVERRIDES = {
    "er_cpr": "จำนวนผู้ป่วย ER ที่ได้รับการช่วยฟื้นคืนชีพ รายงานครบทุกเดือน",
    "satisfaction": "ร้อยละความพึงพอใจของผู้รับบริการ = จำนวนผู้ตอบที่พึงพอใจ ÷ จำนวนผู้ตอบทั้งหมด × 100",
    "productivity": "อัตราผลิตภาพของหน่วยงาน = ผลงาน ÷ ทรัพยากรที่ใช้ ตามนิยามที่หน่วยงานกำหนด",
    "kt_patients_person": "จำนวนผู้รับบริการไตเทียมต่อเดือน ผู้ป่วยรายเดียวกันมารับบริการหลายครั้งต่อเดือนและหลายเดือน จึงห้ามบวกข้ามเดือน",
    "or_patients": "จำนวนผู้รับบริการห้องผ่าตัดต่อเดือน นับครั้งที่มารับบริการ",
    "porter_patients": "จำนวนผู้รับบริการศูนย์เปลต่อเดือน นับครั้งที่มารับบริการ",
    "cssd_wash_pieces": "จำนวนชิ้นงานที่ล้างของงานจ่ายกลาง",
    "cssd_pack_pieces": "จำนวนชิ้นงานที่ห่อและนึ่งของงานจ่ายกลาง",
    "discharge": "จำนวนครั้งการจำหน่ายผู้ป่วย (กลับบ้าน/ส่งต่อ/เสียชีวิต)",
    "w4_patients": "จำนวนผู้ป่วยหอผู้ป่วย 4 ต่อเดือน (เปิดบริการ มิ.ย. 2569)",
    "icu_productivity": "อัตราผลิตภาพของ ICU = ผลงาน ÷ ทรัพยากรที่ใช้ ตามนิยามที่หน่วยงานกำหนด",
    "hosp_inpatients": "จำนวนผู้ป่วยในของโรงพยาบาลตามรายงานภาพรวม",
    "icu_avg_bed_days": "จำนวนวันนอนเฉลี่ยต่อรายของผู้ป่วย ICU = วันนอนทั้งหมด ÷ จำนวนจำหน่าย",
}

FORMULA_OVERRIDES = {
    "satisfaction": "จำนวนผู้ตอบที่พึงพอใจ ÷ จำนวนผู้ตอบทั้งหมด × 100",
    "productivity": "ผลงาน ÷ ทรัพยากรที่ใช้",
    "icu_avg_bed_days": "วันนอนทั้งหมด ÷ จำนวนจำหน่าย",
}

UNIT_NOTE_OVERRIDES = {
    "W4": "เปิดบริการ มิ.ย. 2569 ช่วง ก.พ.–พ.ค. เป็นไม่เกี่ยวข้อง (ไม่ใช่ 0)",
    "NS": "นับจำนวนทารก ไม่ใช่จำนวนมารดา",
    "LR": "นับจำนวนมารดา/ผู้คลอด",
    "ICU": "ข้อมูลทดสอบรายเดือนครบทุกรายการ",
    "HOSP": "ข้อมูลย้อนหลัง 2560–2569 (2569 ครบ 12 เดือน)",
}


# ---------------------------------------------------------------------------
# ตัวช่วยสร้างค่าที่ราบเรียบและทำซ้ำได้ (ไม่ใช้ค่าสุ่ม)
# ---------------------------------------------------------------------------

def wave(month: int, phase: float = 0.0) -> float:
    """ฤดูกาลรายปี ±7% (รูปคลื่น sinusoid กำหนดได้แน่นอน)"""
    return 1 + 0.07 * math.sin((month / 12) * 2 * math.pi + phase)


def vary(base: float, month: int, seed: int, spread: float = 0.06, phase: float = 0.0) -> float:
    ripple = ((month * 37 + seed * 11) % 7 - 3) / 3  # -1 .. 1
    return base * wave(month, phase) * (1 + spread * ripple)


def iv(base: float, month: int, seed: int, spread: float = 0.06, phase: float = 0.0) -> int:
    return max(0, int(round(vary(base, month, seed, spread, phase))))


def split(total: int, weights: list[float]) -> list[int]:
    """แบ่งจำนวนเต็มให้ผลรวมเท่ากับ total พอดี"""
    total = int(total)
    raw = [total * w / sum(weights) for w in weights]
    out = [int(x) for x in raw]
    remainder = total - sum(out)
    order = sorted(range(len(weights)), key=lambda i: raw[i] - out[i], reverse=True)
    for i in range(remainder):
        out[order[i % len(out)]] += 1
    return out


def status_of(value: int) -> str:
    return "zero" if value == 0 else "ok"


def period_label(month: int) -> str:
    return f"{YEAR:04d}-{month:02d}"


def days_in(month: int) -> int:
    return calendar.monthrange(YEAR, month)[1]


# ---------------------------------------------------------------------------
# ค่าที่สร้างขึ้นรายหน่วยงาน (2026-01 .. 2026-10)
# ---------------------------------------------------------------------------

def build_cells() -> dict[tuple[str, str, str], tuple[int, str]]:
    cells: dict[tuple[str, str, str], tuple[int, str]] = {}

    def put(unit: str, metric: str, month: int, value: int, status: str | None = None) -> None:
        cells[(period_label(month), unit, metric)] = (int(value), status or status_of(int(value)))

    # --- OPD 1 -------------------------------------------------------------
    for m in MONTHS:
        service = iv(1520, m, 11, 0.06)
        put("OPD1", "service_person", m, service)
        admit = iv(74, m, 12, 0.16)
        put("OPD1", "opd1_admit_specialty", m, admit)
        parts = split(admit, [16, 14, 12, 40, 8])
        for mid, value in zip(
            ("opd1_obgyn", "opd1_surgery", "opd1_ent", "opd1_medicine", "opd1_pediatric"),
            parts,
        ):
            put("OPD1", mid, m, value)
        put("OPD1", "opd1_refer", m, iv(14, m, 13, 0.25))

    # --- OPD 2 -------------------------------------------------------------
    for m in MONTHS:
        put("OPD2", "service_person", m, iv(1080, m, 21, 0.07))
        put("OPD2", "opd2_gi", m, iv(112, m, 22, 0.14))
        put("OPD2", "opd2_pediatric", m, iv(150, m, 23, 0.12))
        put("OPD2", "opd2_surgery", m, iv(120, m, 24, 0.13))
        put("OPD2", "vaccine_child", m, iv(225, m, 25, 0.18))
        put("OPD2", "fever_u15", m, iv(52, m, 26, 0.22))
        put("OPD2", "fever_u5", m, iv(22, m, 27, 0.25))
        put("OPD2", "seizure", m, iv(2, m, 28, 0.7))
        put("OPD2", "identity_error", m, iv(1, m, 29, 0.9))
        put("OPD2", "adverse_waiting", m, iv(2, m, 30, 0.6))
        put("OPD2", "sharps_injury", m, iv(1, m, 31, 0.9))
        put("OPD2", "fall", m, iv(1, m, 32, 0.9))
        put("OPD2", "revisit_24h", m, iv(3, m, 33, 0.5))
        put("OPD2", "refer", m, iv(7, m, 34, 0.3))
        put("OPD2", "admin_error", m, iv(1, m, 35, 0.9))
        satisfaction = round(89.0 + 2.4 * math.sin((m / 12) * 2 * math.pi + 0.6), 1)
        cells[(period_label(m), "OPD2", "satisfaction")] = (satisfaction, "ok")
        productivity = round(2.1 + 0.15 * math.sin((m / 12) * 2 * math.pi + 1.4), 2)
        cells[(period_label(m), "OPD2", "productivity")] = (productivity, "ok")
        put("OPD2", "complaint", m, iv(1, m, 36, 0.9))

    # --- ER ----------------------------------------------------------------
    for m in MONTHS:
        put("ER", "service_person", m, iv(2080, m, 41, 0.08))
        admit = iv(132, m, 42, 0.12)
        put("ER", "er_admit_specialty", m, admit)
        parts = split(admit, [8, 30, 55, 20, 17])
        for mid, value in zip(
            ("er_obgyn", "er_surgery", "er_medicine", "er_pediatric", "er_accident"),
            parts,
        ):
            put("ER", mid, m, value)
        put("ER", "er_refer", m, iv(9, m, 43, 0.28))
        put("ER", "er_cpr", m, iv(2, m, 44, 0.5))

    # --- ห้องคลอด (มารดา/ทารก) --------------------------------------------
    births: dict[int, dict[str, int]] = {}
    for m in MONTHS:
        deliveries = iv(56, m, 51, 0.12)
        csection = max(1, int(round(deliveries * 0.30 + 0.6 * math.sin(m / 3))))
        csection = min(csection, deliveries - 1)
        vaginal = deliveries - csection
        vacuum = max(0, int(round(vaginal * 0.07)))
        forceps = max(0, int(round(vaginal * 0.02)))
        lbw_term = iv(1.4, m, 52, 0.5)
        lbw_preterm = iv(2.4, m, 53, 0.45)
        put("LR", "lr_deliveries", m, deliveries)
        put("LR", "lr_newborn_vaginal", m, vaginal)
        put("LR", "lr_newborn_csection", m, csection)
        put("LR", "lr_vacuum", m, vacuum)
        put("LR", "lr_forceps", m, forceps)
        put("LR", "lr_refer", m, iv(2, m, 54, 0.7))
        put("LR", "lr_lbw_term", m, lbw_term)
        put("LR", "lr_lbw_preterm", m, lbw_preterm)
        births[m] = {"vaginal": vaginal, "csection": csection, "total": deliveries}

    # --- หอผู้ป่วย NS (ทารกแรกเกิด) ----------------------------------------
    for m in MONTHS:
        b = births[m]
        put("NS", "new_admit", m, b["total"])
        put("NS", "transfer_in", m, iv(2, m, 61, 0.6))
        put("NS", "transfer_in_newborn", m, iv(3, m, 62, 0.5))
        put("NS", "transfer_out", m, iv(2, m, 63, 0.6))
        put("NS", "discharge", m, b["total"])
        put("NS", "refer", m, iv(1, m, 64, 0.9))
        put("NS", "cpr", m, 1 if m == 7 else 0)
        put("NS", "unwilling_stay", m, 1 if m == 11 else 0)
        put("NS", "ns_newborn_vaginal", m, b["vaginal"])
        put("NS", "ns_newborn_csection", m, b["csection"])
        put("NS", "ve", m, iv(round(b["total"] * 0.55), m, 65, 0.12))
        put("NS", "nursery_care", m, iv(round(b["total"] * 0.45), m, 66, 0.15))
        put("NS", "ward_bed_days", m, int(round(b["total"] * 3.4)))

    # --- หอผู้ป่วย W.5 / W.6 ------------------------------------------------
    def inpatient_ward(unit: str, base_admit: int, seed: int, weights: list[float],
                       has_newborn_transfer: bool, alos: float) -> None:
        for m in MONTHS:
            new_admit = iv(base_admit, m, seed, 0.1)
            obs = iv(7, m, seed + 1, 0.3)
            transfer_in = iv(5, m, seed + 2, 0.3)
            transfer_out = min(new_admit - 1, iv(4, m, seed + 3, 0.3))
            death = iv(1.4, m, seed + 4, 0.8)
            death = min(death, max(0, new_admit - transfer_out - 1))
            discharge = new_admit + transfer_in - transfer_out - death
            put(unit, "new_admit", m, new_admit)
            put(unit, "obs", m, obs)
            put(unit, "transfer_in", m, transfer_in)
            if has_newborn_transfer:
                put(unit, "transfer_in_newborn", m, iv(1, m, seed + 5, 0.9))
            put(unit, "transfer_out", m, transfer_out)
            put(unit, "discharge", m, discharge)
            parts = split(new_admit, weights)
            for mid, value in zip(
                ("ipd_obgyn", "ipd_surgery", "ipd_medicine", "ipd_pediatric"), parts
            ):
                put(unit, mid, m, value)
            put(unit, "refer", m, iv(4, m, seed + 6, 0.4))
            put(unit, "cpr_refer", m, iv(1, m, seed + 7, 0.9))
            put(unit, "readmit", m, min(discharge, iv(3, m, seed + 8, 0.4)))
            put(unit, "reoperation", m, iv(1, m, seed + 10, 0.9))
            put(unit, "unwilling_stay", m, iv(1, m, seed + 9, 0.9))
            put(unit, "death", m, death)
            put(unit, "ward_bed_days", m, int(round(new_admit * alos + obs * 0.9)))

    inpatient_ward("W5", 122, 71, [12, 38, 42, 8], True, 4.6)
    inpatient_ward("W6", 98, 81, [10, 35, 45, 10], False, 4.7)

    # --- ICU ---------------------------------------------------------------
    for m in MONTHS:
        admit_new = iv(18, m, 91, 0.15)
        transfer_in = iv(14, m, 92, 0.15)
        total = admit_new + transfer_in
        transfer_out = iv(4, m, 93, 0.3)
        boarding = iv(2, m, 94, 0.5)
        dead = iv(1.2, m, 95, 0.9)
        discharge = total - transfer_out - boarding - dead
        bed_days = iv(185, m, 96, 0.05)
        put("ICU", "icu_patients_total", m, total)
        put("ICU", "icu_admit_new", m, admit_new)
        put("ICU", "icu_transfer_in", m, transfer_in)
        put("ICU", "icu_transfer_out", m, transfer_out)
        put("ICU", "icu_boarding", m, boarding)
        put("ICU", "icu_discharge", m, discharge)
        cells[(period_label(m), "ICU", "icu_avg_patients_day")] = (
            round(bed_days / days_in(m), 2), "ok",
        )
        put("ICU", "icu_bed_days", m, bed_days)
        cells[(period_label(m), "ICU", "icu_avg_bed_days")] = (
            round(bed_days / discharge, 2), "ok",
        )
        rights = split(total, [24, 12, 46, 18])
        for mid, value in zip(
            ("icu_self_pay", "icu_insurance", "icu_welfare", "icu_other"), rights
        ):
            put("ICU", mid, m, value)
        medicine = int(round(total * 0.44))
        surgery = int(round(total * 0.32))
        pediatric = int(round(total * 0.12))
        obgyn = total - medicine - surgery - pediatric
        put("ICU", "icu_medicine", m, medicine)
        put("ICU", "icu_surgery_total", m, surgery)
        op = int(round(surgery * 0.62))
        put("ICU", "icu_surgery_op", m, op)
        put("ICU", "icu_surgery_nonop", m, surgery - op)
        put("ICU", "icu_pediatric", m, pediatric)
        put("ICU", "icu_obgyn", m, obgyn)
        put("ICU", "icu_intubation", m, iv(2, m, 101, 0.5))
        put("ICU", "icu_cpr", m, iv(2, m, 102, 0.5))
        put("ICU", "icu_refer", m, iv(1, m, 103, 0.9))
        put("ICU", "icu_unplanned", m, iv(1, m, 104, 0.9))
        put("ICU", "icu_dead", m, dead)
        put("ICU", "icu_med_error", m, 1 if m in (2, 9) else 0)
        put("ICU", "icu_transfusion", m, iv(4, m, 105, 0.4))
        vent_patients = iv(9, m, 106, 0.15)
        vent_days = int(round(vent_patients * (8.6 + 0.4 * math.sin(m))))
        vap = 1 if m % 3 == 0 else 0
        put("ICU", "icu_vap", m, vap)
        put("ICU", "icu_vent_patients", m, vent_patients)
        put("ICU", "icu_vent_days", m, vent_days)
        put("ICU", "icu_hiflow", m, iv(6, m, 107, 0.2))
        cline_patients = iv(11, m, 108, 0.15)
        cline_days = int(round(cline_patients * (8.0 + 0.3 * math.sin(m + 1))))
        clabsi = 1 if m % 4 == 0 else 0
        put("ICU", "icu_clabsi", m, clabsi)
        put("ICU", "icu_fluid_patients", m, iv(7, m, 109, 0.2))
        put("ICU", "icu_fluid_days", m, iv(25, m, 110, 0.2))
        put("ICU", "icu_pline_patients", m, iv(10, m, 111, 0.15))
        put("ICU", "icu_cline_patients", m, cline_patients)
        put("ICU", "icu_cline_days", m, cline_days)
        put("ICU", "icu_aline_patients", m, iv(11, m, 112, 0.15))
        put("ICU", "icu_aline_days", m, iv(70, m, 113, 0.12))
        catheter_patients = iv(13, m, 114, 0.15)
        catheter_days = int(round(catheter_patients * (7.2 + 0.3 * math.sin(m + 2))))
        cauti = 1 if m % 5 == 0 else 0
        put("ICU", "icu_cauti", m, cauti)
        put("ICU", "icu_catheter_patients", m, catheter_patients)
        put("ICU", "icu_catheter_days", m, catheter_days)
        put("ICU", "icu_ssi", m, 0)
        put("ICU", "icu_postop_patients", m, iv(9, m, 115, 0.15))
        put("ICU", "icu_identity_error", m, 1 if m == 5 else 0)
        put("ICU", "icu_lab_error", m, iv(1, m, 116, 0.9))
        put("ICU", "icu_staff_injury", m, 1 if m == 7 else 0)
        put("ICU", "icu_ir", m, iv(3, m, 117, 0.4))
        put("ICU", "icu_fall", m, iv(1, m, 118, 0.9))
        put("ICU", "icu_unwilling", m, iv(1, m, 119, 0.9))
        put("ICU", "icu_complaint", m, iv(1, m, 120, 0.9))
        cells[(period_label(m), "ICU", "icu_productivity")] = (
            round(2.0 + 0.2 * math.sin(m / 2 + 0.3), 2), "ok",
        )
        put("ICU", "icu_review_activity", m, iv(6, m, 121, 0.3))
        put("ICU", "ward_bed_days", m, bed_days)

    # --- W.4 เปิดบริการ มิ.ย. 2569 -----------------------------------------
    for m in MONTHS:
        if m < 6:
            # ไม่เกี่ยวข้องก่อนเปิดบริการ: ต้องเป็น null/na ไม่ใช่ 0
            for mid in ("w4_patients", "ward_bed_days"):
                cells[(period_label(m), "W4", mid)] = (None, "na")  # type: ignore[assignment]
            continue
        patients = iv(17, m, 131, 0.12)
        put("W4", "w4_patients", m, patients)
        put("W4", "ward_bed_days", m, int(round(patients * 3.9)))

    # --- งานเฉพาะทาง / สนับสนุน -------------------------------------------
    for m in MONTHS:
        put("KT", "kt_patients_person", m, iv(68, m, 141, 0.08))
        put("KT", "kt_sessions", m, int(round(iv(68, m, 141, 0.08) * 11.2)))
        put("OR", "or_patients", m, iv(215, m, 142, 0.1))
        put("PORTER", "porter_patients", m, iv(330, m, 143, 0.1))
        put("CSSD", "cssd_wash_pieces", m, iv(6900, m, 144, 0.08))
        put("CSSD", "cssd_pack_pieces", m, iv(5700, m, 145, 0.08))

    return cells


def build_hospital(cells: dict[tuple[str, str, str], tuple[int, str]],
                   start_years: dict[str, int]) -> None:
    """ภาพรวมโรงพยาบาล: ปีเริ่มต้นตามข้อมูลจริง ถึง ธ.ค. 2569 (ปีสมบูรณ์)"""
    for metric, start_year in start_years.items():
        for year in range(start_year, YEAR + 1):
            for month in range(1, 13):
                per = f"{year:04d}-{month:02d}"
                growth = 0.80 + 0.022 * (year - 2017)  # 2017 = 0.80 → 2026 ≈ 1.00
                persons = max(1, int(round(vary(5600 * growth, month, 151, 0.05))))
                visits = max(persons + 200, int(round(persons * (1.55 + 0.05 * math.sin(month / 2 + year)))))
                inpatients = max(1, int(round(vary(300 * growth, month, 152, 0.06))))
                values: dict[str, int] = {
                    "hosp_visitors_person": persons,
                    "hosp_visitors_visit": visits,
                    "hosp_inpatients": inpatients,
                    "hosp_vn_ipd": int(round(inpatients * 1.35 + 60)),
                    "hosp_bed_days": int(round(inpatients * 8.6)),
                    "hosp_opd_prescriptions": int(round(visits * 0.82)),
                }
                if metric not in values:
                    continue
                value = values[metric]
                cells[(per, "HOSP", metric)] = (value, status_of(value))


# ---------------------------------------------------------------------------
# ประกอบไฟล์ dataset + quality
# ---------------------------------------------------------------------------

def main() -> None:
    real = json.loads(REAL.read_text(encoding="utf-8"))
    real_quality = json.loads(QUALITY.read_text(encoding="utf-8"))
    # หน่วยงาน/ตัวชี้วัด: คงชื่อ หมวด และชนิดการรวมยอด แต่เปลี่ยนคำอธิบายที่อ้างความผิดปกติของไฟล์จริง
    units = []
    for unit in real["units"]:
        item = dict(unit)
        item["note"] = UNIT_NOTE_OVERRIDES.get(
            unit["id"], "ข้อมูลทดสอบรายเดือน ม.ค.–ธ.ค. 2569"
        )
        units.append(item)
    metrics = []
    for metric in real["metrics"]:
        item = dict(metric)
        item["status"] = "approved"
        item["definition"] = DEFINITION_OVERRIDES.get(metric["id"], metric["definition"])
        item["formula"] = FORMULA_OVERRIDES.get(metric["id"], metric.get("formula"))
        metrics.append(item)
    sources = real["sources"]

    cell_map = build_cells()

    # ภาพรวมโรงพยาบาล: เริ่มปีตามข้อมูลจริง แล้วสร้างถึง ธ.ค. 2569
    hosp_start: dict[str, int] = {}
    metric_order: dict[str, list[str]] = {}
    for per, unit, metric, _v, _s, _src in real["rows"]:
        metric_order.setdefault(unit, [])
        if metric not in metric_order[unit]:
            metric_order[unit].append(metric)
        if unit == "HOSP":
            year = int(per[:4])
            hosp_start[metric] = min(hosp_start.get(metric, year), year)
    hosp_periods = {
        metric: [f"{y:04d}-{m:02d}" for y in range(start, YEAR + 1) for m in range(1, 13)]
        for metric, start in hosp_start.items()
    }
    build_hospital(cell_map, hosp_start)

    # ลำดับแถว: ตามลำดับหน่วยงาน/ตัวชี้วัดของจริง แล้วเรียงตามงวด
    unit_order = [u["id"] for u in units]

    def target_periods(unit: str, metric: str) -> list[str]:
        if unit == "HOSP":
            return hosp_periods.get(metric, [])
        return [period_label(m) for m in MONTHS]

    source_index = {s["sheet"]: i for i, s in enumerate(sources)}
    unit_source = {u["id"]: source_index.get(u["sourceSheet"], 0) for u in units}

    rows: list[list] = []
    for unit in unit_order:
        for metric in metric_order.get(unit, []):
            for per in target_periods(unit, metric):
                if (per, unit, metric) not in cell_map:
                    continue
                value, status = cell_map[(per, unit, metric)]
                rows.append([per, unit, metric, value, status, unit_source.get(unit, 0)])

    meta = dict(real["meta"])
    meta.update({
        "sourceFile": SOURCE_FILE,
        "importedAt": IMPORTED_AT,
        "dataVersion": DATA_VERSION,
        "coverageStart": "2026-01",
        "coverageEnd": "2026-12",
        "historyStart": "2017-01",
        "monthsCovered": 12,
        "yearBasisNote": "ไตรมาสนับตามปีปฏิทิน (Q1 = ม.ค.–มี.ค.)",
        "rowCount": len(rows),
        "hospital": HOSPITAL,
        "department": DEPARTMENT,
        "privacy": "ข้อมูลทดสอบระดับเดือน/หน่วยงาน ไม่มีข้อมูลผู้ป่วยรายบุคคล",
    })

    dataset = {
        "meta": meta,
        "categories": real["categories"],
        "units": units,
        "metrics": metrics,
        "rows": rows,
        "sources": sources,
    }

    status_counts: dict[str, int] = {}
    for row in rows:
        status_counts[row[4]] = status_counts.get(row[4], 0) + 1
    status_label = {"ok": "สมบูรณ์", "zero": "ศูนย์", "na": "ไม่เกี่ยวข้อง"}

    def key(item: list) -> str:
        raw = "sample-data|" + "|".join(str(x) for x in item)
        return hashlib.md5(raw.encode("utf-8")).hexdigest()[:10]

    sample_item = [
        "ชุดข้อมูลทดสอบ",
        f"{len(rows):,} แถว",
        "สร้างจาก scripts/make_sample_data.py โดยคงหน่วยงาน ตัวชี้วัด และคำนิยามเดียวกับข้อมูลจริง",
    ]
    token_item = ["ทั้งไฟล์", "0", "ไม่มีช่อง '-' / 'รอ' / 'N/A' ในชุดทดสอบ"]
    checks = [
        {
            "id": "sample-data",
            "title": "ชุดข้อมูลทดสอบ (ไม่ใช่สถิติจริง)",
            "description": "ชุดข้อมูลนี้สร้างขึ้นเพื่อทดสอบการทำงานของแดชบอร์ด "
                           "ตัวเลขทุกค่าคำนวณจากสูตรที่กำหนดและผ่านการตรวจความสอดคล้องภายใน "
                           "ห้ามใช้รายงานหรือเปรียบเทียบกับข้อมูลจริง",
            "severity": "info",
            "method": "สร้างจากสคริปต์ scripts/make_sample_data.py",
            "columns": ["รายการ", "ค่า", "หมายเหตุ"],
            "items": [sample_item],
            "keys": [key(sample_item)],
            "metas": [None],
            "count": 1,
        },
        {
            "id": "status-markers",
            "title": "สถานะข้อมูลปะปน: \"-\" / \"รอ\" / \"N/A\" และศูนย์",
            "description": "ชุดทดสอบไม่มีช่องสถานะที่ไม่ใช่ตัวเลข ยกเว้น W.4 ช่วงก่อนเปิดบริการ "
                           "ซึ่งระบุเป็น 'ไม่เกี่ยวข้อง' (na) ตามโครงสร้างข้อมูลจริง",
            "severity": "info",
            "method": "ตรวจจากแถวข้อมูลกลางที่สร้างขึ้น",
            "columns": ["ชีต", "จำนวนช่อง", "ลักษณะ", "การจัดการ"],
            "items": [token_item],
            "keys": [key(token_item)],
            "metas": [None],
            "count": 1,
        },
    ]

    quality = {
        "meta": meta,
        "sheetRoles": real_quality["sheetRoles"],
        "statusCounts": [
            {"status": s, "label": status_label.get(s, s), "count": c}
            for s, c in sorted(status_counts.items(), key=lambda kv: -kv[1])
        ],
        "checks": checks,
        "conflictCount": 0,
        "unparsed": [],
    }

    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "dataset.json").write_text(
        json.dumps(dataset, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )
    (OUT / "quality.json").write_text(
        json.dumps(quality, ensure_ascii=False, indent=1), encoding="utf-8"
    )
    (OUT / "benchmarks.json").write_text(
        json.dumps({"targets": SAMPLE_TARGETS, "beds": SAMPLE_BEDS}, ensure_ascii=False, indent=1),
        encoding="utf-8",
    )

    print(f"rows={len(rows)} units={len(units)} metrics={len(metrics)}")
    print(f"status counts: {status_counts}")
    print(f"wrote {OUT / 'dataset.json'}, {OUT / 'quality.json'} and {OUT / 'benchmarks.json'}")


if __name__ == "__main__":
    main()
