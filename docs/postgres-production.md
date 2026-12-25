# PostgreSQL สำหรับ Production

Hospital Dashboard รองรับฐานข้อมูล 2 แบบผ่าน `DB_DRIVER`:

- `sqlite` — ค่าเริ่มต้นสำหรับ dev และเทสต์ (ไฟล์ `server/data/nursing.sqlite`)
- `postgres` — สำหรับ production ใช้ `DATABASE_URL`

ถ้าตั้ง `DATABASE_URL` โดยไม่ตั้ง `DB_DRIVER` ระบบจะเลือก `postgres` อัตโนมัติ

## 1. เตรียมฐานข้อมูล

### แบบมีผู้ดูแลระบบ (แนะนำ)
```bash
export ADMIN_DATABASE_URL='postgres://postgres:adminpass@db-host:5432/postgres'
export APP_DB_PASSWORD='รหัสผ่านยาวอย่างน้อย 12 ตัวอักษร'
export DB_NAME='nursing'
pnpm db:setup
```
สคริปต์จะสร้าง role `nursing_app` (ถ้ายังไม่มี), สร้างฐานข้อมูล, กำหนดสิทธิ์ขั้นต่ำ, รัน schema และ migration พร้อมสร้างบัญชีนำร่อง

### แบบสร้างฐานข้อมูลเองด้วย psql
```bash
psql "$ADMIN_DATABASE_URL" -v app_password='รหัสจริง' -v db_name=nursing -f apps/backend/sql/02_roles.sql
export DATABASE_URL='postgres://nursing_app:รหัสจริง@db-host:5432/nursing'
pnpm db:setup
```

`apps/backend/sql/01_schema.sql` เป็น schema ที่รันซ้ำได้ (`CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`)

## 2. ตัวแปรสภาพแวดล้อม

| ตัวแปร | ค่า | คำอธิบาย |
|---|---|---|
| `DB_DRIVER` | `postgres` | ใช้ PostgreSQL |
| `DATABASE_URL` | `postgres://user:pass@host:5432/nursing` | การเชื่อมต่อหลักของแอป |
| `PGSSLMODE` | `require` หรือ `verify-full` | เปิด TLS (ไม่บังคับ) |
| `DB_POOL_SIZE` | `10` | จำนวน connection สูงสุด |
| `DB_CONNECT_TIMEOUT_MS` | `10000` | เวลารอเชื่อมต่อ |
| `DB_IDLE_TIMEOUT_MS` | `30000` | ปิด connection ที่ว่าง |
| `NURSING_PASSWORDS` | JSON | รหัสผ่านจริงของบัญชีนำร่อง |
| `COOKIE_SECURE` | `1` | ตั้งเมื่อให้บริการผ่าน HTTPS |
| `TRUST_PROXY` | `1` | ตั้งเมื่ออยู่หลัง reverse proxy ที่ควบคุมเอง |
| `ADMIN_DATABASE_URL` | URL ผู้ดูแล | ใช้เฉพาะ `db:setup` |

## 3. Migration

```bash
pnpm db:migrate
```
- รันภายใน advisory lock กันหลายอินสแตนซ์รันซ้อน
- บันทึก version ใน `schema_migrations`
- รันซ้ำได้ ไม่มีผลข้างเคียง

## 4. นำเข้าข้อมูลกลาง (seed)

เซิร์ฟเวอร์เรียก `seed()` ตอนเริ่มทำงานอัตโนมัติ:
- ถ้า `kv.dataVersion` ตรงกับ `dataset.json` และมีข้อมูลแล้ว จะไม่ทำอะไร
- ไม่ลบหรือเขียนทับแถวที่ `origin = 'web'`

นำเข้าข้อมูลกลางแบบบังคับ (ไม่ลบข้อมูลเว็บ):
```bash
pnpm run import
```
หรือ
```bash
node scripts/import_all.mjs
```

## 5. ย้ายข้อมูลจาก SQLite เดิม

หยุดการเขียนก่อนย้าย (maintenance window)

