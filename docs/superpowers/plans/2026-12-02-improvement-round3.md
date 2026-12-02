# แผนปรับปรุงระบบ รอบ 3 — ธ.ค. 2569

ที่มาจากการตรวจโค้ดและยิง API จริงเมื่อ 2026-12-02 (ดูสรุปใน commit `61ab4c3`)
เป้าหมาย: ปิดความเสี่ยงด้านสิทธิ์และความเสียหายของข้อมูลก่อน แล้วค่อยเก็บงานคุณภาพ/ปฏิบัติการ

## หลักการทำงาน

1. **หนึ่งงาน = หนึ่ง branch = หนึ่ง PR** — ไม่ push ตรงเข้า `main` ยกเว้นเอกสาร
2. ทุก PR ต้องผ่าน CI ครบ (typecheck, lint, vitest, node --test, test:data, build) ก่อน merge
3. แต่ละงานต้องมีเทสต์ที่พิสูจน์ว่าปัญหาเดิมเกิดไม่ได้อีก (regression test ก่อนแก้)
4. ถ้าเป็นงานข้อมูล ต้องระบุใน PR ว่าแตะ `src/data/*.json` หรือไม่ และแนบผล `pnpm run test:data`
5. merge แบบ squash เพื่อให้ `main` อ่านง่าย และอ้างเลข PR ในข้อความ commit

## ลำดับงาน

| # | งาน | ความเสี่ยงที่ปิด | แรง |
|---|---|---|---|
| 1 | กรองตัวชี้วัด quality ใน `/api/dataset` ตาม role | รั่วข้อมูลคุณภาพให้ผู้บริหาร | ครึ่งวัน |
| 2 | กันเขียนทับด้วย optimistic concurrency | ข้อมูลหายเงียบเมื่อ 2 คนแก้พร้อมกัน | 1 วัน |
| 3 | Backup + WAL checkpoint + graceful shutdown | กู้คืนข้อมูลไม่ได้ | ครึ่งวัน |
| 4 | E2E 3 เส้นทาง (Playwright + axe) | ไม่มีเทสต์ UI เลย | 1–2 วัน |
| 5 | เสริม CI (Windows matrix, coverage, engines) | regression ข้าม OS / เครื่องต่างเวอร์ชัน | 1 วัน |
| 6 | Auth จริงแทน pilot header | ปลอมสิทธิ์ได้ด้วย header | 2–3 วัน (ต้องประสาน IT) |

---

## งานที่ 1 — กรอง quality ตามสิทธิ์ใน `/api/dataset`

**ปัญหา (พิสูจน์แล้ว):** `pilot-exec` ได้ `/api/metrics` 78 ตัว (quality 0) แต่ `/api/dataset` ได้ 127 metrics / 49 quality / 511 แถว quality

**ไฟล์:** `server/app.mjs` (`datasetFor`), `server/app.test.mjs`

**ขั้นตอน**
- [ ] เขียนเทสต์ก่อน: exec เรียก `/api/dataset` ต้องไม่ได้ metric หมวด `quality` และไม่ได้แถวที่อ้างถึง metric เหล่านั้น
- [ ] เพิ่มเทสต์คู่กัน: `data` ยังได้ครบ (กันแก้เกิน)
- [ ] แก้ `datasetFor(db, user)` ให้กรอง `metrics` และ `rows` ด้วย `canViewMetric(user.role, metric)`
- [ ] ส่ง `user` เข้าไปจาก `handle()` (จุดเรียกเดียว)
- [ ] รัน `pnpm exec tsc --noEmit && pnpm run lint && pnpm test && pnpm run test:server`

**เกณฑ์ผ่าน:** เทสต์ใหม่ผ่าน, จำนวน metrics ของ exec ลดลงตามจริง, หน้า Dashboard/Explorer ของ exec ไม่พัง (ตรวจด้วย `pnpm dev`)

**branch:** `fix/dataset-role-filter`
**commit:** `fix(api): filter quality metrics from dataset by role`

---

## งานที่ 2 — Optimistic concurrency สำหรับการบันทึกข้อมูล

**ปัญหา:** `PUT /api/entries` เพิ่ม `version` ใน DB แต่ไม่ตรวจ version จาก client → คนบันทึกทีหลังทับค่าเดิมโดยไม่รู้

**ไฟล์:** `server/app.mjs` (`putEntries`), `server/entries.test.mjs`, `src/pages/Entry.tsx`, `src/lib/api.ts`, `src/lib/entryForm.ts`

**ขั้นตอน**
- [ ] เทสต์: ส่ง `values[].version` ที่เก่ากว่าค่าใน DB ต้องได้ 409 พร้อมค่าล่าสุดของเซลล์นั้น
- [ ] เทสต์: version ตรงกันยังบันทึกผ่านและ version เพิ่มขึ้น 1
- [ ] เทสต์: ไม่ส่ง version มา (client เก่า) ต้องไม่ทำให้ข้อมูลหาย — ตกลงพฤติกรรม: ปฏิเสธพร้อมข้อความ หรือยอมรับแต่บันทึก audit (เลือกอย่างใดอย่างหนึ่งและเขียนในเทสต์)
- [ ] ตรวจ version ภายใน transaction เดียวกับการ upsert
- [ ] ฝั่งเว็บ: ส่ง version ของแต่ละเซลล์จากฟอร์ม, แสดงกล่องเทียบค่าเมื่อได้ 409 และให้ผู้ใช้เลือกโหลดใหม่
- [ ] รันชุดตรวจเต็ม + ทดลองสองแท็บเบราว์เซอร์แก้เซลล์เดียวกัน

