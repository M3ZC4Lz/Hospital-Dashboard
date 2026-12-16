# แผนปรับปรุงระบบแดชบอร์ดฝ่ายการพยาบาล (หลัง Code Review 16 ธ.ค. 2569)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ปิดช่องโหว่สิทธิ์ข้อมูล, แก้บั๊กความถูกต้องทางสถิติ/การกรอกข้อมูล, ลดขนาดบันเดิลและโค้ดที่ซ้ำซ้อน, และเพิ่มความสามารถด้านปฏิบัติการที่ต่อยอดจากโครงสร้างเดิม

**Architecture:** แบ่งเป็น 3 เฟสตามความเสี่ยงและการพึ่งพากัน:
- **เฟส 1 (เร่งด่วน — Bug & Security Hygiene):** แก้ความไม่สอดคล้องสิทธิ์ `exec`, ห้ามรวมยอด `no_month_sum`, แก้บั๊ก `Entry`/`Quality`/`server`, ลบไฟล์รหัสผ่านชั่วคราว และรองรับการข้ามปี 2570
- **เฟส 2 (ลด/จัดโครงสร้าง — Performance & Cleanup):** ปิดทางเข้าถึง `workbook.json` โดยตรง, lazy-load ชุดข้อมูลสำรองออกจาก main JS bundle, เพิ่ม ETag cache ให้ `/api/dataset`, ลบ dead code และแยกโมดูลไฟล์ใหญ่ (`Builder.tsx`, `styles.css`)
- **เฟส 3 (ต่อยอด — Operational Features):** รองรับปีงบประมาณไทย, หน้า Audit Log + เปลี่ยนรหัสผ่าน/ปลดล็อกบัญชี, เพิ่มประสิทธิภาพการกรอกข้อมูล (`Entry`), เติม `benchmarks.json`, แล้วจึงทำแผนอัปเกรด toolchain ([2026-12-15-major-upgrades.md](2026-12-15-major-upgrades.md))

**Tech Stack:** React 19, TypeScript 5.8+, Vite 7, Node.js `node:http` + `node:sqlite`, Vitest, `node:test`, Playwright + `@axe-core/playwright`, Python 3.12

## Global Constraints

- **หนึ่งงาน/เฟสย่อย = หนึ่ง branch = หนึ่ง PR**; ห้าม push ตรงเข้า `main` (ยกเว้นเอกสาร)
- **ไม่มี external runtime dependencies ฝั่ง API/XLSX** (`node:http`, `node:sqlite`, `src/lib/xlsx.ts` คงรูปแบบเดิม)
- **ทุก PR ต้องผ่านชุดตรวจ CI ครบ:** `pnpm exec tsc --noEmit`, `pnpm run lint`, `pnpm test`, `pnpm run test:server`, `pnpm run test:data`, `pnpm exec vite build`, `pnpm run test:e2e`
- **ห้ามแก้ข้อมูลตัวเลขจริงใน `src/data/*.json`** ด้วยมือ — การแก้ข้อมูลต้องผ่าน `scripts/extract.py` เท่านั้น (ยกเว้น `src/data/benchmarks.json` เมื่อได้รับค่าจากฝ่ายการพยาบาล)
- **การรวมยอดต้องเคารพ `metric.agg`:** ห้ามรวมข้ามเดือนในตัวชี้วัด `no_month_sum` และห้ามรวมข้ามหน่วยงานใน `no_unit_sum`

## Review Focus

- **สิทธิ์ `exec` vs `nurse`:** `exec` ต้องดูหมวด `quality` ได้ครบทุกหน้า (อ่านอย่างเดียว) แต่ `nurse` ต้องไม่เห็นข้อมูล `quality` ทั้งใน API (`/api/dataset`, `/api/records`, `/api/cells`, `/api/conflicts`, `/api/workbook`) และใน UI
- **การกู้คืนร่างหลังส่งข้อมูลออฟไลน์:** เมื่อ `flushQueue()` ส่งรายการค้างสำเร็จ ต้องล้าง draft ใน `localStorage` ของ `(period, unit)` นั้น ไม่ให้กู้คืน `version` เก่ากลับมาชน 409
- **ช่วงเวลาข้ามปี พ.ศ. 2570 (2027):** ไม่มีฟังก์ชันใดในฝั่งเว็บหรือ API ที่ hardcode `'2026'` จนทำให้ปีใหม่หายจากตัวกรองหรือ `coverageEnd` ค้างอยู่ที่ 2026
- **การคำนวณตัวเลขทศนิยม/ค่าเล็กบนกราฟ:** `TrendChart` ต้องแสดงป้ายแกน Y ที่ถูกต้องแม้ค่าสูงสุด `<= 1` (เช่น อัตรา 0.25–0.80)
- **ไฟล์ความลับ:** ไม่มีไฟล์รหัสผ่านหรือ token ถูก track ใน Git และไฟล์ข้อมูลดิบ `workbook.json` ไม่ถูกเปิดให้ดาวน์โหลดโดยไม่ผ่าน session

