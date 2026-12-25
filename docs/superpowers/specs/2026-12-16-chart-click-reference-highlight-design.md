# Design Spec: คลิกแท่งกราฟและส่วนข้อมูลเพื่อแสดงข้อมูลอ้างอิงทันทีพร้อมไฮไลท์ (Dashboard & Builder)

**Date:** 2026-12-16  
**Status:** Approved (Builder Check & Empirical Audit Completed)  
**Selected Approach:** แนวทางที่ 1 — ยกระดับกราฟกลางทั้งหมดให้คลิกแยกชิ้นได้ + แสดงไฮไลท์บนกราฟ/ส่วนข้อมูลที่กด + เปิด `DataTableModal` ทันทีพร้อมไฮไลท์ในตารางอ้างอิง

---

## 1. Intent & Why

ผู้ใช้ (พยาบาลวิชาชีพ, ผู้บริหาร, และผู้รับผิดชอบข้อมูล) ต้องการตรวจสอบที่มาของตัวเลขได้ทันทีเมื่อคลิกที่ **แท่งกราฟ ส่วนสีของกราฟ จุดข้อมูล ชิ้นส่วนโดนัท เซลล์ตาราง หรือการ์ดข้อมูลใด ๆ** ทั้งบน **หน้าแดชบอร์ดหลัก (`src/pages/Dashboard.tsx`)** และ **หน้าจัดเรียงแดชบอร์ด (`src/pages/Builder.tsx` / `src/pages/builder/WidgetBody.tsx`)** โดยต้อง:
1. **แสดงข้อมูลอ้างอิงนั้น ๆ ทันที** (ไม่คั่นด้วยตัวเลือกกลาง และไม่เปิดผิดหน่วยงาน/ผิดตัวชี้วัด/ผิดงวด)
2. **มีไฮไลท์ชัดเจนทั้งสองฝั่ง:**
   - **ฝั่งกราฟ/ส่วนข้อมูลที่กด:** ไฮไลท์แท่ง/ชิ้น/จุด/แถว/การ์ดที่กำลังดูอ้างอิงอยู่
   - **ฝั่งข้อมูลอ้างอิง (`DataTableModal`):** ไฮไลท์แถว คอลัมน์ และช่องเซลล์ต้นทางในไฟล์ Excel (`ตารางต้นฉบับ`) รวมถึงแถวในแท็บ `ข้อมูลตัวชี้วัด` และ `ชีตต้นทาง` อย่างแม่นยำ

---

## 2. Goals, Non-goals, Anti-goals, Constraints

### Goals
- **ครอบคลุมทุกกราฟและส่วนข้อมูลบนหน้าแรก (`Dashboard`)** และ **ทุกประเภท widget ที่มีข้อมูลในหน้าจัดเรียงแดชบอร์ด (`Builder`)** (`kpi`, `trend`, `area`, `multiline`, `bar`, `donut`, `grouped`, `stacked`, `gauge`, `rate`, `heatmap`, `rates`, `table`)
- **Direct Element-Level Target:** กดตรงส่วนย่อยไหน ต้องเปิดอ้างอิงของส่วนย่อยนั้นจริง ๆ:
  - `StackedBarChart`: กดส่วนสีของหอผู้ป่วยใด (W.5, W.6, NS, ICU, W.4) เปิดวันนอนของหอผู้ป่วยนั้นและเดือนนั้น (ไม่ hardcode `W5`)
  - `GroupedBarChart`: กดแท่ง "รับใหม่" เปิดรับใหม่, กดแท่ง "จำหน่าย" เปิดจำหน่าย, กดแท่ง "ปีก่อน" เปิดงวดปีก่อน (`shiftPeriod(p, -12)`)
  - `TrendChart` (`trend` + `compare`, `multiline`): กดจุดบนเส้นใด เปิดตัวชี้วัด/หน่วยงาน/ปีของเส้นนั้นจริง ๆ
  - `DonutChart` & `IpdPanel`: กดได้ทั้งชิ้นวงกลม (SVG slice) และรายการ legend
  - `DumbbellChart`: กดแยกจุดปีปัจจุบัน vs ปีก่อนได้โดยตรง
  - กราฟและส่วนข้อมูลที่ยังคลิกไม่ได้ (`WaterfallPanel`, `IpdPanel`, `BedOccupancyPanel`, `SmallMultiplesPanel`, `QualityPanel` ยอดรวม/ความพึงพอใจ, `AlertPanel`, แถวใน `AltTable`, แถว `table` ใน `WidgetBody`) สามารถกดดูข้อมูลอ้างอิงได้
