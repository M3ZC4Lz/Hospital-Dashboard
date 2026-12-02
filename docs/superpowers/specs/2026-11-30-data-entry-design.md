# Data Entry → Dashboard — Design

วันที่: 30 พ.ย. 2569
สถานะ: รออนุมัติ

## 1. เจตนา

ให้หน่วยงานกรอกข้อมูลรายเดือนในเว็บ แล้วข้อมูลขึ้นแดชบอร์ดทันที ไม่ต้องผ่าน Excel หรือรออนุมัติ.
คงความถูกต้องด้วยการตรวจสอบตอนกรอก, audit log และการล็อกงวด.

## 2. เป้าหมาย

- หน้ากรอกข้อมูลรายเดือนแยกตามหน่วยงานและตัวชี้วัด
- บันทึกแล้วเผยแพร่ทันที (direct publish) — ไม่มีขั้นอนุมัติ
- แดชบอร์ด, Builder, Explorer, Quality อ่านค่าที่เผยแพร่ล่าสุด
- แก้ไขย้อนหลังได้พร้อมประวัติ; ล็อกงวดเพื่อกันแก้เงียบ
- ใช้ server/SQLite และ role ที่มีอยู่

## 3. ไม่ใช่เป้าหมาย

- ระบบ login/SSO จริง (ใช้ pilot header ต่อ)
- เปลี่ยนสูตรหรือนิยามตัวชี้วัดอัตโนมัติ
- ลบ conflict เดิมของข้อมูล Excel
- อนุมัติหลายชั้น

## 4. ข้อตัดสินใจ

| เรื่อง | ข้อสรุป |
|---|---|
| สถาปัตยกรรม | A: ต่อยอด `server/` + `node:sqlite` |
| สายข้อมูล | หน่วยงานบันทึก → เผยแพร่ทันที → แดชบอร์ด |
| ผู้อนุมัติ | ไม่มี |
| ผู้แก้ไข | nurse แก้หน่วยของตน; data แก้ได้ทุกหน่วย |
| งวด | ล็อกได้รายเดือน; ค่าที่ล็อกแก้ได้เฉพาะ data (พร้อมเหตุผล) |
| แหล่งความจริง | ตาราง `cells` ตารางเดียว; ค่าที่กรอกในเว็บเขียนทับพร้อม `origin='web'` |
| Fallback | ไม่มี server → ใช้ `dataset.json` แบบอ่านอย่างเดียว |

## 5. โครงข้อมูล

```sql
CREATE TABLE periods (
  period TEXT PRIMARY KEY,           -- YYYY-MM
  locked INTEGER NOT NULL DEFAULT 0,
  locked_by TEXT, locked_at TEXT
);

-- ตาราง cells เดิม = แหล่งความจริง; เพิ่มคอลัมน์
ALTER TABLE cells ADD COLUMN origin TEXT NOT NULL DEFAULT 'seed';  -- seed | web
ALTER TABLE cells ADD COLUMN flag TEXT NOT NULL DEFAULT 'ok';
ALTER TABLE cells ADD COLUMN note TEXT;
ALTER TABLE cells ADD COLUMN updated_by TEXT;
ALTER TABLE cells ADD COLUMN updated_at TEXT;
ALTER TABLE cells ADD COLUMN version INTEGER NOT NULL DEFAULT 1;

CREATE TABLE entry_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  period TEXT NOT NULL, unit TEXT NOT NULL, metric TEXT NOT NULL,
  old_value REAL, new_value REAL, old_flag TEXT, new_flag TEXT,
  reason TEXT, note TEXT,
  changed_by TEXT NOT NULL, changed_at TEXT NOT NULL
);

CREATE TABLE unit_members (
  user TEXT NOT NULL,
  unit TEXT NOT NULL,
  PRIMARY KEY (user, unit)
);
```

ค่า Excel เดิม seed เป็น `cells` ที่ `origin='seed'`; ค่าจากเว็บใช้ `origin='web'` และ `source_idx` ชี้แหล่ง `web`.
`entry_history` เก็บทุกครั้งที่ค่าเปลี่ยน รวมเหตุผลเมื่อแก้ค่างวดล็อก.

## 6. API

อ่าน:
- `GET /api/entries?period=&unit=` — ค่าที่เผยแพร่
- `GET /api/entries/history?period=&unit=&metric=`
- `GET /api/periods`

เขียน:
- `PUT /api/entries` — body `{period, unit, values:[{metric,value,flag,note}], reason?}`
  - ตรวจสิทธิ์ + validation + งวดล็อก
  - เขียนแบบ transaction; สำเร็จ = เผยแพร่ทันที