**เกณฑ์ผ่าน:** แก้พร้อมกันแล้วฝั่งที่สองเห็นข้อความ ไม่มีการทับเงียบ, `entry_history` ยังบันทึกครบ

**branch:** `feat/entry-optimistic-lock`
**commit:** `feat(api): reject stale entry writes with 409`

---

## งานที่ 3 — Backup, WAL checkpoint และ graceful shutdown

**ไฟล์:** `scripts/backup.mjs` (ใหม่), `server/index.mjs`, `docs/data-entry-ops.md`, `package.json`

**ขั้นตอน**
- [ ] สคริปต์สำรอง: ใช้ `VACUUM INTO` หรือ `db.backup()` ของ `node:sqlite` ไปยัง `backups/nursing-YYYYMMDD-HHmm.sqlite`
- [ ] ตรวจว่าไฟล์สำรองเปิดได้และมีจำนวนแถวเท่าต้นทาง (อ่านในไฟล์สำรองแล้ว `COUNT(*)`)
- [ ] `SIGINT`/`SIGTERM`: ปิด server, `PRAGMA wal_checkpoint(TRUNCATE)`, ปิด DB
- [ ] เก็บสำรอง 14 วัน (ลบเก่ากว่า) และ ignore `backups/` ใน `.gitignore`
- [ ] เพิ่มหัวข้อ “สำรอง/กู้คืน” ในเอกสาร: คำสั่ง, วิธี restore, ข้อควรระวังระหว่างมี `-wal`
- [ ] เพิ่ม script `pnpm run backup`

**เกณฑ์ผ่าน:** รันสำรองแล้ว restore ลงไฟล์ชั่วคราวได้จริง และข้อมูลตรง (ทดสอบกับสำเนา ไม่แตะ DB จริง)

**branch:** `feat/backup-and-shutdown`
**commit:** `feat(ops): add database backup and graceful shutdown`

---

## งานที่ 4 — E2E + accessibility

**ไฟล์:** `e2e/` (ใหม่), `playwright.config.ts` (ใหม่), `package.json`, `.github/workflows/ci.yml`

**ขั้นตอน**
- [ ] ติดตั้ง `@playwright/test` + `@axe-core/playwright` และตั้ง webServer ให้สตาร์ท API (`DB_PATH=:memory:`) + Vite
- [ ] เส้นทางที่ 1: กรอกข้อมูล 1 งวด → เผยแพร่ → เห็นค่าใหม่ในหน้าตารางข้อมูล
- [ ] เส้นทางที่ 2: ตารางข้อมูล → กรอง → ส่งออก CSV (ตรวจชื่อไฟล์และจำนวนแถว)
- [ ] เส้นทางที่ 3: สลับสิทธิ์ exec → หน้า entry ถูกปฏิเสธ และไม่มีเมนูกรอกข้อมูล
- [ ] สแกน axe บน Dashboard / Entry / Records (fail เมื่อมี violation ระดับ serious ขึ้นไป)
- [ ] เพิ่มขั้น `pnpm run test:e2e` ใน CI (ติดตั้ง browser ด้วย `--with-deps`)

**เกณฑ์ผ่าน:** เทสต์นิ่ง 3 รอบติดกัน ไม่ flaky และ CI ผ่าน

**branch:** `test/e2e-smoke`
**commit:** `test: add e2e smoke flows and axe checks`

---

## งานที่ 5 — เสริม CI และความสอดคล้องของเครื่องมือ

**ไฟล์:** `.github/workflows/ci.yml`, `package.json`, `.github/dependabot.yml` (ใหม่), `eslint.config.js`

**ขั้นตอน**
- [ ] เพิ่ม `engines` (`node >=22.23.5`, `pnpm >=10`) และ `packageManager: pnpm@10.34.9`
- [ ] เพิ่ม job `windows-latest` ที่รัน `pnpm run test:server` + `pnpm run test:data` (เคยเจอ CRLF แล้วครั้งหนึ่ง)
- [ ] อัปโหลด coverage (`vitest run --coverage`) เป็น artifact และตั้ง threshold เริ่มต้นที่ค่าปัจจุบัน
- [ ] ให้ ESLint ครอบ `server/**/*.mjs` และ `scripts/**/*.mjs` (แก้ rule ที่ฟ้องก่อน)
- [ ] Dependabot: `npm` (weekly), `github-actions` (weekly, grouped), `pip` (monthly) — แม้ pin SHA ก็ให้มันเปิด PR bump ให้
- [ ] อัปเดต README ส่วน CI ให้ตรงกับ matrix ใหม่