- **Visual Selection Highlight:** ทุกจุดที่คลิกได้ต้องแสดงสถานะ `selected` ค้างบนหน้าจอระหว่างเปิดและหลังปิด Modal จนกว่าจะคลิกจุดอื่นหรือเปลี่ยนตัวกรอง
- **Accurate Reference Highlight (`workbook.ts`, `WorkbookSheetGrid.tsx`, `DataTableModal.tsx`):**
  - รองรับคำย่อเดือนไทยทุกรูปแบบใน Excel (`ม.ค.`, `ม.ค`, `มค.`, `มค`, `ตค69`, `มิ.ย69`) แก้ปัญหา `ICU `, `OPD 2`, `ยอดรวมแผนก` ไม่มีไฮไลท์
  - รองรับชีตสลับแกน (`"69"` — เดือนเป็นแถว หอผู้ป่วยเป็นคอลัมน์) พร้อม `highlightRows` + `highlightCols` + `targetCells`
  - รองรับชีตหลายปีแนวตั้ง (`"ปชส."`) และแนวนอน (`"ไตเทียม"` ปี 2569 ที่คอลัมน์ 192–204)
  - จับคู่แถวจากป้ายชื่อแถวประกอบกับค่าตัวเลข แก้ปัญหาเลขซ้ำ (`W.6`/`NS` จำหน่าย, `ER` หลายสาขา, `W.5` 0, `LR` 0)
  - รองรับปุ่มสลับหน่วยงาน/ชีตภายใน `DataTableModal` เมื่อคลิกส่วนที่รวมยอดข้ามหลายชีตหรือหลายตัวชี้วัด (`unitIds` / `items`)

### Non-goals
- ไม่เปลี่ยนรูปแบบการแสดงอ้างอิงเป็น Split Drawer / Side Inspector (คงใช้ `DataTableModal` ตามแนวทางที่ 1)
- ไม่แก้ไขตัวเลขข้อมูลใน `src/data/*.json` หรือโครงสร้าง ETL ใน `scripts/extract.py`
- ไม่เพิ่ม dependency ของ charting library ภายนอก

### Anti-goals
- ห้ามให้การกดชิ้นกราฟเปิดข้อมูลผิดหน่วย/ผิดตัวชี้วัด/ผิดงวด (เช่น กด ICU แล้วเปิด W.5 หรือกดปี 2568 แล้วเปิดปี 2569)
- ห้ามคั่นด้วย `WardMetricPicker` เมื่อผู้ใช้กดที่แท่งหรือเซลล์ที่ระบุตัวชี้วัดชัดเจนแล้ว (เช่น แท่งจำหน่ายใน `AdmissionPanel`, เซลล์ใน `WardPanel`)
- ห้ามให้การคลิกกราฟใน `Builder` รบกวนการลากย้ายหรือปรับขนาด widget

### Global Constraints
- React 19, TypeScript 6, Vite, CSS เดิม (`src/styles.css`, `src/styles-builder.css`)
- คงสิทธิ์การเข้าถึงข้อมูลตาม `role` (`canViewMetric`) และเกณฑ์ปกปิดค่าเล็ก `threshold` (`<N`)
- คงความเข้าถึงด้วยคีย์บอร์ด (`roving tabindex`, `Enter`/`Space`, `aria-pressed`, `aria-label`) และต้องไม่เกิด serious accessibility violation ใน Playwright/Axe
- ทุกการแก้ไขต้องผ่าน `pnpm exec tsc --noEmit`, `pnpm run lint`, `pnpm test`, `pnpm run test:server`, `pnpm run build`, `pnpm run test:e2e`

---

## 3. Approaches Considered & Decision

- **แนวทางที่ 1 (ที่เลือก):** ยกระดับคอมโพเนนต์กราฟกลาง (`Charts.tsx`, `DonutChart.tsx`) และพาเนลต่าง ๆ ให้รองรับการคลิกระบุชิ้นย่อย + สถานะ `selected` + เปิด `DataTableModal` เดิมพร้อมปรับปรุงความแม่นยำการไฮไลท์ใน `workbook.ts`
- **แนวทางที่ 2 (ไม่เลือก):** Split Side/Bottom Inspector — พื้นที่ `Builder` มีแถบตั้งค่าและกระดาษซูมอยู่แล้ว ทำให้แผงข้างแคบหรือทับพื้นที่จัดวาง

---

## 4. Architecture & Detailed Design

### 4.1 ขยายสัญญา DataQuery & Multi-Sheet Switcher (`src/lib/tableQuery.ts`, `src/lib/tableRows.ts`, `src/components/DataTableModal.tsx`)

