"""สร้างสำเนาข้อมูลจาก Excel สำหรับแสดงในหน้า “ตามไฟล์ต้นฉบับ”

อ่านค่าที่แสดง (data_only) เก็บเฉพาะช่องที่มีค่า + merged ranges
เพื่อให้ตารางในเว็บมีแถว/คอลัมน์/ตำแหน่งเหมือนไฟล์ โดยไม่เก็บสไตล์
"""
import json
from pathlib import Path

import openpyxl

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "สถิติรายงานประจำเดือนฝ่ายการปี2569.xlsx"
OUT = ROOT / "server" / "assets" / "workbook.json"


def display(value):
    if value is None:
        return None
    if isinstance(value, float) and value.is_integer():
        return int(value)
    return value


def main() -> None:
    wb = openpyxl.load_workbook(SRC, data_only=True)
    sheets = []
    for ws in wb.worksheets:
        max_row = 0
        max_col = 0
        cells = []
        for row in ws.iter_rows():
            for cell in row:
                value = display(cell.value)
                if value is None or value == "":
                    continue
                cells.append([cell.row, cell.column, value])
                max_row = max(max_row, cell.row)
                max_col = max(max_col, cell.column)
        merged = [
            [r.min_row, r.min_col, r.max_row, r.max_col]
            for r in ws.merged_cells.ranges
            if r.min_row <= max_row and r.min_col <= max_col
        ]
        sheets.append(
            {
                "name": ws.title,
                "maxRow": max_row,
                "maxCol": max_col,
                "merged": merged,
                "cells": cells,
            }
        )

    payload = {
        "sourceFile": SRC.name,
        "sheetCount": len(sheets),
        "sheets": sheets,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    total = sum(len(s["cells"]) for s in sheets)
    print(f"sheets={len(sheets)} cells={total} bytes={OUT.stat().st_size}")


if __name__ == "__main__":
    main()
