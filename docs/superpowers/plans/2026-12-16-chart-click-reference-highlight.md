# Chart Click Reference & Highlight Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ทำให้ทุกแท่งกราฟ ส่วนสี จุดข้อมูล ชิ้นโดนัท เซลล์ตาราง และส่วนแสดงข้อมูลทั้งในหน้าแดชบอร์ดหลัก (`Dashboard`) และหน้าจัดเรียงแดชบอร์ด (`Builder`) คลิกเปิดข้อมูลอ้างอิง (`DataTableModal`) ได้ตรงจุดทันทีพร้อมไฮไลท์ทั้งบนตัวกราฟและในตารางอ้างอิงต้นฉบับ

**Architecture:** แบ่งการแก้เป็น 6 งานตามลำดับการพึ่งพา: (1) แก้เครื่องมือจับคู่ชีตและไฮไลท์ Excel ใน `workbook.ts` / `WorkbookSheetGrid.tsx` ให้รองรับชีตสลับแกน (`69`), หลายปี (`ปชส.`, `ไตเทียม`), คำย่อเดือนไทยทุกรูปแบบ (`ICU `, `OPD 2`, `ยอดรวมแผนก`), และแยกเลขซ้ำด้วยป้ายชื่อ; (2) ขยาย `DataQuery` / `tableRows` / `DataTableModal` รองรับช่วงหลายงวด, หลายหน่วยงาน, ปุ่มสลับชีต, และแก้บั๊ก fallback; (3) อัปเกรดคอมโพเนนต์กราฟกลาง (`Charts.tsx`, `DonutChart.tsx`) ให้คลิกระบุชิ้นย่อยและไฮไลท์ได้; (4) เชื่อมโยงทุกพาเนลใน `Dashboard.tsx` และ `App.tsx`; (5) เชื่อมโยงทุก `Kind` ใน `Builder.tsx` / `WidgetBody.tsx`; (6) เพิ่ม E2E tests และตรวจผ่านชุด CI ทั้งหมด

**Tech Stack:** React 19, TypeScript 6, Vite, Vitest (node), Playwright + `@axe-core/playwright`, Node.js `node:test`

