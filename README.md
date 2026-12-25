# แดชบอร์ดฝ่ายการพยาบาล — โรงพยาบาลมิตรภาพสามัคคี

เว็บแดชบอร์ดสำหรับติดตามตัวชี้วัดรายเดือนของฝ่ายการพยาบาล ตั้งแต่ภาพรวมผู้บริหารไปจนถึงการกรอกข้อมูลรายหน่วยงาน
ข้อมูลเป็น **ค่าสรุประดับเดือน × หน่วยงาน × ตัวชี้วัด** ไม่มีข้อมูลผู้ป่วยรายบุคคล

- **Frontend** — React 19 + TypeScript + Vite (UI ภาษาไทย, ธีมขาว–เทาอ่อน เน้นสีเขียวน้ำทะเล (teal))
- **Backend** — HTTP server ของ Node (`node:http`) + SQLite ผ่าน `node:sqlite` (ไม่ต้องติดตั้งฐานข้อมูลเพิ่ม)
- **ข้อมูลตั้งต้น** — `src/data/dataset.json` / `quality.json` ที่สกัดจากไฟล์ Excel รายงานประจำเดือน
- **แผ่นงาน** — แดชบอร์ด, รายงานสรุป (พิมพ์/PDF), กรอกข้อมูล, ตารางข้อมูล, จัดเรียงแดชบอร์ด, สำรวจข้อมูล, คุณภาพข้อมูล, ผู้ใช้ (จัดการบัญชี/หน่วย), พจนานุกรม
- **ส่งออก** — CSV ตามตัวกรอง หรือ `.xlsx` ครบ 26 ชีตตามต้นฉบับ (สร้างในเบราว์เซอร์ ไม่ต้องใช้ไลบรารีภายนอก)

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
server/assets/       workbook.json (ค่าดิบตามชีต Excel — อ่านผ่าน /api/workbook หลังล็อกอิน)
docs/                เอกสารปฏิบัติการและผลตรวจข้อมูล
```

## ติดตั้งและรันโหมดพัฒนา

```bash
pnpm install
pnpm dev
```

`pnpm dev` สตาร์ตทั้ง API (พอร์ต 8787) และ Vite (พอร์ต 5173) พร้อมกันในคำสั่งเดียว — รอ API ตอบ `/api/health` ก่อนแล้วค่อยเปิด Vite
และถ้า API ที่สตาร์ตไว้ตายหรือไม่ตอบ `/api/health` จะเริ่มใหม่ให้อัตโนมัติ
ถ้ามี API ที่ทำงานอยู่แล้วที่พอร์ต 8787 (เช่นรัน `pnpm server:forever` ไว้) จะใช้ตัวเดิมและเปิดแค่ Vite
เปลี่ยนพอร์ต API ได้ด้วย `PORT` และพอร์ต Vite ได้ด้วย `VITE_PORT` เช่น `PORT=8790 VITE_PORT=5190 pnpm dev`

เปิด http://127.0.0.1:5173 — Vite proxy `/api` ไปที่ API ให้อัตโนมัติ (ค่าเริ่มต้น `http://127.0.0.1:8787`;
ใช้ `127.0.0.1` ไม่ใช่ `localhost` เพราะบน Windows `localhost` อาจชี้ไป `::1` แล้ว proxy ต่อ API ไม่ติด;
เปลี่ยนปลายทางเองได้ด้วย `VITE_API_TARGET`)

ครั้งแรกจะพบหน้าเข้าสู่ระบบ ใช้บัญชีนำร่อง (ดูหัวข้อ “การยืนยันตัวตน”) — สิทธิ์ถูกกำหนดจากเซิร์ฟเวอร์
สลับเองในเบราว์เซอร์ไม่ได้อีกแล้ว

