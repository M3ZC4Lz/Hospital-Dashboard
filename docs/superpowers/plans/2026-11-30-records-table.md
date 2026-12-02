# Records Table Page — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** เพิ่มหน้า “ตารางข้อมูล” ดูค่าที่กรอก/นำเข้าได้สองแบบ: ตารางรายหน่วย (metrics × months) และตารางรายการ (records) พร้อมกรองและส่งออก CSV

**Architecture:** ใช้ `cells` + `entry_history` ที่มีอยู่; เพิ่ม API อ่าน `/api/records` ตัวเดียว รองรับ filter/pagination/role masking; หน้าใหม่ `Records.tsx` มีสอง view tabs ใช้ข้อมูลจาก API เดียวกัน

**Tech Stack:** React 19, Vite 7, TypeScript, node:sqlite, node:test, Vitest

**Spec:** `docs/superpowers/specs/2026-11-30-data-entry-design.md` (§5–6, §9)

## Global Constraints

- ภาษาไทยหลัก; อังกฤษเฉพาะ label รอง
- design guide เดิม: teal accent, white cards, 14px, ตาราง `rounded-md border` + horizontal scroll
- อ่านเท่านั้น; การแก้ไขให้ไปหน้า “กรอกข้อมูล”
- role `nurse`/`exec` ต้องไม่เห็น metric หมวด `quality`; `data` เห็นทั้งหมด
- ค่า `origin='seed'` ที่ยังติด conflict ต้องแสดง `check` และ value null; `origin='web'` แสดงค่าปกติ
- ห้ามรัน `npm run`/`npx`; ใช้ `node node_modules/...` และ `node --test server/`
- ไม่มี git repo → ข้าม commit

## Review Focus

1. พ.ย. 2569 ที่กรอกผ่านเว็บต้องเห็นใน matrix และ records ทันที
2. nurse เปิด records: ไม่มีแถว quality, ไม่มีค่า conflict ที่ยังไม่ยืนยัน
3. filter origin=web แสดงเฉพาะค่าที่กรอกในเว็บ; all แสดงทั้ง seed+web โดยมีคอลัมน์ origin
4. หน่วยที่ยังไม่มีข้อมูลเดือนนั้น: matrix แสดง “—” ไม่ใช่ 0
5. CSV เปิดใน Excel แล้วภาษาไทยไม่เพี้ยน (UTF-8 BOM)

---

### Task 1: `/api/records` + tests

**Files:**
- Modify: `server/app.mjs`
- Test: `server/records.test.mjs` (create)

**Interfaces:**
- Produces: `GET /api/records?from&to&unit&metric&origin&status&limit&offset`
  → `{total, records:[{period,unit,metric,value,flag,status,origin,updatedBy,updatedAt,version}]}`
- Produces: `GET /api/records?format=csv` ไม่ต้องมี — CSV ทำฝั่ง client

- [ ] **Step 1: เขียน failing tests**

```js
test('records filter by unit and period', () => {
  const res = get(db, 'pilot-data', '/api/records', 'unit=W5&from=2026-10&to=2026-10&limit=200');
  assert.equal(res.status, 200);
  assert.ok(res.body.records.every((r) => r.unit === 'W5' && r.period === '2026-10'));
});

test('nurse does not see quality metrics', () => {
  const res = get(db, 'pilot-nurse', '/api/records', 'limit=5000');
  assert.ok(res.body.records.every((r) => r.metric !== 'icu_ir'));
});

test('pending seed conflict is masked but web row is visible', () => {
  // insert web row W4 2026-09 w4_patients then compare status/value
});
```

- [ ] **Step 2: Run, expect 404**

Run: `node --test server/records.test.mjs`

- [ ] **Step 3: Implement endpoint**

- Validate `from`/`to` เป็น `YYYY-MM`; default `2026-01`..`2026-12`.
- `limit` 1–5000 default 200; `offset` ≥0.
- `origin` = `all|web|seed` (default all); `status` optional (`ok|zero|no_data|na|check`).
- role != data → `AND metric NOT IN (SELECT id FROM metrics WHERE category='quality')`.
- pending conflict set จาก `pendingKeys(db)`; ถ้า `origin='seed'` และ key อยู่ใน pending → `value:null,status:'check'`.
- query เรียง `period, unit, metric`; `total` จาก count ก่อน limit.
- metric filter optional; unit optional.

- [ ] **Step 4: Run tests + full server suite**

Run: `node --test server/`
Expected: PASS

---

### Task 2: CSV helper + client API types

**Files:**
- Create: `src/lib/csv.ts`
- Create: `src/lib/records.ts`
- Test: `src/lib/records.test.ts`

**Interfaces:**
- Produces: `toCsv(rows: (string|number|null)[][], headers: string[]): string` — escape comma/quote/newline, prefix `\uFEFF`
- Produces: `downloadCsv(filename, content): void`
- Produces: `type RecordRow = {period,unit,metric,value,flag,status,origin,updatedBy,updatedAt,version}`
- Produces: `buildMatrix(metrics: {id,name,unit}[], periods: string[], rows: RecordRow[])` → `Map<metricId, Map<period, RecordRow>>`
- Produces: `formatCell(row?: RecordRow): string`

- [ ] **Step 1: failing tests**