---

## เฟส 1: เร่งด่วน — แก้บั๊ก สิทธิ์ข้อมูล และความสะอาดของระบบ

### Task 1: จัดแนวสิทธิ์ `exec` ต่อหมวด `quality` ให้ตรงกันทั้ง Backend และ Frontend

**Files:**
- Modify: `server/app.mjs:303-305` (`recordsFor`)
- Modify: `src/lib/model.ts:249-269` (`ROLES`)
- Modify: `src/lib/rates.ts:425-432` (`rateVisible`)
- Modify: `src/pages/Dashboard.tsx:311-320,802-805`
- Modify: `src/components/TrendPanel.tsx:66-68`
- Modify: `src/pages/Explorer.tsx:381-383`
- Modify: `src/pages/Dictionary.tsx:19-21,60-62`
- Modify: `src/pages/Builder.tsx:1545-1547,1567-1569`
- Test: `server/records.test.mjs`, `src/lib/rates.test.ts`

**Interfaces:**
- Consumes: `canViewMetric(role, metric)` จาก `server/policy.mjs` และ `src/lib/model.ts`
- Produces: พฤติกรรมเดียวกันทุกจุด — `role === 'data' || role === 'exec'` เห็น `quality`, ส่วน `nurse` ไม่เห็น

- [ ] **Step 1: เขียน failing test สำหรับ `/api/records` (exec) และ `rateVisible('exec', ...)`**

ใน `server/records.test.mjs`:
```js
test('exec sees quality metrics in records (read-only)', () => {
  const db = setup();
  const res = get(db, 'pilot-exec', '/api/records', 'unit=ICU&metric=icu_ir&limit=50');
  assert.equal(res.status, 200);
  assert.ok(res.body.records.length > 0);
});
```
ใน `src/lib/rates.test.ts`:
```ts
it('allows exec and data to view quality-backed rates but hides them from nurse', () => {
  const vap = RATE_DEFS.find((d) => d.id === 'icu_vap')!;
  expect(rateVisible('data', vap)).toBe(true);
  expect(rateVisible('exec', vap)).toBe(true);
  expect(rateVisible('nurse', vap)).toBe(false);
});
```

- [ ] **Step 2: รันเทสต์เพื่อยืนยันว่า fail**
  - Run: `pnpm run test:server` และ `pnpm test src/lib/rates.test.ts`
  - Expected: FAIL (`res.body.records.length` เป็น 0 และ `rateVisible('exec', vap)` เป็น `false`)

- [ ] **Step 3: ปรับเงื่อนไขสิทธิ์ให้ใช้ `canViewMetric` เดียวกันทุกจุด**
  - `server/app.mjs` (`recordsFor`): เปลี่ยน `if (user.role !== 'data')` เป็น `if (user.role !== 'data' && user.role !== 'exec')`
  - `src/lib/rates.ts` (`rateVisible`): เปลี่ยน `if (role === 'data')` เป็น `if (role === 'data' || role === 'exec')`
  - `src/lib/model.ts` (`ROLES`): อัปเดตคำอธิบายของ `exec` ให้ตรงกับสิทธิ์จริง (เห็นทุกหมวดแบบอ่านอย่างเดียว)
  - `Dashboard.tsx`, `TrendPanel.tsx`, `Explorer.tsx`, `Dictionary.tsx`, `Builder.tsx`: เปลี่ยนตัวกรองหมวด/ตัวชี้วัดจาก `role === 'data'` เป็น `role === 'data' || role === 'exec'` (หรือเรียก `canViewMetric(role, m)`) และใน `Dashboard.tsx` ซ่อนการ์ด KPI `revisit_24h` เมื่อ `!canViewMetric(role, METRIC_MAP.get('revisit_24h')!)`