ถ้ายังไม่เปิด API เว็บยังใช้งานได้จากไฟล์ `src/data/dataset.json` (กด “ดูข้อมูลจากไฟล์สำรอง” ที่หน้าเข้าสู่ระบบ;
topbar จะแสดง “ไฟล์สำรอง” และแก้ไขไม่ได้)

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
| `DIST_DIR` | `dist` | โฟลเดอร์ไฟล์เว็บสำหรับโหมด production |
| `NURSING_PASSWORDS` | — | JSON กำหนดรหัสผ่านจริง เช่น `{"nurse1":"..."}`; ไม่ตั้ง = ใช้รหัสผ่านเริ่มต้นสำหรับพัฒนา |
| `COOKIE_SECURE` | — | ตั้ง `1` เมื่อเสิร์ฟผ่าน HTTPS เพื่อให้คุกกี้มี `Secure` |
| `TRUST_PROXY` | — | ตั้ง `1` เมื่ออยู่หลัง reverse proxy ที่เชื่อถือได้ เพื่อใช้ `X-Forwarded-For` จำกัดอัตรา per IP |
| `LOGIN_RATE_LIMIT` | `8` | จำนวนครั้งล็อกอินต่อ IP ใน 10 นาที (E2E ตั้ง 100) |
| `REQUEST_TIMEOUT_MS` | `30000` | เวลารอคำขอสูงสุด |
| `HEADERS_TIMEOUT_MS` | `15000` | เวลารอหัวข้อคำขอสูงสุด |
| `BACKUP_KEY` | — | เข้ารหัสไฟล์สำรองแบบ AES-256-GCM (hex 64 ตัว หรือ passphrase) |
| `BACKUP_MIRROR_DIR` | — | คัดลอกไฟล์สำรองไปอีกที่หนึ่ง |
| `BACKUP_WEBHOOK_URL` | — | POST แจ้งผลสำรองข้อมูลสำเร็จ/ล้มเหลว |
| `SOURCE_XLSX` | ไฟล์ปี 2569 | ไฟล์ Excel ต้นทาง (หรือใช้ `--source`) |
| `DATA_YEAR` | `2569` | ปี พ.ศ. ของข้อมูล (หรือใช้ `--year`) |

> ตัวแปรที่ขึ้นต้นด้วย `VITE_` จะถูกฝังลงบันเดิลฝั่งเบราว์เซอร์ — ห้ามใส่ความลับ

## การยืนยันตัวตน

- เข้าสู่ระบบที่ `POST /api/login` ด้วยชื่อผู้ใช้/รหัสผ่าน แล้วเซิร์ฟเวอร์ออกคุกกี้
  `nursing_session` (`HttpOnly`, `SameSite=Strict`, อายุ 12 ชั่วโมง)
- สิทธิ์ (`nurse` / `exec` / `data`) อ่านจากเซสชันฝั่งเซิร์ฟเวอร์เท่านั้น
  หัวข้อ `x-pilot-user` ถูกยกเลิกและใช้ไม่ได้แล้ว
- ออกจากระบบด้วยปุ่ม “ออกจากระบบ” หรือ `POST /api/logout`
- จำกัดการลองรหัสผ่าน 8 ครั้ง/10 นาทีต่อ IP และจำกัดการบันทึก 120 ครั้ง/นาทีต่อบัญชี

บัญชีนำร่องและรหัสผ่านเริ่มต้น (ใช้เฉพาะเครื่องพัฒนา):

| บัญชี | สิทธิ์ | รหัสผ่านเริ่มต้น |
|---|---|---|
| `nurse1` | พยาบาลวิชาชีพ | `123456` |
| `nurse2` | ผู้บริหาร | `123456` |
| `nurse3` | ผู้รับผิดชอบข้อมูล | `123456` |

ตั้งรหัสจริงก่อนใช้งานจริง:

```bash
NURSING_PASSWORDS='{"nurse1":"...","nurse2":"...","nurse3":"..."}' pnpm server
```

ยังไม่มี SSO — ต้องต่อระบบยืนยันตัวตนของโรงพยาบาลก่อนใช้กับผู้ใช้จริง

## รัน API server

```bash
pnpm server                                  # http://localhost:8787
PORT=8788 DB_PATH=/tmp/test.sqlite pnpm server
```

### ให้ API ทำงานตลอดเวลา (ไม่เจอ HTTP 502)

502 จากหน้าเว็บแปลว่า Vite ต่อ API (พอร์ต 8787) ไม่ได้ เพราะโปรเซส API หยุดไปแล้ว
รันผ่านตัวคุมโปรเซสแทน เพื่อให้เริ่ม API ใหม่ให้อัตโนมัติเมื่อโปรเซสตายหรือไม่ตอบ `/api/health`:

```bash
pnpm server:forever                          # รับ env เดียวกับ pnpm server (PORT, DB_PATH, NURSING_PASSWORDS)
HEALTH_INTERVAL_MS=15000 pnpm server:forever # ตรวจ /api/health ถี่ขึ้น (ค่าเริ่มต้น 30 วินาที)
```

- ตรวจ `/api/health` ทุก 30 วินาที ถ้าพลาด 3 ครั้งติดจะปิดโปรเซสเดิมแล้วเริ่มใหม่
- ถ้าโปรเซสลูกออกเอง จะเริ่มใหม่ใน 1 วินาที และถอยเป็นไม่เกิน 10 วินาทีเมื่อล้มซ้ำ
- กด `Ctrl+C` เพื่อหยุดทั้งตัวคุมและ API

ให้เริ่มเองตอนเปิดเครื่อง (Windows Task Scheduler ของผู้ใช้ปัจจุบัน ไม่ต้องสิทธิ์ผู้ดูแลระบบ):

```powershell
schtasks /Create /TN "Nursing API" /SC ONLOGON /TR "\"C:\Program Files\nodejs\node.exe\" \"C:\Users\hp\Documents\Hospital-Dashboard\scripts\serve-forever.mjs\"" /F
schtasks /Run /TN "Nursing API"    # เริ่มเดี๋ยวนี้
schtasks /Query /TN "Nursing API"  # ดูสถานะ
schtasks /Delete /TN "Nursing API" /F  # ยกเลิก
```

