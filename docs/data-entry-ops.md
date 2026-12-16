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
| exec | อ่าน (รวมหมวดคุณภาพ) | — |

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
BACKUP_KEY='...' BACKUP_MIRROR_DIR=/mnt/offsite pnpm run backup   # เข้ารหัส + สำเนาที่สอง
```

สคริปต์ใช้ `VACUUM INTO` (สำรองได้ขณะเซิร์ฟเวอร์ทำงาน) แล้วเปิดไฟล์สำรองตรวจว่า
จำนวนแถวใน `cells` ตรงกับต้นทาง — ถ้าไม่ตรงจะโยน error และไม่ถือว่าสำเร็จ
เก็บไฟล์ย้อนหลัง 14 วันโดยค่าเริ่มต้น (`BACKUP_KEEP_DAYS`), โฟลเดอร์ `backups/` ถูก ignore ไม่ขึ้น Git

- `BACKUP_KEY` เข้ารหัส AES-256-GCM (hex 64 ตัว หรือ passphrase) ไฟล์ลงท้าย `.sqlite.enc`
- `BACKUP_MIRROR_DIR` คัดลอกไฟล์สำรอง (ที่เข้ารหัสแล้วถ้าเปิดใช้) ไปอีกที่
- `BACKUP_WEBHOOK_URL` POST JSON `{ok, file, rows, error}` เพื่อแจ้งเตือน

ตัวแปรที่ใช้: `DB_PATH` (ต้นทาง), `BACKUP_DIR` (ปลายทาง), `BACKUP_KEEP_DAYS`

### ตั้งเวลาสำรองอัตโนมัติ

```powershell
# Windows Task Scheduler — วันละ 21:00
schtasks /Create /TN "NursingDBBackup" /SC DAILY /ST 21:00 ^
  /TR "cmd /c cd /d C:\path\to\Hospital-Dashboard && pnpm run backup"