```ts
test('csv escapes quotes and commas with BOM', () => {
  const out = toCsv([['a,b', 'he said "x"']], ['คอลัมน์ 1', 'คอลัมน์ 2']);
  expect(out.startsWith('\uFEFF')).toBe(true);
  expect(out).toContain('"a,b"');
  expect(out).toContain('"he said ""x"""');
});
test('matrix keeps missing months undefined', () => {
  const m = buildMatrix([{ id: 'a', name: 'A', unit: 'คน' }], ['2026-10', '2026-11'], []);
  expect(m.get('a')?.get('2026-11')).toBeUndefined();
});
```

- [ ] **Step 2: Run, expect fail**

Run: `node node_modules/vitest/vitest.mjs run src/lib/records.test.ts`

- [ ] **Step 3: Implement helpers**

`formatCell`: `check` → “รอตรวจ”, null + no_data → “—”, null + na → “N/A”, else number formatted `nf`.

---

### Task 3: หน้า Records — matrix view + nav

**Files:**
- Create: `src/pages/Records.tsx`
- Modify: `src/App.tsx` (lazy import, PageId `records`, NAV, render)
- Modify: `src/styles.css` (`.matrix-*`)
- Test: manual + reuse `records.test.ts`

**Interfaces:**
- Consumes: `GET /api/records`, `GET /api/units`/`DATA.units`, `metricsForUnit`
- Produces: route `?page=records`

- [ ] **Step 1: Page shell**

Filters: ปี (2569), หน่วยงาน, มุมมอง (ค่าจริง/สถานะ/แหล่งที่มา), origin (ทั้งหมด/เว็บ/Excel), ปุ่มรีเฟรช.
Tabs: `รายหน่วย` / `รายการข้อมูล`.

- [ ] **Step 2: Matrix table**

- periods = 2026-01..2026-12 (หรือถึงเดือนล่าสุด + 1)
- rows = `metricsForUnit(unit, role)` grouped by category
- first column sticky; month headers ย่อ `ม.ค. 69`
- cell: value + `data-status` color (check amber, no_data slate)
- horizontal scroll; caption “— = ไม่มีข้อมูล”
- คลิกเซลล์ → เปิด detail (Task 4)

- [ ] **Step 3: API load + URL state**

`from=2026-01&to=2026-12&unit=...&origin=...&limit=5000`
เก็บ `unit`, `origin`, `view` ใน query string เหมือนหน้าอื่น.

- [ ] **Step 4: Run gates**

`tsc`, `eslint`, `vitest`, `build`; เปิด browser ตรวจตาราง พ.ย.

---

### Task 4: Records list view + detail + CSV

**Files:**
- Modify: `src/pages/Records.tsx`
- Create: `src/components/RecordDetail.tsx`
- Test: `src/lib/records.test.ts` (เพิ่ม filter/sort helper ถ้ามี)

**Interfaces:**
- Produces: `RecordDetail({record, onClose})` — แสดงค่า, สถานะ, ผู้แก้, เวลา + history จาก `/api/entries/history`

- [ ] **Step 1: List table**

คอลัมน์: งวด · หน่วยงาน · ตัวชี้วัด · ค่า · สถานะ · แหล่ง · ผู้แก้ · เวลา
filters เพิ่ม: ค้นหาชื่อ metric, status, metric
pagination 100/หน้า ผ่าน `limit/offset`; แสดง total
แถวคลิกเปิด `RecordDetail`

- [ ] **Step 2: CSV**

ปุ่ม “ส่งออก CSV” → ดึงทั้งหมดตาม filter (`limit=5000`) → `toCsv` → `downloadCsv('records-YYYY-MM.csv', ...)`

- [ ] **Step 3: Detail modal**

ใช้ `.modal-backdrop`/`.modal` เดิม; Esc ปิด; ปุ่ม “ไปแก้ไข” → `?page=entry&period=...&unit=...` (Entry อ่าน query)

- [ ] **Step 4: Gates + manual check**

ตรวจ: filter origin=web, status=check, CSV ไทย, modal history.

---

### Task 5: Entry query params + docs + final QA

**Files:**
- Modify: `src/pages/Entry.tsx` (อ่าน `period`, `unit` จาก URL)
- Modify: `docs/data-entry-ops.md`
- Test: manual

- [ ] **Step 1: Entry accepts `?period=&unit=`**

ใช้เป็นค่าเริ่มต้น; ถ้าไม่มีใช้พฤติกรรมเดิม.

- [ ] **Step 2: Docs**

เพิ่มหัวข้อ “หน้าตารางข้อมูล”: สองมุมมอง, filter, CSV, ลิงก์ไปแก้ไข.

- [ ] **Step 3: Final gate**

```powershell
node --test server/
node node_modules\vitest\vitest.mjs run
node node_modules\typescript\bin\tsc --noEmit
node node_modules\eslint\bin\eslint.js .
node node_modules\vite\bin\vite.js build --outDir "$env:TEMP\hd-records" --emptyOutDir
```

Expected: ผ่านทั้งหมด; เปิด `?page=records` เห็นค่า พ.ย.

---

## Self-Review

- Spec coverage: อ่านค่าที่กรอก (matrix+records), filter origin/status, role masking, CSV, link ไปแก้ไข
- Type consistency: `RecordRow` ใช้ทั้ง API/helper/UI; `buildMatrix` คืน nested Map
- Uncovered failure modes ใน Review Focus ถูกผูกกับ Task 1 (masking/role), Task 2 (CSV), Task 3 (missing month), Task 5 (E2E)
- ไม่แตะ schema; ไม่มี write path ใหม่
