# Data Entry — Operations

## เริ่มระบบ

```powershell
node server/index.mjs        # API + SQLite ที่ server/data/nursing.sqlite
node node_modules\vite\bin\vite.js --port 5184
```

เปิด `http://localhost:5184/?page=entry`

`vite.config.ts` proxy `/api` ไปที่ `http://127.0.0.1:8787` โดยค่าเริ่มต้น. อย่าใช้ `localhost`
เป็นปลายทาง proxy บน Windows เพราะอาจถูกแปลงเป็น `::1` ขณะที่ API ผูกกับ IPv4 ทำให้ request
ตกลงไปที่ `index.html` แล้วหน้า entry ขึ้น “ต้องเชื่อมต่อเซิร์ฟเวอร์”. เปลี่ยนปลายทางได้ด้วย
`VITE_API_TARGET`.

ถ้า API ไม่ทำงาน เว็บยังเปิดได้จาก `src/data/dataset.json` แต่หน้า entry เป็น read-only และ topbar แสดง “โหมดไฟล์”.

## การไหลของข้อมูล

1. หน่วยงานเลือกงวด + หน่วยงาน
2. กรอกค่า หรือเลือก ไม่มีข้อมูล / ไม่เกี่ยวข้อง
3. กด “บันทึกและเผยแพร่”
4. ค่าเขียนลง `cells` (`origin='web'`) และขึ้นแดชบอร์ดทันที
5. ทุกครั้งถูกบันทึกใน `entry_history`

ไม่มีขั้นอนุมัติ. คำเตือน (ค่าเปลี่ยน >50%, 0 หลังเดือนก่อนมีค่า) ต้องกดยืนยันอีกครั้ง.

## สิทธิ์

| role | แก้ไข | ช่วงงวด |
|---|---|---|
| nurse | หน่วยที่ผูกใน `unit_members` | ปัจจุบัน + 1 งวดก่อน |
| data | ทุกหน่วย | ทุกงวดที่ไม่ใช่อนาคต |
| exec | อ่าน | — |

เข้าสู่ระบบด้วยบัญชีนำร่องที่หน้าแรก. สิทธิ์มาจากเซสชันฝั่งเซิร์ฟเวอร์ (คุกกี้ `HttpOnly`)
สลับเองในเบราว์เซอร์ไม่ได้. รหัสผ่านจริงตั้งด้วย env `NURSING_PASSWORDS` (JSON).

งวดอนาคตบล็อกทุก role. งวดที่ล็อก: nurse แก้ไม่ได้; data แก้ได้แต่ต้องใส่เหตุผล.

ตัวเลือกงวดสร้างจากงวดที่มีในฐานข้อมูล บวกงวดก่อนหน้าและงวดปัจจุบันเสมอ เพื่อให้ nurse
ส่งข้อมูลเดือนที่เพิ่งจบได้. ค่าเริ่มต้นของหน้า: nurse = งวดก่อนหน้า, data = งวดล่าสุดที่มีข้อมูล.

## ล็อกงวด

- หน้า “ภาพรวมการกรอก” → ปุ่ม “ล็อกงวด” (เฉพาะ data)
- API: `POST /api/periods/YYYY-MM/lock` หรือ `/unlock`
- ควรล็อกหลังตรวจเดือนนั้นเสร็จ เพื่อกันแก้เงียบ

## สำรองข้อมูล

```bash
pnpm run backup                 # -> backups/nursing-YYYYMMDD-HHmm.sqlite
BACKUP_KEEP_DAYS=30 pnpm run backup
```

สคริปต์ใช้ `VACUUM INTO` (สำรองได้ขณะเซิร์ฟเวอร์ทำงาน) แล้วเปิดไฟล์สำรองตรวจว่า
จำนวนแถวใน `cells` ตรงกับต้นทาง — ถ้าไม่ตรงจะโยน error และไม่ถือว่าสำเร็จ
เก็บไฟล์ย้อนหลัง 14 วันโดยค่าเริ่มต้น (`BACKUP_KEEP_DAYS`), โฟลเดอร์ `backups/` ถูก ignore ไม่ขึ้น Git

ตัวแปรที่ใช้: `DB_PATH` (ต้นทาง), `BACKUP_DIR` (ปลายทาง), `BACKUP_KEEP_DAYS`

### กู้คืน

```bash
# 1) หยุดเซิร์ฟเวอร์ก่อน เพื่อไม่ให้มี -wal ค้าง
# 2) เก็บของเดิมไว้เผื่อกรณีผิดพลาด
mv server/data/nursing.sqlite server/data/nursing.before-restore.sqlite
# 3) เอาไฟล์สำรองไปแทน
cp backups/nursing-20261202-1004.sqlite server/data/nursing.sqlite
# 4) สตาร์ทเซิร์ฟเวอร์แล้วตรวจ /api/health และจำนวนแถว
pnpm server
```