```ts
export interface DataTargetItem {
  unitId: string;
  metricId: string;
  label?: string;
}

export interface DataQuery {
  unitId: string;
  metricId: string;
  period: string;
  /** ช่วงงวดที่รวมยอด (เช่น กรณีคลิก KPI รวม 10 เดือน, WardPanel, RateGroupPanel, Waterfall) */
  periods?: string[];
  /** หลายหน่วยงาน (เช่น W5/W6/NS สำหรับ admits หรือ ALOS) */
  unitIds?: string[];
  /** คู่หน่วย+ตัวชี้วัดข้ามชีต (เช่น วันนอนรวม = W5/W6/NS/W4 ward_bed_days + ICU icu_bed_days) */
  items?: DataTargetItem[];
}
```

- **URL Sync (`tableQuery.ts`):**
  - คง `tunit`, `tmetric`, `tperiod` เป็นหลัก
  - เพิ่ม optional URL params: `tfrom`, `tto` (เมื่อ `periods.length > 1` ต่อเนื่อง), `tunits` (เมื่อ `unitIds?.length > 1`) เพื่อแชร์ลิงก์/รีโหลดแล้วคงขอบเขตเดิมได้
- **`tableRows.ts` (`buildTableRows` & `tableRawRows`):**
  - รองรับ `query.unitIds` และ `query.items` (เช่น หากส่ง `items`, รวมแถวของทุกคู่ `(unitId, metricId)` ที่ผู้ใช้มีสิทธิ์ดู)
  - `target = true` สำหรับทุกแถวที่ตรงกับ `(unitId, metricId)` และงวดอยู่ใน `query.periods` (หรือ `query.period` หากไม่มี `periods`)
- **`DataTableModal.tsx`:**
  - แก้บั๊ก `sourceRow` fallback: เมื่อ `clicked` ไม่มี (เช่น คลิกปีที่ไม่มีข้อมูลของหน่วยนั้น) ให้ค้นหาใน `DATA.rows` โดยกรอง `r[1] === query.unitId` ก่อนเสมอ และคำนวณ `expectedValue` เฉพาะจาก `clicked?.[3] ?? samePeriodRow?.[3]` (ห้ามยืมตัวเลขจากเดือนอื่น/หน่วยอื่นมาไฮไลท์)
  - **ปุ่มสลับหน่วยงาน/ชีตใน Modal (Multi-Sheet Switcher):** เมื่อ `query.items?.length > 1` หรือ `query.unitIds?.length > 1` หรือ `query.unitId === 'ALL'` (ที่มีหลายหน่วยใน `unitsWithMetric(metric.id)`):
    - แสดงแถบปุ่มหน่วยงาน/ชีต (เช่น `[W.5] [W.6] [NS]`) เหนือ `WorkbookSheetGrid` และแท็บ `ชีตต้นทาง` โดยค่าเริ่มต้นเลือกหน่วยแรก (หรือหน่วยที่มีข้อมูลในงวดที่คลิก) เพื่อกดสลับดูไฮไลท์ต้นทางได้ครบทุกชีต Excel

### 4.2 สัญญาการคลิกและไฮไลท์ใน Shared Chart Components (`src/components/Charts.tsx`, `src/components/DonutChart.tsx`)

1. **`TrendChart` (`Charts.tsx`):**
   - ขยาย props: `selected?: { period: string; seriesIndex?: number } | string | null`, `onSelectPoint?: (period: string, seriesIndex: number) => void`
   - สร้าง hit-target `<circle r={12}>` สำหรับทุกซีรีส์เมื่อมี `onSelectPoint` (ยังคง `si === 0` เมื่อมีเฉพาะ `onSelect` เดิม)
   - `useRovingFocus` นับรวมทุกจุดที่คลิกได้ข้ามทุกซีรีส์ พร้อม `aria-label` ระบุชื่อซีรีส์ + เดือน + ค่า
   - ไฮไลท์วงแหวน `<circle r={9}>` รอบจุด `(pt.period, si)` ที่ถูกเลือก และทำ label แกน X เป็นตัวหนา

2. **`BarChart` (`Charts.tsx`):**
   - คง `selected?: string | null`, `onSelect: (id: string) => void` และสไตล์ `.bar-row.selected`