- [ ] **Step 4: รันเทสต์ยืนยันผล**
  - Run: `pnpm run test:server && pnpm test && pnpm exec tsc --noEmit && pnpm run lint`
  - Expected: PASS ทั้งหมด

- [ ] **Step 5: Commit**
  - `git commit -m "fix(authz): align exec visibility for quality metrics across API and UI"`

---

### Task 2: แก้การรวมยอดตัวชี้วัด `no_month_sum` ใน `Report.tsx` และ `Dashboard.tsx`

**Files:**
- Modify: `src/pages/Report.tsx:46-64,131-140`
- Modify: `src/pages/Dashboard.tsx:462-523` (`wardRows`)
- Modify: `src/components/Charts.tsx:93-99` (`TrendChart` ใช้ `fmt(t)` แทน `fmt(Math.round(t))` เมื่อ `max < 4`)
- Create: `src/lib/reportRows.ts` (แยก pure logic คำนวณแถวรายงานเพื่อเทสต์ได้โดยไม่ต้อง render DOM)
- Test: `src/lib/reportRows.test.ts`

**Interfaces:**
- Produces: `computeReportRow(def: ReportRowDef, period: string, reader?: CellReader)` ที่คืน `total: number | null` และ `totalAllowed: boolean` โดยเป็น `null` เมื่อ `metric.agg !== 'sum'`

- [ ] **Step 1: เขียน failing test ใน `src/lib/reportRows.test.ts`**
  - ตรวจว่า `hosp_visitors_visit` (`agg: 'sum'`) คำนวณยอดสะสม `total` ข้ามเดือนได้
  - ตรวจว่า `service_person`, `hosp_inpatients`, `icu_patients_total`, `kt_patients_person`, `or_patients` (`agg: 'no_month_sum'`) คืน `total: null` และ `totalAllowed: false`

- [ ] **Step 2: รันเทสต์เพื่อยืนยันว่า fail**
  - Run: `pnpm test src/lib/reportRows.test.ts`

- [ ] **Step 3: แยก logic เป็น `src/lib/reportRows.ts` และอัปเดต `Report.tsx` กับ `Dashboard.tsx`**
  - `Report.tsx`: แสดง `—` (พร้อม tooltip/หมายเหตุใต้ตาราง: *"ตัวชี้วัดจำนวนคนไม่รวมสะสมข้ามเดือน"*) สำหรับคอลัมน์สะสมของแถวที่ `agg !== 'sum'`
  - `Dashboard.tsx` (`wardRows`): สำหรับ `W4` (`w4_patients`) และ `ICU` (`icu_patients_total`) ที่เป็น `no_month_sum` ให้แสดงค่าของงวดล่าสุด `last` หรือระบุคำอธิบายว่าค่าเป็นรายเดือนล่าสุดเมื่อเลือกหลายเดือน แทนการผลรวมข้ามเดือน

- [ ] **Step 4: รันเทสต์ยืนยันผล**
  - Run: `pnpm test && pnpm exec tsc --noEmit && pnpm run lint`

- [ ] **Step 5: Commit**
  - `git commit -m "fix(stats): stop summing no_month_sum metrics across months in Report and Dashboard"`

---

### Task 3: แก้บั๊ก Offline Queue ใน `Entry.tsx`, ช่องว่าง `flag='ok'`, และ Error Handling ใน `Quality.tsx`

**Files:**
- Modify: `src/lib/entryForm.ts:23-33` (`buildEntryPayload`)
- Modify: `src/lib/entryQueue.ts:63-87` (`flushQueue` คืนรายการ `flushed: { period: string; unit: string }[]`)
- Modify: `src/pages/Entry.tsx:211-230,254-266,508-513`
- Modify: `src/pages/Quality.tsx:110-121`
- Test: `src/lib/entryForm.test.ts`, `src/lib/entryQueue.test.ts`

**Interfaces:**
- Produces:
  - `flushQueue(): Promise<{ sent: number; remaining: number; flushed: { period: string; unit: string }[]; error?: string }>`
  - `buildEntryPayload(draft, existingValues?)`: แยกเคสล้างช่องกลับเป็นว่างขณะ `flag === 'ok'` (ถ้าไม่มีค่าเดิมในเซิร์ฟเวอร์ให้ข้าม; ถ้ามีค่าเดิมให้เก็บเป็น invalid/แจ้งเตือนก่อนส่ง)

