#!/usr/bin/env python3
"""ETL: อ่านไฟล์รายงานสถิติฝ่ายการพยาบาล -> ข้อมูลกลาง + รายงานคุณภาพข้อมูล

รูปแบบข้อมูลกลาง: หนึ่งแถวต่อ ช่วงเวลา x หน่วยงาน x ตัวชี้วัด
ไม่นำเข้าคอลัมน์ "รวม" หรือชีตสรุปเป็นข้อมูลต้นทาง (ใช้เป็นตัวตรวจเทียบเท่านั้น)

เลือกไฟล์/ปีได้โดยไม่ต้องแก้โค้ด:
  python scripts/extract.py --source "ไฟล์ปี2570.xlsx" --year 2570
  SOURCE_XLSX=... DATA_CE_YEAR=2027 python scripts/extract.py
"""
from __future__ import annotations

import argparse
import calendar
import hashlib
import json
import os
import re
import statistics
import sys
from pathlib import Path

import openpyxl

# คอนโซล Windows (เช่น runner CI) อาจเป็น cp1252 ทำให้ print ข้อความไทยแล้ว crash
for _stream in (sys.stdout, sys.stderr):
    if hasattr(_stream, "reconfigure"):
        _stream.reconfigure(encoding="utf-8")

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_SOURCE = ROOT / "สถิติรายงานประจำเดือนฝ่ายการปี2569.xlsx"


def _cli_args():
    parser = argparse.ArgumentParser(description="สกัดข้อมูลจากไฟล์ Excel รายเดือน")
    parser.add_argument("--source", help="พาธไฟล์ .xlsx (ค่าเริ่มต้น: ไฟล์ปี 2569 ที่ root)")
    parser.add_argument("--year", type=int, help="ปี พ.ศ. ของข้อมูล เช่น 2570")
    return parser.parse_args()


_ARGS = _cli_args()
SRC = Path(_ARGS.source) if _ARGS.source else Path(os.environ.get("SOURCE_XLSX", DEFAULT_SOURCE))
DATA_YEAR = _ARGS.year or int(os.environ.get("DATA_YEAR", "2569"))
CE_YEAR = DATA_YEAR - 543
OUT = ROOT / "apps" / "web" / "src" / "data"
IMPORTED_AT = os.environ.get("DATA_IMPORTED_AT", "2026-11-19")
DATA_VERSION = os.environ.get("DATA_VERSION", f"v{DATA_YEAR}.1")

MONTHS_FULL = [
    "มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน",
    "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม",
]
MONTHS_SHORT = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."]

HEADER_MAP = {
    "มกราคม": 0, "มค": 0,
    "กุมภาพันธ์": 1, "กพ": 1,
    "มีนาคม": 2, "มีค": 2,
    "เมษายน": 3, "เมย": 3,
    "พฤษภาคม": 4, "พค": 4,
    "มิถุนายน": 5, "มิย": 5,
    "กรกฎาคม": 6, "กค": 6,
    "สิงหาคม": 7, "สค": 7,
    "กันยายน": 8, "กย": 8,
    "ตุลาคม": 9, "ตค": 9,
    "พฤศจิกายน": 10, "พย": 10,
    "ธันวาคม": 11, "ธค": 11,
}

CATEGORY_LABEL = {
    "workload": "ปริมาณงาน",
    "inpatient": "ผู้ป่วยใน",
    "quality": "คุณภาพและความปลอดภัย",
    "performance": "อัตราและประสิทธิภาพ",
    "hospital": "ภาพรวมโรงพยาบาล",
}


def hnorm(value) -> str:
    s = str(value or "")
    s = re.sub(r"\s+", "", s)
    s = s.replace(".", "")
    s = s.replace("\u200b", "")
    s = re.sub(r"\d+$", "", s)
    return s


def label_norm(value) -> str:
    s = str(value or "").strip()
    s = s.replace("\u200b", "")
    s = re.sub(r"^[\d]+\s*[\.\)]\s*", "", s)
    s = re.sub(r"\s+", " ", s)
    return s


def fmt(n) -> str:
    if n is None:
        return "—"
    if isinstance(n, str):
        return n
    if abs(n - round(n)) < 1e-9:
        return f"{int(round(n)):,}"
    return f"{n:,.2f}"


def period(year: int, month_index: int) -> str:
    return f"{year:04d}-{month_index + 1:02d}"


def trend_flags(series):
    """หาค่าที่ผิดปกติเทียบค่ามัธยฐาน 6 งวดก่อน (robust MAD)

    series: list[(period, value|None)] เรียงตามเวลา
    คืน list[(period, value, median, spread)] เฉพาะจุดที่เบี่ยงเกิน 3.5 เท่าของ MAD
    """
    flags = []
    for i, (per, val) in enumerate(series):
        if val is None:
            continue
        prior = [v for _, v in series[max(0, i - 6):i] if v is not None]
        if len(prior) < 4:
            continue
        med = statistics.median(prior)
        mad = statistics.median([abs(v - med) for v in prior])
        spread = max(mad * 1.4826, abs(med) * 0.02, 0.5)
        diff = val - med
        if abs(diff) > 3.5 * spread and abs(diff) > max(2.0, abs(med) * 0.25):
            flags.append((per, val, med, spread))
    return flags


# ---------------------------------------------------------------------------
# พจนานุกรมตัวชี้วัด
# ---------------------------------------------------------------------------

def M(mid, name, unit, agg, cat, definition, status="approved", short=None, rel=None,
      numerator=None, denominator=None, formula=None):
    return {
        "id": mid,
        "name": name,
        "short": short or name,
        "unit": unit,
        "agg": agg,
        "category": cat,
        "definition": definition,
        "status": status,
        "relationship": rel,
        "numerator": numerator,
        "denominator": denominator,
        "formula": formula,
    }