3. **`GroupedBarChart` (`Charts.tsx`):**
   - ขยาย props: `selected?: { category: string; seriesIndex?: number } | string | null`, `onSelectBar?: (categoryId: string, seriesIndex: number) => void`
   - เมื่อมี `onSelectBar`: สร้าง hit-target `<rect>` แยกตามแท่ง (ความกว้างขั้นต่ำ `Math.max(barW, 18)`, ความสูงครอบทั้งแท่งหรือ `plotH` แถบนั้น) พร้อม `aria-label` ระบุหมวด + ซีรีส์ + ค่า
   - ไฮไลท์: เน้นกรอบ/เงาเฉพาะแท่งที่เลือก (และพื้นหลังกลุ่มอ่อน)

4. **`StackedBarChart` (`Charts.tsx`):**
   - ขยาย props: `selected?: { category: string; seriesIndex?: number } | string | null`, `onSelectSegment?: (categoryId: string, seriesIndex: number) => void`
   - เมื่อมี `onSelectSegment`: สร้างปุ่ม `<rect>` แยกแต่ละส่วนสี (`bx`, `top`, `barW`, `Math.max(height, 4)`) พร้อม `role="button"`, `tabIndex`, `data-roving`, `aria-label` ระบุเดือน + หอผู้ป่วย + ค่า
   - ไฮไลท์: ส่วนสีที่เลือกมีกรอบเข้ม (`stroke="#0f172a" strokeWidth={2}`) + แถบพื้นหลังคอลัมน์ (`#eef5fd`)

5. **`DumbbellChart` (`Charts.tsx`):**
   - ขยาย props: `selected?: { id: string; kind?: 'current' | 'previous' } | string | null`, `onSelectPoint?: (id: string, kind: 'current' | 'previous') => void`
   - เมื่อมี `onSelectPoint`: สร้าง `<circle r={11}>` `role="button"` แยกสำหรับทั้ง `previous` (ปีก่อน) และ `current` (ปีนี้) โดยเรียงลำดับโฟกัสตามแถว (`previous` แล้ว `current`), ไฮไลท์วงแหวนรอบจุดที่เลือก และไม่ซ้อน `role="button"` บนพื้นหลังแถว (ปรับ `e2e/app.spec.ts:132` เป็น 20 จุดสำหรับ 10 เดือน × 2 จุด)

6. **`DonutChart` (`DonutChart.tsx`):**
   - แปลงวงกลมจาก CSS `conic-gradient` เป็น **SVG `<svg viewBox="0 0 160 160">` ที่มี `<path>` arc สำหรับแต่ละชิ้นส่วน** (กรณีมีชิ้นเดียวเต็ม 100% วาดวงแหวน `<circle>`)
   - Props: `items`, `selected?: string | null`, `onSelect: (id: string) => void`, `label`, `centerValue?: string`, `centerSub?: string`
   - คลิกได้ทั้งบนชิ้น SVG `<path>` (พร้อม `role="button"`, `tabIndex`, `aria-label`, `Enter`/`Space`) และปุ่มใน `.donut-legend`
   - ชิ้นที่เลือก: ขยาย/ดันรัศมี (`transform: scale(...)` หรือ `stroke` เด่น) และเพิ่ม `.donut-row.selected`

7. **`GaugeChart`, `Heatmap`, `AltTable` (`Charts.tsx`):**
   - `GaugeChart`: เพิ่ม `selectedId?: string | null` + คลาส `.gauge.selected`
   - `Heatmap`: เพิ่ม `selected?: { rowId: string; colId: string } | null` + คลาส `.heat-cell.selected`
   - `AltTable`: เพิ่ม `onSelectRow?: (key: string) => void` + คลาส `.row-click` และ `.highlight` เมื่อแถวถูกเลือก

---

### 4.3 การเชื่อมโยงในหน้าแรก (`src/pages/Dashboard.tsx`, `src/App.tsx`, `src/components/*Panel.tsx`)

เพิ่ม `const [dashHighlight, setDashHighlight] = useState<{ panel: string; key: string } | null>(null);` ใน `Dashboard.tsx` (คงไว้หลังปิด `DataTableModal`, เคลียร์เมื่อเปลี่ยน `from`/`to`/`category`/`unitId` หลัก) และส่ง `onNavigatePage?: (page: 'quality') => void` จาก `App.tsx`:

