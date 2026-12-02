# Data Entry → Dashboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** เพิ่มหน้ากรอกข้อมูลรายเดือนที่บันทึกแล้วขึ้นแดชบอร์ดทันที โดยใช้ SQLite/API ที่มีอยู่

**Architecture:** ขยาย `server/` (node:sqlite) ให้เขียนตาราง `cells` เดิมได้ พร้อม `periods`, `entry_history`, `unit_members`; client โหลด dataset จาก `/api/dataset` ตอนบูตและ fallback เป็น JSON เดิมเมื่อไม่มี server

**Tech Stack:** React 19, Vite 7, TypeScript, node:sqlite, node:test, Vitest, CSS เดิม

**Spec:** `docs/superpowers/specs/2026-11-30-data-entry-design.md`

## Global Constraints

- ภาษาไทยเป็นหลัก; อังกฤษเฉพาะ label รอง
- ใช้ design guide เดิม: teal accent, white cards, 14px body, ป้ายสถานะ rounded-full
- `cells` เป็นแหล่งความจริงเดียว; ห้ามสร้างตารางค่าเสริมที่ซ้ำ
- บันทึกแล้วเผยแพร่ทันที; ไม่มีขั้นอนุมัติ
- PUT เป็น partial upsert; ไม่ส่ง metric = ไม่แตะ
- ค่าใหม่จากเว็บชนะ conflict เดิม และต้องมี audit
- `dataVersion` ไม่เปลี่ยนตอนเผยแพร่; seed ต้องไม่ลบข้อมูล `origin='web'`
- nurse แก้ได้งวดปัจจุบัน + 1 งวดก่อน; งวดอนาคตบล็อก; data แก้ได้ทุกงวด
- ห้ามรัน `npm run`/`npx` บนเครื่องนี้ (bin links เสีย) ใช้:
  - `node node_modules/typescript/bin/tsc --noEmit`
  - `node node_modules/eslint/bin/eslint.js .`
  - `node node_modules/vitest/vitest.mjs run`
  - `node node_modules/vite/bin/vite.js build --outDir "$env:TEMP\hd-plan" --emptyOutDir`
  - `node --test server/`

## Review Focus

1. กรอกงวด 2026-11 แล้ว reload: ตัวเลือกงวดมี พ.ย. และค่าอยู่รอดหลัง restart
2. บันทึก metric เดียว: metric อื่น/flag เดิมต้องไม่ถูกลบหรือเปลี่ยนเป็น 0
3. บันทึกทับเซลล์ที่มี conflict ค้าง: ค่าแสดงทันทีและไม่ถูกซ่อนอีกหลัง reload
4. nurse แก้งวดเก่า/งวดล็อก: ต้องถูกปฏิเสธ; data แก้ได้พร้อมเหตุผล
5. ไม่มี server: แดชบอร์ดเปิดจาก JSON เดิมได้ และหน้า entry แจ้ง read-only ไม่ crash

---

### Task 1: Schema, seed และ `/api/dataset`

**Files:**
- Modify: `server/db.mjs`
- Modify: `server/app.mjs`
- Test: `server/entries.test.mjs` (create)

**Interfaces:**
- Produces: `openDb(path)`, `seed(db, opts)`, `SCHEMA`
- Produces: `GET /api/dataset` → `{meta, categories, units, metrics, rows, sources, updatedAt, entriesVersion}`
- Produces: `GET /api/periods` → `{periods:[{period, locked}]}`

- [ ] **Step 1: Write failing test — schema columns + seed preserves web rows**

```js
test('schema has web columns and reseed keeps origin=web rows', () => {
  const db = openDb(':memory:');
  seed(db);
  db.prepare(`INSERT INTO cells (period,unit,metric,value,status,source_idx,origin,flag,updated_by,updated_at)
    VALUES ('2026-11','W5','new_admit',123,'ok',0,'web','ok','pilot-nurse','2026-11-30')`).run();
  seed(db, { force: true, data: { ...dataset, meta: { ...dataset.meta, dataVersion: 'v-test' } } });
  const row = db.prepare("SELECT value FROM cells WHERE period='2026-11' AND unit='W5' AND metric='new_admit'").get();
  assert.equal(row.value, 123);
});
```

- [ ] **Step 2: Run test, expect fail**