- `POST /api/periods/:period/lock` / `unlock` — data role
- `GET /api/me` — user, role, units

validation error คืน `{errors:[{metric, code, message}], warnings:[...]}`.
warning ต้องส่ง `confirmWarnings: true` จึงบันทึกได้.

## 7. Validation

บล็อก:
- metric ไม่มีในทะเบียน / unit ไม่มี
- ค่าติดลบเมื่อ metric ไม่ใช่ส่วนต่าง
- ค่าไม่ใช่ตัวเลข และไม่ใช่ flag
- rate ที่ไม่มี numerator/denominator ในทะเบียน
- งวดล็อกและผู้ใช้ไม่ใช่ data

เตือน (ต้องยืนยัน):
- ค่าเปลี่ยน > 50% จากเดือนก่อน
- ค่าเป็น 0 ทั้งที่เดือนก่อน > 0
- รายการย่อยรวม > ยอดหลัก
- ค่าซ้ำกันหลายสาขา/หลายเดือนติดกัน
- ช่องว่างทั้งเดือน

กฎหน่วย:
- `sum` / `no_month_sum` / `no_unit_sum` ใช้จำนวนเต็มหรือทศนิยมตาม metric
- `rate` เก็บเป็นร้อยละ (0–100)
- `point` เก็บค่าตามหน่วย

## 8. หน้าจอ

1. **กรอกข้อมูล** `/entry`
   - เลือกงวด + หน่วยงาน
   - ฟอร์มการ์ดต่อหมวด; label ซ้าย, input ขวา
   - ช่องค่ามี flag “ไม่มีข้อมูล / N/A”
   - แถบสถานะ: ยังไม่กรอก / ครบ / มีคำเตือน / ล็อก
   - ปุ่ม: บันทึกและเผยแพร่, คัดลอกเดือนก่อน, ดูประวัติ
   - autosave ร่างใน localStorage ต่อ period+unit

2. **ภาพรวมการกรอก** `/entry/status`
   - ตาราง หน่วยงาน × เดือน
   - สถานะ: ครบ / ขาด / ล็อก
   - คลิกเข้าไปกรอก

3. **ประวัติ** `/entry/history`
   - filter งวด/หน่วย/ตัวชี้วัด
   - แสดงค่าเก่า → ใหม่, ผู้แก้, เวลา, เหตุผล

4. **แดชบอร์ด**
   - badge “ข้อมูล ณ …” และ “รอข้อมูล”
   - ค่าที่ไม่มีไม่ถูกนับเป็น 0
   - ค่า Excel เก่ายังใช้ได้จนกว่าจะมี entry ใหม่

## 9. การเชื่อมแดชบอร์ด

- เพิ่ม `src/lib/dataSource.ts` โหลด `/api/entries` + `/api/meta` เมื่อมี server
- ถ้าโหลดไม่ได้ ใช้ `dataset.json` เดิม (read-only) และแสดง badge “โหมดไฟล์”
- แปลง entries เป็น `Dataset.rows` รูปแบบเดิม เพื่อให้หน้าเดิมไม่ต้องแก้มาก
- `dataVersion` ต่อจาก `v2569.1`; เพิ่ม `updatedAt`
- Quality: conflict เดิมยังแสดง; entry ใหม่ที่ชนกับ conflict ต้องเตือนตอนกรอก

## 10. สิทธิ์

- `pilot-nurse`: กรอก/แก้เฉพาะหน่วยใน `unit_members`; งวดที่ล็อกแก้ไม่ได้
- `pilot-data`: กรอก/แก้ทุกหน่วย, ล็อก/ปลดล็อก, ดู audit
- `pilot-exec`: อ่านอย่างเดียว
- ผูก user กับหน่วยผ่าน seed ชั่วคราว; ภายหลังแทนด้วย SSO

## 11. Migration

1. seed entries จาก `dataset.json` (สถานะ ok/zero/no_data ตามเดิม) เป็น baseline
2. งวด ม.ค.–ต.ค. 2569 ถือว่าล็อกแล้วหรือไม่ — ค่าเริ่มต้น: ไม่ล็อก แต่แก้ได้เฉพาะ data
3. Excel import (ภายหลัง): สร้าง entries + history โดยไม่ทับค่าที่แก้ในเว็บ

## 12. เฟส

- P1: schema, seed, API entries/history/lock, tests
- P2: หน้ากรอก + validation + autosave + status
- P3: history + lock UI + unit members
- P4: dataSource + แดชบอร์ดอ่าน API + fallback
- P5: Excel import/export, deploy, backup, คู่มือ

## 13. Acceptance