| พาเนล | คลิกเปิด `DataTableModal` / นำทาง | ไฮไลท์บนพาเนล |
|---|---|---|
| `KpiPanel` | คลิก tile เปิดทันที; `visits` ส่ง `periods`, `admits` ส่ง `unitIds: ['W5','W6','NS'], periods`, `beddays` ส่ง `items` (W5/W6/NS/W4 `ward_bed_days` + ICU `icu_bed_days`) + `periods`, `kt` ส่ง `periods` | `.tile.selected` |
| `TrendPanel` | `onSelectPoint(p, si)`: `si===0` เปิด `(unitId, metric.id, p)`, `si===1` เปิด `(unitId, metric.id, shiftPeriod(p, -12))` | จุด `(p, si)` บน `TrendChart` |
| `DeptPanel` | `handleUnitChange(id)` + เปิด `(id, dept.metric, last)` | `.bar-row.selected` |
| `SmallMultiplesPanel` | คลิกตัวการ์ด/กราฟเปิด `(unit.id, metric.id, last, periods)` พร้อมปุ่มขนาดเล็กมุมขวาหัวการ์ด **"กรอง"** เพื่อสลับ filter หน่วยโดยไม่ชนกับการเปิดอ้างอิง | `.sm-card.selected` (กรอง) / `.sm-card.inspected` (ดูอ้างอิง) |
| `OpdPanel` | คลิก 4 `mini-stats` และแท่งคลินิก เปิดตรงจุด | `.stat-click.selected`, `.bar-row.selected` |
| `IpdPanel` | ใช้ `DonutChart` (`onSelect` เปิดหน่วยนั้น + `periods` ใน `ward_bed_days`/`icu_bed_days`) และทำให้ `ALOS` คลิกได้ (`items` W5/W6/NS `ward_bed_days` + `periods`) | ชิ้นโดนัท/legend `.selected` และ `ALOS` `.stat-click.selected` |
| `ErPanel` | คลิก `mini-stats` และ `mini-list` เปิด `('ER', metricId, last)` | `.stat-click.selected`, `.mini-row.selected` |
| `WardPanel` | **ยกเลิก `WardMetricPicker`:** คลิกเซลล์คอลัมน์รับใหม่เปิด `r.metric`, คลิกเซลล์จำหน่ายเปิด `discharge`/`icu_discharge` (ถ้าไม่มีส่ง `r.metric`), คลิกเซลล์วันนอนเปิด `ward_bed_days`/`icu_bed_days` (รวมทั้งช่อง `—` เพื่อดูสถานะจริง), ส่ง `periods` ทั้งช่วง | `.row-click.selected` + เซลล์ `.cell-selected` |
| `YoyPanel` | `onSelectPoint(p, kind)`: `'current'` เปิด `p`, `'previous'` เปิด `shiftPeriod(p, -12)` | จุดบน `DumbbellChart` |
| `AdmissionPanel` | **ยกเลิก `WardMetricPicker`:** `onSelectBar(id, si)` — `si===0` เปิดรับใหม่ (`w.metric`), `si===1` เปิดจำหน่าย (`id==='ICU' ? 'icu_discharge' : 'discharge'`) พร้อม `periods` | แท่งบน `GroupedBarChart` |
| `BedCompositionPanel` | `onSelectSegment(p, si)` — เปิด `(bedStackDefs[si].unit, bedStackDefs[si].metric, p)` ของหอนั้นจริง ๆ | segment บน `StackedBarChart` |
| `WaterfallPanel` | คลิกแท่งหอ (`W5`/`W6`/`NS`/`ICU`/`W4`) เปิด `(unit, metric, last, periods: single ? [first] : [first, last])`; คลิกแท่ง `เริ่ม`/`รวม` เปิด `items` ทุกหอวันนอน + `periods` + รองรับ `AltTable` `onSelectRow` | แท่งบน SVG Waterfall (กรอบ/เงา) |
| `HeatmapPanel` | คลิกเซลล์ `(rowId, period)` เปิด `(row.id, row.metric, period)` + `AltTable` | `.heat-cell.selected` |
| `GaugePanel` | คลิกมาตรวัดเปิดข้อมูลอ้างอิง + ไฮไลท์ | `.gauge.selected` |
| `RateGroupPanel` | คลิกแถว `RateList` เปิด `(def.units[0], def.openMetric, last, periods, unitIds: def.units)` | `.rate-row.selected` |
| `SeasonalityPanel` | คลิกเซลล์ `(yearId, monthId)` เปิด `(unitId, metricId, `${yearId}-${monthId}`)` | `.heat-cell.selected` |
| `BedOccupancyPanel` | คลิก `occupancy-row` เปิด `(row.unit, row.unit==='ICU'?'icu_bed_days':'ward_bed_days', last, periods)` | `.occupancy-row.selected` |
| `QualityPanel` | คลิก 6 `quality-item` เปิด `(e.unit, e.metric, last, periods)`; คลิก `quality-total` เปิด `items: EVENT_DEFS` + `periods`; คลิก `sat-row` เปิด `('OPD2', 'satisfaction', last, periods)` | `.quality-item.selected`, `.quality-total.selected`, `.sat-row.selected` |
| `AlertPanel` | กำหนด action ครบทั้ง 8 ประเภท (ด้านล่าง) | `.alert-row.selected` |
| `AltTable` | คลิกแถวเปิด `DataTableModal` ตรงกับหมวด/งวดของตารางนั้น | `.highlight` บนแถว |

