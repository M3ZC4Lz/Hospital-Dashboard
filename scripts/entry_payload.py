"""สร้าง payload สำหรับ PUT /api/entries จาก dataset.json ที่สกัดจาก Excel แล้ว

ใช้เมื่อต้องการย้ายค่าที่ตรวจแล้วเข้าระบบเว็บ หรือทดสอบ API
ไม่เขียนฐานข้อมูลเอง — dry-run พิมพ์ JSON ออกมา
"""
import argparse
import http.cookiejar
import json
import os
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATASET = ROOT / "apps" / "web" / "src" / "data" / "dataset.json"
FLAG_BY_STATUS = {
    "ok": "ok",
    "zero": "zero",
    "no_data": "no_data",
    "na": "na",
    "awaiting": "no_data",
}


def login(api_base: str):
    """เข้าสู่ระบบและคืน opener ที่ถือคุกกี้เซสชัน (API ไม่รับหัวข้อสิทธิ์แล้ว)"""
    jar = http.cookiejar.CookieJar()
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
    body = json.dumps(
        {
            "user": os.environ.get("NURSING_USER", "nurse1"),
            "password": os.environ.get("NURSING_PASSWORD", "data-pilot-2569"),
        }
    ).encode("utf-8")
    req = urllib.request.Request(
        f"{api_base.rstrip('/')}/api/login",
        data=body,
        headers={"content-type": "application/json"},
        method="POST",
    )
    with opener.open(req):
        pass
    return opener


def fetch_versions(opener, api_base: str, period: str, unit: str) -> dict:
    """คืน {metric: version} ของเซลล์ที่มีอยู่แล้ว (เซลล์ใหม่จะไม่มีในพจนานุกรม)"""
    url = f"{api_base.rstrip('/')}/api/entries?period={period}&unit={unit}"
    with opener.open(urllib.request.Request(url)) as res:
        body = json.loads(res.read().decode("utf-8"))
    return {row["metric"]: row["version"] for row in body.get("values", [])}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--period", required=True, help="YYYY-MM")
    ap.add_argument("--unit", required=True, help="unit id, e.g. W5")
    ap.add_argument("--output", help="write payload JSON to this path")
    ap.add_argument("--apply", help="POST to this API base, e.g. http://localhost:8787")
    ap.add_argument("--reason", default="นำเข้าจากชุดข้อมูล Excel ที่ตรวจแล้ว")
    args = ap.parse_args()

    data = json.loads(DATASET.read_text(encoding="utf-8"))
    values = []
    for period, unit, metric, value, status, _source in data["rows"]:
        if period != args.period or unit != args.unit:
            continue
        flag = FLAG_BY_STATUS.get(status, "ok")
        values.append(
            {
                "metric": metric,
                "value": value if flag == "ok" else None,
                "flag": flag,
            }
        )

    if not values:
        raise SystemExit(f"ไม่พบข้อมูล {args.period} / {args.unit}")

    payload = {"period": args.period, "unit": args.unit, "values": values}
    opener = None
    if args.apply:
        payload["reason"] = args.reason
        opener = login(args.apply)
        # PUT /api/entries บังคับ version เมื่อเซลล์มีอยู่แล้ว — ดึงค่าล่าสุดมาใส่
        versions = fetch_versions(opener, args.apply, args.period, args.unit)
        for item in values:
            version = versions.get(item["metric"])
            if version is not None:
                item["version"] = version

    text = json.dumps(payload, ensure_ascii=False, indent=2)
    if args.output:
        Path(args.output).write_text(text, encoding="utf-8")
        print(f"เขียน {len(values)} ค่า → {args.output}")
    else:
        print(text)

    if args.apply and opener is not None:
        req = urllib.request.Request(
            f"{args.apply.rstrip('/')}/api/entries",
            data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
            headers={"content-type": "application/json"},
            method="PUT",
        )
        try:
            with opener.open(req) as res:
                print(res.read().decode("utf-8"))
        except urllib.error.HTTPError as err:
            print(err.read().decode("utf-8"))
            raise


if __name__ == "__main__":
    main()
