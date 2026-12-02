# แดชบอร์ดฝ่ายการพยาบาล — โรงพยาบาลมิตรภาพสามัคคี

เว็บแดชบอร์ดสำหรับติดตามตัวชี้วัดรายเดือนของฝ่ายการพยาบาล ตั้งแต่ภาพรวมผู้บริหารไปจนถึงการกรอกข้อมูลรายหน่วยงาน
ข้อมูลเป็น **ค่าสรุประดับเดือน × หน่วยงาน × ตัวชี้วัด** ไม่มีข้อมูลผู้ป่วยรายบุคคล

- **Frontend** — React 19 + TypeScript + Vite (UI ภาษาไทย, ธีมขาว–เทาอ่อน เน้นสีเขียวน้ำทะเล (teal))
- **Backend** — HTTP server ของ Node (`node:http`) + SQLite ผ่าน `node:sqlite` (ไม่ต้องติดตั้งฐานข้อมูลเพิ่ม)
- **ข้อมูลตั้งต้น** — `src/data/dataset.json` / `quality.json` ที่สกัดจากไฟล์ Excel รายงานประจำเดือน
- **แผ่นงาน** — แดชบอร์ด, กรอกข้อมูล, ตารางข้อมูล, จัดเรียงแดชบอร์ด, สำรวจข้อมูล, คุณภาพข้อมูล, พจนานุกรม

## สิ่งที่ต้องมี

| เครื่องมือ | เวอร์ชัน |
|---|---|
| Node.js | 22 ขึ้นไป (ต้องมี `node:sqlite`) — CI ใช้ Node 22.23.5 |
| pnpm | 10 (โปรเจกต์ใช้ `pnpm-lock.yaml` ไม่มี `package-lock.json`) |
| Python | 3.12 + `openpyxl` ตาม `requirements.txt` (เฉพาะเมื่อรันสคริปต์สกัด/ทดสอบข้อมูลจาก Excel) — CI ใช้ 3.12.16 |

## โครงสร้างโปรเจกต์

```
src/                 React app (pages/, components/, lib/, data/)
server/              API + SQLite (app.mjs, db.mjs, index.mjs, *.test.mjs)
server/data/         ฐานข้อมูลจริง nursing.sqlite (+ -wal/-shm) — ไม่ถูก commit
scripts/             สคริปต์สกัด Excel / นำเข้า / ทดสอบข้อมูล (Python, Node)
public/data/         workbook.json (ค่าดิบตามชีต Excel)
docs/                เอกสารปฏิบัติการและผลตรวจข้อมูล
```

## ติดตั้งและรันโหมดพัฒนา

```bash
pnpm install
pnpm dev
```

เปิด http://127.0.0.1:5173 — Vite proxy `/api` ไปที่ `http://127.0.0.1:8787` ให้อัตโนมัติ
(ใช้ `127.0.0.1` ไม่ใช่ `localhost` เพราะบน Windows `localhost` อาจชี้ไป `::1` แล้ว proxy ต่อ API ไม่ติด;
เปลี่ยนปลายทางได้ด้วย `VITE_API_TARGET`)

ถ้ายังไม่เปิด API เว็บยังใช้งานได้จากไฟล์ `src/data/dataset.json` (topbar จะแสดง “ไฟล์สำรอง” และแก้ไขไม่ได้)

### โหมดข้อมูลทดสอบ

```bash
pnpm dev:sample      # หรือ pnpm build:sample
```

อ่าน `src/data/sample/*.json` แทนข้อมูลจริง ไม่แตะไฟล์ข้อมูลจริงเลย — เหมาะกับเครื่องที่ไม่มีข้อมูลโรงพยาบาล

## ตัวแปรสภาพแวดล้อม

คัดลอกไฟล์ตัวอย่างแล้วแก้ตามต้องการ (ไฟล์ `.env` ถูก ignore ไม่ขึ้น Git):

```bash
cp .env.sample .env
```

| ตัวแปร | ค่าใน `.env.sample` | ใช้ที่ไหน | ความหมาย |
|---|---|---|---|
| `VITE_DATASET` | `sample` | ฝั่งเว็บ (build time) | ตั้งเป็น `sample` เพื่ออ่านชุดข้อมูลทดสอบ ไม่ตั้ง = ข้อมูลจริง |

ตัวแปรฝั่งเซิร์ฟเวอร์ (ตั้งตอนรัน ไม่ผ่าน `.env`):

| ตัวแปร | ค่าเริ่มต้น | ความหมาย |
|---|---|---|
| `PORT` | `8787` | พอร์ตของ API |
| `DB_PATH` | `server/data/nursing.sqlite` | ที่เก็บไฟล์ SQLite (ใช้ `:memory:` สำหรับทดลองได้) |

> ตัวแปรที่ขึ้นต้นด้วย `VITE_` จะถูกฝังลงบันเดิลฝั่งเบราว์เซอร์ — ห้ามใส่ความลับ

## รัน API server

```bash
pnpm server                                  # http://localhost:8787
PORT=8788 DB_PATH=/tmp/test.sqlite pnpm server
```

ครั้งแรกที่รัน ระบบจะสร้างตารางและนำเข้าข้อมูลจาก `dataset.json` ให้อัตโนมัติ (`seed`) โดยไม่ลบแถวที่กรอกผ่านเว็บ

ตรวจว่า API ทำงาน:

```bash
curl http://localhost:8787/api/health                        # {"ok":true} — ไม่ต้องใช้ header
curl -H 'x-pilot-user: pilot-data' http://localhost:8787/api/dataset   # เส้นทางอื่นต้องมี header
```

การยืนยันตัวตนเป็น **โหมดนำร่อง**: ฝั่งเว็บส่ง header `x-pilot-user` ตามสิทธิ์ที่เลือกใน topbar
(`pilot-nurse` / `pilot-data` / `pilot-exec`) ยังไม่มี SSO — ใช้ได้เฉพาะเดโมภายในเท่านั้น

เส้นทางหลัก: `/api/health`, `/api/meta`, `/api/dataset`, `/api/periods`, `/api/units`, `/api/metrics`,
`/api/cells`, `/api/records`, `/api/entries`, `/api/entries/history`, `/api/conflicts`, `/api/audit`,
`/api/periods/:period/lock`

## รันเทสต์

```bash
pnpm test              # unit test ฝั่งเว็บ (vitest)
pnpm run test:server   # API test (node --test server/)
pnpm run test:data     # ตรวจความถูกต้องของข้อมูลที่สกัดจาก Excel (Python)
pnpm run test:data:sample
pnpm run test:e2e      # E2E (Playwright) — สตาร์ท API บนพอร์ต 8788 ใช้ DB ในหน่วยความจำ
```

E2E ใช้ Vite พอร์ต 5184 และ API พอร์ต 8788 โดย proxy ชี้ด้วย `VITE_API_TARGET`
ทำให้ไม่แตะ `server/data/nursing.sqlite` เลย — ครั้งแรกต้องติดตั้งเบราว์เซอร์ด้วย
`pnpm exec playwright install chromium`

## ตรวจคุณภาพโค้ด (ตรงกับ CI)

```bash
pnpm exec tsc --noEmit     # 1) type check
pnpm run lint              # 2) eslint .
pnpm test                  # 3) vitest run
pnpm run test:server       # 4) node --test server/
pnpm exec vite build       # 5) production build
```

CI (`.github/workflows/ci.yml`) รันทั้ง 5 ขั้นนี้บน Ubuntu + Node 22.23.5 + pnpm 10.34.9 ทุกครั้งที่ push และ pull request
โดยมี `pnpm install --frozen-lockfile` เป็นขั้นเตรียมก่อนหน้า และเพิ่มขั้น `pnpm run test:data` (Python 3.12 + `openpyxl`)
ต่อจากขั้น API tests เพื่อตรวจว่าข้อมูลที่สกัดจาก Excel ตรงกับไฟล์ที่ commit ไว้
จากนั้นรัน E2E ด้วย Playwright (ติดตั้ง Chromium ใน CI) และมี job `windows` แยกที่รัน API tests + data tests
เพื่อจับปัญหาข้ามระบบปฏิบัติการ (เช่น CRLF)

เพื่อให้รอบ CI ซ้ำได้ผลเดิม: action ทุกตัว pin ด้วย commit SHA (มีชื่อ tag กำกับใน comment), Node/Python/pnpm ล็อกที่ `22.23.5` / `3.12.16` / `10.34.9`
และเปิด cache ของ pnpm/pip (pip ใช้ hash ของ `requirements.txt` เป็น key)

## ข้อมูลและสคริปต์เสริม

ติดตั้ง dependency ฝั่ง Python ก่อน (เวอร์ชันถูกล็อกไว้ใน `requirements.txt`):

```bash
python -m pip install -r requirements.txt
```

```bash
pnpm run data              # สกัด Excel -> src/data/dataset.json + quality.json
pnpm run data:sample       # สร้างชุดข้อมูลทดสอบ
node scripts/import_all.mjs   # นำเข้า SQLite ใหม่ (เก็บแถว origin='web' ไว้)
python scripts/dump_workbook.py  # สร้าง public/data/workbook.json
```

ต้องวางไฟล์ `สถิติรายงานประจำเดือนฝ่ายการปี2569.xlsx` ไว้ที่ root ของโปรเจกต์ก่อนรันสคริปต์ที่อ่าน Excel

## เอกสารเพิ่มเติม

- [`docs/data-entry-ops.md`](docs/data-entry-ops.md) — วิธีใช้งานหน้ากรอกข้อมูล, สิทธิ์, ล็อกงวด, สำรองข้อมูล
- [`docs/data-audit-2026-11-30.md`](docs/data-audit-2026-11-30.md) — ประเด็นข้อมูลที่ค้างตรวจ

## ข้อจำกัดที่ทราบ

- การยืนยันตัวตนเป็น pilot header ยังไม่มี SSO/รหัสผ่านจริง
- `/api/dataset` ส่งข้อมูลทั้งชุดให้ผู้ใช้ที่ล็อกอิน (ละเอียดเท่ากับ JSON ที่ฝังในบันเดิล)
- ไฟล์ฐานข้อมูลจริง `server/data/*.sqlite`, `-wal`, `-shm` ถูก ignore ไม่ขึ้น Git
- ไฟล์ข้อมูลจริง (`src/data/dataset.json`, `quality.json`, `public/data/workbook.json`, `.xlsx` ต้นทาง)
  ถูก commit เพื่อให้ build ได้ — ควรใช้ repo แบบ private และเปลี่ยนเป็น public เฉพาะเมื่อย้ายข้อมูลจริงออกแล้ว