**Action ของ `AlertPanel` ทั้ง 8 ประเภท (My Call — ชัดเจน 100%):**
1. `รายการขัดแย้งที่บล็อกการเผยแพร่` → นำทางไปหน้า `quality` (`onNavigatePage('quality')`)
2. `W.4: ยอดรับใหม่กับจำนวนผู้ป่วยคนละนิยาม` → นำทางไปหน้า `quality` (มีรายละเอียดตรวจสอบเทียบ W.4 ครบ)
3. `ICU วันนอนมีค่าทศนิยม` → เปิด `DataTableModal` (`unitId: 'ICU', metricId: 'ward_bed_days', period: '2026-07'`)
4. `ผู้ป่วยจำหน่ายเป็นศูนย์ต่อเนื่อง` → เปิด `DataTableModal` (`unitId: zeroDischarge('W5') > 0 ? 'W5' : 'W6', metricId: 'discharge', period: last, periods`)
5. `ICU ขาดข้อมูลบางรายการ` → เปิด `DataTableModal` (`unitId: 'ICU', metricId: firstMissingIcuMetric, period: META.coverageEnd`)
6. `ความพึงพอใจ/ผลิตภาพ หน่วยปน` → เปิด `DataTableModal` (`unitId: 'OPD2', metricId: 'satisfaction', period: last, periods`)
7. `อัตราที่คำนวณไม่ได้ในช่วงนี้` → นำทางไปหน้า `quality`
8. `${pendingLabel} ยังไม่ส่ง` → นำทางไปหน้า `quality`

---

### 4.4 การเชื่อมโยงในหน้าจัดเรียงแดชบอร์ด (`src/pages/Builder.tsx`, `src/pages/builder/WidgetBody.tsx`)

- ใน `Builder.tsx` เพิ่ม state `activeFocus: { widgetId: string; key: string } | null` ส่ง `selectedKey` ให้ `WidgetBody` เมื่อ `activeFocus?.widgetId === w.id` (เคลียร์เมื่อเปลี่ยน/ลบ widget)
- **ทุก `Kind` ใน `WidgetBody.tsx`:**
  - `kpi`: ไฮไลท์ `.widget-kpi.selected` เมื่อกด + เปิด `{ unitId: widget.unitId, metricId: metric.id, period: widget.to }`
  - `trend` / `area`: ใช้ `onSelectPoint(p, si)` — ถ้า `si === 1` (`compare`) เปิด `shiftPeriod(p, -12)` + ไฮไลท์จุด `(p, si)`
  - `multiline`: ใช้ `onSelectPoint(p, si)` — เปิด `{ unitId: entries[si].unitId, metricId: entries[si].metricId, period: p }` ของเส้น `entries[si]` ที่กดจริง + ไฮไลท์จุด `(p, si)`
  - `bar`: `BarChart` + `selected` + `onSelect`
  - `donut`: `DonutChart` (คลิกได้ทั้งชิ้นวงกลม SVG และ legend) + `selected` + `onSelect`
  - `grouped`: ใช้ `onSelectBar(p, si)` — `si === 1` เปิด `shiftPeriod(p, -12)`, `si === 0` เปิด `p` + ไฮไลท์แท่ง `(p, si)`
  - `stacked`: ใช้ `onSelectSegment(p, si)` — เปิด `{ unitId: defs[si].unit, metricId: defs[si].metric, period: p }` ของหอผู้ป่วยที่กดจริง + ไฮไลท์ segment `(p, si)` + แก้คำอธิบายเป็น *"คลิกส่วนสีเพื่อเปิดตารางของหอผู้ป่วยและเดือนนั้น"*
  - `gauge` / `rate`: ส่ง `selectedId` ให้ `GaugeChart`
  - `heatmap`: ส่ง `selected` (`{ rowId, colId }`) ให้ `Heatmap`
  - `rates`: ส่ง `selectedId` + `periods` ให้ `rateRows` / `RateList`
  - `table`: ทำให้ `<tr>` มี `className="row-click${selectedKey === p ? ' selected' : ''}"`, `tabIndex={0}`, `Enter`/`Space`