```

```bash
# Linux/macOS — cron วันละ 21:00
0 21 * * * cd /srv/hospital-dashboard && BACKUP_KEEP_DAYS=30 pnpm run backup >> /var/log/nursing-backup.log 2>&1
```

ทดสอบกู้คืนจริงอย่างน้อยเดือนละครั้ง — สำเนาที่ยังไม่เคยเปิดอ่านไม่ใช่การสำรองข้อมูล

### กู้คืน

```bash
pnpm run restore -- backups/nursing-20261202-1004.sqlite          # ต้องหยุดเซิร์ฟเวอร์ก่อน
pnpm run restore -- backups/nursing-20261202-1004.sqlite --force  # เขียนทับฐานข้อมูลเดิม
```

สคริปต์ตรวจ `PRAGMA integrity_check`, จำนวนแถว และรุ่นข้อมูลทั้งก่อนและหลังคัดลอก
ถ้าไฟล์เสียจะหยุดโดยไม่แตะฐานข้อมูลเดิม. หลังกู้คืนเปิดเซิร์ฟเวอร์แล้วตรวจ `/api/health`
และหน้า “คุณภาพข้อมูล”.

## นำเข้าข้อมูลทั้งหมดจาก Excel

เมื่อไฟล์ Excel เปลี่ยน:

```powershell
pnpm run publish
```

`publish` ทำสามขั้นให้อัตโนมัติ: `scripts/extract.py` → `scripts/import_all.mjs` → ตรวจว่า
จำนวนแถวในฐานข้อมูลตรงกับ `dataset.json` และรุ่นข้อมูลตรงกัน. ถ้าไม่ตรงจะ exit code 1.

`import_all.mjs` ลบเฉพาะแถว `origin='seed'` แล้วนำเข้าใหม่ทั้งหมดใน transaction เดียว;
แถว `origin='web'` ไม่ถูกลบ. เซิร์ฟเวอร์ที่เปิดอยู่เห็นข้อมูลใหม่หลัง commit ทันที —
**ไม่ต้องรีสตาร์ต API**.

ตรวจสุขภาพระบบ:

```bash
curl http://localhost:8787/api/health
# {"ok":true,"version":"v2569.1","cells":1964,"periods":118,"lastWrite":"...","uptimeSec":123}
```

เซิร์ฟเวอร์เขียน log บรรทัดเดียวต่อคำขอ (`GET /api/dataset 200 12.4ms`) ยกเว้น `/api/health`
เพื่อไม่ให้ log ท่วมเมื่อมีตัวตรวจสุขภาพยิงถี่.

## นำเข้าค่าจากชุดข้อมูลเดิม

สคริปต์สร้าง payload จาก `dataset.json` ที่สกัดจาก Excel แล้ว:```powershell
python scripts\entry_payload.py --period 2026-10 --unit W5
python scripts\entry_payload.py --period 2026-10 --unit W5 --apply http://localhost:8787
```

- dry-run พิมพ์ JSON; `--apply` เข้าสู่ระบบด้วย `NURSING_USER` / `NURSING_PASSWORD`
  (ค่าเริ่มต้น `pilot-data` / `data-pilot-2569`) แล้วใช้คุกกี้เซสชัน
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

## ติดตามรายการขัดแย้ง

- เฉพาะสิทธิ์ `data` มอบหมายผู้ติดตามได้ (PUT `/api/conflicts/:key/task`)
- ค่าเริ่มต้นกำหนดส่ง = วันนี้ + 7 วัน; แก้เป็นวันใดก็ได้ หรือเว้นว่าง
- งานที่มอบหมายเก็บใน `conflict_tasks`, ส่งไปกับ `/api/dataset` และ `/api/conflicts`
- การแจ้งเตือนเป็นแบบบนหน้าจอ: ป้ายตัวเลขที่เมนู “คุณภาพข้อมูล”, บรรทัด “ติดตาม: …” และแจ้งเตือนเมื่อเลยกำหนด
- ยังไม่มีการส่งอีเมล/LINE — ต้องต่อระบบแจ้งเตือนของโรงพยาบาลก่อน

## บัญชีและความปลอดภัย

- บัญชีเก็บในตาราง `users` (รหัสผ่าน scrypt) สร้าง/แก้ผ่าน `GET/POST/PATCH /api/users` หรือหน้า “ผู้ใช้” (สิทธิ์ data)
- ผิดรหัสติดกัน 10 ครั้ง ล็อกบัญชี 15 นาที; ทุกครั้งถูกบันทึกใน `audit_log` (`auth.login_failed`, `auth.login_locked`)
- `POST /api/logout-all` ยกเลิกทุกเซสชันของบัญชี (ปุ่ม “ออกจากทุกเครื่อง”)
- เปลี่ยนสิทธิ์/รหัสผ่าน/ปิดบัญชี จะยกเลิกเซสชันเดิมของผู้ใช้คนนั้น
- จำกัดคำขอ: 30 วินาที/คำขอ, 15 วินาทีสำหรับหัวข้อ, 5 วินาที keep-alive
- ทดสอบโหลดเบา: `pnpm run load:smoke` (ต้องมี API รันอยู่; เกณฑ์ p95 ≤ 1,000 ms และไม่มีคำขอล้มเหลว)

## โครงสร้างฐานข้อมูลและการย้ายรุ่น

`server/db.mjs` มี `MIGRATIONS` เรียงตาม `version` และตาราง `schema_migrations` บันทึกว่ารันอะไรแล้ว
เมื่อเปิดฐานข้อมูลเดิม ระบบจะรันเฉพาะ migration ที่ยังไม่เคยรัน ใน transaction แยกทีละตัว

- เพิ่มการเปลี่ยนแปลง schema ให้เพิ่ม object ใหม่ใน `MIGRATIONS` (ห้ามแก้ของเก่า)
- เปิดฐานข้อมูลใหม่หนึ่งครั้งเพื่อทดสอบ: `pnpm run test:server`
- ฐานข้อมูลเดิมจะได้คอลัมน์/ตารางใหม่โดยไม่ต้องลบข้อมูล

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
โดยอ่านผ่าน `/api/workbook` จาก `server/assets/workbook.json` (ต้องเข้าสู่ระบบก่อน).

```powershell
python scripts\dump_workbook.py   # รันใหม่เมื่อไฟล์ Excel เปลี่ยน
```

ค่าที่แสดงเป็นค่าดิบจากไฟล์ (เช่น 0.925) อาจต่างจากค่าที่ปรับหน่วยแล้วใน Dataset (92.5).