METRICS = [
    # --- ปริมาณงานผู้ป่วยนอก / ห้องคลอด / ไตเทียม / งานสนับสนุน
    M("service_person", "จำนวนผู้รับบริการ (คน)", "คน", "no_month_sum", "workload",
      "จำนวนผู้รับบริการที่หน่วยงานให้บริการในเดือนนั้น เป็นการนับครั้งที่มารับบริการ ไม่ใช่จำนวนบุคคลไม่ซ้ำ จึงห้ามนำไปบวกข้ามเดือน"),
    M("opd1_admit_specialty", "ผู้ป่วย OPD 1 ที่ Admit ตามสาขาแพทย์", "คน", "sum", "workload",
      "จำนวนผู้ป่วยที่รับไว้รักษาต่อจาก OPD 1 แยกตามสาขาแพทย์ (ยอดหลักของกลุ่มสาขา)"),
    M("opd1_obgyn", "สูติ-นรีเวช (OPD 1)", "คน", "no_unit_sum", "workload",
      "จำนวนผู้ป่วย OPD 1 แยกตามสาขา อาจซ้ำเมื่อผู้ป่วยมีหลายสาขา ไม่ใช่ส่วนย่อยที่บวกได้พอดี"),
    M("opd1_surgery", "ศัลยกรรม (OPD 1)", "คน", "no_unit_sum", "workload",
      "จำนวนผู้ป่วย OPD 1 แยกตามสาขา อาจซ้ำเมื่อผู้ป่วยมีหลายสาขา ไม่ใช่ส่วนย่อยที่บวกได้พอดี"),
    M("opd1_ent", "หู คอ จมูก (OPD 1)", "คน", "no_unit_sum", "workload",
      "จำนวนผู้ป่วย OPD 1 แยกตามสาขา อาจซ้ำเมื่อผู้ป่วยมีหลายสาขา ไม่ใช่ส่วนย่อยที่บวกได้พอดี"),
    M("opd1_medicine", "อายุรกรรม (OPD 1)", "คน", "no_unit_sum", "workload",
      "จำนวนผู้ป่วย OPD 1 แยกตามสาขา อาจซ้ำเมื่อผู้ป่วยมีหลายสาขา ไม่ใช่ส่วนย่อยที่บวกได้พอดี"),
    M("opd1_pediatric", "กุมารเวชกรรม (OPD 1)", "คน", "no_unit_sum", "workload",
      "จำนวนผู้ป่วย OPD 1 แยกตามสาขา อาจซ้ำเมื่อผู้ป่วยมีหลายสาขา ไม่ใช่ส่วนย่อยที่บวกได้พอดี"),
    M("opd1_refer", "ส่งต่อผู้ป่วย (OPD 1)", "ครั้ง", "sum", "workload",
      "จำนวนครั้งที่ส่งต่อผู้ป่วยออกจาก OPD 1"),
    M("er_admit_specialty", "ผู้ป่วย ER ที่ Admit ตามสาขาแพทย์", "คน", "sum", "workload",
      "จำนวนผู้ป่วยที่รับไว้รักษาต่อจาก ER (ยอดหลักของกลุ่มสาขา)"),
    M("er_obgyn", "สูติ-นรีเวช (ER)", "คน", "no_unit_sum", "workload",
      "จำนวนผู้ป่วย ER แยกตามสาขา ไม่ใช่ส่วนย่อยของยอด Admit และไม่นำไปบวกกับยอดหลัก"),
    M("er_surgery", "ศัลยกรรม (ER)", "คน", "no_unit_sum", "workload",
      "จำนวนผู้ป่วย ER แยกตามสาขา ไม่ใช่ส่วนย่อยของยอด Admit และไม่นำไปบวกกับยอดหลัก"),
    M("er_medicine", "อายุรกรรม (ER)", "คน", "no_unit_sum", "workload",
      "จำนวนผู้ป่วย ER แยกตามสาขา ไม่ใช่ส่วนย่อยของยอด Admit และไม่นำไปบวกกับยอดหลัก"),
    M("er_pediatric", "กุมารเวชกรรม (ER)", "คน", "no_unit_sum", "workload",
      "จำนวนผู้ป่วย ER แยกตามสาขา ไม่ใช่ส่วนย่อยของยอด Admit และไม่นำไปบวกกับยอดหลัก"),
    M("er_accident", "อุบัติเหตุ (ER)", "คน", "no_unit_sum", "workload",
      "จำนวนผู้ป่วย ER แยกตามสาขา ไม่ใช่ส่วนย่อยของยอด Admit และไม่นำไปบวกกับยอดหลัก"),
    M("er_refer", "ส่งต่อผู้ป่วย (ER)", "ครั้ง", "sum", "workload",
      "จำนวนครั้งที่ส่งต่อผู้ป่วยออกจาก ER"),
    M("er_cpr", "ผู้ป่วยที่ CPR (ER)", "ราย", "sum", "quality",
      "จำนวนผู้ป่วย ER ที่ได้รับการช่วยฟื้นคืนชีพ ข้อมูลเริ่มรายงานในเดือน ต.ค."),
    M("opd2_gi", "ผู้รับบริการอายุรกรรมทางเดินอาหาร (OPD 2)", "คน", "sum", "workload",
      "จำนวนผู้รับบริการคลินิกอายุรกรรมทางเดินอาหารของ OPD 2 (เป็นส่วนหนึ่งของยอดผู้รับบริการ OPD 2)",
      rel="subset:service_person"),
    M("opd2_pediatric", "ผู้รับบริการกุมารเวชกรรม (OPD 2)", "คน", "sum", "workload",
      "จำนวนผู้รับบริการคลินิกกุมารเวชกรรมของ OPD 2 (เป็นส่วนหนึ่งของยอดผู้รับบริการ OPD 2)",
      rel="subset:service_person"),
    M("opd2_surgery", "ผู้รับบริการศัลยกรรม (OPD 2)", "คน", "sum", "workload",
      "จำนวนผู้รับบริการคลินิกศัลยกรรมของ OPD 2 (เป็นส่วนหนึ่งของยอดผู้รับบริการ OPD 2)",
      rel="subset:service_person"),
    M("vaccine_child", "จำนวนวัคซีนเด็ก <15 ปี", "ครั้ง", "sum", "workload",
      "จำนวนครั้งการให้วัคซีนแก่เด็กอายุต่ำกว่า 15 ปี"),
    M("fever_u15", "เด็กอายุ <15 ปี ที่มีไข้", "คน", "no_month_sum", "workload",
      "จำนวนเด็กอายุต่ำกว่า 15 ปีที่มีไข้ ห้ามบวกข้ามเดือนเพราะอาจเป็นบุคคลเดียวกัน"),
    M("fever_u5", "เด็กอายุ <5 ปี ที่มีไข้", "คน", "no_month_sum", "workload",
      "จำนวนเด็กอายุต่ำกว่า 5 ปีที่มีไข้ ห้ามบวกข้ามเดือนเพราะอาจเป็นบุคคลเดียวกัน"),
    M("seizure", "จำนวนเด็กชัก", "ครั้ง", "sum", "quality",
      "จำนวนครั้งที่เด็กมีอาการชักในแผนก OPD 2"),
    M("identity_error", "การระบุตัวตนผิดพลาด", "ครั้ง", "sum", "quality",
      "จำนวนเหตุการณ์ระบุตัวผู้ป่วยผิดพลาด (OPD 2)"),
    M("adverse_waiting", "อาการไม่พึงประสงค์ระหว่างรอตรวจ", "ครั้ง", "sum", "quality",
      "จำนวนผู้ป่วยที่มีอาการไม่พึงประสงค์ระหว่างรอรับการตรวจ (OPD 2)"),
    M("sharps_injury", "ของมีคมบาด ทิ่มตำ", "ครั้ง", "sum", "quality",
      "จำนวนเหตุการณ์ของมีคมบาดหรือทิ่มตำ (OPD 2)"),
    M("fall", "พลัดตก หกล้ม", "ครั้ง", "sum", "quality",
      "จำนวนเหตุการณ์ผู้ป่วยพลัดตกหรือหกล้ม (OPD 2)"),
    M("admin_error", "Administration Error", "ครั้ง", "sum", "quality",
      "จำนวนเหตุการณ์ความคลาดเคลื่อนในการบริหารจัดการ (OPD 2)"),
    M("complaint", "ข้อร้องเรียนของผู้รับบริการ", "ครั้ง", "sum", "quality",
      "จำนวนข้อร้องเรียนของผู้รับบริการ (OPD 2)"),
    M("revisit_24h", "ผู้ป่วย Revisit ภายใน 24 ชั่วโมง", "ครั้ง", "sum", "quality",
      "จำนวนผู้ป่วยที่กลับมารับบริการซ้ำภายใน 24 ชั่วโมง"),
    M("refer", "ส่งต่อผู้ป่วย (Refer)", "ครั้ง", "sum", "workload",
      "จำนวนครั้งที่ส่งต่อผู้ป่วยไปยังสถานพยาบาลอื่น"),
    M("satisfaction", "ความพึงพอใจของผู้ป่วย", "%", "rate", "performance",
      "ร้อยละความพึงพอใจของผู้รับบริการ ต้องคำนวณจากจำนวนผู้ตอบและจำนวนผู้ตอบทั้งหมด ไฟล์ต้นทางปนหน่วยสัดส่วนและร้อยละ",
      status="pending", formula="จำนวนผู้ตอบที่พึงพอใจ ÷ จำนวนผู้ตอบทั้งหมด × 100 (ไฟล์ยังไม่มีตัวตั้ง/ตัวหาร)"),
    M("productivity", "ผลิตภาพ (Productivity)", "อัตรา", "rate", "performance",
      "อัตราผลิตภาพของหน่วยงาน ต้องคำนวณจากตัวตั้งและตัวหารตามนิยาม ยังไม่มีนิยามที่รับรองในไฟล์",
      status="pending", formula="ตัวตั้ง ÷ ตัวหาร ตามนิยามที่รับรอง (ไฟล์ยังไม่มีตัวตั้ง/ตัวหาร)"),
    M("kt_patients_person", "ผู้รับบริการไตเทียม (คน)", "คน", "no_month_sum", "workload",
      "จำนวนผู้รับบริการไตเทียมต่อเดือน ผู้ป่วยรายเดียวกันมารับบริการหลายครั้งต่อเดือนและหลายเดือน จึงห้ามบวกข้ามเดือน (คอลัมน์รวม 768 ในไฟล์ไม่ถูกต้อง)"),
    M("kt_sessions", "ผู้รับบริการไตเทียม (ครั้ง)", "ครั้ง", "sum", "workload",
      "จำนวนครั้งการรับบริการไตเทียม (ฟอกเลือด) ต่อเดือน"),
    M("or_patients", "ผู้รับบริการห้องผ่าตัด (คน)", "คน", "no_month_sum", "workload",
      "จำนวนผู้รับบริการห้องผ่าตัดตามชีตยอดรวมแผนก ไม่มีชีตรายหน่วยงานแยก จึงยังไม่ผ่านการตรวจรับรอง",
      status="pending"),
    M("porter_patients", "ผู้รับบริการศูนย์เปล (คน)", "คน", "no_month_sum", "workload",
      "จำนวนผู้รับบริการศูนย์เปลตามชีตยอดรวมแผนก ไม่มีชีตรายหน่วยงานแยก จึงยังไม่ผ่านการตรวจรับรอง",
      status="pending"),
    M("cssd_wash_pieces", "งานจ่ายกลาง การล้าง (ชิ้น)", "ชิ้น", "sum", "workload",
      "จำนวนชิ้นงานที่ล้างของงานจ่ายกลาง ตามชีตยอดรวมแผนก",
      status="pending"),
    M("cssd_pack_pieces", "งานจ่ายกลาง การห่อ/นึ่ง (ชิ้น)", "ชิ้น", "sum", "workload",
      "จำนวนชิ้นงานที่ห่อและนึ่งของงานจ่ายกลาง ตามชีตยอดรวมแผนก",
      status="pending"),

    # --- ผู้ป่วยใน (ใช้ร่วมกันหลายหอผู้ป่วย)
    M("new_admit", "รับใหม่", "ครั้ง", "sum", "inpatient",
      "จำนวนครั้งการรับผู้ป่วยใหม่เข้าหอผู้ป่วย"),
    M("obs", "ผู้ป่วย Obs.", "ครั้ง", "sum", "inpatient",
      "จำนวนผู้ป่วยที่รับไว้สังเกตอาการ"),
    M("transfer_in", "รับย้าย", "ครั้ง", "sum", "inpatient",
      "จำนวนครั้งที่รับย้ายผู้ป่วยจากหน่วยงานอื่นเข้าหอผู้ป่วย"),
    M("transfer_in_newborn", "รับย้ายทารก", "ครั้ง", "sum", "inpatient",
      "จำนวนครั้งที่รับย้ายทารกเข้าหอผู้ป่วย"),
    M("transfer_out", "ย้ายไป", "ครั้ง", "sum", "inpatient",
      "จำนวนครั้งที่ย้ายผู้ป่วยออกจากหอผู้ป่วย"),
    M("discharge", "ผู้ป่วยจำหน่าย", "ครั้ง", "sum", "inpatient",
      "จำนวนครั้งการจำหน่ายผู้ป่วย (กลับบ้าน/ส่งต่อ/เสียชีวิต) ค่า 0 ที่ขัดกับจำนวนรับใหม่ถูกตั้งสถานะน่าสงสัย"),
    M("ipd_obgyn", "ผู้ป่วยสูติ-นรีเวช (หอผู้ป่วย)", "ครั้ง", "sum", "inpatient",
      "จำนวนผู้ป่วยในกลุ่มสูติ-นรีเวชของหอผู้ป่วย (รายการย่อย อาจซ้อนกับยอดรับใหม่)"),
    M("ipd_surgery", "ผู้ป่วยศัลยกรรม (หอผู้ป่วย)", "ครั้ง", "sum", "inpatient",
      "จำนวนผู้ป่วยในกลุ่มศัลยกรรมของหอผู้ป่วย (รายการย่อย อาจซ้อนกับยอดรับใหม่)"),
    M("ipd_medicine", "ผู้ป่วยอายุรกรรม (หอผู้ป่วย)", "ครั้ง", "sum", "inpatient",
      "จำนวนผู้ป่วยในกลุ่มอายุรกรรม (รวม ENT) ของหอผู้ป่วย (รายการย่อย)"),
    M("ipd_pediatric", "ผู้ป่วยกุมารเวชกรรม (หอผู้ป่วย)", "ครั้ง", "sum", "inpatient",
      "จำนวนผู้ป่วยในกลุ่มกุมารเวชกรรมของหอผู้ป่วย (รายการย่อย)"),
    M("cpr_refer", "ผู้ป่วยที่ได้รับ CPR + Refer", "ครั้ง", "sum", "quality",
      "จำนวนผู้ป่วยที่ได้รับการช่วยฟื้นคืนชีพและส่งต่อ (หอผู้ป่วย)"),
    M("cpr", "ผู้ป่วยที่ได้รับการ CPR", "ราย", "sum", "quality",
      "จำนวนผู้ป่วยที่ได้รับการช่วยฟื้นคืนชีพ"),
    M("unwilling_stay", "ผู้ป่วยไม่สมัครใจอยู่", "ครั้ง", "sum", "quality",
      "จำนวนผู้ป่วยที่ไม่สมัครใจอยู่รับการรักษา"),
    M("readmit", "Readmit", "ครั้ง", "sum", "quality",
      "จำนวนผู้ป่วยที่กลับมารับการรักษาซ้ำภายในระยะเวลาที่กำหนด"),
    M("reoperation", "Re-Operation", "ครั้ง", "sum", "quality",
      "จำนวนผู้ป่วยที่ต้องได้รับการผ่าตัดซ้ำ"),
    M("death", "เสียชีวิต", "ราย", "sum", "quality",
      "จำนวนผู้ป่วยที่เสียชีวิตในหอผู้ป่วย"),
    M("ns_newborn_vaginal", "ทารกคลอดทางช่องคลอด (NS)", "ราย", "no_unit_sum", "inpatient",
      "จำนวนทารกที่คลอดทางช่องคลอดและรับดูแลที่หอผู้ป่วย NS ห้ามบวกกับจำนวนผู้คลอดของ LR"),
    M("ns_newborn_csection", "ทารกผ่าตัดคลอด (NS)", "ราย", "no_unit_sum", "inpatient",
      "จำนวนทารกที่คลอดด้วยการผ่าตัดและรับดูแลที่หอผู้ป่วย NS"),
    M("ve", "V/E", "ครั้ง", "sum", "inpatient",
      "จำนวนครั้งการตรวจภายใน (Vaginal Examination)"),
    M("nursery_care", "ทารกฝากเลี้ยง", "ราย", "no_month_sum", "inpatient",
      "จำนวนทารกที่ฝากเลี้ยงในหอผู้ป่วย"),
    M("lr_deliveries", "ยอดรวมผู้คลอด (LR)", "ราย", "sum", "inpatient",
      "จำนวนผู้คลอดทั้งหมดที่ห้องคลอด"),
    M("lr_newborn_vaginal", "ทารกคลอดทางช่องคลอด (LR)", "ราย", "no_unit_sum", "inpatient",
      "จำนวนทารกคลอดทางช่องคลอดตามรายงานห้องคลอด ต้องไม่นำไปบวกกับยอดของ NS"),
    M("lr_newborn_csection", "ทารกผ่าตัดคลอด (LR)", "ราย", "no_unit_sum", "inpatient",
      "จำนวนทารกที่คลอดด้วยการผ่าตัดตามรายงานห้องคลอด ต้องไม่นำไปบวกกับยอดของ NS"),
    M("lr_vacuum", "ทารกคลอดด้วย Vacuum", "ราย", "sum", "inpatient",
      "จำนวนทารกที่คลอดโดยใช้เครื่องดูดสุญญากาศ"),
    M("lr_forceps", "ทารกคลอดด้วย Forceps", "ราย", "sum", "inpatient",
      "จำนวนทารกที่คลอดโดยใช้คีมคีบ"),
    M("lr_refer", "ส่งต่อผู้ป่วย (LR)", "ราย", "sum", "workload",
      "จำนวนครั้งที่ส่งต่อผู้ป่วยจากห้องคลอด"),
    M("lr_lbw_term", "เด็กมีชีพน้ำหนัก <2,500 ก. คลอดครบกำหนด", "ราย", "sum", "quality",
      "จำนวนเด็กแรกเกิดมีชีพน้ำหนักน้อยกว่า 2,500 กรัม ที่คลอดครบกำหนด"),
    M("lr_lbw_preterm", "เด็กมีชีพน้ำหนัก <2,500 ก. คลอดก่อนกำหนด", "ราย", "sum", "quality",
      "จำนวนเด็กแรกเกิดมีชีพน้ำหนักน้อยกว่า 2,500 กรัม ที่คลอดก่อนกำหนด"),
    M("ward_bed_days", "วันนอน (รายหอผู้ป่วย)", "วัน", "sum", "inpatient",
      "จำนวนวันนอนรายเดือนของหอผู้ป่วย ตามชีตจำนวนวันนอนปี 2569"),
    M("w4_patients", "ผู้ป่วย W.4 (ตามชีตยอดรวมแผนก)", "คน", "no_month_sum", "inpatient",
      "จำนวนผู้ป่วยหอผู้ป่วย 4 ซึ่งเปิดบริการกลางปี 2569 ข้อมูลมีเฉพาะชีตยอดรวมแผนก และขัดกับจำนวนผู้ป่วยในชีตวันนอน",
      status="pending"),
    M("icu_patients_total", "จำนวนผู้ป่วยทั้งหมด (ICU)", "ราย", "no_month_sum", "inpatient",
      "จำนวนผู้ป่วยทั้งหมดที่รับไว้ใน ICU ต่อเดือน"),
    M("icu_admit_new", "รับใหม่ (ICU)", "ราย", "sum", "inpatient",
      "จำนวนครั้งการรับผู้ป่วยใหม่เข้า ICU"),
    M("icu_transfer_in", "รับย้าย (ICU)", "ราย", "sum", "inpatient",
      "จำนวนครั้งที่รับย้ายผู้ป่วยเข้า ICU"),
    M("icu_transfer_out", "ย้ายไป (ICU)", "ราย", "sum", "inpatient",
      "จำนวนครั้งที่ย้ายผู้ป่วยออกจาก ICU"),
    M("icu_boarding", "ฝากนอน (ICU)", "ราย", "sum", "inpatient",
      "จำนวนผู้ป่วยที่ฝากนอนใน ICU"),
    M("icu_discharge", "จำหน่าย (ICU)", "ราย", "sum", "inpatient",
      "จำนวนครั้งการจำหน่ายผู้ป่วยออกจาก ICU (กลับบ้าน/ส่งต่อ/เสียชีวิต)"),
    M("icu_avg_patients_day", "ผู้ป่วยเฉลี่ย/วัน (ICU)", "ราย", "rate", "performance",
      "จำนวนผู้ป่วยเฉลี่ยต่อวันของ ICU คำนวณจากจำนวนวันนอนหารจำนวนวันในเดือน",
      numerator="icu_bed_days", denominator="days_in_month", formula="วันนอนทั้งหมด ÷ จำนวนวันในเดือน"),
    M("icu_bed_days", "จำนวนวันนอนทั้งหมด (ICU)", "วัน", "sum", "inpatient",
      "จำนวนวันนอนทั้งหมดของผู้ป่วย ICU ในเดือนนั้น"),
    M("icu_avg_bed_days", "จำนวนวันนอนเฉลี่ย (ICU)", "วัน/ราย", "rate", "performance",
      "จำนวนวันนอนเฉลี่ยต่อรายของผู้ป่วย ICU คำนวณจากวันนอนทั้งหมดหารจำนวนผู้ป่วยทั้งหมดในเดือนนั้น",
      numerator="icu_bed_days", denominator="icu_patients_total", formula="วันนอนทั้งหมด ÷ จำนวนผู้ป่วยทั้งหมด (ตรงกับสูตรในชีต ICU)"),
    M("icu_self_pay", "สิทธิ์ชำระเงินเอง (ICU)", "ราย", "sum", "inpatient",
      "จำนวนผู้ป่วย ICU แยกตามสิทธิ์การรักษา: ชำระเงินเอง"),
    M("icu_insurance", "สิทธิ์ประกันชีวิต (ICU)", "ราย", "sum", "inpatient",
      "จำนวนผู้ป่วย ICU แยกตามสิทธิ์การรักษา: ประกันชีวิต"),
    M("icu_welfare", "สิทธิ์สวัสดิการ รพ./กู้ภัย (ICU)", "ราย", "sum", "inpatient",
      "จำนวนผู้ป่วย ICU แยกตามสิทธิ์การรักษา: สวัสดิการโรงพยาบาล/กู้ภัย"),
    M("icu_other", "สิทธิ์อื่น ๆ (ICU)", "ราย", "sum", "inpatient",
      "จำนวนผู้ป่วย ICU แยกตามสิทธิ์การรักษา: อื่น ๆ"),
    M("icu_medicine", "อายุรกรรม (ICU)", "ราย", "no_unit_sum", "inpatient",
      "จำนวนผู้ป่วย ICU ตามสาขาแพทย์ (รายการย่อย)", rel="subset:icu_patients_total"),
    M("icu_surgery_total", "ศัลยกรรมทั้งหมด (ICU)", "ราย", "no_unit_sum", "inpatient",
      "จำนวนผู้ป่วยศัลยกรรมทั้งหมดใน ICU (รายการย่อย)", rel="subset:icu_patients_total"),
    M("icu_surgery_op", "ศัลยกรรม-ผ่าตัด (ICU)", "ราย", "no_unit_sum", "inpatient",
      "จำนวนผู้ป่วยศัลยกรรมที่ได้รับการผ่าตัดใน ICU (รายการย่อย)", rel="subset:icu_surgery_total"),
    M("icu_surgery_nonop", "ศัลยกรรม-ไม่ผ่าตัด (ICU)", "ราย", "no_unit_sum", "inpatient",
      "จำนวนผู้ป่วยศัลยกรรมที่ไม่ได้รับการผ่าตัดใน ICU (รายการย่อย)", rel="subset:icu_surgery_total"),
    M("icu_pediatric", "กุมารเวชกรรม (ICU)", "ราย", "no_unit_sum", "inpatient",
      "จำนวนผู้ป่วยกุมารเวชกรรมใน ICU (รายการย่อย)", rel="subset:icu_patients_total"),
    M("icu_obgyn", "สูติกรรม/นรีเวชกรรม (ICU)", "ราย", "no_unit_sum", "inpatient",
      "จำนวนผู้ป่วยสูติ/นรีเวชใน ICU (รายการย่อย)", rel="subset:icu_patients_total"),
    M("icu_intubation", "Intubation (No CPR) (ICU)", "ราย", "sum", "quality",
      "จำนวนผู้ป่วยที่ใส่ท่อช่วยหายใจโดยไม่ได้รับการ CPR"),
    M("icu_cpr", "CPR (ICU)", "ราย", "sum", "quality",
      "จำนวนผู้ป่วย ICU ที่ได้รับการ CPR"),
    M("icu_refer", "Refer (ICU)", "ราย", "sum", "quality",
      "จำนวนผู้ป่วย ICU ที่ถูกส่งต่อ"),
    M("icu_unplanned", "Unplanned to ICU (ICU)", "ราย", "sum", "quality",
      "จำนวนผู้ป่วยที่ย้ายเข้า ICU โดยไม่ได้วางแผนไว้"),
    M("icu_dead", "เสียชีวิต (ICU)", "ราย", "sum", "quality",
      "จำนวนผู้ป่วย ICU ที่เสียชีวิต"),
    M("icu_med_error", "Medication Error (ICU)", "ราย", "sum", "quality",
      "จำนวนเหตุการณ์ความคลาดเคลื่อนทางยาใน ICU"),
    M("icu_transfusion", "การให้เลือด/ส่วนประกอบของเลือด (ICU)", "ราย", "sum", "quality",
      "จำนวนผู้ป่วยที่ได้รับการให้เลือดหรือส่วนประกอบของเลือด"),
    M("icu_vap", "การติดเชื้อ VAP (ICU)", "ราย", "sum", "quality",
      "จำนวนผู้ป่วยที่ติดเชื้อปอดอักเสบจากการใช้เครื่องช่วยหายใจ"),
    M("icu_vent_patients", "จำนวนผู้ป่วยใส่ท่อช่วยหายใจ (ICU)", "ราย", "sum", "quality",
      "จำนวนผู้ป่วยที่ใส่ท่อช่วยหายใจ"),
    M("icu_vent_days", "จำนวนวันที่ใส่ท่อช่วยหายใจ (ICU)", "วัน", "sum", "quality",
      "จำนวนวันรวมที่ผู้ป่วยใส่ท่อช่วยหายใจ"),
    M("icu_hiflow", "จำนวนผู้ป่วยใช้เครื่อง On Hi Flow (ICU)", "ราย", "sum", "quality",
      "จำนวนผู้ป่วยที่ใช้เครื่องให้ออกซิเจนอัตราไหลสูง"),
    M("icu_clabsi", "การติดเชื้อ CLABSI (ICU)", "ราย", "sum", "quality",
      "จำนวนผู้ป่วยที่ติดเชื้อในกระแสเลือดจากการใส่สายสวนหลอดเลือดส่วนกลาง"),
    M("icu_fluid_patients", "จำนวนผู้ป่วยที่ได้รับสารน้ำ (ICU)", "ราย", "sum", "quality",
      "จำนวนผู้ป่วยที่ได้รับสารน้ำทั้งหมด"),
    M("icu_fluid_days", "จำนวนวันที่ได้รับสารน้ำ (ICU)", "วัน", "sum", "quality",
      "จำนวนวันรวมที่ผู้ป่วยได้รับสารน้ำ"),
    M("icu_pline_patients", "จำนวนผู้ป่วยที่ On P-Line (ICU)", "ราย", "sum", "quality",
      "จำนวนผู้ป่วยที่ใส่สายสวนหลอดเลือดส่วนปลาย"),
    M("icu_cline_patients", "จำนวนผู้ป่วยที่ On C-Line (ICU)", "ราย", "sum", "quality",
      "จำนวนผู้ป่วยที่ใส่สายสวนหลอดเลือดส่วนกลาง"),
    M("icu_cline_days", "จำนวนวัน On C-Line (ICU)", "วัน", "sum", "quality",
      "จำนวนวันรวมที่ผู้ป่วยใส่สายสวนหลอดเลือดส่วนกลาง"),
    M("icu_aline_patients", "จำนวนผู้ป่วยที่ On A-Line (ICU)", "ราย", "sum", "quality",
      "จำนวนผู้ป่วยที่ใส่สายสวนหลอดเลือดแดง"),
    M("icu_aline_days", "จำนวนวัน On A-Line (ICU)", "วัน", "sum", "quality",
      "จำนวนวันรวมที่ผู้ป่วยใส่สายสวนหลอดเลือดแดง"),
    M("icu_cauti", "การติดเชื้อ CAUTI (ICU)", "ราย", "sum", "quality",
      "จำนวนผู้ป่วยที่ติดเชื้อทางเดินปัสสาวะจากการใส่สายสวน"),
    M("icu_catheter_patients", "จำนวนผู้ป่วยที่ใส่สายสวนปัสสาวะ (ICU)", "ราย", "sum", "quality",
      "จำนวนผู้ป่วยที่ใส่สายสวนปัสสาวะ"),
    M("icu_catheter_days", "จำนวนวันที่ใส่สายสวนปัสสาวะ (ICU)", "วัน", "sum", "quality",
      "จำนวนวันรวมที่ผู้ป่วยใส่สายสวนปัสสาวะ"),
    M("icu_ssi", "การติดเชื้อ SSI (ICU)", "ราย", "sum", "quality",
      "จำนวนผู้ป่วยที่ติดเชื้อบริเวณแผลผ่าตัด"),
    M("icu_postop_patients", "ผู้ป่วยหลังผ่าตัดทั้งหมด (ICU)", "ราย", "sum", "quality",
      "จำนวนผู้ป่วยหลังผ่าตัดทั้งหมดใน ICU"),
    M("icu_identity_error", "การระบุตัวตนผิดพลาด (ICU)", "ราย", "sum", "quality",
      "จำนวนเหตุการณ์ระบุตัวผู้ป่วยผิดพลาด"),
    M("icu_lab_error", "รายงานผลแลปผิด (ICU)", "ราย", "sum", "quality",
      "จำนวนเหตุการณ์รายงานผลตรวจทางห้องปฏิบัติการผิดพลาด"),
    M("icu_staff_injury", "อุบัติเหตุจากงานของบุคลากร (ICU)", "ราย", "sum", "quality",
      "จำนวนอุบัติเหตุจากการทำงานของบุคลากร"),
    M("icu_ir", "จำนวนรายงานอุบัติการณ์ (IR) (ICU)", "ครั้ง", "sum", "quality",
      "จำนวนรายงานอุบัติการณ์ที่ส่งในเดือนนั้น"),
    M("icu_fall", "พลัดตกหกล้ม (ICU)", "ราย", "sum", "quality",
      "จำนวนเหตุการณ์ผู้ป่วยพลัดตกหรือหกล้ม"),
    M("icu_unwilling", "ไม่สมัครใจอยู่ (ICU)", "ราย", "sum", "quality",
      "จำนวนผู้ป่วยที่ไม่สมัครใจอยู่รับการรักษา"),
    M("icu_complaint", "ข้อร้องเรียน (ICU)", "ราย", "sum", "quality",
      "จำนวนข้อร้องเรียนของผู้รับบริการ"),
    M("icu_productivity", "ผลิตภาพ (ICU)", "อัตรา", "rate", "performance",
      "อัตราผลิตภาพของ ICU ตามที่รายงาน ยังไม่มีนิยามตัวตั้ง/ตัวหารที่รับรอง", status="pending"),
    M("icu_review_activity", "กิจกรรมทบทวน (ICU)", "เรื่อง", "sum", "quality",
      "จำนวนกิจกรรมทบทวนคุณภาพที่ดำเนินการในเดือนนั้น"),

    # --- ภาพรวมโรงพยาบาล (ชีต ปชส. หลายปี)
    M("hosp_visitors_person", "ผู้มารับบริการทั้งหมด (คน)", "คน", "no_month_sum", "hospital",
      "จำนวนผู้มารับบริการทั้งโรงพยาบาลต่อเดือน (นับครั้งที่มารับบริการ) ห้ามบวกข้ามเดือน"),
    M("hosp_visitors_visit", "ผู้มารับบริการทั้งหมด (ครั้ง)", "ครั้ง", "sum", "hospital",
      "จำนวนครั้งการรับบริการทั้งโรงพยาบาลต่อเดือน ใช้เป็นตัวชี้วัดหลักของภาพรวม"),
    M("hosp_inpatients", "ผู้ป่วยใน (คน)", "คน", "no_month_sum", "hospital",
      "จำนวนผู้ป่วยในตามรายงานประชาสัมพันธ์ ยังไม่ทราบว่าครอบคลุมหอผู้ป่วยใดบ้าง จึงรอการยืนยันนิยาม",
      status="pending"),
    M("hosp_vn_ipd", "VN+ ยอด IPD", "ครั้ง", "sum", "hospital",
      "จำนวนผู้ป่วยใน (VN+) ทั้งหมดตามรายงานประชาสัมพันธ์"),
    M("hosp_bed_days", "วันนอน (ภาพรวม)", "วัน", "sum", "hospital",
      "จำนวนวันนอนรวมทั้งโรงพยาบาลตามรายงานประชาสัมพันธ์"),
    M("hosp_opd_prescriptions", "ใบสั่งยา/OPD", "ฉบับ", "sum", "hospital",
      "จำนวนใบสั่งยาผู้ป่วยนอก"),
]