- [ ] **Step 1: เขียน failing tests**
  - ใน `src/lib/entryQueue.test.ts`: mock `apiFetch` แล้วตรวจว่า `flushQueue()` คืน `flushed: [{ period, unit }]` ตามรายการที่ส่งสำเร็จ
  - ใน `src/lib/entryForm.test.ts`: ตรวจเคส `draft` ที่มี `{ value: '', flag: 'ok' }` สำหรับช่องใหม่ที่ไม่เคยกรอก

- [ ] **Step 2: รันเทสต์เพื่อยืนยันว่า fail**
  - Run: `pnpm test src/lib/entryQueue.test.ts src/lib/entryForm.test.ts`

- [ ] **Step 3: แก้ไข `entryQueue.ts`, `entryForm.ts`, `Entry.tsx`, และ `Quality.tsx`**
  - `Entry.tsx`: เมื่อ `flushQueue()` คืน `flushed`, ลบ `localStorage.removeItem(draftKey(item.period, item.unit))`; ถ้าตรงกับ `(period, unit)` ที่เปิดอยู่ ให้ล้าง `draft` และรีเฟรช `/api/entries`
  - `Entry.tsx`: ป้องกันการกดบันทึกเมื่อมีช่องที่ตั้ง `flag='ok'` แต่เว้นว่าง (แจ้งข้อความชัดเจนให้ใส่ตัวเลขหรือเลือกสถานะ `ไม่มีข้อมูล`/`ไม่เกี่ยวข้อง`)
  - `Quality.tsx`: เปลี่ยนปุ่ม `"ล้างผลการยืนยัน"` ให้ `await decide(itemKey, null)` ภายใน `try/catch` พร้อม `setSaving(true/false)` และแสดง error แทนการปิดฟอร์มทันที

- [ ] **Step 4: รันเทสต์และ build**
  - Run: `pnpm test && pnpm exec tsc --noEmit && pnpm run lint`

- [ ] **Step 5: Commit**
  - `git commit -m "fix(entry,quality): clear drafts after offline flush and await clear-decision"`

---

### Task 4: ล้าง Hardcode ปี `2026`, ปรับ Body Parser/Unlock ใน Backend, และจัดการไฟล์ความลับ

**Files:**
- Delete: `Test_Password.txt` (ไฟล์ untracked ใน working tree)
- Modify: `server/app.mjs:144-186` (`updateUser` รองรับ `unlock: true` และล้าง lockout เมื่อรีเซ็ต password), `240-241` (`datasetFor`), `276-277` (`recordsFor`)
- Modify: `server/index.mjs:90-104` (อ่าน body ด้วย `Buffer.concat` และตอบ `413` เมื่อเกิน 1MB)
- Modify: `src/pages/Records.tsx:52-62,107-114,607-615` (อ้างปีจาก `META.coverageEnd` + ปัจจุบัน แทน hardcode `'2026-'` และซ่อนปุ่ม `"ไปแก้ไข"` จาก `exec`)
- Modify: `src/pages/Users.tsx:100-165` (เพิ่มปุ่ม `"ปลดล็อก"` เมื่อ `account.lockedUntil` มีค่า)
- Test: `server/users.test.mjs`, `server/app.test.mjs`

- [ ] **Step 1: เขียน failing tests ใน `server/users.test.mjs` และ `server/app.test.mjs`**
  - ทดสอบว่าเมื่อบัญชีติด `locked_until` แล้ว `PATCH /api/users/:user` ด้วย `{ password: ... }` หรือ `{ unlock: true }` ต้องล้าง `locked_until` และ `failed_count`
  - ทดสอบ `datasetFor` เมื่อมีงวด `2027-01` (`coverageEnd` ต้องอัปเดตเป็น `2027-01` ไม่ใช่หยุดที่ `2026`)

- [ ] **Step 2: รันเทสต์เพื่อยืนยันว่า fail**
  - Run: `pnpm run test:server`