Run: `node --test server/entries.test.mjs`
Expected: FAIL — no such column `origin`

- [ ] **Step 3: Implement migration and seed rules**

In `server/db.mjs`:
- Add `periods`, `entry_history`, `unit_members` to `SCHEMA`.
- Add helper `addColumnIfMissing(db, table, column, ddl)` using `PRAGMA table_info`.
- Add to `cells`: `origin TEXT NOT NULL DEFAULT 'seed'`, `flag TEXT NOT NULL DEFAULT 'ok'`, `note TEXT`, `updated_by TEXT`, `updated_at TEXT`, `version INTEGER NOT NULL DEFAULT 1`.
- Seed only when `cells` is empty OR `opts.force`; when forcing, `DELETE FROM cells WHERE origin <> 'web'` (not all).
- Seed cells with `origin='seed'`, `flag` from status, `version=1`.
- Keep `kv.dataVersion` as base version; add `kv.entriesVersion='1'`.

- [ ] **Step 4: Add dataset/periods endpoints**

In `server/app.mjs` after `/api/meta` (auth required):
- `GET /api/dataset`: rebuild object from `kv.meta`, `kv.categories`, `units`, `metrics`, `sources`, `cells` rows in `Dataset.rows` tuple shape `[period,unit,metric,value,status,source_idx]`, plus `updatedAt` (max `updated_at`) and `entriesVersion`.
- `GET /api/periods`: `SELECT period, locked FROM periods ORDER BY period`, plus distinct periods from `cells` with `locked=0` when no row.

- [ ] **Step 5: Write endpoint test**

```js
test('GET /api/dataset returns rows and periods include 2026-11 after web insert', () => {
  const db = setup();
  db.prepare(`INSERT INTO cells (period,unit,metric,value,status,source_idx,origin,flag,updated_by,updated_at)
    VALUES ('2026-11','W5','new_admit',123,'ok',0,'web','ok','pilot-nurse','2026-11-30')`).run();
  const ds = get(db, 'pilot-data', '/api/dataset');
  assert.equal(ds.status, 200);
  assert.ok(ds.body.rows.some((r) => r[0] === '2026-11' && r[3] === 123));
  const ps = get(db, 'pilot-data', '/api/periods').body.periods;
  assert.ok(ps.some((p) => p.period === '2026-11' && p.locked === 0));
});
```

- [ ] **Step 6: Run tests and full gate, then commit**

Run: `node --test server/`, `node node_modules/typescript/bin/tsc --noEmit`
Expected: PASS
Commit: `feat(server): add web-entry columns, periods, dataset endpoint`

---

### Task 2: PUT entries + validation + conflict override + history

**Files:**
- Create: `server/entry-rules.mjs`
- Modify: `server/app.mjs`
- Test: `server/entries.test.mjs`

**Interfaces:**
- Produces: `validateEntry({metric, value, flag})` → `{errors:[{code,message}], warnings:[{code,message}]}`
- Produces: `PUT /api/entries` body `{period, unit, confirmWarnings?, values:[{metric,value,flag,note?}]}` → `{saved:[metric], warnings:[], entriesVersion}`
- Produces: `GET /api/entries?period=&unit=` → `{period, unit, values:[{metric,value,flag,note,updatedBy,updatedAt,version}]}`
- Produces: `GET /api/entries/history?period=&unit=&metric=` → `{history:[...]}`

- [ ] **Step 1: Write failing validation tests**

```js
test('rejects negative count and percent over 100', () => {
  const mCount = { id: 'x', unit: 'คน', agg: 'sum' };
  const mPct = { id: 'y', unit: '%', agg: 'rate' };
  assert.equal(validateEntry({ metric: mCount, value: -1, flag: 'ok' }).errors[0].code, 'negative');
  assert.equal(validateEntry({ metric: mPct, value: 101, flag: 'ok' }).errors[0].code, 'range');
});

test('warns when zero after positive previous value', () => {
  const m = { id: 'x', unit: 'คน', agg: 'sum' };
  const out = validateEntry({ metric: m, value: 0, flag: 'ok', previous: 10 });
  assert.equal(out.warnings[0].code, 'zero_after_positive');
});
```

- [ ] **Step 2: Run test, expect fail**

Run: `node --test server/entries.test.mjs`
Expected: FAIL — module not found