---

### 4.5 เครื่องมือจับคู่และไฮไลท์ชีต Excel (`src/lib/workbook.ts`, `src/components/WorkbookSheetGrid.tsx`)

ออกแบบ API ใหม่ใน `src/lib/workbook.ts` ให้รองรับโครงสร้างชีตจริงทั้งหมด:

```ts
export interface SheetHighlightResult {
  focus: { row: number; col: number } | null;
  highlightCols: number[];
  highlightRows: number[];
  targetCells: { row: number; col: number }[];
}

export function resolveSheetHighlight(
  sheet: WorkbookSheet,
  options: {
    periods: string[];       // งวดทั้งหมดที่ต้องการไฮไลท์ (อย่างน้อย 1 งวด)
    focusPeriod: string;     // งวดหลักสำหรับ scroll
    metricId: string;
    metricName: string;
    metricShort: string;
    unitId: string;
    unitShort: string;
    expectedValues: Record<string, number | null>; // period -> value
  },
): SheetHighlightResult
```

**อัลกอริทึมของ `resolveSheetHighlight`:**
1. **Normalized Thai Month Matcher (`parseThaiMonthHeader(text)`):**
   - ลบช่องว่างและจุด (`.`) ออกจากข้อความ (เช่น `'ต.ค'`, `'ตค.'`, `'ตค69'`, `'มิ.ย69'`, `'ตุลาคม'` → normalize แล้วตรวจ prefix/regex ครบทั้ง 12 เดือน) โดยไม่ชนกับ `'รวม'` หรือ `'รวมทั้งหมด'`
2. **Detect Transposed Sheet (`isTransposedSheet(sheet)`):**
   - ตรวจว่ามีชื่อเดือนเรียงเป็น **แถว** ในคอลัมน์ `1` (≥ 6 เดือนในคอลัมน์ 1) และแถวหัวตารางบนสุดมีชื่อหน่วยงาน (`NS`, `6`, `5`, `ICU`, `W.4`) — เช่น ชีต `"69"`
   - **กรณี Transposed (ชีต `"69"`):**
     - หา `col` ของหน่วยงานจากหัวคอลัมน์ (`W5` → `'5'`, `W6` → `'6'`, `NS` → `'NS'`, `ICU` → `'ICU'`, `W4` → `'W.4'`)
     - หา `row` ของแต่ละ `period` ใน `periods` จากคอลัมน์ 1 (และตรวจบล็อกปีหากมี)
     - คืน `highlightCols: [unitCol]`, `highlightRows: matchedRows`, `targetCells: matchedRows.map(r => ({ row: r, col: unitCol }))`, `focus: { row: focusRow, col: unitCol }`
3. **กรณี Standard Horizontal Sheet (รองรับ multi-year blocks แนวตั้ง `"ปชส."` และแนวนอน `"ไตเทียม"`):**
   - **หาบล็อกปี (`findYearScope`):** สแกนหาหัวข้อปี พ.ศ. (`2560`..`2575`) ทั้งในแนวนอน (เช่น `"ไตเทียม"` แถว 1 คอลัมน์ 2 = 2566, คอลัมน์ 192 = 2569) และแนวตั้ง (เช่น `"ปชส."` แถว 1, 7, 13, ..., 67) เพื่อจำกัดกรอบ `[minRow..maxRow, minCol..maxCol]` ของปีที่ตรงกับ `period` (ถ้าชีตมีปีเดียว ใช้ทั้งชีต)
   - **หาคอลัมน์เดือน (`findPeriodColumnInScope`):** หาในกรอบปีของ `period` ด้วย `parseThaiMonthHeader`
   - **หาแถวของตัวชี้วัด (`findMetricRowInScope`):**
     - อ่านข้อความป้ายชื่อแถวทางซ้ายของ `periodCol` (เช่น คอลัมน์ `c < periodCol` ที่ใกล้ `periodCol` ที่สุดที่มี string เพื่อรองรับคอลัมน์ `191` ใน `"ไตเทียม"` และคอลัมน์ `1` ในชีตทั่วไป)
     - ให้คะแนนความตรงกับ `metricName`, `metricShort`, `unitShort`, และคำสำคัญจำแนก (disambiguation keywords สำหรับป้ายชื่อ Excel เช่น `discharge` ↔ `จำหน่าย`, `new_admit` ↔ `รับใหม่`, `readmit` ↔ `readmit`, `death` ↔ `เสียชีวิต`, `er_surgery`/`er_medicine`/`er_obgyn` ↔ ชื่อสาขา, `lr_forceps` ↔ `forceps`, `lr_vacuum` ↔ `vacum`, `kt_sessions` ↔ `ครั้ง`, `kt_patients_person` ↔ `คน`)
     - เลือกแถวที่ทั้ง **ค่าใน `periodCol` ตรงกับ `expectedValue`** (เมื่อ `expectedValue !== null`) และ **คะแนนชื่อแถวสูงสุด** (fallback เป็น match ชื่อแถวหรือ `findValueRow` เดิมเมื่อจำเป็น)
   - คืน `highlightCols` ของทุกงวดใน `periods`, `highlightRows: [targetRow]`, `targetCells`, และ `focus` ของ `focusPeriod`