- [ ] **Step 3: ลงมือแก้ไขตามรายการไฟล์ข้างต้น + ลบ `Test_Password.txt`**
  - ลบ `Test_Password.txt` ออกจาก workspace
  - `server/index.mjs`: เปลี่ยน `let raw = ''` เป็น `const chunks = []` + `Buffer.concat(chunks).toString('utf8')` และตอบ `413` พร้อม `error: 'ข้อมูลมีขนาดใหญ่เกินกำหนด'`
  - `server/app.mjs`: `recordsFor` default `from`/`to` อ่านปีจาก `meta.coverageEnd.slice(0, 4)` (fallback `'2026'`), และ `datasetFor` หา `periods` ของปีล่าสุดแทน `p.startsWith('2026')`
  - `Records.tsx`: `periodsForYear()` ใช้ปีจาก `META.coverageEnd.slice(0, 4)` และรวม `currentPeriod()` ที่ `>= coverageStart`

- [ ] **Step 4: รันชุดตรวจทั้งระบบ (รวมตรวจพอร์ต 8788 และรัน E2E)**
  - Run: `pnpm exec tsc --noEmit && pnpm run lint && pnpm test && pnpm run test:server && pnpm run test:data && pnpm exec vite build && pnpm run test:e2e`
  - Expected: ผ่านครบทุกด่านรวม Playwright E2E

- [ ] **Step 5: Commit**
  - `git commit -m "fix(server,records): remove 2026 hardcodes, fix body buffer, and support user unlock"`

---

## เฟส 2: ลดความซับซ้อน & เพิ่มประสิทธิภาพ (Performance, Security & Cleanup)

### Task 5: ย้าย `workbook.json` ไปหลัง Auth และ Lazy-load ชุดข้อมูลสำรอง

**Files:**
- Modify: `scripts/dump_workbook.py` (เขียนปลายทางไปที่ `server/data/workbook.json` หรือคงสำเนาที่ `server/assets/workbook.json` แทน `public/data/`)
- Modify: `server/app.mjs` (เพิ่ม `GET /api/workbook`: ต้องล็อกอิน และกรอง/เตือนสำหรับ `nurse` ไม่ให้เข้าถึงชีตที่ผูกกับหมวด `quality`)
- Modify: `src/lib/workbook.ts:17-25` (เรียก `/api/workbook` เมื่อออนไลน์; ถ้าโหมดไฟล์สำรองอ่านจากไฟล์แยกที่อนุญาตหรือแจ้งว่าต้องเชื่อม API)
- Modify: `src/lib/model.ts` & `src/lib/conflicts.ts` (แยก `dataset.json` / `quality.json` ออกเป็น dynamic `import()` เฉพาะตอนเปิด `file mode` หรือเมื่อ build `VITE_DATASET=sample`)
- Test: `server/app.test.mjs`

- [ ] **Step 1: เขียน failing test ใน `server/app.test.mjs`**
  - `GET /api/workbook` แบบไม่ล็อกอินต้องได้ `401`
  - `pilot-nurse` เรียก `GET /api/workbook` ต้องไม่ได้ชีตที่มีตัวชี้วัดหมวด `quality`

- [ ] **Step 2: Implement endpoint `/api/workbook` และย้าย `workbook.json` ออกจาก `public/data/`**
- [ ] **Step 3: ปรับ `model.ts` / `conflicts.ts` / `main.tsx` ให้โหลด static fallback เฉพาะเมื่อจำเป็น แล้วตรวจขนาด bundle ด้วย `pnpm exec vite build`**
- [ ] **Step 4: รันชุดตรวจครบ + Commit**

---

### Task 6: เพิ่ม `ETag` Cache ให้ `/api/dataset` และลบ/แยกโค้ดที่เทอะทะ

**Files:**
- Modify: `server/app.mjs` (`datasetFor` คืน `ETag: "ds-${entriesVersion}-${dataVersion}-${role}"` และรองรับ `If-None-Match` → `304 Not Modified`)
- Modify: `server/index.mjs` (รองรับ status `304` โดยไม่ส่ง body)
- Modify: `src/lib/dashboardView.ts:3-12` (ลบ `FLOW` ที่ไม่ได้ใช้)
- Refactor: แยก `src/pages/Builder.tsx` (2,711 บรรทัด) ออกเป็นโมดูลย่อยใน `src/pages/builder/` (`types.ts`, `presets.ts`, `WidgetBody.tsx`, `PageControls.tsx`, `Builder.tsx`) และแยก print/builder CSS ออกจาก `src/styles.css`
- Test: `server/app.test.mjs`, `src/lib/snap.test.ts`