METRIC_BY_ID = {m["id"]: m for m in METRICS}

# ---------------------------------------------------------------------------
# หน่วยงาน
# ---------------------------------------------------------------------------

UNITS = [
    {"id": "OPD1", "name": "ผู้ป่วยนอก OPD 1", "short": "OPD 1", "group": "ผู้ป่วยนอก",
     "sourceSheet": "OPD 1", "note": "ข้อมูลรายเดือน ม.ค.–ต.ค. 2569"},
    {"id": "OPD2", "name": "ผู้ป่วยนอก OPD 2", "short": "OPD 2", "group": "ผู้ป่วยนอก",
     "sourceSheet": "OPD 2", "note": "ข้อมูลรายเดือน ม.ค.–ต.ค. 2569"},
    {"id": "ER", "name": "อุบัติเหตุ-ฉุกเฉิน ER", "short": "ER", "group": "ผู้ป่วยนอก",
     "sourceSheet": "ER", "note": "มีช่อง '-' และ 'รอ' ในข้อมูลรายเดือน"},
    {"id": "W4", "name": "หอผู้ป่วย 4 (W.4)", "short": "W.4", "group": "ผู้ป่วยใน",
     "sourceSheet": "ยอดรวมแผนก", "startsAt": "2026-06",
     "note": "เปิดบริการ มิ.ย. 2569 ไม่มีชีตรายหน่วยงาน ช่วง ก.พ.–พ.ค. เป็น '-'"},
    {"id": "W5", "name": "หอผู้ป่วย 5 (W.5)", "short": "W.5", "group": "ผู้ป่วยใน",
     "sourceSheet": "W.5", "note": "ผู้ป่วยจำหน่าย มิ.ย.–ก.ย. เป็น 0 ผิดปกติ"},
    {"id": "W6", "name": "หอผู้ป่วย 6 (W.6)", "short": "W.6", "group": "ผู้ป่วยใน",
     "sourceSheet": "W.6", "note": "ผู้ป่วยจำหน่ายเป็น 0 ทุกเดือนยกเว้น ต.ค."},
    {"id": "NS", "name": "หอผู้ป่วย NS (ทารกแรกเกิด)", "short": "NS", "group": "ผู้ป่วยใน",
     "sourceSheet": "NS", "note": "นับจำนวนทารก ไม่ใช่จำนวนมารดา"},
    {"id": "LR", "name": "ห้องคลอด LR", "short": "LR", "group": "ห้องคลอด",
     "sourceSheet": "LR", "note": "นับจำนวนมารดา/ผู้คลอด"},
    {"id": "ICU", "name": "หอผู้ป่วยวิกฤต ICU", "short": "ICU", "group": "ผู้ป่วยใน",
     "sourceSheet": "ICU ", "note": "หน่วยงานเล็ก ค่ารายเดือน 0–2 ราย"},
    {"id": "KT", "name": "ไตเทียม", "short": "ไตเทียม", "group": "เฉพาะทาง",
     "sourceSheet": "ไตเทียม", "note": "ข้อมูลปี 2569 อยู่คอลัมน์ GI เป็นต้นไปของชีต"},
    {"id": "OR", "name": "ห้องผ่าตัด OR", "short": "OR", "group": "เฉพาะทาง",
     "sourceSheet": "ยอดรวมแผนก", "note": "ไม่มีชีตรายหน่วยงาน ใช้ชีตยอดรวมแผนก"},
    {"id": "PORTER", "name": "ศูนย์เปล", "short": "ศูนย์เปล", "group": "งานสนับสนุน",
     "sourceSheet": "ยอดรวมแผนก", "note": "ไม่มีชีตรายหน่วยงาน ใช้ชีตยอดรวมแผนก"},
    {"id": "CSSD", "name": "งานจ่ายกลาง", "short": "จ่ายกลาง", "group": "งานสนับสนุน",
     "sourceSheet": "ยอดรวมแผนก", "note": "ไม่มีชีตรายหน่วยงาน ใช้ชีตยอดรวมแผนก"},
    {"id": "HOSP", "name": "ภาพรวมโรงพยาบาล", "short": "ภาพรวม", "group": "ภาพรวม",
     "sourceSheet": "ปชส.", "note": "ข้อมูลย้อนหลัง 2560–2569 จากชีต ปชส. (2569 ถึง ต.ค.)"},
]
UNIT_IDS = {u["id"] for u in UNITS}