```bash
# 1) สำรอง SQLite เดิม
pnpm run backup

# 2) ดูจำนวนแถวก่อนย้าย
SQLITE_PATH=server/data/nursing.sqlite pnpm db:import-sqlite --dry-run

# 3) ย้ายจริง (ไม่เขียนทับแถวที่มีอยู่แล้วใน PostgreSQL)
SQLITE_PATH=server/data/nursing.sqlite DATABASE_URL='postgres://...' pnpm db:import-sqlite

# 4) ตรวจความครบถ้วน
DATABASE_URL='postgres://...' pnpm db:verify
```

ข้อมูลที่ย้าย: users, unit_members, sessions, units, metrics, sources, cells, entry_history, periods, conflicts, decisions, conflict_tasks, audit_log, kv

## 6. สำรองและกู้คืน

ต้องมีคำสั่ง `pg_dump` / `pg_restore` ในเครื่อง production

```bash
DATABASE_URL='postgres://...' pnpm db:backup
DATABASE_URL='postgres://...' pnpm db:restore -- backups/nursing-pg-YYYYMMDD-HHmm.dump --force
```

ตัวเลือก: `BACKUP_DIR`, `BACKUP_KEEP_DAYS`, `BACKUP_MIRROR_DIR`, `PG_DUMP_BIN`, `PG_RESTORE_BIN`

## 7. เริ่มเซิร์ฟเวอร์ production

```bash
pnpm build
NODE_ENV=production DB_DRIVER=postgres DATABASE_URL='postgres://...' NURSING_PASSWORDS='{"nurse1":"..."}' pnpm server:forever
```

- โหมด `NODE_ENV=production` ใช้ PostgreSQL เท่านั้น: ถ้าไม่ตั้ง `DATABASE_URL` หรือตั้ง `DB_DRIVER=sqlite` เซิร์ฟเวอร์จะไม่เริ่ม
- หน้าเว็บแสดงสถานะ “คลังข้อมูลกลาง · PostgreSQL” และไม่มีไฟล์สำรอง/มุมมอง Excel ในโหมด production

Health check: `GET /api/health` คืน `ok`, `driver`, `version`, `cells`, `periods`, `lastWrite`

- ถ้าเชื่อมต่อฐานข้อมูลไม่ได้ตอนเริ่ม เซิร์ฟเวอร์หยุดพร้อมข้อความ “เริ่มเซิร์ฟเวอร์ไม่ได้: ฐานข้อมูลไม่พร้อมใช้งาน” (ไม่เปิดพอร์ตค้าง)
- ถ้าฐานข้อมูลขาดการเชื่อมต่อขณะทำงาน `/api/health` คืน HTTP 503 `{"error":"ฐานข้อมูลไม่พร้อมใช้งาน"}` และหน้าเข้าสู่ระบบแสดงทางเปิดไฟล์สำรองอ่านอย่างเดียว
- ไฟล์สำรองฝั่งเว็บมีเฉพาะโหมดพัฒนา/ข้อมูลทดสอบ (อ่านอย่างเดียว) ไม่มีในโหมด production

## 8. Rollback

หากต้องย้อนกลับไป SQLite ระหว่างเปลี่ยนผ่าน:
1. หยุดเซิร์ฟเวอร์ PostgreSQL
2. ตั้ง `DB_DRIVER=sqlite` และ `DB_PATH=server/data/nursing.sqlite` (ไฟล์เดิมไม่ถูกแก้ระหว่างย้าย)
3. เริ่มเซิร์ฟเวอร์ใหม่

## 9. ทดสอบ

```bash
pnpm test:server
```
- เทสต์ทั้งหมดรันบน SQLite ที่อยู่ในหน่วยความจำ
- ตั้ง `TEST_DATABASE_URL` ที่ชี้ฐานข้อมูลชื่อมีคำว่า `test` เพื่อรันเทสต์ PostgreSQL เพิ่ม (`apps/backend/src/pg.test.mjs`)
- เทสต์ PostgreSQL ต้องใช้ฐานข้อมูลทดสอบแยก และไม่ลบข้อมูลเดิมในฐานข้อมูลนั้น
- ตรวจความครบถ้วนของข้อมูลบนฐานข้อมูลทดสอบ/จริงได้ด้วย `DATABASE_URL=... pnpm db:verify` (อ่านอย่างเดียว ไม่แก้ข้อมูล)