**เกณฑ์ผ่าน:** CI เขียวทั้ง 2 OS, coverage artifact ถูกอัปโหลด, Dependabot เปิด PR ได้จริงในรอบถัดไป

**branch:** `chore/ci-hardening`
**commit:** `chore(ci): add windows matrix, coverage and dependabot`

---

## งานที่ 6 — Auth จริง (ต้องประสานงานนอกทีม)

**ขั้นตอน**
- [ ] ยืนยันผู้ให้บริการ identity กับฝ่าย IT (OIDC/LDAP) และแผนที่ role: nurse / data / exec
- [ ] แทน `authenticate()` ด้วยการตรวจ token/session ฝั่ง server (ไม่เชื่อ header จาก client)
- [ ] ย้ายการเลือกสิทธิ์ใน topbar เป็น “มุมมองตัวอย่าง” ที่ไม่เปลี่ยนสิทธิ์จริง
- [ ] เพิ่ม audit ของการ login/Logout และกำหนดเวลาหมดอายุเซสชัน
- [ ] ทดสอบ 2 บัญชีจริง: nurse เห็นเฉพาะหน่วยที่ผูก, exec อ่านอย่างเดียว, data แก้ได้ทุกหน่วย

**เกณฑ์ผ่าน:** ปลอมสิทธิ์ด้วย header ไม่ได้อีก, ทดสอบกับผู้ใช้จริง 2–3 คนก่อนเปิดใช้

**branch:** `feat/real-auth`
**commit:** `feat(auth): replace pilot header with real sessions`

---

## ขั้นตอนขึ้น GitHub (ใช้กับทุกงาน)

```bash
# 0) เริ่มจาก main ที่สะอาด
git switch main && git pull --ff-only origin main

# 1) สร้าง branch ตามชื่องาน
git switch -c fix/dataset-role-filter

# 2) ทำงาน + ตรวจในเครื่องให้ครบก่อน push
pnpm exec tsc --noEmit
pnpm run lint
pnpm test
pnpm run test:server
pnpm run test:data
pnpm exec vite build

# 3) commit (squash ได้ภายหลัง)
git add -A
git commit -m "fix(api): filter quality metrics from dataset by role"

# 4) push branch ขึ้น GitHub
git push -u origin fix/dataset-role-filter
```

จากนั้นเปิด PR เข้า `main` (ผ่านลิงก์ที่ GitHub พิมพ์ออกมา หรือ `gh pr create` ถ้าติดตั้ง gh):

- หัวข้อ PR: `<type>(<scope>): <สรุป>` ตรงกับ commit
- เนื้อ PR: ปัญหา → วิธีแก้ → หลักฐาน (ผลเทสต์/ภาพหน้าจอ) → ความเสี่ยง/rollback
- รอ CI เขียวครบทุกขั้น (ตอนนี้ 13 ขั้น รวม data tests)
- merge แบบ **Squash and merge** แล้วลบ branch

หลัง merge:

```bash
git switch main && git pull --ff-only origin main
git branch -d fix/dataset-role-filter   # ลบ branch ในเครื่อง
```

**งานเอกสาร** (เช่นไฟล์แผนนี้, README) push เข้า `main` ตรงได้ แต่ยังต้องรอ CI เขียวก่อนถือว่าเสร็จ

**หมายเหตุ:** repo เป็น private — ลิงก์ PR/Actions จะเปิดได้เฉพาะบัญชี `M3ZC4Lz` หรือ collaborator ที่ได้รับเชิญ

## Rollback

- ทุกงาน merge เป็น commit เดียว → ย้อนด้วย `git revert <sha>` แล้ว push เข้า `main` (ไม่ใช้ force push)
- งานที่แตะข้อมูล (`src/data/*.json`) ต้องมีสำรองไฟล์ก่อนแก้ และระบุใน PR ว่า diff ของข้อมูลคืออะไร
- งาน 2 (concurrency) ต้องมี flag ปิดการตรวจ version ได้ชั่วคราว เพื่อไม่บล็อกการกรอกข้อมูลถ้ามีปัญหาหน้างาน

## ลำดับที่แนะนำให้เริ่ม

1. งาน 1 (ปิดช่องรั่วสิทธิ์ — เล็กและจบในครึ่งวัน)
2. งาน 2 (กันข้อมูลหาย)
3. งาน 3 (สำรองข้อมูล)
4. งาน 4 + 5 (เทสต์ UI และเสริม CI)
5. งาน 6 (auth) เมื่อ IT พร้อม

## Definition of done ของรอบนี้

- [ ] ทุกงานในตารางด้านบนมี PR ที่ merge แล้ว หรือมีบันทึกว่าเลื่อนออกไปเพราะเหตุใด
- [ ] CI เขียวครบทั้ง Ubuntu และ Windows
- [ ] มีสำเนาฐานข้อมูลที่ restore ได้จริงอย่างน้อย 1 ชุด และเอกสารขั้นตอนกู้คืน
- [ ] ไม่มี endpoint ที่คืนข้อมูลนอกเหนือสิทธิ์ของ role (มีเทสต์ยืนยัน)
- [ ] README/docs อัปเดตตามพฤติกรรมใหม่ทุกจุดที่เปลี่ยน