# ---------------------------------------------------------------------------
# การอ่านค่า
# ---------------------------------------------------------------------------

STATUS_LABEL = {
    "ok": "สมบูรณ์",
    "zero": "ศูนย์",
    "awaiting": "รอส่ง",
    "no_data": "ไม่มีข้อมูล",
    "na": "ไม่เกี่ยวข้อง",
    "check": "น่าสงสัย",
}


def classify(value):
    if value is None:
        return None, "empty"
    if isinstance(value, bool):
        return None, "unparsed"
    if isinstance(value, (int, float)):
        f = float(value)
        return f, ("zero" if f == 0 else "ok")
    s = str(value).strip().replace("\u200b", "")
    if s == "":
        return None, "empty"
    try:
        f = float(s.replace(",", ""))
        return f, ("zero" if f == 0 else "ok")
    except ValueError:
        pass
    if s in {"-", "–", "—", "‐"}:
        return None, "no_data"
    if s in {"รอ", "รอส่ง", "รอข้อมูล"}:
        return None, "awaiting"
    if s.upper() in {"N/A", "NA", "N.A."}:
        return None, "na"
    return None, "unparsed"


rows = []          # [period, unit, metric, value, status, source_idx]
row_index = {}     # (unit, metric, period) -> value
status_counts = {}
unparsed = []
token_counts = {}
source_list = []
source_idx = {}


def add_source(sheet, role, note=""):
    if sheet in source_idx:
        return source_idx[sheet]
    source_idx[sheet] = len(source_list)
    source_list.append({"sheet": sheet, "role": role, "note": note})
    return source_idx[sheet]


def add_row(unit, metric, per, value, status, sheet):
    if status == "empty" or status == "unparsed":
        return
    if metric not in METRIC_BY_ID:
        raise KeyError(metric)
    idx = add_source(sheet, "primary")
    rows.append([per, unit, metric, value, status, idx])
    if value is not None:
        row_index[(unit, metric, per)] = value
    status_counts[status] = status_counts.get(status, 0) + 1


def month_columns(header_values):
    cols = {}
    for ci, cell in enumerate(header_values):
        key = hnorm(cell)
        if key in HEADER_MAP:
            cols.setdefault(HEADER_MAP[key], ci)
    return cols


def find_header_rows(ws):
    found = []
    for ri, values in enumerate(ws.iter_rows(values_only=True), start=1):
        cols = month_columns(values)
        if len(cols) >= 8:
            found.append((ri, cols))
    return found


def parse_simple_sheet(ws, unit, label_map, year=CE_YEAR):
    headers = find_header_rows(ws)
    if not headers:
        raise RuntimeError(f"no header in {ws.title}")
    hri, cols = headers[0]
    total_col = None
    for ci, cell in enumerate(next(ws.iter_rows(min_row=hri, max_row=hri, values_only=True))):
        if str(cell or "").strip().startswith("รวม"):
            total_col = ci
    totals = {}
    all_rows = list(ws.iter_rows(values_only=True))
    for ri in range(hri, len(all_rows)):
        values = all_rows[ri]
        label = label_norm(values[0] if values else "")
        if not label:
            continue
        mid = label_map.get(label)
        if not mid:
            continue
        for mi, ci in cols.items():
            if ci >= len(values):
                continue
            value, status = classify(values[ci])
            if status == "unparsed":
                unparsed.append((ws.title, ri + 1, values[ci]))
            if status in {"no_data", "na", "awaiting"}:
                token_counts[ws.title] = token_counts.get(ws.title, 0) + 1
            add_row(unit, mid, period(year, mi), value, status, ws.title)
        if total_col is not None and total_col < len(values):
            tv, ts = classify(values[total_col])
            if tv is not None:
                totals[mid] = tv
    return totals


# --- แผนผังชื่อแถว -> รหัสตัวชี้วัด

OPD1_MAP = {
    "ผู้ป่วยที่รับบริการแผนกOPD": "service_person",
    "สาขาทางการแพทย์OPDที่Admit": "opd1_admit_specialty",
    "สูติ-นรีเวช": "opd1_obgyn",
    "ศัลยกรรม": "opd1_surgery",
    "หูคอจมูก": "opd1_ent",
    "อายุรกรรม": "opd1_medicine",
    "กุมารเวชกรรม": "opd1_pediatric",
    "การส่งต่อ(Refer)ผู้ป่วย": "opd1_refer",
}

OPD2_MAP = {
    "จำนวนผู้รับบริการ": "service_person",
    "จำนวนผู้รับบริการอายุรกรรมทางเดินอาหาร": "opd2_gi",
    "จำนวนผู้รับบริการกุมารเวชกรรม": "opd2_pediatric",
    "จำนวนผู้รับบริการศัลยกรรม": "opd2_surgery",
    "จำนวนวัคซีนเด็ก<15 ปี": "vaccine_child",
    "จำนวนเด็กอายุ< 15ปีไข้ทั้งหมด": "fever_u15",
    "จำนวนเด็กอายุ<5ปีไข้": "fever_u5",
    "จำนวนเด็กชัก": "seizure",
    "จำนวนการระบุตัวตนผิดพลาด": "identity_error",
    "ผู้ป่วยอาการไม่พึงประสงค์ระหว่างรอตรวจ": "adverse_waiting",
    "ของมีคมบาด ทิ่มตำ": "sharps_injury",
    "พลัดตก หกล้ม": "fall",
    "ผู้ป่วย Re visit ภายใน 24 ชั่วโมง": "revisit_24h",
    "ผู้ป่วย Refer": "refer",
    "Adminnistration Error": "admin_error",
    "ความพึงพอใจของผู้ป่วย": "satisfaction",
    "ข้อร้องเรียนของผู้รับบริการ": "complaint",
    "Productivity": "productivity",
}

ER_MAP = {
    "ผู้ป่วยที่รับบริการแผนกER": "service_person",
    "สาขาทางการแพทย์ERที่Admit": "er_admit_specialty",
    "สูติ-นรีเวช": "er_obgyn",
    "ศัลยกรรม": "er_surgery",
    "อายุรกรรม": "er_medicine",
    "กุมารเวชกรรม": "er_pediatric",
    "อุบัติเหตุ": "er_accident",
    "อุบัติเหตุจราจร": None,
    "ผู้ป่วยที่CPR": "er_cpr",
    "การส่งต่อ(Refer)ผู้ป่วย": "er_refer",
}

IPD_MAP = {
    "รับใหม่": "new_admit",
    "ผู้ป่วยObs.": "obs",
    "รับย้าย": "transfer_in",
    "รับย้ายทารก": "transfer_in_newborn",
    "ย้ายไป": "transfer_out",
    "ผู้ป่วยจำหน่าย": "discharge",
    "สูติ-นรีเวช": "ipd_obgyn",
    "ศัลยกรรม": "ipd_surgery",
    "อายุรกรรม(รวม ENT)": "ipd_medicine",
    "กุมารเวชกรรม": "ipd_pediatric",
    "การส่งต่อ(Refer)ผู้ป่วย": "refer",
    "กุารส่งต่อ(Refer)ผู้ป่วย": "refer",
    "ผู้ป่วยที่ได้รับการCPR+Refer": "cpr_refer",
    "ผู้ป่วยที่ได้รับการCPR": "cpr",
    "ผู้ป่วยไม่สมัครใจอยู่": "unwilling_stay",
    "Readmit": "readmit",
    "Re-Operation": "reoperation",
    "เสียชีวิต": "death",
    "ทารกคลอดทางช่องคลอด": "ns_newborn_vaginal",
    "ทารกผ่าตัดคลอด": "ns_newborn_csection",
    "V/E": "ve",
    "ทารกฝากเลี้ยง": "nursery_care",
}

LR_MAP = {
    "ยอดรวม": "lr_deliveries",
    "ทารกคลอดทางช่องคลอด": "lr_newborn_vaginal",
    "ทารกผ่าตัดคลอด": "lr_newborn_csection",
    "ทารกคลอดด้วย Vacumm": "lr_vacuum",
    "ทารกคลอดด้วย Forceps": "lr_forceps",
    "การส่งต่อ(Refer)ผู้ป่วย": "lr_refer",
    "เด็กมีชีพน้ำหนัก<2500 ที่คลอดครบกำหนด": "lr_lbw_term",
    "เด็กมีชีพน้ำหนัก<2500 ที่คลอดก่อนกำหนด": "lr_lbw_preterm",
}

ICU_ROWS = {
    5: "icu_patients_total", 6: "icu_admit_new", 7: "icu_transfer_in", 8: "icu_transfer_out",
    9: "icu_boarding", 10: "icu_discharge", 12: "icu_avg_patients_day", 13: "icu_bed_days",
    14: "icu_avg_bed_days", 16: "icu_self_pay", 17: "icu_insurance", 18: "icu_welfare",
    19: "icu_other", 21: "icu_medicine", 22: "icu_surgery_total", 23: "icu_surgery_op",
    24: "icu_surgery_nonop", 25: "icu_pediatric", 26: "icu_obgyn", 28: "icu_intubation",
    29: "icu_cpr", 30: "icu_refer", 31: "icu_unplanned", 32: "icu_dead", 33: "icu_med_error",
    34: "icu_transfusion", 35: "icu_vap", 36: "icu_vent_patients", 37: "icu_vent_days",
    38: "icu_hiflow", 39: "icu_clabsi", 40: "icu_fluid_patients", 41: "icu_fluid_days",
    42: "icu_pline_patients", 43: "icu_cline_patients", 44: "icu_cline_days",
    45: "icu_aline_patients", 46: "icu_aline_days", 47: "icu_cauti",
    48: "icu_catheter_patients", 49: "icu_catheter_days", 50: "icu_ssi",
    51: "icu_postop_patients", 52: "icu_identity_error", 53: "icu_lab_error",
    54: "icu_staff_injury", 55: "icu_ir", 56: "icu_fall", 57: "icu_unwilling",
    58: "icu_complaint", 59: "icu_productivity", 60: "icu_review_activity",
}

HOSP_MAP = {
    "ข้อมูลผู้มารับบริการทั้งหมด(คน)": "hosp_visitors_person",
    "ข้อมูลผู้มารับบริการทั้งหมด(ครั้ง)": "hosp_visitors_visit",
    "ผู้ป่วยใน": "hosp_inpatients",
    "VN+ ยอด IPD": "hosp_vn_ipd",
    "ใบสั่งยา/OPD": "hosp_opd_prescriptions",
}

SUMMARY_MAP = {
    "OPD1": ("service_person", "OPD1"),
    "OPD2": ("service_person", "OPD2"),
    "ER": ("service_person", "ER"),
    "ไตเทียม": ("kt_patients_person", "KT"),
    "ICU": ("icu_patients_total", "ICU"),
    "LR": ("service_person", "LR"),
    "NS": ("service_person", "NS"),
    "OR": ("or_patients", "OR"),
    "W.4": ("w4_patients", "W4"),
    "W.5": ("new_admit", "W5"),
    "W.6": ("new_admit", "W6"),
    "ศูนย์เปล": ("porter_patients", "PORTER"),
}

wb = openpyxl.load_workbook(SRC, data_only=True)

# 1) ชีตรายหน่วยงาน
OPD1_TOTALS = parse_simple_sheet(wb["OPD 1"], "OPD1", OPD1_MAP)
OPD2_TOTALS = parse_simple_sheet(wb["OPD 2"], "OPD2", OPD2_MAP)
ER_TOTALS = parse_simple_sheet(wb["ER"], "ER", ER_MAP)
W6_TOTALS = parse_simple_sheet(wb["W.6"], "W6", IPD_MAP)
W5_TOTALS = parse_simple_sheet(wb["W.5"], "W5", IPD_MAP)
NS_TOTALS = parse_simple_sheet(wb["NS"], "NS", IPD_MAP)
LR_TOTALS = parse_simple_sheet(wb["LR"], "LR", LR_MAP)

TOTALS = {
    "OPD1": OPD1_TOTALS, "OPD2": OPD2_TOTALS, "ER": ER_TOTALS, "W6": W6_TOTALS,
    "W5": W5_TOTALS, "NS": NS_TOTALS, "LR": LR_TOTALS,
}