- [ ] **Step 3: Implement `server/entry-rules.mjs`**

Rules:
- `flag` must be one of `ok|zero|no_data|na`; `awaiting` accepted only from seed.
- `flag !== 'ok'` → value must be `null`.
- `value` must be finite number ≥ 0 (except metrics whose id starts `delta_`).
- unit `%` or `อัตรา` → 0–100.
- warnings: `zero_after_positive` when previous > 0 and value === 0; `big_change` when previous > 0 and `abs(value-previous)/previous > 0.5`; `no_num_den` never blocks.

- [ ] **Step 4: Implement PUT partial upsert with transaction**

In `server/app.mjs`:
- Auth user; resolve unit permission via `unit_members` (nurse only) and period window (current + 1 previous month, using Asia/Bangkok date).
- Reject locked period unless role `data`; require `body.reason` non-empty for locked/backdated.
- For each value: fetch previous same key; validate; collect warnings. If warnings and `!confirmWarnings` → 409 `{errors:[], warnings}` without writes.
- Upsert `cells` (`origin='web'`, `source_idx` of source `web`, flag, note, updated_by/at, version+1).
- Insert `entry_history` with old/new + `reason`.
- If key has unresolved conflict → insert `decisions` row status `primary`, reviewer user, reason `'แก้ไขโดยหน่วยงาน'`.
- Update `kv.entriesVersion` (integer + 1), never `dataVersion`.
- Return saved metrics.

- [ ] **Step 5: Implement GET entries/history**

Read from `cells` + `entry_history`; nurse filtering by `unit_members`; data sees all. History supports optional metric filter, newest first, limit 200.

- [ ] **Step 6: Write API tests**

```js
test('partial upsert keeps untouched cells', () => {
  const db = setup();
  const before = get(db, 'pilot-data', '/api/entries?period=2026-10&unit=W5').body.values;
  const target = before[0].metric;
  put(db, 'pilot-data', '/api/entries', { period: '2026-10', unit: 'W5', values: [{ metric: target, value: 9, flag: 'ok' }] });
  const after = get(db, 'pilot-data', '/api/entries?period=2026-10&unit=W5').body.values;
  assert.equal(after.length, before.length);
  assert.equal(after.find((v) => v.metric === target).value, 9);
});

test('web value overrides pending conflict', () => {
  // use a known conflicted key from quality fixtures, write value, expect GET returns it and decisions row exists
});
```

- [ ] **Step 7: Run tests and commit**

Run: `node --test server/`
Expected: PASS
Commit: `feat(server): add entry upsert, validation, history, conflict override`

---

### Task 3: Period lock, permissions, backdating

**Files:**
- Modify: `server/app.mjs`
- Modify: `server/entry-rules.mjs` (add `canEditPeriod`)
- Test: `server/entries.test.mjs`

**Interfaces:**
- Produces: `canEditPeriod({role, period, today})` → `{ok, reason?}`
- Produces: `POST /api/periods/:period/lock` and `/unlock` (data only) → `{period, locked}`

- [ ] **Step 1: Write failing tests**

```js
test('nurse cannot edit older than previous month', () => {
  assert.equal(canEditPeriod({ role: 'nurse', period: '2026-08', today: '2026-11-30' }).ok, false);
  assert.equal(canEditPeriod({ role: 'nurse', period: '2026-10', today: '2026-11-30' }).ok, true);
});
test('locked period rejected for nurse, allowed for data with reason', () => {
  // lock 2026-10 via API as pilot-data, then PUT as pilot-nurse => 403
});
```

- [ ] **Step 2: Run, expect fail**

Run: `node --test server/entries.test.mjs`

- [ ] **Step 3: Implement**

`canEditPeriod`: data always ok; nurse only current and previous calendar month; future never. Lock endpoint: data role only; upsert `periods`; audit. PUT checks lock + calls `canEditPeriod`; locked requires `reason`.

- [ ] **Step 4: Run tests, commit**

Run: `node --test server/`
Commit: `feat(server): lock periods and enforce entry windows`

---

### Task 4: Entry page and API client

**Files:**
- Create: `src/lib/api.ts`
- Create: `src/lib/entryForm.ts`
- Create: `src/pages/Entry.tsx`
- Modify: `src/App.tsx` (nav + route)
- Test: `src/lib/entryForm.test.ts`