- หน้าต่าง console ที่เปิดจะต้องเปิดค้างไว้ ถ้าปิดหน้าต่าง API จะหยุด (งานจะเริ่มใหม่ตอนล็อกอินครั้งถัดไป)
- ถ้าจะให้ซ่อนหน้าต่าง ให้สร้างทางลัดหรือสั่งผ่าน `powershell.exe -WindowStyle Hidden`
- ทางเลือกอื่น: ติดตั้งเป็นบริการ Windows ด้วย [NSSM](https://nssm.cc/) หรือใช้ `pm2` (`pm2 start server/index.mjs --name nursing-api` แล้ว `pm2 save && pm2-startup install`)
- ในโหมดพัฒนา `pnpm dev` รัน API พร้อม Vite ให้เองอยู่แล้ว (ถ้าใช้ `pnpm server:forever` อยู่ จะใช้ API ตัวนั้นต่อ)
- หรือใช้โหมด production (`pnpm build` แล้วให้ API เสิร์ฟทั้งเว็บและ API ที่พอร์ตเดียว)

ครั้งแรกที่รัน ระบบจะสร้างตารางและนำเข้าข้อมูลจาก `dataset.json` ให้อัตโนมัติ (`seed`) โดยไม่ลบแถวที่กรอกผ่านเว็บ

ตรวจว่า API ทำงาน:

```bash
curl http://localhost:8787/api/health                        # {"ok":true} — ไม่ต้องเข้าสู่ระบบ
curl -c jar.txt -X POST http://localhost:8787/api/login \
  -H 'content-type: application/json' \
  -d '{"user":"nurse1","password":"123456"}'
curl -b jar.txt http://localhost:8787/api/dataset            # เส้นทางอื่นต้องมีคุกกี้เซสชัน
```

### โหมด production (เซิร์ฟเวอร์เดียว)

API เสิร์ฟไฟล์เว็บจาก `dist/` ให้ด้วย ไม่ต้องรัน Vite แยก:

```bash
pnpm build
COOKIE_SECURE=1 NURSING_PASSWORDS='{"nurse1":"...","nurse2":"...","nurse3":"..."}' pnpm server   # http://localhost:8787
```

- ตั้ง reverse proxy (Caddy/Nginx) ทำ HTTPS แล้วส่งต่อพอร์ต 8787
- ตั้ง `COOKIE_SECURE=1` เฉพาะเมื่อเปิดผ่าน HTTPS และ `TRUST_PROXY=1` เมื่อ proxy เป็นของผู้ที่เราควบคุม
- สำรองฐานข้อมูลด้วย `pnpm run backup` และตั้งเวลารันอัตโนมัติ (ดู `docs/data-entry-ops.md`)
- กู้คืนด้วย `pnpm run restore -- backups/<ไฟล์>.sqlite` (ตรวจ integrity ก่อนเขียนทับ)
- อัปเดตข้อมูลรายเดือนด้วย `pnpm run publish` — extract → import → ตรวจจำนวนแถว; ไม่ต้องรีสตาร์ต API
- `/api/health` คืนรุ่นข้อมูล จำนวนแถว งวด และเวลาเขียนล่าสุด
- ถ้า `dist/` ไม่มี เซิร์ฟเวอร์จะตอบ 503 พร้อมคำแนะนำ

เส้นทางหลัก: `/api/health`, `/api/meta`, `/api/login`, `/api/logout`, `/api/session`,
`/api/dataset`, `/api/periods`, `/api/units`, `/api/metrics`, `/api/cells`, `/api/records`,
`/api/entries`, `/api/entries/history`, `/api/conflicts`, `/api/audit`, `/api/periods/:period/lock`

## รันเทสต์

```bash
pnpm test              # unit test ฝั่งเว็บ (vitest)
pnpm run test:server   # API test (node --test server/)
pnpm run test:data     # ตรวจความถูกต้องของข้อมูลที่สกัดจาก Excel (Python)
pnpm run test:data:sample
pnpm run test:e2e      # E2E (Playwright) — สตาร์ท API บนพอร์ต 8788 ใช้ DB ในหน่วยความจำ
pnpm run load:smoke    # ทดสอบโหลดเบา ๆ กับ API ที่รันอยู่ (p95 ≤ 1,000 ms)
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

วางไฟล์ `สถิติรายงานประจำเดือนฝ่ายการปี2569.xlsx` ไว้ที่ root ของโปรเจกต์ หรือระบุไฟล์/ปีเอง:

```bash
python scripts/extract.py --source "สถิติรายงานประจำเดือนฝ่ายการปี2570.xlsx" --year 2570
```

จากนั้น `pnpm run publish` เพื่อนำเข้าและตรวจจำนวนแถว

## เอกสารเพิ่มเติม

- [`docs/data-entry-ops.md`](docs/data-entry-ops.md) — วิธีใช้งานหน้ากรอกข้อมูล, สิทธิ์, ล็อกงวด, สำรองข้อมูล
- [`docs/user-guide/index.html`](docs/user-guide/index.html) — คู่มือผู้ใช้ภาษาไทยแบบมีรูปภาพประกอบ ครอบคลุมทุกหน้า (เปิดในเบราว์เซอร์)
- [`docs/user-guide-th.md`](docs/user-guide-th.md) — คู่มือผู้ใช้แบบสั้น
- [`docs/data-confirmation-2569.md`](docs/data-confirmation-2569.md) — หนังสือขอตรวจสอบ/ยืนยันค่าที่ขัดแย้ง พร้อมเลขเซลล์
- [`docs/data-audit-2026-11-30.md`](docs/data-audit-2026-11-30.md) — ประเด็นข้อมูลที่ค้างตรวจ

## ข้อจำกัดที่ทราบ

- การยืนยันตัวตนเป็นบัญชีในฐานข้อมูล (คุกกี้เซสชัน) ยังไม่มี SSO ของโรงพยาบาล
- `/api/dataset` ส่งข้อมูลทั้งชุดให้ผู้ใช้ที่ล็อกอิน (ละเอียดเท่ากับ JSON ที่ฝังในบันเดิล)
- ไฟล์ฐานข้อมูลจริง `server/data/*.sqlite`, `-wal`, `-shm` ถูก ignore ไม่ขึ้น Git
- ไฟล์ข้อมูลจริง (`src/data/dataset.json`, `quality.json`, `server/assets/workbook.json`, `.xlsx` ต้นทาง)
  ถูก commit เพื่อให้ build ได้ — ควรใช้ repo แบบ private และเปลี่ยนเป็น public เฉพาะเมื่อย้ายข้อมูลจริงออกแล้ว