- [ ] **Step 1: เขียน test ตรวจ `ETag` และ `304 Not Modified` บน `/api/dataset` (และตรวจว่าเมื่อ `PUT /api/entries` แล้ว `ETag` เปลี่ยน)**
- [ ] **Step 2: Implement `ETag` ใน `server/app.mjs` + `server/index.mjs` และลบ `FLOW`**
- [ ] **Step 3: แยกไฟล์ `Builder.tsx` และ `styles.css` โดยคง behavior เดิม 100%**
- [ ] **Step 4: รันชุดตรวจครบ (รวม `pnpm run test:e2e`) + Commit**

---

## เฟส 3: เพิ่มประสิทธิภาพการทำงานและความสามารถใหม่

### Task 7: เติม `benchmarks.json` และเพิ่มตัวกรอง "ปีงบประมาณไทย (ต.ค.–ก.ย.)"

**Files:**
- Modify: `src/data/benchmarks.json` (เติมจำนวนเตียง `beds` และเป้าหมาย `targets` หลังจากยืนยันตัวเลขจริงกับฝ่ายการพยาบาล)
- Create: `src/lib/fiscalYear.ts` (คำนวณช่วง `YYYY-10` ถึง `(YYYY+1)-09` และไตรมาสปีงบประมาณ)
- Modify: `src/pages/Dashboard.tsx`, `src/pages/Explorer.tsx`, `src/pages/Report.tsx` (เพิ่มปุ่มเลือกด่วนปีงบประมาณ)
- Test: `src/lib/fiscalYear.test.ts`

---

### Task 8: เพิ่ม UI หน้า Audit Log, เปลี่ยนรหัสผ่านด้วยตนเอง, และอำนวยความสะดวกหน้า `Entry`

**Files:**
- Modify: `server/app.mjs` (เพิ่ม `POST /api/account/password` สำหรับผู้ใช้ที่ล็อกอินเปลี่ยนรหัสตัวเอง โดยตรวจรหัสเดิม + revoke session อื่น)
- Modify: `src/pages/Users.tsx` (เพิ่มแท็บ `"บันทึกเหตุการณ์"` เรียก `/api/audit` + กล่องเปลี่ยนรหัสผ่านของตนเอง)
- Modify: `src/pages/Entry.tsx` (เพิ่มปุ่ม *"คัดลอกค่าจากเดือนก่อน"* และตรวจยืนยันก่อนทับค่าที่มีอยู่, เพิ่มตัวเลือกปรับปรุง `Records.tsx` CSV export แบบแบ่งชุดเมื่อ > 5,000 แถว)
- Test: `server/users.test.mjs`, `e2e/app.spec.ts`

---

### Task 9: ปรับปรุง Toolchain หลักตามแผน `2026-12-15-major-upgrades.md`

- ดำเนินการตามแผนใน [2026-12-15-major-upgrades.md](2026-12-15-major-upgrades.md) หลัง Task 1–6 เสร็จสิ้นและ E2E เขียวครบ:
  1. TypeScript 5.9.3 → 7.0.2 (alias TS 6 API)
  2. Vite 7.3.8 → 8.4.3
  3. `@vitejs/plugin-react` 5.2.0 → 6.3.1

---

## สรุปการตัดสินใจที่ต้องยืนยันจากผู้รับผิดชอบก่อนเริ่มบาง Task

1. **สิทธิ์ของ `exec` ต่อหมวด `quality` (Task 1):** ยืนยันว่าจะให้ผู้บริหารดูหมวด `quality` ได้ทั้งหมดแบบอ่านอย่างเดียว (ตาม `server/policy.mjs` ปัจจุบัน) ใช่หรือไม่
2. **โหมดไฟล์สำรอง (Task 5):** ใน production ยังต้องการเก็บปุ่ม `"เปิดไฟล์สำรอง"` ไว้ที่หน้า Login หรือตัดออก/ใช้เฉพาะโหมดพัฒนา
3. **ข้อมูล `benchmarks.json` (Task 7):** จำนวนเตียงเปิดใช้งานจริงต่อหอผู้ป่วย (`W5`, `W6`, `NS`, `W4`, `ICU`) และค่าเป้าหมายของแต่ละอัตรา