- nurse กรอก พ.ย. 2569 ของ W5 → บันทึก → แดชบอร์ดเห็นค่าทันที
- ค่าที่บันทึกมี audit + history
- งวดล็อกแล้ว nurse แก้ไม่ได้; data แก้ได้พร้อมเหตุผล
- validation บล็อกค่าผิดรูปและเตือนค่าผิดปกติ
- ไม่มี server → แดชบอร์ดยังเปิดได้จาก JSON เดิม
- tsc, eslint, vitest, server tests ผ่าน

## 14. ความเสี่ยง

- การเปลี่ยน frontend จาก import JSON เป็น runtime data กระทบทุกหน้า
- SQLite ต้อง backup และ server ต้องออนไลน์
- ไม่มี auth จริง → ใช้ pilot ต่อ
- direct publish ทำให้ค่าผิดขึ้นทันที → validation/audit สำคัญ

## 15. คำถามที่ยังเปิด

- งวด ม.ค.–ต.ค. 2569 ควรล็อกทันทีหรือให้ data แก้ก่อน
- ต้องมีปุ่ม “ยกเลิกการเผยแพร่” กลับเป็นค่าก่อนหน้าไหม

## 16. ข้อตัดสินใจปิด review

1. **แหล่งความจริง:** `cells` เท่านั้น. การเผยแพร่เขียนตรงเข้า `cells` ด้วย `origin='web'`; `/api/cells` และแดชบอร์ดอ่านตารางเดิม ไม่มีสองตารางให้ขัดกัน.
2. **rate:** ใช้หน่วยเป็นตัวกำหนด. หน่วย `%` หรือ `อัตรา` → รับ 0–100. หน่วย `ราย` / `วัน/ราย` → ทศนิยม ≥ 0. ไม่บล็อกเมื่อไม่มี numerator/denominator; ค่าเก่าที่ปนหน่วย (0.925 กับ 94.17) คงไว้และติดธงรอตรวจ ไม่ normalise อัตโนมัติ.
3. **ช่วงข้อมูล:** `/api/meta` คำนวณ `coverageEnd` จากค่าสูงสุดใน `cells`; client รวม `/api/periods` เข้ากับ period picker. งวดใหม่ต่อจาก ต.ค. 2569 ได้ทันที.
4. **conflict เดิม:** ค่าจากเว็บชนะ. เมื่อบันทึกทับเซลล์ที่มี conflict ค้าง ระบบสร้าง decision `primary` ผู้ตัดสินคือผู้กรอก เหตุผล “แก้ไขโดยหน่วยงาน” และ audit. `pendingKeys` ใช้กับ `origin='seed'` เท่านั้น; เซลล์ `web` ไม่ถูกซ่อน.
5. **PUT เป็น partial upsert:** ส่งเฉพาะ metric ที่แก้. จะลบค่าใช้ `{value:null, flag:'no_data'}`; ไม่ส่ง = ไม่แตะ.
6. **เหตุผลการแก้:** เพิ่มคอลัมน์ `reason` ใน `entry_history`; API history คืนค่านี้.
7. **dataVersion:** ไม่ bump ตอนเผยแพร่. `dataVersion` = รุ่นไฟล์ Excel ฐาน; เพิ่ม `updatedAt` + `entriesVersion` แยก. `seed()` เปลี่ยนเป็น “seed เมื่อ `cells` ว่าง” และ import รุ่นใหม่ต้อง merge ตาม key ไม่ลบ web rows.
8. **สถานะ:** `flag` รองรับ `ok|zero|no_data|na|awaiting`. `no_data`, `na`, `zero` นับเป็น “กรอกแล้ว”. ความครบ = metric ที่หน่วยนั้นมีข้อมูลใน 12 งวดล่าสุด (union) ลบ metric ที่ role มองไม่เห็น. ไม่มีตาราง applicability แยกในเฟสนี้.
9. **ช่วงแก้ของ nurse:** งวดปัจจุบัน + 1 งวดก่อน; งวดเก่ากว่านั้นเฉพาะ data role. งวดอนาคตบล็อกทุก role.

### สิ่งที่ reviewer ชี้และปิดแล้ว
- ตารางซ้ำ → เหลือ `cells`
- rate/หน่วยปน → กติกาตามหน่วย
- coverageEnd นิ่ง → คำนวณจาก API
- conflict override → web ชนะ + decision อัตโนมัติ
- partial update → ระบุชัด
- reason หาย → เพิ่มคอลัมน์
- seed wipe → seed เมื่อว่าง + merge
- flag/completeness → นิยามชัด
- backdating → 2 งวดสำหรับ nurse