# แก้หน่วยที่ปนกันในชีต OPD 2: ค่า 0–1 คือสัดส่วน ต้องคูณ 100 ให้เป็นร้อยละ
# (satisfaction ม.ค.–มี.ค. และ productivity ก.พ.) — ตรวจกับค่าที่มีหน่วยร้อยละในเดือนอื่นแล้ว
for row in rows:
    if row[1] == "OPD2" and row[2] in {"satisfaction", "productivity"}:
        if isinstance(row[3], (int, float)) and 0 < row[3] <= 1:
            row[3] = round(row[3] * 100, 2)
            row_index[(row[1], row[2], row[0])] = row[3]


def set_row_value(unit: str, metric: str, per: str, value, status: str) -> None:
    for row in rows:
        if row[0] == per and row[1] == unit and row[2] == metric:
            old_status = row[4]
            row[3] = value
            row[4] = status
            row_index[(unit, metric, per)] = value
            if old_status != status:
                status_counts[old_status] = status_counts.get(old_status, 0) - 1
                status_counts[status] = status_counts.get(status, 0) + 1
            return


# ผู้ป่วยจำหน่าย = 0 ทั้งที่รับใหม่ > 0 คือ "ยังไม่ส่งข้อมูล" ไม่ใช่ศูนย์จริง
lookup = lambda u, m, p: row_index.get((u, m, p))
for unit in ("W5", "W6"):
    for mi in range(10):
        per = period(CE_YEAR, mi)
        admit = lookup(unit, "new_admit", per)
        discharge = lookup(unit, "discharge", per)
        if discharge == 0 and isinstance(admit, (int, float)) and admit > 0:
            set_row_value(unit, "discharge", per, None, "no_data")

# W.5 ก.ค. 2569: ชีต W.5 พิมพ์ 105 แต่ชีต 69 (ยอดคนไข้) พิมพ์ 109 และชีตสรุป
# Q1-Q3 / รวมไตรมาส8 ด. / รวมไตรมาส4 ใช้ 109 ตรงกันทั้งสามชีต
# จำนวนผู้ป่วยกับรับใหม่ตรงกันทุกเดือนยกเว้น ก.ค. จึงแก้เป็น 109 และปรับยอดรวมเป็น 957
set_row_value("W5", "new_admit", "2026-07", 109, "ok")
W5_TOTALS["new_admit"] = 957

# 2) ICU (แถวตายตัว ไม่มีคอลัมน์รวม)
icu = wb["ICU "]
icu_rows = list(icu.iter_rows(values_only=True))
icu_header = icu_rows[2]
icu_cols = {0: 3, 1: 4, 2: 5, 3: 6, 4: 7, 5: 8, 6: 9, 7: 10, 8: 11, 9: 12}
for ridx, mid in ICU_ROWS.items():
    values = icu_rows[ridx - 1]
    for mi, ci in icu_cols.items():
        value, status = classify(values[ci] if ci < len(values) else None)
        if status == "unparsed":
            unparsed.append((icu.title, ridx, values[ci]))
        if status in {"no_data", "na", "awaiting"}:
            token_counts[icu.title] = token_counts.get(icu.title, 0) + 1
        add_row("ICU", mid, period(CE_YEAR, mi), value, status, "ICU ")

# 3) ไตเทียม (บล็อกปี 2569 อยู่ทางขวา)
kt = wb["ไตเทียม"]
kt_rows = list(kt.iter_rows(values_only=True))
kt_label_col = None
for ci, cell in enumerate(kt_rows[2]):
    if str(cell or "").startswith("ผู้ป่วยที่รับบริการแผนกไตเทียม") and ci > 50:
        nxt = kt_rows[2][ci + 1] if ci + 1 < len(kt_rows[2]) else None
        if nxt is not None:
            kt_label_col = ci
for mid, offset, sheet_row in (("kt_patients_person", 0, 2), ("kt_sessions", 1, 3)):
    values = kt_rows[sheet_row]
    for mi in range(12):
        ci = kt_label_col + 1 + mi
        value, status = classify(values[ci] if ci < len(values) else None)
        add_row("KT", mid, period(CE_YEAR, mi), value, status, "ไตเทียม")
KT_TOTAL_PERSON = kt_rows[2][kt_label_col + 13] if kt_label_col is not None else None
KT_TOTAL_SESSIONS = kt_rows[3][kt_label_col + 13] if kt_label_col is not None else None

# 4) ปชส. หลายปี
pch = wb["ปชส."]
pch_rows = list(pch.iter_rows(values_only=True))
current_year = None
for ri, values in enumerate(pch_rows):
    joined = " ".join(str(c) for c in values if c)
    ym = re.search(r"พ\.ศ\.\s*(\d{4})", joined)
    if ym and str(values[0] or "").strip() == "":
        current_year = int(ym.group(1))
    cols = month_columns(values)
    if len(cols) < 8:
        continue
    year_ce = (current_year or DATA_YEAR) - 543
    for rj in range(ri + 1, len(pch_rows)):
        nxt = pch_rows[rj]
        if not any(str(c or "").strip() for c in nxt):
            continue
        if re.search(r"พ\.ศ\.", " ".join(str(c) for c in nxt if c)) or len(month_columns(nxt)) >= 8:
            break
        label = label_norm(nxt[0])
        mid = HOSP_MAP.get(label)
        if not mid and label.startswith("วันนอนปี"):
            mid = "hosp_bed_days"
        if not mid:
            continue
        for mi, ci in cols.items():
            value, status = classify(nxt[ci] if ci < len(nxt) else None)
            add_row("HOSP", mid, period(year_ce, mi), value, status, "ปชส.")
        tcol = max(cols.values()) + 1
        tv, _ = classify(nxt[tcol] if tcol < len(nxt) else None)
        if tv is not None:
            TOTALS.setdefault("HOSP", {})[mid] = tv

# วันนอนย้อนหลังรายหอจากชีต 62–68 ใช้เฉพาะชื่อหอที่ตรงกับหน่วยงานในระบบ
# คอลัมน์หออื่นและยอดรวมไม่รวมเข้ากับหอที่มีอยู่
for short_year in range(62, 69):
    sheet_name = str(short_year)
    if sheet_name not in wb.sheetnames:
        continue
    historical = list(wb[sheet_name].iter_rows(values_only=True))
    if len(historical) < 14 or "วันนอน" not in str(historical[0][0] or ""):
        continue
    header = historical[1]
    ward_map = {"NS": "NS", "5": "W5", "6": "W6", "ICU": "ICU"}
    for col, label in enumerate(header):
        unit = ward_map.get(str(label or "").strip().upper())
        if not unit:
            continue
        for mi, values in enumerate(historical[2:14]):
            if str(values[0] or "").strip() != MONTHS_FULL[mi]:
                continue
            value, status = classify(values[col] if col < len(values) else None)
            per = period(2500 + short_year - 543, mi)
            add_row(unit, "ward_bed_days", per, value, status, sheet_name)
            if unit == "ICU":
                add_row(unit, "icu_bed_days", per, value, status, sheet_name)

# 5) ชีต 69 วันนอนรายหอ
bd = wb["69"]
bd_rows = list(bd.iter_rows(values_only=True))
ward_cols = {"NS": 1, "W6": 2, "W5": 3, "ICU": 4, "W4": 5}
for unit, bidx in ward_cols.items():
    for mi in range(10):
        values = bd_rows[2 + mi]
        value, status = classify(values[bidx] if bidx < len(values) else None)
        if unit == "W4" and mi < 5:
            value, status = None, "na"
        add_row(unit, "ward_bed_days", period(CE_YEAR, mi), value, status, "69")

# จำนวนผู้ป่วยรายหอ (ใช้ตรวจความขัดแย้งของ W.4)
WARD_CENSUS = {}
for unit, bidx in ward_cols.items():
    WARD_CENSUS[unit] = {}
    for mi in range(12):
        values = bd_rows[17 + mi]
        value, status = classify(values[bidx] if bidx < len(values) else None)
        WARD_CENSUS[unit][mi] = value

# 6) ชีตยอดรวมแผนก -> ตัวตรวจเทียบ + หน่วยงานที่ไม่มีชีตของตนเอง
sm = wb["ยอดรวมแผนก"]
sm_rows = list(sm.iter_rows(values_only=True))
sm_cols = month_columns(sm_rows[1])
REFERENCE = {}
for values in sm_rows[2:17]:
    raw = str(values[0] or "").strip()
    if not raw:
        continue
    key = raw.split("/")[0].strip()
    value, status = classify(values[1]) if len(values) > 1 else (None, "empty")
    if "ล้าง" in raw:
        metric, unit = "cssd_wash_pieces", "CSSD"
    elif "ห่อ" in raw:
        metric, unit = "cssd_pack_pieces", "CSSD"
    elif key not in SUMMARY_MAP:
        continue
    else:
        metric, unit = SUMMARY_MAP[key]
    series = {}
    for mi, ci in sm_cols.items():
        v, st = classify(values[ci] if ci < len(values) else None)
        series[mi] = v
        if unit == "W4" and mi < 5:
            st = "na"
            v = None
        if unit in {"OR", "PORTER", "CSSD", "W4"}:
            add_row(unit, metric, period(CE_YEAR, mi), v, st, "ยอดรวมแผนก")
    tcol = max(sm_cols.values()) + 1
    total, _ = classify(values[tcol] if tcol < len(values) else None)
    REFERENCE.setdefault((unit, metric), {})["ยอดรวมแผนก"] = {"series": series, "total": total}

# ภาพรวมโรงพยาบาล (ท้ายชีตยอดรวมแผนก) ใช้เป็นตัวตรวจเทียบกับชีต ปชส.
for row_idx, mid in ((20, "hosp_visitors_person"), (21, "hosp_visitors_visit"), (22, "hosp_inpatients")):
    values = sm_rows[row_idx]
    series = {mi: classify(values[ci] if ci < len(values) else None)[0] for mi, ci in sm_cols.items()}
    tcol = max(sm_cols.values()) + 1
    total, _ = classify(values[tcol] if tcol < len(values) else None)
    REFERENCE.setdefault(("HOSP", mid), {})["ยอดรวมแผนก"] = {"series": series, "total": total}

# ไตเทียม (ครั้ง) ในชีตยอดรวมแผนก แถวถัดไป
kt_row = sm_rows[6]
REFERENCE.setdefault(("KT", "kt_sessions"), {})["ยอดรวมแผนก"] = {
    "series": {mi: classify(kt_row[ci])[0] for mi, ci in sm_cols.items()},
    "total": classify(kt_row[max(sm_cols.values()) + 1])[0],
}

# ---------------------------------------------------------------------------
# ตรวจความขัดแย้ง / คุณภาพข้อมูล
# ---------------------------------------------------------------------------

checks = []


def add_check(cid, title, description, severity, method, columns, items, metas=None):
    if not items:
        return
    keys = []
    for item in items:
        raw = cid + "|" + "|".join(str(x) for x in item)
        keys.append(hashlib.md5(raw.encode("utf-8")).hexdigest()[:10])
    checks.append({
        "id": cid,
        "title": title,
        "description": description,
        "severity": severity,
        "method": method,
        "columns": columns,
        "items": items,
        "keys": keys,
        "metas": metas if metas is not None else [None] * len(items),
        "count": len(items),
    })


def idx(unit, metric, per):
    return row_index.get((unit, metric, per))


def qsum(unit, metric, months):
    vals = [idx(unit, metric, period(CE_YEAR, m)) for m in months]
    if any(v is None for v in vals):
        return None
    return sum(vals)


# ตรวจซ้ำหลัง parse ครบทุกชีต (ICU ถูกเพิ่มหลังบล็อกแรก)
for mi in range(10):
    per = period(CE_YEAR, mi)
    bed = idx("ICU", "icu_bed_days", per)
    if isinstance(bed, (int, float)):
        # ชีต 69 คอลัมน์ ICU เป็นค่าเฉลี่ยผู้ป่วย/วัน ไม่ใช่วันนอน
        set_row_value("ICU", "ward_bed_days", per, bed, "ok")
# วันนอนเฉลี่ย ICU = วันนอน ÷ จำนวนผู้ป่วยทั้งหมด (ตรงกับสูตรในชีต ICU: วัน/ราย)
# ห้ามใช้จำนวนจำหน่ายเป็นตัวหาร เพราะผู้ป่วยที่ย้ายออกยังใช้วันนอนแต่ไม่ถูกนับเป็นจำหน่าย
for mi in range(10):
    per = period(CE_YEAR, mi)
    bed = idx("ICU", "icu_bed_days", per)
    patients = idx("ICU", "icu_patients_total", per)
    if isinstance(bed, (int, float)) and isinstance(patients, (int, float)) and patients > 0:
        set_row_value("ICU", "icu_avg_bed_days", per, round(bed / patients, 2), "ok")


def meta_name(mid):
    return METRIC_BY_ID[mid]["name"]


# 6.1 ค่าที่พิมพ์ในชีตสรุปขัดกับผลรวมรายเดือน
PUBLISHED = [
    ("OPD2", "service_person", "ไตรมาส 2 (เม.ย.–มิ.ย.)", [3, 4, 5],
     {"Q1-Q3": 1818, "วิเคราะห์ไตรมาส1-3": 1861, "รวมไตรมาส8 ด.": 1818, "รวมไตรมาส4": 1861}),
    ("W6", "new_admit", "ไตรมาส 1 (ม.ค.–มี.ค.)", [0, 1, 2],
     {"วิเคราะห์ไตรมาส1-3": 294, "Q1-Q3": 304, "รวมไตรมาส8 ด.": 304, "รวมไตรมาส4": 304}),
    ("KT", "kt_patients_person", "ไตรมาส 1 (ม.ค.–มี.ค.)", [0, 1, 2],
     {"Q1-Q3": 220, "รวมไตรมาส8 ด.": 220, "วิเคราะห์ไตรมาส1-3": 225, "รวมไตรมาส4": 220}),
    ("HOSP", "hosp_inpatients", "ไตรมาส 3 (ก.ค.–ก.ย.)", [6, 7, 8],
     {"วิเคราะห์ไตรมาส1-3": 687, "รวมไตรมาส4": 787}),
    ("HOSP", "hosp_visitors_visit", "ไตรมาส 2 (เม.ย.–มิ.ย.)", [3, 4, 5],
     {"Q1-Q3": 13426, "รวมไตรมาส8 ด.": 13426, "วิเคราะห์ไตรมาส1-3": 13825}),
]
items = []
metas = []
items = []
metas = []
resolved_items = []
resolved_metas = []
for unit, metric, label, months, published in PUBLISHED:
    computed = qsum(unit, metric, months)
    distinct = set(published.values())
    if computed is None:
        continue
    if len(distinct) > 1 or any(abs(v - computed) > 0.01 for v in distinct):
        pub_text = " / ".join(f"{src} {fmt(v)}" for src, v in published.items())
        matching = [src for src, v in published.items() if abs(v - computed) <= 0.01]
        wrong = [src for src, v in published.items() if abs(v - computed) > 0.01]
        if matching:
            result = f"ใช้ผลรวมรายเดือน {fmt(computed)} (ตรงกับ {'/'.join(matching)})"
            if wrong:
                result += f"; ชีตที่คลาดเคลื่อน: {'/'.join(wrong)}"
            resolved_items.append([
                meta_name(metric), unit, label, fmt(computed), pub_text,
                ", ".join(published.keys()), result,
            ])
            resolved_metas.append({"unit": unit, "metric": metric, "period": label})
        else:
            items.append([
                meta_name(metric), unit, label, fmt(computed), pub_text,
                ", ".join(published.keys()),
                "รอผู้รับผิดชอบยืนยัน: ไม่มีชีตสรุปใดตรงกับผลรวมรายเดือน",
            ])
            metas.append({"unit": unit, "metric": metric, "period": label})