**Interfaces:**
- Produces: `apiFetch<T>(path, init?)` using `x-pilot-user` from localStorage role
- Produces: `buildEntryPayload(metrics, draft)` → `{values, warnings?}`
- Produces: `entryProgress(metrics, values)` → `{filled,total,missing:string[]}`

- [ ] **Step 1: Write failing tests for payload/progress**

```ts
test('omits untouched metrics and keeps explicit no_data', () => {
  const payload = buildEntryPayload([{ id: 'a' }, { id: 'b' }], { a: { value: 5, flag: 'ok' } });
  expect(payload.values).toEqual([{ metric: 'a', value: 5, flag: 'ok' }]);
});
test('counts no_data as filled', () => {
  expect(entryProgress([{ id: 'a' }], { a: { value: null, flag: 'no_data' } }).filled).toBe(1);
});
```

- [ ] **Step 2: Run, expect fail**

Run: `node node_modules/vitest/vitest.mjs run src/lib/entryForm.test.ts`

- [ ] **Step 3: Implement helpers and page**

Page flow:
- period select from `/api/periods` + unit select from `DATA.units`
- load `/api/entries?period&unit`
- render one card per category, rows label/input/flag select
- autosave draft to `localStorage['nursing.entry.draft.<period>.<unit>']`
- Save calls PUT; on 409 show warnings with confirm checkbox then retry `confirmWarnings:true`
- On 200 show toast + refresh; show lock/window message when read-only
- No server: show notice “โหมดอ่านอย่างเดียว” and disable inputs

- [ ] **Step 4: Add nav item “กรอกข้อมูล” and route `entry` in `src/App.tsx`**

Lazy import like other pages; visible to nurse/data.

- [ ] **Step 5: Run gates and commit**

Run: `node node_modules/vitest/vitest.mjs run`, `node node_modules/typescript/bin/tsc --noEmit`, eslint
Commit: `feat(ui): add monthly data entry page`

---

### Task 5: Status overview, history, nav

**Files:**
- Create: `src/pages/EntryStatus.tsx`
- Create: `src/pages/EntryHistory.tsx`
- Modify: `src/App.tsx`
- Test: `src/lib/entryForm.test.ts` (add `completionCell`)

**Interfaces:**
- Produces: `GET /api/entries/status?period=` server-side (add in `server/app.mjs`) → `{rows:[{unit, filled, total, missing, locked}]}`
- Produces: pages `/entry/status`, `/entry/history`

- [ ] **Step 1: Add failing test for completeness helper**

```ts
test('missing list excludes no_data and na', () => {
  const r = completionCell({ a: { flag: 'no_data' }, b: {} }, [{ id: 'a' }, { id: 'b' }]);
  expect(r.missing).toEqual(['b']);
});
```

- [ ] **Step 2: Implement server status endpoint**

Compute expected metrics per unit as union of metrics present for that unit in last 12 periods, filtered by role; count flags present in requested period; return counts + missing ids.

- [ ] **Step 3: Implement pages**

Status: table หน่วยงาน × สถานะ (ครบ/ขาด/ล็อก), link ไป entry with period+unit query.
History: filters period/unit/metric, table ค่าเก่า→ใหม่, ผู้แก้, เวลา, เหตุผล; data role only link from status.

- [ ] **Step 4: Nav + route, gates, commit**

Commit: `feat(ui): add entry status and history pages`

---

### Task 6: Runtime dataset hydration + coverage merge

**Files:**
- Create: `src/lib/dataSource.ts`
- Modify: `src/lib/model.ts` (add `applyDataset`)
- Modify: `src/main.tsx`
- Modify: `src/lib/model.ts` period helpers
- Test: `src/lib/dataSource.test.ts`

**Interfaces:**
- Produces: `applyDataset(next: Dataset): void` mutates `DATA.rows`, `DATA.meta`, `DATA.sources`
- Produces: `loadRemoteDataset(): Promise<Dataset | null>`
- Produces: `mergePeriods(staticPeriods, apiPeriods)` → sorted unique `YYYY-MM`

- [ ] **Step 1: Failing tests**