หลังกู้คืน ระบบจะสร้าง `-wal`/`-shm` ใหม่เอง; อย่าลบไฟล์ `-wal` ของฐานข้อมูลที่กำลังใช้งาน

## นำเข้าข้อมูลทั้งหมดจาก Excel

เมื่อไฟล์ Excel เปลี่ยน:

```powershell
# 1) วางไฟล์ชื่อ สถิติรายงานประจำเดือนฝ่ายการปี2569.xlsx ที่ root โปรเจกต์
python scripts\extract.py          # เขียน src/data/dataset.json + quality.json
node scripts\import_all.mjs       # reseed SQLite; เก็บแถวที่กรอกเว็บไว้
# 2) restart server
node server/index.mjs
```

`import_all.mjs` ลบเฉพาะแถว `origin='seed'` แล้วนำเข้าใหม่ทั้งหมด; แถว `origin='web'` ไม่ถูกลบ.

## นำเข้าค่าจากชุดข้อมูลเดิม

สคริปต์สร้าง payload จาก `dataset.json` ที่สกัดจาก Excel แล้ว:```powershell
python scripts\entry_payload.py --period 2026-10 --unit W5
python scripts\entry_payload.py --period 2026-10 --unit W5 --apply http://localhost:8787
```

- dry-run พิมพ์ JSON; `--apply` ส่งด้วย `pilot-data`
- `--apply` จะดึง version ล่าสุดจาก `/api/entries` มาใส่ทุกเซลล์ที่มีอยู่แล้ว เพราะ `PUT /api/entries`
  บังคับ `version` เมื่อเซลล์มีอยู่ (กันการเขียนทับ) — เซลล์ใหม่ส่งโดยไม่มี version ได้
- ใช้เมื่อต้องการ migrate ค่าเก่าที่ตรวจแล้ว ไม่ใช่การ import Excel สด
- การ import Excel สดยังต้องผ่าน `scripts/extract.py` ก่อน

## ตรวจสอบ

```powershell
pnpm run test:server          # node --test "server/*.test.mjs"
node node_modules\vitest\vitest.mjs run
node node_modules\typescript\bin\tsc --noEmit
node node_modules\eslint\bin\eslint.js .
node node_modules\vite\bin\vite.js build --outDir "$env:TEMP\hd-build" --emptyOutDir
```

## ข้อจำกัดที่รู้

- ใช้บัญชีนำร่อง + คุกกี้เซสชัน ยังไม่มี SSO; ต้องตั้ง `NURSING_PASSWORDS` และ `COOKIE_SECURE=1` บน HTTPS
- `/api/dataset` ส่งข้อมูลทั้งหมดให้ผู้ใช้ที่ล็อกอิน (เท่าระดับเดียวกับ JSON ที่ฝังใน bundle)
- decision ของ conflict ที่สร้างจากเว็บถูก hydrate ให้ client เมื่อโหลด dataset
- ข้อมูล พ.ย.–ธ.ค. 2569 จะมีเมื่อมีคนกรอก; ตัวเลือกงวดขยายอัตโนมัติ
- API เสิร์ฟไฟล์เว็บจาก `dist/` เมื่อรัน `pnpm build` แล้ว (โหมด production เซิร์ฟเวอร์เดียว)

## หน้าตารางข้อมูล

`http://localhost:5184/?page=records`

- **รายหน่วย** — matrix ตัวชี้วัด × เดือน, เลือกหน่วย/ช่วงเดือน/แหล่งข้อมูล
- **รายการข้อมูล** — ตาราง records พร้อม pagination, กรองหน่วย/ตัวชี้วัด/สถานะ/แหล่ง
- คลิกค่า → รายละเอียด + ประวัติ + ปุ่ม “ไปแก้ไข” (เปิดหน้ากรอกพร้อม period/unit)
- “ส่งออก CSV” ใช้ตัวกรองเดียวกัน; ไฟล์เป็น UTF-8 BOM เปิด Excel ได้
- ค่า Excel ที่ยังติด conflict แสดง “รอตรวจ”; ค่าที่กรอกเว็บแสดงปกติ

## ตามไฟล์ Excel (ค่าดิบ)

แท็บ “ตามไฟล์ Excel” ในหน้า `?page=records` แสดงทุกชีตตามตำแหน่งเดิม (แถว/คอลัมน์/merged)
โดยอ่านจาก `public/data/workbook.json`.

```powershell
python scripts\dump_workbook.py   # รันใหม่เมื่อไฟล์ Excel เปลี่ยน
```

ค่าที่แสดงเป็นค่าดิบจากไฟล์ (เช่น 0.925) อาจต่างจากค่าที่ปรับหน่วยแล้วใน Dataset (92.5).