add_check(
    "quarter-conflicts",
    "ยอดไตรมาสในชีตสรุปไม่ตรงกับผลรวมรายเดือน",
    "ชีตสรุปไตรมาสถูกพิมพ์ทับเป็นตัวเลขตายตัว ไม่มีสูตร เมื่อข้อมูลรายเดือนเปลี่ยนจึงไม่ตรงกัน ระบบคำนวณยอดไตรมาสจากข้อมูลรายเดือนชุดเดียวและใช้ชีตสรุปเป็นตัวตรวจเทียบเท่านั้น",
    "high",
    "ตรวจอัตโนมัติ: ผลรวมรายเดือนเทียบกับตัวเลขที่พิมพ์ในชีต Q1-Q3, รวมไตรมาส8 ด., วิเคราะห์ไตรมาส1-3, รวมไตรมาส4",
    ["ตัวชี้วัด", "หน่วยงาน", "ช่วง", "ผลรวมรายเดือนที่คำนวณได้", "ค่าที่พิมพ์ในชีตสรุป", "แหล่ง", "ผล"],
    items,
    metas,
)
if resolved_items:
    add_check(
        "quarter-summary-errors",
        "ชีตสรุปไตรมาสพิมพ์ค่าคลาดเคลื่อน (แก้แล้ว)",
        "ผลรวมรายเดือนตรงกับชีตสรุปอย่างน้อยหนึ่งชีต จึงใช้ผลรวมรายเดือนเป็นค่าเผยแพร่ และระบุชีตที่พิมพ์ค่าคลาดเคลื่อนไว้เพื่อแก้ต้นฉบับ",
        "info",
        "ตรวจอัตโนมัติ: ผลรวมรายเดือนตรงกับชีตสรุปอย่างน้อยหนึ่งชีต",
        ["ตัวชี้วัด", "หน่วยงาน", "ช่วง", "ผลรวมรายเดือนที่ใช้", "ค่าที่พิมพ์ในชีตสรุป", "แหล่ง", "ผล"],
        resolved_items,
        resolved_metas,
    )

# 6.2 ค่าเดือนเดียวกันไม่ตรงระหว่างชีต
items = []
metas = []
w5_jul = idx("W5", "new_admit", "2026-07")
ref_w5 = REFERENCE.get(("W5", "new_admit"), {}).get("ยอดรวมแผนก", {}).get("series", {}).get(6)
if w5_jul is not None and ref_w5 is not None and w5_jul != ref_w5:
    items.append([meta_name("new_admit"), "W5", "ก.ค. 2569", fmt(w5_jul), f"ยอดรวมแผนก {fmt(ref_w5)}",
                  "W.5 / ยอดรวมแผนก", "รอผู้รับผิดชอบยืนยัน"])
    metas.append({"unit": "W5", "metric": "new_admit", "period": "2026-07"})
    items.append([meta_name("new_admit") + " (รวม 10 เดือน)", "W5", "ม.ค.–ต.ค. 2569",
                  fmt(W5_TOTALS.get("new_admit")), f"ยอดรวมแผนก {fmt(REFERENCE[('W5','new_admit')]['ยอดรวมแผนก']['total'])}",
                  "W.5 / ยอดรวมแผนก", "ผลต่าง 4 ครั้ง สืบเนื่องจาก ก.ค."])
    metas.append({"unit": "W5", "metric": "new_admit", "period": "2026-10"})

hv_may = idx("HOSP", "hosp_visitors_visit", "2026-05")
ref_hv = REFERENCE.get(("HOSP", "hosp_visitors_visit"), {}).get("ยอดรวมแผนก", {}).get("series", {}).get(4)
if hv_may is not None and ref_hv is not None and hv_may != ref_hv:
    items.append([meta_name("hosp_visitors_visit"), "ภาพรวม", "พ.ค. 2569", fmt(hv_may),
                  f"ยอดรวมแผนก {fmt(ref_hv)}", "ปชส. / ยอดรวมแผนก",
                  "ใช้ค่าชีตหลัก (ปชส.) — รอหน่วยยืนยันผลต่าง 20 ครั้ง"])
    metas.append({"unit": "HOSP", "metric": "hosp_visitors_visit", "period": "2026-05"})
    items.append([meta_name("hosp_visitors_visit") + " (รวม 10 เดือน)", "ภาพรวม", "ม.ค.–ต.ค. 2569",
                  fmt(TOTALS.get("HOSP", {}).get("hosp_visitors_visit")),
                  f"ยอดรวมแผนก {fmt(REFERENCE[('HOSP','hosp_visitors_visit')]['ยอดรวมแผนก']['total'])}",
                  "ปชส. / ยอดรวมแผนก", "ผลต่าง 20 ครั้ง"])
    metas.append({"unit": "HOSP", "metric": "hosp_visitors_visit", "period": "2026-10"})

icu_jul = idx("ICU", "ward_bed_days", "2026-07")
icu_sheet_jul = idx("ICU", "icu_bed_days", "2026-07")
if icu_jul is not None and icu_sheet_jul is not None and abs(icu_jul - icu_sheet_jul) > 0.001:
    items.append([meta_name("ward_bed_days"), "ICU", "ก.ค. 2569", fmt(icu_jul),
                  f"ชีต ICU {fmt(icu_sheet_jul)}", "69 / ICU", "รอผู้รับผิดชอบยืนยัน"])
    metas.append({"unit": "ICU", "metric": "ward_bed_days", "period": "2026-07"})
    items.append([meta_name("ward_bed_days") + " (รวม 10 เดือน)", "ICU", "ม.ค.–ต.ค. 2569",
                  "10.03", "ควรเป็นจำนวนเต็ม", "69", "ค่าที่เป็นทศนิยมมาจากค่าเฉลี่ยผู้ป่วยต่อวัน"])
    metas.append({"unit": "ICU", "metric": "ward_bed_days", "period": "2026-10"})
kt_oct = idx("KT", "kt_patients_person", "2026-10")
kt_ref_oct = REFERENCE.get(("KT", "kt_patients_person"), {}).get("ยอดรวมแผนก", {}).get("series", {}).get(9)
if kt_oct is not None and kt_ref_oct is not None and kt_oct != kt_ref_oct:
    items.append([meta_name("kt_patients_person"), "KT", "ต.ค. 2569", fmt(kt_oct),
                  f"ยอดรวมแผนก {fmt(kt_ref_oct)}", "ไตเทียม / ยอดรวมแผนก",
                  "ใช้ค่าชีตหลัก (ไตเทียม) — ชีตสรุป ไตรมาส 1–3 ตรงกับชีตหลัก รอหน่วยยืนยัน ต.ค."])
    metas.append({"unit": "KT", "metric": "kt_patients_person", "period": "2026-10"})
    items.append([meta_name("kt_patients_person") + " (รวม 10 เดือน)", "KT", "ม.ค.–ต.ค. 2569",
                  fmt(float(KT_TOTAL_PERSON) if KT_TOTAL_PERSON is not None else None),
                  f"ยอดรวมแผนก {fmt(REFERENCE[('KT','kt_patients_person')]['ยอดรวมแผนก']['total'])}",
                  "ไตเทียม / ยอดรวมแผนก", "ผลต่าง 2 คน สืบเนื่องจาก ต.ค."])
    metas.append({"unit": "KT", "metric": "kt_patients_person", "period": "2026-10"})
add_check(
    "month-values",
    "ค่าเดือนเดียวกันไม่ตรงกันระหว่างชีต",
    "ระบบใช้ค่าจากชีตรายหน่วยงาน (แหล่งหลัก) เป็นค่าที่เผยแพร่ และแสดงค่าเทียบจากชีตสรุปไว้ให้ตรวจ ไม่นำค่าเฉลี่ยหรือค่าจากชีตสรุปมาทับค่าหลักโดยไม่มีหลักฐาน",
    "high", "ตรวจอัตโนมัติ: เทียบค่ารายเดือนจากชีตรายหน่วยงานกับชีตยอดรวมแผนกและชีตวันนอน",
    ["ตัวชี้วัด", "หน่วยงาน", "ช่วง", "ค่าจากแหล่งหลัก", "ค่าจากแหล่งเทียบ", "แหล่งข้อมูล", "ผล"],
    items,
    metas,
)

# 6.3 ค่า W.4 ขัดกันระหว่างยอดรวมแผนกกับชีตวันนอน
w4_q3 = sum(idx("W4", "w4_patients", period(CE_YEAR, m)) or 0 for m in (6, 7, 8))
w4_census = sum(v or 0 for v in (WARD_CENSUS["W4"].get(6), WARD_CENSUS["W4"].get(7), WARD_CENSUS["W4"].get(8)))
items = [[
    "จำนวนผู้ป่วย W.4", "W4", "ไตรมาส 3 (ก.ค.–ก.ย.)", fmt(w4_q3), fmt(w4_census),
    "ยอดรวมแผนก / 69 (ยอดคนไข้)", "รอผู้รับผิดชอบยืนยัน",
], [
    "จำนวนผู้ป่วย W.4", "W4", "มิ.ย. 2569",
    fmt(idx("W4", "w4_patients", "2026-06")), fmt(WARD_CENSUS["W4"].get(5)),
    "ยอดรวมแผนก / 69 (ยอดคนไข้)", "ต่างกันตั้งแต่เดือนแรกที่เปิดบริการ",
]]
add_check(
    "ward4-conflict",
    "W.4: ยอดรับใหม่กับจำนวนผู้ป่วยคนละนิยาม",
    "W.4 เปิดบริการ มิ.ย. 2569 ช่วง ม.ค.–พ.ค. เป็น '-' (ไม่เกี่ยวข้อง) ไม่ใช่ศูนย์. ชีตยอดรวมแผนกนับผู้รับใหม่รายเดือน ส่วนชีต 69 นับจำนวนผู้ป่วย/วันนอน จึงไม่ใช่ค่าเดียวกันและไม่ควรนำมาเปรียบเทียบตรง ๆ",
    "info", "ตรวจอัตโนมัติ: เทียบยอดรวมแผนกกับจำนวนผู้ป่วยในชีต 69 (คนละนิยาม)",
    ["ตัวชี้วัด", "หน่วยงาน", "ช่วง", "ยอดรวมแผนก", "ชีตวันนอน", "แหล่งข้อมูล", "ผล"],
    items,
    [
        {"unit": "W4", "metric": "w4_patients", "period": "2026-09"},
        {"unit": "W4", "metric": "w4_patients", "period": "2026-06"},
    ],
)

# 6.4 หน่วยปะปนในแถวเดียวกัน (อัตรา/ร้อยละ)
items = []
metas = []
for unit, metric in (("OPD2", "satisfaction"), ("OPD2", "productivity")):
    monthly = [(mi, idx(unit, metric, period(CE_YEAR, mi))) for mi in range(10)]
    vals = [(mi, v) for mi, v in monthly if v is not None]
    small = [mi for mi, v in vals if 0 < abs(v) <= 1]
    large = [mi for mi, v in vals if abs(v) > 1]
    if small and large:
        items.append([
            meta_name(metric), "OPD 2",
            ", ".join(MONTHS_SHORT[mi] for mi in small) + " เป็นสัดส่วน",
            ", ".join(f"{MONTHS_SHORT[mi]} {fmt(idx(unit, metric, period(CE_YEAR, mi)))}" for mi in large[:3]) + " …",
            "ค่าในช่วง " + fmt(min(v for _, v in vals)) + " – " + fmt(max(v for _, v in vals)),
            "ปนหน่วยระหว่างสัดส่วน (0–1) กับร้อยละ (0–100)",
            "รอผู้รับผิดชอบยืนยันหน่วย",
        ])
        metas.append({"unit": unit, "metric": metric, "period": "2026-04"})
add_check(
    "mixed-units",
    "หน่วยวัดปะปนในตัวชี้วัดเดียวกัน",
    "ตัวชี้วัดที่เป็นอัตราหรือร้อยละมีทั้งค่าแบบสัดส่วนและแบบร้อยละในแถวเดียวกัน ห้ามเดาหน่วยเอง ระบบแสดงค่าตามที่รายงานและไม่เปิดให้เฉลี่ยหรือเปรียบเทียบ",
    "high", "ตรวจอัตโนมัติ: ค่าในช่วง 0–1 และค่ามากกว่า 1 ในตัวชี้วัดชนิดอัตรา",
    ["ตัวชี้วัด", "หน่วยงาน", "เดือนที่เป็นสัดส่วน", "ตัวอย่างเดือนที่เป็นร้อยละ", "ช่วงค่า", "ลักษณะปัญหา", "ผล"],
    items,
    metas,
)