4. **`WorkbookSheetGrid.tsx`:**
   - ขยาย props รองรับ `highlightCols?: number[]`, `highlightRows?: number[]`, `targetCells?: { row: number; col: number }[]` (ยังคง backward compatible กับ `highlight` เดิม)
   - ไฮไลท์ทุกคอลัมน์ใน `highlightCols`, ทุกแถวใน `highlightRows`, และทุกช่องใน `targetCells` เป็น `.sheet-cell-target` พร้อม scroll ไปยัง `highlight` (focus cell)

---

## 5. Verification Plan

1. **Unit Tests (`vitest`):**
   - `src/lib/workbook.test.ts`: ทดสอบจริงกับโครงสร้างชีต `"ICU "`, `"OPD 2"`, `"ยอดรวมแผนก"`, `"69"` (transposed), `"ไตเทียม"` (col 191/192+), `"ปชส."` (multi-year vertical), และการแยกเลขซ้ำ (`W.6` 95, `NS` 34, `ER` 19, `W.5` 0, `LR` 0)
   - `src/lib/tableRows.test.ts` & `src/lib/tableQuery.test.ts`: ทดสอบ `periods`, `unitIds`, `items`, `tfrom`/`tto`/`tunits`
   - Component tests (`src/components/Charts.test.tsx`): ทดสอบ `StackedBarChart`, `GroupedBarChart`, `TrendChart`, `DumbbellChart`, `DonutChart`, `Heatmap`, `AltTable`
2. **Typecheck, Lint, Server Tests, Build:**
   - `pnpm exec tsc --noEmit`, `pnpm run lint`, `pnpm test`, `pnpm run test:server`, `pnpm run build`
3. **E2E (`playwright test`):**
   - อัปเดต `e2e/app.spec.ts:132` (`toHaveCount(20)`) และเพิ่ม E2E ทดสอบคลิกแยกส่วนบน `Dashboard` (เช่น `StackedBarChart` ICU, `AdmissionPanel` จำหน่าย, `WaterfallPanel`, `IpdPanel`, `AlertPanel`, `W.6` จำหน่ายไม่ไฮไลท์ผิดเป็นรับใหม่, `ICU`/`OPD 2` มีไฮไลท์ในตารางต้นฉบับ) และบน `Builder` (`stacked`, `multiline`, `donut`, `grouped`, `table`) พร้อมตรวจ Axe accessibility

---

## 6. Calls Made (Summary for Quick Review)

- **Multi-Sheet Switcher ใน `DataTableModal`:** เพิ่มปุ่มสลับหน่วยงาน/ชีตเมื่อเปิดข้อมูลรวมข้ามหลายชีต เพื่อดูไฮไลท์ต้นทางได้ครบทุกชีตโดยไม่ต้องปิด Modal
- **`AlertPanel` routing:** รายการแจ้งเตือนตัวเลขเฉพาะจุดเปิด `DataTableModal` ทันที, ส่วนรายการขัดแย้ง/นิยามระดับระบบนำทางไปหน้า `quality` ผ่าน callback จาก `App.tsx`
- **`SmallMultiplesPanel`:** คลิกตัวการ์ดเปิด `DataTableModal` ของหน่วยงานนั้นทันที และมีปุ่ม "กรอง" แยกบนหัวการ์ดเพื่อคงความสามารถกรองหน่วยงานเดิม
- **`WardPanel` & `AdmissionPanel`:** เปิดตารางอ้างอิงตรงตามแท่ง/เซลล์ที่กดทันที (รวมช่อง `—` ใน `WardPanel`) โดยไม่ต้องคั่นด้วย `WardMetricPicker`
- **คงไฮไลท์หลังปิด Modal:** การคลิกบนกราฟ/การ์ดจะคงสถานะไฮไลท์บนหน้าจอหลังปิด Modal และล้างเมื่อเปลี่ยนตัวกรองหลัก