```ts
test('mergePeriods adds 2026-11 and sorts', () => {
  expect(mergePeriods(['2026-09', '2026-10'], ['2026-11'])).toEqual(['2026-09', '2026-10', '2026-11']);
});
test('applyDataset replaces rows in place', () => {
  applyDataset({ ...DATA, rows: [['2026-11','W5','new_admit',1,'ok',0]] });
  expect(DATA.rows[0][0]).toBe('2026-11');
});
```

- [ ] **Step 2: Implement**

`dataSource.ts`:
- `loadRemoteDataset`: `GET /api/dataset` with 3s timeout; on failure return null.
- `applyDataset`: splice rows, `Object.assign(DATA.meta, next.meta)`, replace sources; keep `METRIC_MAP`/`UNIT_MAP` from static (metrics unchanged).
- Add module-level `DATA_SOURCE: 'api'|'file'` exported for badge.

`main.tsx`: async bootstrap — load remote, apply, then `createRoot`. Must still render if fetch rejects.

`model.ts`: `MONTHLY_2026`, `ALL_PERIODS` currently static — export functions `monthlyPeriods()` / `allPeriods()` reading `DATA.rows`, or recompute after apply. Plan: add `refreshPeriods()` called by `applyDataset`; change arrays to `let` + update in place. Pages import array references; mutate arrays (`splice`) so references stay valid.

- [ ] **Step 3: Add data-source badge**

`src/App.tsx` topbar: `ข้อมูลสด` + updatedAt when API; `โหมดไฟล์` when static.

- [ ] **Step 4: Gates + commit**

Run vitest, tsc, build, manual: stop server → dashboard loads; start server with Nov row → picker shows Nov.

Commit: `feat(data): hydrate dataset from API with file fallback`

---

### Task 7: Excel bridge and release checklist

**Files:**
- Create: `scripts/import_entries.py`
- Create: `docs/data-entry-ops.md`
- Modify: `README.md`

**Interfaces:**
- Produces: CLI `python scripts/import_entries.py <xlsx> --period YYYY-MM --unit W5` → JSON payload for `PUT /api/entries` (dry-run by default)
- Produces: ops doc: backup, lock, restore, import

- [ ] **Step 1: Write import script with dry-run**

Reads the Excel sheet for the unit, maps row labels to metric ids (reuse `scripts/extract.py` mapping), prints payload; `--apply --api http://localhost:8787` posts with `x-pilot-user: pilot-data`.

- [ ] **Step 2: Test with 2026-10 W5 sample**

Run: `python scripts/import_entries.py "C:\Users\hp\Downloads\สถิติรายงานประจำเดือนฝ่ายการปี2569.xlsx" --period 2026-10 --unit W5 --dry-run`
Expected: JSON values match 97/94/... from sheet.

- [ ] **Step 3: Write ops doc**

Backup command (`copy server/data/nursing.sqlite`), lock/unlock, restore, who to call, no-approval warning.

- [ ] **Step 4: Full verification and commit**

Run: `node --test server/`, `node node_modules/vitest/vitest.mjs run`, `node node_modules/typescript/bin/tsc --noEmit`, eslint, build.
Commit: `feat(data): add Excel import bridge and ops guide`

---

## Self-Review

**Spec coverage**
- Direct publish → Task 2 PUT writes `cells` immediately; no approval status.
- `cells` single source → Task 1 schema/endpoints; Task 6 hydration.
- Partial upsert → Task 2 tests.
- Conflict override → Task 2 step 4 + test.
- Rate rules → Task 2 rules by unit.
- Coverage 2026-11 → Task 1 periods + Task 6 merge.
- Version semantics → Task 1 seed preserves web; Task 2 entriesVersion.
- Flags/completeness → Task 2 rules, Task 5 status.
- Backdating/lock → Task 3.
- Entry UI/status/history → Tasks 4–5.
- Dashboard fallback → Task 6.
- Excel bridge → Task 7.

**Gaps fixed inline:** added `/api/dataset`, `/api/periods`, status endpoint, `reason` column, role hydration note.

**Type consistency:** `Dataset.rows` stays `[period,unit,metric,value,status,source_idx]`; `flag` is separate server column and API field. `applyDataset` mutates module arrays so existing imports stay valid.

**Review Focus tests:** Task 1 covers restart survival; Task 2 covers untouched cells, conflict override; Task 3 covers lock/backdate; Task 6 covers no-server fallback and Nov coverage.