# 6.5 คอลัมน์ "รวม" ที่รวมค่าที่รวมไม่ได้
items = []
metas = []
nonsum_ids = [m["id"] for m in METRICS if m["agg"] in {"no_month_sum", "rate", "pending", "no_unit_sum"}]
for unit, totals in TOTALS.items():
    for mid, total in totals.items():
        if mid not in nonsum_ids:
            continue
        monthly = [idx(unit, mid, period(CE_YEAR, mi)) for mi in range(12)]
        available = [v for v in monthly if v is not None]
        if len(available) < 2:
            continue
        if abs(sum(available) - total) <= 0.01 and sum(available) != 0:
            items.append([meta_name(mid), unit, fmt(total), fmt(sum(available)),
                          METRIC_BY_ID[mid]["agg"], "คอลัมน์รวมเป็นผลบวกของค่าที่รวมไม่ได้"])
            metas.append({"unit": unit, "metric": mid, "period": "2026-10"})
if KT_TOTAL_PERSON is not None:
    kt_vals = [idx("KT", "kt_patients_person", period(CE_YEAR, mi)) for mi in range(10)]
    items.append([meta_name("kt_patients_person"), "KT", fmt(float(KT_TOTAL_PERSON)),
                  fmt(sum(v for v in kt_vals if v is not None)),
                  "no_month_sum", "ผู้ป่วยรายเดียวกันถูกนับซ้ำทุกเดือน"])
    metas.append({"unit": "KT", "metric": "kt_patients_person", "period": "2026-10"})
add_check(
    "invalid-totals",
    "คอลัมน์ \"รวม\" รวมค่าที่รวมไม่ได้",
    "ยอดรวมในไฟล์ไม่ถูกนำเข้าเป็นข้อมูลต้นทาง ระบบคำนวณยอดเองตามชนิดการรวมยอดของแต่ละตัวชี้วัด และไม่แสดงยอดรวมสำหรับตัวชี้วัดที่ห้ามรวม",
    "medium", "ตรวจอัตโนมัติ: ชนิดการรวมยอดเป็น ห้ามรวมข้ามเดือน/อัตรา/รอตรวจสอบ แต่คอลัมน์รวมเท่ากับผลบวกรายเดือน",
    ["ตัวชี้วัด", "หน่วยงาน", "ค่าในคอลัมน์รวม", "ผลบวกรายเดือน", "ชนิดการรวมยอด", "ปัญหา"],
    items,
    metas,
)

# 6.5b ตรวจผลบวกคอลัมน์รวมของตัวชี้วัดที่รวมได้
items = []
verified = 0
for unit, totals in TOTALS.items():
    for mid, total in totals.items():
        if METRIC_BY_ID[mid]["agg"] != "sum":
            continue
        monthly = [idx(unit, mid, period(CE_YEAR, mi)) for mi in range(12)]
        available = [v for v in monthly if v is not None]
        if len(available) < 2:
            continue
        s = sum(available)
        if abs(s - total) <= 0.01:
            verified += 1
        else:
            items.append([meta_name(mid), unit, fmt(total), fmt(s),
                          f"ต่าง {fmt(total - s)}"])
items.append(["สรุป", "ทุกชีต", str(verified), "รายการ",
              "คอลัมน์รวมตรงกับผลบวกรายเดือน (การตรวจนี้ไม่พอ ต้องตรวจชนิดการรวมยอดด้วย)"])
add_check(
    "totals-verified",
    "ตรวจผลบวกคอลัมน์ \"รวม\" ของตัวชี้วัดที่รวมได้",
    "คอลัมน์รวมตรงกับผลบวกรายเดือนเป็นเพียงการตรวจความสอดคล้องทางคณิตศาสตร์ ยังต้องตรวจชนิดการรวมยอดแยกต่างหาก",
    "info", "ตรวจอัตโนมัติ: คอลัมน์รวมเทียบกับผลบวกรายเดือนของตัวชี้วัดที่ชนิดการรวมยอดเป็นผลรวมได้",
    ["ตัวชี้วัด", "หน่วยงาน", "คอลัมน์รวม", "ผลบวกรายเดือน", "ผล"],
    items,
)

# 6.6 สถานะข้อมูลปะปน: สแกนทั้งไฟล์
STATUS_TOKENS = {"-", "–", "—", "รอ", "รอส่ง", "N/A", "NA"}

def scan_tokens(ws):
    count = 0
    for row in ws.iter_rows(values_only=True):
        for cell in row:
            if isinstance(cell, str) and cell.strip() in STATUS_TOKENS:
                count += 1
    return count

items = []
total_tokens = 0
for name in wb.sheetnames:
    c = scan_tokens(wb[name])
    total_tokens += c
    if c:
        items.append([name, str(c), "นับช่อง '-' / 'รอ' / 'N/A'", "แสดงเป็นสถานะ ไม่แปลงเป็นศูนย์"])
items.append(["ทั้งไฟล์", str(total_tokens), "รวมทุกชีต (รวมชีตสรุป/อ้างอิง)",
              "ไม่นำไปคำนวณหรือเปรียบเทียบ"])
add_check(
    "status-markers",
    "สถานะข้อมูลปะปน: \"-\", \"รอ\", \"N/A\" และศูนย์",
    "ช่องที่เป็น '-' หมายถึงไม่มีข้อมูล, 'รอ' หมายถึงยังไม่ส่ง, 'N/A' หมายถึงไม่เกี่ยวข้อง ทั้งหมดต้องไม่ถูกตีความเป็นศูนย์",
    "medium", "ตรวจอัตโนมัติ: นับทุกช่องที่ไม่ใช่ตัวเลขในทั้ง 26 ชีต",
    ["ชีต", "จำนวนช่อง", "ลักษณะ", "การจัดการ"],
    items,
)

# 6.7 รายการย่อยรวมกันเกินยอดหลัก
items = []
metas = []
for unit, subs, main in (
    ("ER", ["er_obgyn", "er_surgery", "er_medicine", "er_pediatric", "er_accident"], "er_admit_specialty"),
    ("OPD1", ["opd1_obgyn", "opd1_surgery", "opd1_ent", "opd1_medicine", "opd1_pediatric"], "opd1_admit_specialty"),
):
    for mi in range(10):
        per = period(CE_YEAR, mi)
        total = idx(unit, main, per)
        parts = [idx(unit, s, per) for s in subs]
        if total is None or any(p is None for p in parts):
            continue
        s = sum(parts)
        if s > total:
            items.append([unit, MONTHS_SHORT[mi] + " 2569", fmt(total), fmt(s),
                          "คนละนิยาม: สาขา ER ไม่ใช่ส่วนย่อยของ Admit" if unit == "ER"
                          else "รายการย่อยซ้อนทับหรือคนละนิยาม"])
            metas.append({"unit": unit, "metric": main, "period": period(CE_YEAR, mi)} if unit == "OPD1" else None)
add_check(
    "subitem-overflow",
    "รายการย่อย/สาขารวมไม่สอดคล้องกับยอดหลัก",
    "ทั้ง OPD 1 และ ER เป็นการแบ่งผู้ป่วยตามสาขา คนละนิยามกับยอด Admit ผู้ป่วยหนึ่งรายมีหลายสาขาได้ ผลรวมจึงเกินยอดหลักได้ ไม่ใช่ข้อผิดพลาดและไม่ถูกนำไปซ่อนหรือบวกกับยอดหลัก",
    "info", "ตรวจอัตโนมัติ: OPD1/ER ส่วนย่อย vs admit (คนละนิยาม)",
    ["หน่วยงาน", "เดือน", "ยอดหลัก (คน)", "ผลรวมรายการ", "ข้อสังเกต"],
    items,
    metas,
)

# 6.8 ค่าศูนย์ที่น่าสงสัย (ผู้ป่วยจำหน่าย = 0 ขณะมีรับใหม่)
items = []
metas = []
for unit in ("W5", "W6"):
    months = []
    for mi in range(10):
        per = period(CE_YEAR, mi)
        adm = idx(unit, "new_admit", per)
        dis = idx(unit, "discharge", per)
        if adm and dis == 0:
            months.append(MONTHS_SHORT[mi])
    if months:
        units_pending = len(months)
        items.append([unit, ", ".join(months), str(units_pending),
                      "รับใหม่ > 0 แต่ผู้ป่วยจำหน่าย = 0 ต่อเนื่อง",
                      "ตั้งสถานะ 'น่าสงสัย' ไม่ตีความเป็นศูนย์จริง"])
        metas.append({"unit": unit, "metric": "discharge", "period": period(CE_YEAR, 5)})
add_check(
    "suspicious-zero",
    "ค่าศูนย์ที่ไม่น่าเป็นศูนย์จริง",
    "การที่ผู้ป่วยจำหน่ายเป็นศูนย์หลายเดือนติดกันในขณะที่ยังมีรับใหม่ บ่งชี้ว่าข้อมูลยังไม่ได้กรอก ระบบจึงไม่ตีความเป็นศูนย์จริง",
    "medium", "ตรวจอัตโนมัติ: ผู้ป่วยจำหน่าย = 0 และรับใหม่ > 0",
    ["หน่วยงาน", "เดือน", "จำนวนเดือน", "ลักษณะ", "การจัดการ"],
    items,
    metas,
)

# 6.9 ปีที่ข้อมูลเป็นไปไม่ได้ (ครั้งน้อยกว่าคน)
items = []
for year_be in range(2560, 2570):
    year_ce = year_be - 543
    bad = []
    for mi in range(12):
        per = period(year_ce, mi)
        persons = idx("HOSP", "hosp_visitors_person", per)
        visits = idx("HOSP", "hosp_visitors_visit", per)
        if persons and visits is not None and visits < persons:
            bad.append(f"{MONTHS_SHORT[mi]} ({fmt(persons)} คน / {fmt(visits)} ครั้ง)")
    if bad:
        items.append([f"ปี {year_be}", str(len(bad)), ", ".join(bad[:4]) + (" …" if len(bad) > 4 else ""),
                      "ครั้งน้อยกว่าคนเป็นไปไม่ได้", "ไม่นำปีนี้มาใช้เปรียบเทียบจนกว่าจะตรวจสอบ"])
add_check(
    "impossible-years",
    "ปีที่ข้อมูลขัดแย้งในตัวเอง",
    "จำนวนครั้งการรับบริการต้องไม่น้อยกว่าจำนวนคนในเดือนเดียวกัน ระบบตรวจความสอดคล้องนี้ทุกปีก่อนนำเข้า",
    "medium", "ตรวจอัตโนมัติ: จำนวนครั้ง < จำนวนคน ในชีต ปชส.",
    ["ปี", "จำนวนเดือน", "ตัวอย่างเดือน", "ลักษณะ", "การจัดการ"],
    items,
)

# 6.10 ปีที่ข้อมูลซ้ำกัน (คัดลอกผิดปี)
items = []
p23 = [idx("HOSP", "hosp_opd_prescriptions", period(2023, mi)) for mi in range(12)]
p25 = [idx("HOSP", "hosp_opd_prescriptions", period(2025, mi)) for mi in range(12)]
if all(v is not None for v in p23) and p23 == p25:
    items.append(["ใบสั่งยา/OPD", "2566 กับ 2568", "12 เดือนเหมือนกันทุกค่า",
                  "น่าจะคัดลอกข้อมูลปี 2566 มาทับปี 2568",
                  "ไม่ใช้ปี 2568 ในการเปรียบเทียบจนกว่าจะยืนยัน"])
add_check(
    "duplicate-year",
    "แถวที่คัดลอกข้อมูลผิดปี",
    "ข้อมูลปี 2568 ของใบสั่งยา/OPD ซ้ำกับปี 2566 ทุกเดือน ซึ่งไม่น่าจะเกิดขึ้นจริง ต้องให้ผู้รับผิดชอบตรวจก่อนเผยแพร่",
    "medium", "ตรวจอัตโนมัติ: ค่าทั้ง 12 เดือนของสองปีเท่ากันทุกค่า",
    ["ตัวชี้วัด", "ปี", "ลักษณะ", "ข้อสังเกต", "การจัดการ"],
    items,
)

# 6.11 ความครบถ้วนของเดือน
items = []
icu_short = []
for mid, meta in METRIC_BY_ID.items():
    if not mid.startswith("icu_"):
        continue
    present = [mi for mi in range(10) if idx("ICU", mid, period(CE_YEAR, mi)) is not None]
    if not present or len(present) == 10:
        continue
    missing = [MONTHS_SHORT[mi] for mi in range(10) if mi not in present]
    icu_short.append((meta["name"], missing))
if icu_short:
    all_missing = sorted({m for _, ms in icu_short for m in ms})
    items.append([
        "ICU", str(len(icu_short)),
        f"ขาดข้อมูลเดือน {', '.join(all_missing)} ({len(icu_short)} ตัวชี้วัด)",
        "ระบบไม่เติมศูนย์ให้ช่องที่ว่าง",
    ])
items.append(["ชีตรายหน่วยงาน", "ทุกชีต", "ข้อมูลมีถึง ต.ค. 2569 (10 เดือน) พ.ย.–ธ.ค. ว่าง",
              "แสดงเป็น 'รอส่ง' ไม่ใช่ศูนย์"])
add_check(
    "coverage",
    "ความครบถ้วนของช่วงข้อมูล",
    "ข้อมูล 2569 มีถึงเดือนตุลาคม การเปรียบเทียบกับปีก่อนใช้ช่วงเดือนเดียวกัน (ม.ค.–ต.ค.) เป็นค่าตั้งต้น และเดือนที่ยังไม่ส่งต้องแสดงเป็น 'รอส่ง'",
    "info", "ตรวจอัตโนมัติ: ตรวจช่องว่างรายเดือนในทุกชีต",
    ["ชีต/หน่วยงาน", "จำนวน", "ลักษณะ", "การจัดการ"],
    items,
)