**Spec:** [docs/superpowers/specs/2026-12-16-chart-click-reference-highlight-design.md](file:///c:/Users/hp/Documents/Hospital-Dashboard/docs/superpowers/specs/2026-12-16-chart-click-reference-highlight-design.md)

## Global Constraints

- ห้ามแก้ไขตัวเลขข้อมูลจริงใน `src/data/*.json` ด้วยมือ
- คงสิทธิ์ตาม `role` (`canViewMetric`) และเกณฑ์ปกปิดค่าเล็ก `threshold` (`<N`) ทุกจุด
- ไม่เพิ่ม charting library ภายนอก และคง `node` environment ของ Vitest (unit test pure TS ใน `src/lib/*.test.ts`, UI/DOM/SVG interaction test ใน `e2e/app.spec.ts`)
- ทุก task ต้องผ่าน `pnpm exec tsc --noEmit`, `pnpm run lint`, `pnpm test`, `pnpm run test:server`, `pnpm exec vite build`, และ `pnpm run test:e2e` เมื่อจบงาน

## Review Focus

- **ชีต Excel รูปแบบพิเศษ:** ชีต `"69"` (transposed), `"ไตเทียม"` (คอลัมน์ 191/192+ สำหรับปี 2569), `"ปชส."` (หลายปีแนวตั้ง), `"ICU "` (`ม.ค` ไม่มีจุดท้าย), `"OPD 2"` (`ตค69`, `มิ.ย69`), `"ยอดรวมแผนก"` (`ตค.`) ต้องคืน `targetCells` ไม่เป็น `null`
- **การแยกเลขซ้ำในคอลัมน์เดียว:** `W.6` และ `NS` ที่ `รับใหม่ === จำหน่าย` (`95`, `34`), `ER` ที่มี `19` ซ้ำ 3 สาขา, และค่า `0` หลายแถวใน `W.5`/`LR` ต้องไฮไลท์ตรงแถวของ `metricId` ที่กดจริง
- **การเปิดย้อนหลัง/ไม่มีข้อมูลของหน่วยนั้น:** เมื่อคลิก `2025-10` ของหน่วยที่ไม่มีข้อมูลปี 2568 (เช่น `W5`) `DataTableModal` ต้องไม่สลับไปเปิดชีตของหน่วยอื่น (`W.6`) หรือยืมตัวเลขจากงวดอื่นมาไฮไลท์
- **Builder drag vs click:** การลากย้ายหรือปรับขนาด widget ใน `Builder` ต้องไม่เผลอเปิด `DataTableModal`, และการกด `stacked` / `multiline` / `grouped` / `donut` ต้องเปิดหน่วย/เส้น/ปีที่กดจริง
- **Accessibility & Focus:** องค์ประกอบที่คลิกได้ใหม่ทั้งหมด (`WaterfallPanel`, `IpdPanel`, `DonutChart` slices, `BedOccupancyPanel`, `QualityPanel`, `AlertPanel`, `WidgetBody` table rows, `AltTable` rows) ต้องมี `role`/`button` หรือ `tabIndex`, `aria-label`, และรองรับ `Enter`/`Space` โดยไม่เพิ่ม serious/critical Axe violations

---

### Task 1: Workbook Sheet Resolution & Multi-Format Highlighting

**Files:**
- Modify: `src/lib/workbook.ts:27-65`
- Modify: `src/components/WorkbookSheetGrid.tsx:15-148`
- Modify: `src/styles.css:2927-2936` (ถ้าจำเป็นสำหรับสไตล์ highlight หลายแถว/คอลัมน์)
- Create: `src/lib/workbook.test.ts`

**Interfaces:**
- Produces in `src/lib/workbook.ts`:
  - `export interface SheetHighlightResult { focus: { row: number; col: number } | null; highlightCols: number[]; highlightRows: number[]; targetCells: { row: number; col: number }[]; }`
  - `export function resolveSheetHighlight(sheet: WorkbookSheet, options: { periods: string[]; focusPeriod: string; metricId: string; metricName: string; metricShort: string; unitId: string; unitShort: string; expectedValues: Record<string, number | null>; }): SheetHighlightResult`
  - คง `findPeriodColumn` และ `findValueRow` เดิมไว้เป็น wrapper/compat เพื่อไม่ให้ caller เก่าหรือ test พัง
- Consumes in `src/components/WorkbookSheetGrid.tsx`:
  - `highlight?: { row: number; col: number } | null`
  - `highlightCols?: number[]`
  - `highlightRows?: number[]`
  - `targetCells?: { row: number; col: number }[]`

- [ ] **Step 1: Write failing tests in `src/lib/workbook.test.ts`**

ทดสอบกับโครงสร้างจริงจาก `server/assets/workbook.json` (โหลดด้วย `readFileSync`):
```ts
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { findPeriodColumn, resolveSheetHighlight } from './workbook';
import type { WorkbookData } from './workbook';

const wb = JSON.parse(readFileSync('server/assets/workbook.json', 'utf8')) as WorkbookData;
const sheet = (name: string) => wb.sheets.find((s) => s.name.trim() === name.trim())!;

describe('resolveSheetHighlight', () => {
  it('matches dotless Thai month headers in ICU, OPD 2, and ยอดรวมแผนก', () => {
    expect(findPeriodColumn(sheet('ICU '), '2026-10')).toBe(13);
    expect(findPeriodColumn(sheet('OPD 2'), '2026-10')).toBe(11);
    expect(findPeriodColumn(sheet('ยอดรวมแผนก'), '2026-10')).toBe(11);
  });

  it('scopes multi-year horizontal sheet (ไตเทียม) to 2569 columns and row labels in col 191', () => {
    const res = resolveSheetHighlight(sheet('ไตเทียม'), {
      periods: ['2026-10'],
      focusPeriod: '2026-10',
      metricId: 'kt_sessions',
      metricName: 'ผู้รับบริการไตเทียม (ครั้ง)',
      metricShort: 'ไตเทียม (ครั้ง)',
      unitId: 'KT',
      unitShort: 'ไตเทียม',
      expectedValues: { '2026-10': 933 },
    });
    expect(res.focus).toEqual({ row: 4, col: 201 });
    expect(res.targetCells).toEqual([{ row: 4, col: 201 }]);
  });

  it('scopes multi-year vertical sheet (ปชส.) to the matching BE year block', () => {
    const res25 = resolveSheetHighlight(sheet('ปชส.'), {
      periods: ['2025-10'],
      focusPeriod: '2025-10',
      metricId: 'hosp_visitors_visit',
      metricName: 'ผู้มารับบริการทั้งหมด (ครั้ง)',
      metricShort: 'ผู้รับบริการ (ครั้ง)',
      unitId: 'HOSP',
      unitShort: 'รพ.',
      expectedValues: { '2025-10': 4103 },
    });
    expect(res25.focus).toEqual({ row: 61, col: 11 });
  });

  it('highlights transposed sheet 69 by month row and ward column', () => {
    const res = resolveSheetHighlight(sheet('69'), {
      periods: ['2026-09', '2026-10'],
      focusPeriod: '2026-10',
      metricId: 'ward_bed_days',
      metricName: 'วันนอนหอผู้ป่วย',
      metricShort: 'วันนอน',
      unitId: 'W6',
      unitShort: 'W.6',
      expectedValues: { '2026-09': 327, '2026-10': 300 },
    });
    expect(res.focus?.col).toBe(3); // คอลัมน์ '6' (W.6)
    expect(res.highlightCols).toEqual([3]);
    expect(res.highlightRows.length).toBe(2);
    expect(res.targetCells).toHaveLength(2);
  });

  it('disambiguates duplicate numeric values using row label keywords (W6 discharge 95 vs new_admit 95, ER surgery 19 vs obgyn 19)', () => {
    const w6Dis = resolveSheetHighlight(sheet('W.6'), {
      periods: ['2026-10'],
      focusPeriod: '2026-10',
      metricId: 'discharge',
      metricName: 'จำหน่าย',
      metricShort: 'จำหน่าย',
      unitId: 'W6',
      unitShort: 'W.6',
      expectedValues: { '2026-10': 95 },
    });
    expect(w6Dis.focus).toEqual({ row: 7, col: 11 }); // 5.ผู้ป่วยจำหน่าย ไม่ใช่ row 3 (1.รับใหม่)

    const erSurg = resolveSheetHighlight(sheet('ER'), {
      periods: ['2026-10'],
      focusPeriod: '2026-10',
      metricId: 'er_surgery',
      metricName: 'ศัลยกรรม (ER)',
      metricShort: 'ศัลยกรรม',
      unitId: 'ER',
      unitShort: 'ER',
      expectedValues: { '2026-10': 19 },
    });
    expect(erSurg.focus).toEqual({ row: 6, col: 11 }); // ศัลยกรรม ไม่ใช่ row 5 (สูติ-นรีเวช)
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm test src/lib/workbook.test.ts`
Expected: FAIL (`resolveSheetHighlight` not exported / `findPeriodColumn` returns `null` for `ICU `, `OPD 2`, `ยอดรวมแผนก`)

- [ ] **Step 3: Implement `resolveSheetHighlight` and normalized Thai month/year-block/transposed matching in `src/lib/workbook.ts`**

รายละเอียดหลัก:
1. `parseThaiMonth(text)`: normalize ช่องว่างและจุด (`.`), จับคู่ชื่อเต็ม/ย่อของ 12 เดือน (`มกราคม`/`มค`, `กุมภาพันธ์`/`กพ`, ..., `ธันวาคม`/`ธค`) โดยข้ามคำว่า `รวม` และแยกเลขปี พ.ศ. 4 หลักหรือ 2 หลักท้าย (`68`, `69`, `70`) ถ้ามี
2. `detectYearBlocks(sheet)`: หาหัวข้อปี พ.ศ. (`2560`..`2575`) เพื่อแยกช่วงคอลัมน์ (กรณีแนวนอนแบบ `ไตเทียม`) หรือช่วงแถว (กรณีแนวตั้งแบบ `ปชส.`)
3. `isTransposedBedSheet(sheet)`: ตรวจว่าคอลัมน์ 1 มีชื่อเดือนหลายเดือนเรียงตามแถว และแถวหัวตารางบนสุดมีป้ายหน่วย (`NS`, `6`, `5`, `ICU`, `W.4`) — **สำคัญ:** ค่า `6` และ `5` ในชีต `"69"` เป็น `number` จึงต้องแปลงหัวคอลัมน์ด้วย `String(value).trim()` ไม่ใช่กรอง `typeof value === 'string'` → จับคู่ `unitId` (`W5`→`5`, `W6`→`6`, `NS`→`NS`, `ICU`→`ICU`, `W4`→`W.4`) กับหัวคอลัมน์ และจับคู่แต่ละ `period` กับแถวเดือน
4. `METRIC_LABEL_KEYWORDS` (mapping เล็ก ๆ สำหรับกรณีที่ชื่อ Excel ต่างจากชื่อย่อ เช่น `discharge`→`['จำหน่าย']`, `new_admit`→`['รับใหม่']`, `er_obgyn`→`['สูติ']`, `er_surgery`→`['ศัลยกรรม']`, `er_medicine`→`['อายุรกรรม']`, `lr_forceps`→`['forceps']`, `lr_vacuum`→`['vacu']`, `kt_sessions`→`['ครั้ง']`, `kt_patients_person`→`['คน']`, `w4_patients`→`['w.4','w4']`, `or_patients`→`['or']`, `porter_patients`→`['ศูนย์เปล']`, `service_person`→`['รับบริการ','ยอดรวม']`) + คะแนนจาก `metricName`/`metricShort`/`unitShort` โดยดูข้อความในคอลัมน์ทางซ้ายที่ใกล้ `periodCol` (`c < periodCol`)

- [ ] **Step 4: Update `WorkbookSheetGrid.tsx` to render `highlightCols`, `highlightRows`, and `targetCells`**

ปรับ `WorkbookSheetGrid` ให้:
- สร้าง `Set` สำหรับ `colSet` (รวม `highlight?.col` และ `highlightCols`), `rowSet` (รวม `highlight?.row` และ `highlightRows`), และ `targetSet` (รวม `highlight` และ `targetCells`)
- ใช้ `.sheet-col-highlight`, `.sheet-row-highlight`, `.sheet-cell-target` ครบทุกเซลล์ในชุด และติด `ref={targetRef}` ที่เซลล์ `highlight` (`focus`) เพื่อ scroll มากลางจอเหมือนเดิม

- [ ] **Step 5: Run tests to verify pass and commit**

Run: `pnpm test src/lib/workbook.test.ts && pnpm exec tsc --noEmit`
Expected: PASS

```bash
git add src/lib/workbook.ts src/lib/workbook.test.ts src/components/WorkbookSheetGrid.tsx
git commit -m "fix(workbook): resolve transposed, multi-year, dotless-month, and duplicate-value highlights"
```

---

### Task 2: Extend `DataQuery`, `tableRows`, and `DataTableModal` Multi-Sheet Switcher

**Files:**
- Modify: `src/lib/tableQuery.ts:1-46`
- Modify: `src/lib/tableRows.ts:1-93`
- Modify: `src/components/DataTableModal.tsx:1-295`
- Modify: `src/styles.css` (เพิ่มสไตล์ `.data-unit-switcher`)
- Modify: `src/lib/tableRows.test.ts`
- Create: `src/lib/tableQuery.test.ts`

**Interfaces:**
- Produces in `src/lib/tableQuery.ts`:
  - `export interface DataTargetItem { unitId: string; metricId: string; label?: string; }`
  - `export interface DataQuery { unitId: string; metricId: string; period: string; periods?: string[]; unitIds?: string[]; items?: DataTargetItem[]; }`
- Produces in `src/components/DataTableModal.tsx`:
  - ปุ่มสลับชีต/หน่วยงาน (`activeItemIndex`) เมื่อมีหลายหน่วย/หลายชีต และเรียก `resolveSheetHighlight` สำหรับ `WorkbookSheetGrid`

- [ ] **Step 1: Write failing unit tests in `src/lib/tableRows.test.ts` and `src/lib/tableQuery.test.ts`**

ใน `src/lib/tableRows.test.ts` เพิ่มเทสต์:
- `marks all periods in query.periods as target while filtering by unitIds`:
  `buildTableRows({ unitId: 'ALL', unitIds: ['W5', 'W6'], metricId: 'new_admit', period: '2026-10', periods: ['2026-09', '2026-10'] }, 'metric', 10)` → ต้องได้เฉพาะแถวของ `W5` และ `W6` (ไม่รวม `NS`) และ `target` เป็น `true` ทั้ง `2026-09` และ `2026-10` (รวม 4 แถว)
- `combines cross-metric items (ward_bed_days + icu_bed_days)`:
  `buildTableRows({ unitId: 'ALL', metricId: 'ward_bed_days', period: '2026-10', periods: ['2026-10'], items: [{ unitId: 'W5', metricId: 'ward_bed_days' }, { unitId: 'ICU', metricId: 'icu_bed_days' }] }, 'metric', 10)` → รวมทั้ง 2 ตัวชี้วัดและ mark `target` เฉพาะงวด `2026-10`
ใน `src/lib/tableQuery.test.ts`:
- ทดสอบ `parseTableQuery(search)` / `buildTableSearchParams(query)` รองรับ `tfrom`, `tto`, `tunits` และอ่านกลับได้ครบถ้วน

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm test src/lib/tableRows.test.ts src/lib/tableQuery.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement `tableQuery.ts`, `tableRows.ts`, and `DataTableModal.tsx` updates**

1. `tableQuery.ts`: แยก pure helper `parseTableQuery(search: string)` และ `writeTableParams(url: URL, query: DataQuery | null)` เพื่อเทสต์ได้โดยไม่ต้องมี `window`; รองรับ `tfrom`, `tto` (แปลงเป็น `periodRange(tfrom, tto)`), `tunits` (กรองเฉพาะหน่วยที่อยู่ใน `UNIT_IDS`)
2. `tableRows.ts`: รองรับ `query.unitIds` และ `query.items` ใน `tableRawRows` และ `buildTableRows`, และปรับ `target` ให้เช็ก `query.periods?.includes(r[0]) ?? r[0] === query.period`
3. `DataTableModal.tsx`:
   - แก้ `sourceRow` ให้กรอง `r[1] === activeUnitId` ก่อนเสมอเมื่อ `activeUnitId !== 'ALL'` และตั้ง `expectedValues` เฉพาะงวดที่มีข้อมูลจริง (ไม่ยืมค่าจากงวดอื่น)
   - สร้าง `targetItems` จาก `query.items` หรือ `query.unitIds` หรือ `query.unitId === 'ALL'` (กรองตาม `canViewMetric(role, m)`) และแสดงแถบปุ่มสลับหน่วยงาน/ชีต `.data-unit-switcher` เมื่อ `targetItems.length > 1`
   - คำนวณ `activeMetric = METRIC_MAP.get(activeItem.metricId) ?? metric` และส่ง `{ unitId: activeItem.unitId, metricId: activeMetric.id, period: query.period }` ให้ทั้ง `resolveSheetHighlight` และแท็บ `ชีตต้นทาง` (`tableSheetName` / `tableRawRows`) เพื่อให้การสลับระหว่างชีต `"69"` (`ward_bed_days`) กับ `"ICU "` (`icu_bed_days`) ทำงานถูกต้องทั้งสองแท็บ
   - เชื่อม `resolveSheetHighlight` เข้ากับ `WorkbookSheetGrid` (ส่ง `highlight={hl.focus}`, `highlightCols={hl.highlightCols}`, `highlightRows={hl.highlightRows}`, `targetCells={hl.targetCells}`)
   - อัปเดตข้อความ `.data-note` ใต้ตารางให้บอกจำนวนจุด/ช่วงงวดที่ไฮไลท์ (เช่น `ไฮไลท์ = ... (6 งวด)` หรือ `(ไม่พบช่องที่ตรงกัน)`)

- [ ] **Step 4: Run tests & typecheck**

Run: `pnpm test src/lib/tableRows.test.ts src/lib/tableQuery.test.ts && pnpm exec tsc --noEmit`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/tableQuery.ts src/lib/tableQuery.test.ts src/lib/tableRows.ts src/lib/tableRows.test.ts src/components/DataTableModal.tsx src/styles.css
git commit -m "feat(modal): support multi-period, multi-sheet switcher, and accurate workbook highlights"
```

---

### Task 3: Upgrade Shared Chart Components & DonutChart for Element-Level Click & Highlight

**Files:**
- Create: `src/lib/donutMath.ts` (คำนวณมุม/SVG arc path ของ `DonutChart` แบบ pure TS)
- Create: `src/lib/donutMath.test.ts`
- Modify: `src/components/DonutChart.tsx:1-48`
- Modify: `src/components/Charts.tsx:53-854`
- Modify: `src/styles.css` (เพิ่มสไตล์ `.donut-slice.selected`, `.donut-row.selected`, `.gauge.selected`, `.heat-cell.selected`, `.bar-segment.selected`, `.wf-bar.selected` ฯลฯ)

**Interfaces:**
- `src/lib/donutMath.ts`:
  - `export interface DonutArc { id: string; label: string; value: number; color: string; pct: number; startAngle: number; endAngle: number; path: string; isFullCircle: boolean; }`
  - `export function buildDonutArcs(items: { id: string; label: string; value: number; color: string }[], cx: number, cy: number, outerR: number, innerR: number): DonutArc[]`
- `src/components/DonutChart.tsx`:
  - `selected?: string | null`, `centerValue?: string`, `centerSub?: string`
- `src/components/Charts.tsx`:
  - `TrendChart`: `selected?: { period: string; seriesIndex?: number } | string | null`, `onSelectPoint?: (period: string, seriesIndex: number) => void`
  - `GroupedBarChart`: `selected?: { category: string; seriesIndex?: number } | string | null`, `onSelectBar?: (categoryId: string, seriesIndex: number) => void`
  - `StackedBarChart`: `selected?: { category: string; seriesIndex?: number } | string | null`, `onSelectSegment?: (categoryId: string, seriesIndex: number) => void`
  - `DumbbellChart`: `selected?: { id: string; kind?: 'current' | 'previous' } | string | null`, `onSelectPoint?: (id: string, kind: 'current' | 'previous') => void`
  - `GaugeChart`: `selectedId?: string | null`
  - `Heatmap`: `selected?: { rowId: string; colId: string } | null`
  - `AltTable`: `onSelectRow?: (key: string) => void`

- [ ] **Step 1: Write failing test for `buildDonutArcs` in `src/lib/donutMath.test.ts`**

ทดสอบ:
- กรณี 1 ชิ้น (`value: 100`) → `isFullCircle: true`, `pct: 100`
- กรณีหลายชิ้น (`[60, 40]`) → `pct` รวมได้ 100, ชิ้นที่ 2 เริ่มที่มุมที่ชิ้นที่ 1 จบ (`arc2.startAngle === arc1.endAngle`), `path` เริ่มต้นด้วย `'M'` และจบด้วย `'Z'`
- กรณีค่า `<= 0` ถูกกรองออก

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm test src/lib/donutMath.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement `src/lib/donutMath.ts` and upgrade `DonutChart.tsx` & `Charts.tsx` & `styles.css`**

1. `donutMath.ts` + `DonutChart.tsx`: วาด SVG donut (`viewBox="0 0 160 160"`) ด้วย `<path>` จาก `buildDonutArcs` โดยให้แต่ละ slice เป็น `role="button"`, `tabIndex`, `aria-label`, `aria-pressed={selected === arc.id}`, `onClick={() => onSelect(arc.id)}`, รองรับ `Enter`/`Space`, และมี label ตรงกลาง (`centerValue ?? nf(total)`, `centerSub ?? 'รวม'` พร้อม `pointer-events: none`) + legend `<button>` ที่ sync สถานะ `.selected` ทั้งสองฝั่ง — **สำคัญใน `styles.css`:** เดิม `.donut::after` (`styles.css:2364`) วาดวงกลมสีขาวทึบ `inset: 17px` ทับอยู่ ต้องปิด/ลบ `::after` เมื่อใช้ `.donut.donut-svg` เพื่อไม่ให้บังชิ้น SVG และไม่บังการคลิก
2. `TrendChart`: รองรับ `onSelectPoint` ทุกซีรีส์, `useRovingFocus` นับจุดทั้งหมดที่คลิกได้, และวงแหวนไฮไลท์ตาม `(period, seriesIndex)`
3. `GroupedBarChart`: เมื่อมี `onSelectBar` สร้างปุ่ม `<rect>` แยกตามแท่ง (ความกว้างขั้นต่ำ `Math.max(barW, 18)`) + ไฮไลท์แท่งที่เลือก
4. `StackedBarChart`: เมื่อมี `onSelectSegment` สร้างปุ่ม `<rect>` แยกตามส่วนสี (`bx`, `top`, `barW`, `Math.max(height, 4)`) + ไฮไลท์กรอบเข้มเฉพาะส่วนสีที่เลือกและแถบคอลัมน์อ่อน
5. `DumbbellChart`: เมื่อมี `onSelectPoint` สร้าง `<circle r={11}>` `role="button"` แยกสำหรับ `previous` และ `current` พร้อม `useRovingFocus` และวงแหวนไฮไลท์
6. `GaugeChart`, `Heatmap`, `AltTable`: เพิ่ม props ไฮไลท์และ `onSelectRow`

- [ ] **Step 4: Run tests, typecheck, and lint**

Run: `pnpm test src/lib/donutMath.test.ts && pnpm exec tsc --noEmit && pnpm run lint`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/donutMath.ts src/lib/donutMath.test.ts src/components/DonutChart.tsx src/components/Charts.tsx src/styles.css
git commit -m "feat(charts): add element-level click handlers and selection highlights across shared charts"
```

---

### Task 4: Wire All Dashboard Panels, Alerts, and Highlights

**Files:**
- Modify: `src/App.tsx:358-365` (ส่ง `onNavigatePage={(p) => setPage(p)}` ให้ `Dashboard`)
- Modify: `src/pages/Dashboard.tsx`
- Modify: `src/components/KpiPanel.tsx`
- Modify: `src/components/TrendPanel.tsx`
- Modify: `src/components/SmallMultiplesPanel.tsx`
- Modify: `src/components/OpdPanel.tsx`
- Modify: `src/components/IpdPanel.tsx`
- Modify: `src/components/ErPanel.tsx`
- Modify: `src/components/WardPanel.tsx`
- Modify: `src/components/YoyPanel.tsx`
- Modify: `src/components/WardCompareBedPanels.tsx`
- Modify: `src/components/WaterfallPanel.tsx`
- Modify: `src/components/AnalysisPanels.tsx`
- Modify: `src/components/QualityPanel.tsx`
- Modify: `src/components/AlertPanel.tsx`
- Modify: `src/styles.css`

**Interfaces:**
- `Dashboard` props เพิ่ม `onNavigatePage?: (page: 'quality') => void`
- `Dashboard.tsx` จัดการ `dashHighlight: { panel: string; key: string } | null` และ `openRef(panel, key, query)` ที่ตั้งทั้ง `dashHighlight` และ `dataQuery` พร้อมกัน
- ลบการใช้และ import `WardMetricPicker` ออกจาก `Dashboard.tsx` (ทั้ง `WardPanel` และ `AdmissionPanel` เปิดตรงจุดทันที — ตรวจเช็กแล้วว่าไม่มีไฟล์อื่น import `WardMetricPicker` จึงลบคอมโพเนนต์ที่ไม่ใช้เพื่อไม่ให้เกิด dead code/lint warning)

- [ ] **Step 1: Update interactive panels (`KpiPanel`, `TrendPanel`, `OpdPanel`, `ErPanel`, `YoyPanel`, `WardCompareBedPanels`, `QualityPanel`) to accept selection props & emit element-level callbacks**

- `KpiPanel`: รับ `selectedId?: string | null`, เติมคลาส `.selected` บน `.tile`
- `TrendPanel`: รับ `selectedPoint?: { period: string; seriesIndex?: number } | string | null` และ `onSelectPoint?: (period: string, seriesIndex: number) => void` + `onSelectRow` บน `AltTable`
- `OpdPanel`: รับ `selectedStat?: string | null`, `selectedClinic?: string | null` และเติม `.selected`
- `ErPanel`: รับ `selectedMetric?: string | null` และเติม `.selected`
- `YoyPanel`: รับ `selectedPoint` และ `onSelectPoint(p, kind)` + `AltTable` `onSelectRow`
- `WardCompareBedPanels`: `AdmissionPanel` ใช้ `onSelectBar(id, si)` + `selected`; `BedCompositionPanel` ใช้ `onSelectSegment(p, si)` + `selected`; `HeatmapPanel` รับ `selected` + `AltTable` `onSelectRow`; `GaugePanel` รับ `selectedId`
- `QualityPanel`: รับ `selectedMetric?: string | null`, ทำให้ `quality-total` และ `sat-row` คลิกได้ (`role="button"`, `tabIndex={0}`, `Enter`/`Space`, `.selected`)

- [ ] **Step 2: Make previously non-interactive panels clickable (`WaterfallPanel`, `IpdPanel`, `BedOccupancyPanel`, `SmallMultiplesPanel`, `WardPanel` cells, `AlertPanel`)**

- `WaterfallPanel`: เพิ่ม `selectedId?: string | null`, `onSelect?: (id: string) => void`, `onSelectRow` บน `AltTable`, `role="button"` + `tabIndex` + keyboard + `.wf-bar.selected` บน SVG `<rect>`
- `IpdPanel`: แปลงโดนัทมาใช้ `DonutChart` (รับ `unitId` ใน `bedShare`), เพิ่ม `selectedUnitId`, `onSelectUnit`, `onSelectAlos`, `alosSelected`
- `BedOccupancyPanel` & `RateGroupPanel` (`AnalysisPanels.tsx`): เพิ่ม `selectedUnitId` / `selectedRateId` และทำให้ `occupancy-row` คลิกได้ (`<button type="button">` หรือ `role="button"`)
- `SmallMultiplesPanel`: แยกปุ่ม **"กรอง"** เล็ก ๆ ตรงหัวการ์ด (`.sm-filter`) เพื่อกรองหน่วย, และคลิกตัวการ์ด/กราฟเพื่อเปิด `DataTableModal` (`onInspectUnit`) พร้อมสถานะ `.inspected`
- `WardPanel`: ให้คลิกตรงเซลล์ตัวเลข (รับใหม่, จำหน่าย, วันนอน — รวมถึงช่อง `—`) เปิด `onOpenCell(row, colKind)` ทันที + คลิกชื่อ/ALOS เปิดตัวชี้วัดหลัก + ไฮไลท์แถว/เซลล์
- `AlertPanel`: เพิ่ม `onSelect?: (alert: AlertItem, index: number) => void` และ `selectedTitle?: string | null` (รองรับคีย์บอร์ด + `.alert-row.clickable.selected`)

- [ ] **Step 3: Wire all panels & `dashHighlight` & `onNavigatePage` in `Dashboard.tsx` and `App.tsx`**

- ใน `Dashboard.tsx`: เชื่อม `openRef(panel, key, query)` สำหรับทุกพาเนลตามตารางใน Spec 4.3 (รวม `visits`, `admits`, `beddays`, `kt`, `ALOS`, `BedCompositionPanel` ใช้ `bedStackDefs[si]`, `AdmissionPanel` แยก `new_admit`/`icu_patients_total` vs `discharge`/`icu_discharge`, `TrendPanel` & `YoyPanel` แยก `shiftPeriod(p, -12)` เมื่อกดปีก่อน, และ `AlertPanel` ทั้ง 8 ประเภท)
- ล้าง `dashHighlight` เมื่อเปลี่ยน `from`/`to`/`category`/`unitId`

- [ ] **Step 4: Run typecheck, lint, unit tests, and build**

Run: `pnpm exec tsc --noEmit && pnpm run lint && pnpm test && pnpm exec vite build`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/App.tsx src/pages/Dashboard.tsx src/components/KpiPanel.tsx src/components/TrendPanel.tsx src/components/SmallMultiplesPanel.tsx src/components/OpdPanel.tsx src/components/IpdPanel.tsx src/components/ErPanel.tsx src/components/WardPanel.tsx src/components/YoyPanel.tsx src/components/WardCompareBedPanels.tsx src/components/WaterfallPanel.tsx src/components/AnalysisPanels.tsx src/components/QualityPanel.tsx src/components/AlertPanel.tsx src/styles.css
git commit -m "feat(dashboard): wire direct reference opening and selection highlights across all panels"
```

---

### Task 5: Wire All Builder Widget Kinds & Selection Highlight

**Files:**
- Modify: `src/pages/Builder.tsx:118-135,1390-1470,1530`
- Modify: `src/pages/builder/WidgetBody.tsx:26-476`
- Modify: `src/styles-builder.css` / `src/styles.css` (สไตล์ `.widget-kpi.selected`, `.widget-table tr.row-click.selected`)

**Interfaces:**
- `WidgetBody` เพิ่ม props: `selectedKey?: string | null` และ `onOpen: (target: SourceTarget, focusKey?: string) => void`
- `Builder.tsx` เพิ่ม state `activeFocus: { widgetId: string; key: string } | null` และตัวป้องกัน click หลัง drag

- [ ] **Step 1: Update `WidgetBody.tsx` for all 13 data widget `Kind`s**

- `kpi`: `.widget-kpi${selectedKey === 'kpi' ? ' selected' : ''}`, `onClick={() => onOpen({ unitId: widget.unitId, metricId: metric.id, period: widget.to }, 'kpi')}`
- `trend` / `area`: ใช้ `onSelectPoint(p, si)` → ถ้า `si === 1` เปิด `shiftPeriod(p, -12)` + key `${si}:${p}`
- `multiline`: ใช้ `onSelectPoint(p, si)` → เปิด `{ unitId: entries[si].unitId, metricId: entries[si].metricId, period: p }` + key `${si}:${p}`
- `bar`: `selected={selectedKey}` + `onSelect={(id) => onOpen({ unitId: id, metricId: metric.id, period: widget.to }, id)}`
- `donut`: `selected={selectedKey}` + `onSelect={(uid) => onOpen({ unitId: uid, metricId: metric.id, period: widget.to }, uid)}`
- `grouped`: ใช้ `onSelectBar(p, si)` → ถ้า `si === 1` เปิด `shiftPeriod(p, -12)` + key `${si}:${p}`
- `stacked`: ใช้ `onSelectSegment(p, si)` → เปิด `{ unitId: defs[si].unit, metricId: defs[si].metric, period: p }` + key `${si}:${p}` + อัปเดต caption เป็น `"คลิกส่วนสีเพื่อเปิดตารางของหอผู้ป่วยและเดือนนั้น"`
- `gauge` / `rate`: `selectedId={selectedKey}` + ส่ง `focusKey`
- `heatmap`: `selected` แยกจาก `selectedKey` (`rowId|colId`)
- `rates`: ส่ง `periods` เข้า `rateRows` และส่ง `selectedId={selectedKey}` ให้ `RateList`
- `table`: `tr` มี `className="row-click${selectedKey === p ? ' selected' : ''}"`, `tabIndex={0}`, keyboard `Enter`/`Space`

- [ ] **Step 2: Update `Builder.tsx` to store `activeFocus` and guard drag vs click**

- ส่ง `selectedKey={activeFocus?.widgetId === w.id ? activeFocus.key : null}` และ `onOpen={(t, key) => { setSource(t); if (key) setActiveFocus({ widgetId: w.id, key }); }}`
- เคลียร์ `activeFocus` เมื่อแก้ไข/ลบ widget หรือสลับหน้า

- [ ] **Step 3: Run typecheck, lint, unit tests, and build**

Run: `pnpm exec tsc --noEmit && pnpm run lint && pnpm test && pnpm exec vite build`
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add src/pages/Builder.tsx src/pages/builder/WidgetBody.tsx src/styles.css src/styles-builder.css
git commit -m "feat(builder): wire element-level click targets and highlights for all widget kinds"
```

---

### Task 6: Update & Expand E2E Tests + Full Verification

**Files:**
- Modify: `e2e/app.spec.ts:125-141` และเพิ่ม test cases ใหม่

- [ ] **Step 1: Update `e2e/app.spec.ts:132` and add E2E tests for Dashboard & Builder element-level clicks and workbook highlights**

เพิ่ม E2E scenarios (login ด้วย `pilot-data`):
1. อัปเดต `e2e/app.spec.ts:132`: `await expect(dumbbell.locator('[role="button"]')).toHaveCount(20);` (10 งวด × 2 จุด)
2. **Dashboard element-level & highlight verification:**
   - เปิด `?page=dashboard&view=deep&from=2026-01&to=2026-10`:
     - กดส่วนสี `ICU` ใน `BedCompositionPanel` (`StackedBarChart`) → เปิด `DataTableModal` ที่มี subtitle `ICU` (ไม่ใช่ `W.5`) และใน `ตารางต้นฉบับ` พบ `.sheet-cell-target` ไฮไลท์อยู่จริง (`toHaveCount(1)`)
     - กดแท่ง `จำหน่าย` ของ `W.6` ใน `AdmissionPanel` → เปิด `DataTableModal` (`จำหน่าย`) ทันทีโดยไม่ผ่าน `WardMetricPicker` และใน `ตารางต้นฉบับ` แถวที่ไฮไลท์ (`.sheet-row-highlight`) มีข้อความ `ผู้ป่วยจำหน่าย` (ไม่ใช่ `1.รับใหม่`)
     - กดแท่งใน `WaterfallPanel` และชิ้นโดนัทใน `IpdPanel` → เปิด `DataTableModal` พร้อม `.sheet-cell-target` บนชีต `"69"`
   - เปิด `?page=dashboard&view=ops&from=2026-01&to=2026-10`:
     - กดคลินิกใน `OpdPanel` → เปิด `DataTableModal` ชีต `"OPD 2"` และมี `.sheet-cell-target` (แก้ปัญหา `NO_COL` เดิม) + `.bar-row.selected` ค้างบน `OpdPanel`
   - กดการ์ด KPI `รับใหม่ในหอผู้ป่วย` (`ALL`) → เห็นปุ่มสลับหน่วยงานใน `DataTableModal` (`W.5`, `W.6`, `NS`) และกดสลับชีตได้
3. **Builder element-level & highlight verification:**
   - เปิด `?page=builder` (หน้าเริ่มต้นมีเฉพาะ `kpi`, `trend`, `bar`, `text` ดังนั้นใน E2E test ให้เพิ่ม widget `stacked`, `multiline`, `donut`, `grouped` ผ่านฟอร์มฝั่งซ้ายของ Builder ก่อนทดสอบคลิก):
     - กดส่วนสี `ICU` บน `stacked` widget → เปิด `DataTableModal` `ICU` พร้อม `.sheet-cell-target`
     - กดแท่งปีก่อนบน `grouped` widget → เปิด `DataTableModal` งวดปี `2568`
     - กดชิ้นวงกลม SVG บน `donut` widget → เปิด `DataTableModal` ของหน่วยงานนั้น + `.donut-row.selected`
4. **Accessibility:** รัน `AxeBuilder` บนหน้า Dashboard หลังอัปเดต ยืนยัน serious/critical violations = 0

- [ ] **Step 2: Run full verification suite**

Run:
```bash
pnpm exec tsc --noEmit
pnpm run lint
pnpm test
pnpm run test:server
pnpm exec vite build
pnpm run test:e2e
```
Expected: PASS ทั้งหมด 100% (0 errors, 0 failed tests, 0 serious/critical axe violations)

- [ ] **Step 3: Commit**

```bash
git add e2e/app.spec.ts
git commit -m "test(e2e): verify element-level chart clicks and workbook highlights in dashboard and builder"
```