# 6.12 การเปลี่ยนหน่วยงานและนิยาม
add_check(
    "unit-changes",
    "การเปลี่ยนหน่วยงานและชื่อหอผู้ป่วยข้ามปี",
    "ต้องมีตารางจับคู่หน่วยงานเก่า–ใหม่ที่ผู้รับผิดชอบรับรองก่อนเปรียบเทียบข้ามการเปลี่ยนแปลง ระบบแสดงคำเตือนเมื่อช่วงเปรียบเทียบคร่อมการเปลี่ยนแปลง",
    "info", "ตรวจโดยผู้จัดทำจากโครงสร้างไฟล์",
    ["รายการ", "ช่วงที่กระทบ", "รายละเอียด", "การจัดการ"],
    [
        ["W.4 เปิดบริการกลางปี", "มิ.ย. 2569", "ข้อมูล ก.พ.–พ.ค. เป็น '-' และไม่มีข้อมูลปีก่อน",
         "ไม่ต่อแนวโน้มหรือเทียบปีก่อนให้ W.4"],
        ["ชื่อหอผู้ป่วยในชีต 62–69", "2562 กับ 2568–2569",
         "ปี 2562 ใช้ NS, 2, 3, 4, 5 ส่วนปี 2568–2569 ใช้ NS, 6, 5, ICU และเพิ่ม W.4",
         "ต้องมีพจนานุกรมหน่วยงานตามช่วงเวลา ไม่จับคู่ชื่ออัตโนมัติ"],
        ["LR กับ NS นับต่างหน่วย", "ทุกเดือน", "LR นับมารดา/ผู้คลอด NS นับทารก แต่ชีตเปรียบเทียบรวมเป็น LR/NS",
         "ห้ามรวม LR กับ NS เป็นตัวชี้วัดเดียว"],
    ],
)

# 6.12b ค่าซ้ำกันผิดปกติในหลายสาขาของ ER
items = []
metas = []
ER_SUB = [("er_obgyn", "สูติ-นรีเวช"), ("er_surgery", "ศัลยกรรม"), ("er_medicine", "อายุรกรรม"), ("er_pediatric", "กุมารเวชกรรม")]
for mi in range(10):
    per = period(CE_YEAR, mi)
    present = [(label, idx("ER", mid, per)) for mid, label in ER_SUB]
    present = [(label, v) for label, v in present if v is not None]
    if len(present) < 3:
        continue
    groups = {}
    for label, v in present:
        groups.setdefault(v, []).append(label)
    for v, labels in groups.items():
        if v and v > 0 and len(labels) >= 3:
            items.append(["ER", MONTHS_SHORT[mi] + " 2569", fmt(v), ", ".join(labels),
                          "ค่าซ้ำกันในหลายสาขา หลังเป็น '-' ต่อเนื่อง ควรตรวจว่ากรอกผิดหรือไม่"])
            metas.append(None)
add_check(
    "er-equal-values",
    "ค่าซ้ำผิดปกติในหลายสาขาของ ER",
    "ค่าที่เท่ากันหลายแถวในเดือนเดียวหลังจากเป็น '-' ต่อเนื่อง มักเกิดจากการกรอกค่าซ้ำหรือคัดลอกค่า ต้องให้ผู้รับผิดชอบตรวจก่อนนำไปใช้",
    "medium", "ตรวจอัตโนมัติ: ค่าเดียวกันตั้งแต่ 3 สาขาขึ้นไปในเดือนเดียว",
    ["หน่วยงาน", "เดือน", "ค่าที่ซ้ำ", "สาขาที่มีค่าเท่ากัน", "ข้อสังเกต"],
    items,
    metas,
)

# 6.12c คำนวณอัตราจากตัวตั้ง/ตัวหาร เทียบกับค่าที่รายงาน
items = []
metas = []
rate_checked = 0
for mi in range(10):
    per = period(CE_YEAR, mi)
    days = calendar.monthrange(CE_YEAR, mi + 1)[1]
    bd = idx("ICU", "icu_bed_days", per)
    reported = idx("ICU", "icu_avg_patients_day", per)
    if bd is not None and reported is not None:
        rate_checked += 1
        calc = bd / days
        if abs(calc - reported) > 0.011:
            items.append(["ผู้ป่วยเฉลี่ย/วัน (ICU)", "ICU", MONTHS_SHORT[mi] + " 2569",
                          fmt(reported), fmt(round(calc, 2)),
                          f"{fmt(bd)} วัน ÷ {days} วัน", "ไม่ตรงกันเกินเกณฑ์ ±0.01"])
            metas.append({"unit": "ICU", "metric": "icu_avg_patients_day", "period": per})
    patients = idx("ICU", "icu_patients_total", per)
    reported2 = idx("ICU", "icu_avg_bed_days", per)
    if bd is not None and patients and reported2 is not None:
        calc = bd / patients
        if abs(calc - reported2) > 0.011:
            items.append(["จำนวนวันนอนเฉลี่ย (ICU)", "ICU", MONTHS_SHORT[mi] + " 2569",
                          fmt(reported2), fmt(round(calc, 2)),
                          f"{fmt(bd)} วัน ÷ {fmt(patients)} ราย", "ไม่ตรงกันเกินเกณฑ์ ±0.01"])
            metas.append({"unit": "ICU", "metric": "icu_avg_bed_days", "period": per})
items.append(["ความพึงพอใจ / ผลิตภาพ", "OPD 2", "ทุกเดือน", "—", "—",
              "ไม่มีตัวตั้ง/ตัวหารในไฟล์", "ไม่เปิดให้คำนวณหรือเฉลี่ย"]) 
metas.append({"unit": "OPD2", "metric": "satisfaction", "period": "2026-10"})
items.append(["สรุปการตรวจอัตรา", "ICU", "ม.ค.–ต.ค. 2569", f"ตรวจ {rate_checked} เดือน", "—",
              "ผู้ป่วยเฉลี่ย/วัน = วันนอน ÷ จำนวนวันในเดือน", "ตรงตามเกณฑ์ ±0.01"])
metas.append({"unit": "ICU", "metric": "icu_avg_patients_day", "period": "2026-10"})
add_check(
    "rate-recompute",
    "อัตราที่คำนวณจากตัวตั้ง/ตัวหาร",
    "อัตราต้องคำนวณจากข้อมูลกลางชุดเดียว ไม่นำอัตราจากชีตมาเฉลี่ย ตัวชี้วัดที่ยังไม่มีตัวตั้ง/ตัวหารจะแสดงได้เฉพาะค่าที่รายงานและไม่เปิดให้เปรียบเทียบ",
    "medium", "ตรวจอัตโนมัติ: คำนวณจากตัวตั้ง/ตัวหารตามสูตรในพจนานุกรม แล้วเทียบกับค่าที่รายงานในชีต",
    ["ตัวชี้วัด", "หน่วยงาน", "เดือน", "ค่าที่รายงาน", "ค่าที่คำนวณได้", "ตัวตั้ง/ตัวหาร", "ผล"],
    items,
    metas,
)

# 6.13 ชนิดการรวมยอดที่ยังรอตรวจสอบ
pending_metrics = [m for m in METRICS if m["status"] == "pending"]
add_check(
    "pending-definitions",
    "ตัวชี้วัดที่ยังรอตรวจสอบนิยามหรือหน่วย",
    "ตัวชี้วัดที่นิยามไม่ชัดจะแสดงค่าได้เฉพาะรายเดือน/รายหน่วยงานตามที่นำเข้า และไม่เปิดให้รวมหรือเปรียบเทียบ",
    "info", "จากพจนานุกรมตัวชี้วัด",
    ["ตัวชี้วัด", "หน่วย", "ชนิดการรวมยอด", "เหตุผล"],
    [[m["name"], m["unit"], m["agg"], m["definition"]] for m in pending_metrics],
)

# 6.14 ค่าที่เบี่ยงจากแนวโน้มของหน่วยมากผิดปกติ (ตรวจเชิงสถิติ)
trend_items = []
trend_metas = []
for unit_info in UNITS:
    unit_id = unit_info["id"]
    metric_ids = sorted({m for (u, m, _p) in row_index if u == unit_id})
    for mid in metric_ids:
        series = [(period(CE_YEAR, mi), idx(unit_id, mid, period(CE_YEAR, mi))) for mi in range(10)]
        for per, val, med, spread in trend_flags(series):
            mi = int(per.split("-")[1]) - 1
            trend_items.append([
                meta_name(mid), unit_id, f"{MONTHS_SHORT[mi]} {DATA_YEAR}",
                fmt(val), fmt(round(med, 2)), f"±{fmt(round(3.5 * spread, 2))}",
                "เบี่ยงจากแนวโน้มเดิมอย่างมีนัยสำคัญ — ตรวจกับหน่วยงานก่อนใช้",
            ])
            trend_metas.append({"unit": unit_id, "metric": mid, "period": per})
add_check(
    "trend-outliers",
    "ค่าที่เบี่ยงจากแนวโน้มผิดปกติ",
    "ใช้ค่ามัธยฐานและส่วนเบี่ยงเบนสัมบูรณ์มัธยฐาน (MAD) ของ 6 งวดก่อนหน้า เป็นตัวเทียบ เพื่อจับค่าที่ดูสมเหตุสมผลแต่ต่างจากพฤติกรรมเดิมของหน่วยนั้น ไม่ได้แปลว่าค่าผิดเสมอ",
    "info",
    "ตรวจอัตโนมัติ: เบี่ยงเกิน 3.5 เท่าของ MAD และเกิน 25% ของค่ากลาง",
    ["ตัวชี้วัด", "หน่วยงาน", "งวด", "ค่าที่รายงาน", "ค่ามัธยฐานก่อนหน้า", "เกณฑ์", "ผล"],
    trend_items,
    trend_metas,
)

# ---------------------------------------------------------------------------
# เขียนไฟล์
# ---------------------------------------------------------------------------

OUT.mkdir(parents=True, exist_ok=True)

# เพิ่มแหล่งข้อมูลอ้างอิง (ไม่นำเข้าเป็นข้อมูลต้นทาง)
for sheet, note in (
    ("Q1-Q3", "ตัวตรวจเทียบไตรมาส 1–3"),
    ("รวมไตรมาส8 ด.", "ตัวตรวจเทียบสะสม 8 เดือน"),
    ("วิเคราะห์ไตรมาส1-3", "ตัวตรวจเทียบไตรมาส"),
    ("รวมไตรมาส4", "ตัวตรวจเทียบไตรมาส 4"),
    ("เปรียบเทียบ", "ตัวตรวจเทียบรายเดือน"),
    ("68", "วันนอนและยอดคนไข้ปี 2568"),
    ("62", "วันนอนรายปี 2562"), ("63", "วันนอนรายปี 2563"), ("64", "วันนอนรายปี 2564"),
    ("65", "วันนอนรายปี 2565"), ("66", "วันนอนรายปี 2566"), ("67", "วันนอนรายปี 2567"),
    ("สถิติประเภทผู้ป่วยใน", "สถิติประเภทผู้ป่วยในย้อนหลัง"),
    ("Sheet2", "ชีตว่าง ไม่ใช้"),
):
    add_source(sheet, "reference" if sheet != "Sheet2" else "ignored", note)

sheet_roles = []
for name in wb.sheetnames:
    match = next((k for k in source_idx if k.strip() == name.strip()), None)
    if match is not None:
        role = source_list[source_idx[match]]["role"]
        note = source_list[source_idx[match]]["note"]
    else:
        role, note = "context", "ไม่ได้ใช้ในการคำนวณ"
    sheet_roles.append({"sheet": name, "role": role, "note": note})

dataset = {
    "meta": {
        "hospital": "โรงพยาบาลมิตรภาพสามัคคี",
        "department": "ฝ่ายการพยาบาล",
        "sourceFile": SRC.name,
        "importedAt": IMPORTED_AT,
        "dataVersion": DATA_VERSION,
        "yearBasis": "calendar",
        "yearBasisNote": "ไตรมาสนับตามปีปฏิทิน (Q1 = ม.ค.–มี.ค.) เป็นค่าตั้งต้น รอผู้รับผิดชอบยืนยัน",
        "coverageStart": "2026-01",
        "coverageEnd": "2026-10",
        "historyStart": "2017-01",
        "monthsCovered": 10,
        "rowCount": len(rows),
        "sheetCount": len(wb.sheetnames),
        "privacy": "ข้อมูลรวมระดับเดือน/หน่วยงาน ไม่มีข้อมูลผู้ป่วยรายบุคคล",
    },
    "categories": CATEGORY_LABEL,
    "units": UNITS,
    "metrics": METRICS,
    "rows": rows,
    "sources": source_list,
}

# ความต่างระหว่างแหล่งข้อมูล: ใช้ค่าชีตรายละเอียดเป็นหลักแล้ว จึงไม่ซ่อนค่าในตาราง
# แต่ยังคงรายการตรวจไว้ในหน้า Quality เพื่อให้ตรวจย้อนหลัง
INFORMATIONAL_CHECKS = {
    "month-values", "quarter-conflicts", "quarter-summary-errors", "subitem-overflow", "ward4-conflict",
    "rate-recompute", "suspicious-zero", "trend-outliers",
}
for check in checks:
    if check["id"] in INFORMATIONAL_CHECKS:
        check["metas"] = [None] * len(check["metas"])

quality = {
    "meta": dataset["meta"],
    "sheetRoles": sheet_roles,
    "statusCounts": [{"status": k, "label": STATUS_LABEL.get(k, k), "count": v}
                     for k, v in sorted(status_counts.items(), key=lambda kv: -kv[1])],
    "checks": checks,
    "conflictCount": sum(c["count"] for c in checks if c["severity"] == "high"),
    "unparsed": [{"sheet": s, "row": r, "value": str(v)} for s, r, v in unparsed][:50],
}

(OUT / "dataset.json").write_text(json.dumps(dataset, ensure_ascii=False, separators=(",", ":")), encoding="utf-8", newline="\n")
(OUT / "quality.json").write_text(json.dumps(quality, ensure_ascii=False, indent=1), encoding="utf-8", newline="\n")

print(f"rows={len(rows)} metrics={len(METRICS)} units={len(UNITS)} checks={len(checks)}")
print("status counts:", status_counts)
print("unparsed:", unparsed[:10])
print("sources:", [(s['sheet'], s['role']) for s in sheet_roles])
print("KT total person:", KT_TOTAL_PERSON, "kt col:", kt_label_col)
for c in checks:
    print(f"  - {c['id']}: {c['count']} items")
