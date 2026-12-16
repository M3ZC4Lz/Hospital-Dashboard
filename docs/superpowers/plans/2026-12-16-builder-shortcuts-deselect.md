# Builder Keyboard Shortcuts & Click-Outside Deselect Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ทำให้หน้าจัดเรียงแดชบอร์ด (`Builder`) ใช้คีย์ลัดแบบงานเอกสารได้ (`Ctrl/Cmd+C`, `X`, `V`, `D`, `Z`, `Shift+Z`, `A` ตามขอบเขตด้านล่าง) และยกเลิกการเลือกองค์ประกอบได้เมื่อคลิกพื้นที่อื่นที่ไม่เกี่ยวข้องหรือกด `Escape`

**Architecture:** แยก logic ของ clipboard/ประวัติย้อนกลับเป็นฟังก์ชันบริสุทธิ์ใน `src/pages/builder/` เพื่อทดสอบด้วย Vitest (`node`) แล้วผูกเข้ากับ state เดิมของ `Builder.tsx` ผ่าน `useEffect` เดียวสำหรับคีย์บอร์ดและ `pointerdown` listener เดียวสำหรับคลิกนอกองค์ประกอบ ใช้ `clipboardRef` ภายในหน้า (ไม่พึ่ง permission ของระบบ) และเก็บ history เป็น snapshot ของ `{ pages, activePageId }`

**Tech Stack:** React 19, TypeScript 6, Vite, Vitest (`node`), Playwright

**Files involved:**
- Modify: `src/pages/Builder.tsx`
- Modify: `src/pages/builder/presets.tsx`
- Create: `src/lib/builderHistory.ts` (หรือ `src/pages/builder/history.ts` — เลือกที่เดียวกับที่ import ง่ายและไม่ผูก React)
- Create: `src/lib/builderHistory.test.ts`
- Modify: `e2e/app.spec.ts`

## Global Constraints

- ไม่แก้ข้อมูลจริงใน `src/data/*.json` และคง `canViewMetric` / `threshold`
- ไม่เพิ่ม dependency ใหม่
- Unit test ต้องรันใน Vitest `node` environment (ไม่ใช้ DOM)
- ห้าม intercept คีย์ลัดเมื่อโฟกัสอยู่ใน `input`, `textarea`, `select`, `[contenteditable="true"]` หรือเมื่อเปิด `DataTableModal` (`source !== null`) หรือ `window.confirm`
- ห้าม intercept `Ctrl/Cmd+C` / `V` ของข้อความในช่องกรอกหรือของเบราว์เซอร์ เมื่อไม่มี widget ที่เลือก
- ทุก task ต้องผ่าน `pnpm exec tsc --noEmit`, `pnpm run lint`, `pnpm test`, `pnpm run test:server`, `pnpm exec vite build`, `pnpm run test:e2e`

## Shortcut Scope (รอบนี้)

| คีย์ | การทำงาน |
| --- | --- |
| `Ctrl/Cmd + C` | คัดลอก widget ที่เลือก |
| `Ctrl/Cmd + X` | ตัด widget ที่เลือก (คัดลอกแล้วลบ) |
| `Ctrl/Cmd + V` | วาง widget จาก clipboard ภายในหน้า (ข้ามหน้าได้) |
| `Ctrl/Cmd + D` | ทำสำเนา widget ที่เลือกทันที |
| `Delete` / `Backspace` | ลบ widget ที่เลือก (มีอยู่แล้ว — ย้ายมารวม handler เดียว) |
| `Escape` | ลำดับความสำคัญ: ปิด modal → ออกจากโหมดแก้ไข (`editingId`) → ยกเลิกการเลือก |
| `Arrows` / `Shift+Arrows` | ขยับ widget (มีอยู่แล้ว — ย้ายมารวม handler เดียว) |
| `Ctrl/Cmd + Z` | ย้อนกลับ |
| `Ctrl/Cmd + Shift + Z` หรือ `Ctrl/Cmd + Y` | ทำซ้ำ |
| คลิกนอก widget | ยกเลิกการเลือก |

**ไม่อยู่ในรอบนี้ (ระบุใน hint):** multi-select, `Ctrl+A` เลือกทั้งหมด, copy ข้ามแท็บเบราว์เซอร์, drag-and-drop จากไฟล์

---

### Task 1: Pure Helpers — Widget Clone / Offset / History

**Files:**
- Modify: `src/pages/builder/presets.tsx`
- Create: `src/lib/builderHistory.ts`
- Create: `src/lib/builderHistory.test.ts`

**Interfaces:**
- Produces in `presets.tsx`:
  - `export function cloneWidget(source: Widget, existing: Widget[]): Widget` — สร้าง `id = newId()`, คัดลอก field ทั้งหมด, ออฟเซต `x/y` ไป `+2%` แล้ว clamp ด้วย `MIN_W/MIN_H` และขอบ 100, ถ้าตำแหน่งใหม่ทับ widget อื่นทุกตัวให้เลื่อนซ้ำ (`+2%`) จนไม่ทับหรือครบ 10 ครั้ง
  - `export function insertAfterWidget(prev: Widget[], afterId: string | null, widget: Widget): Widget[]` — แทรกหลัง `afterId`; ถ้าไม่พบหรือ `afterId === null` ให้ต่อท้าย
- Produces in `src/lib/builderHistory.ts`:
  - `export interface BuilderSnapshot { pages: BuilderPage[]; activePageId: string; }`
  - `export function pushSnapshot(stack: BuilderSnapshot[], snapshot: BuilderSnapshot, limit = 50): BuilderSnapshot[]`
  - `export function popSnapshot(stack: BuilderSnapshot[]): { snapshot: BuilderSnapshot | null; rest: BuilderSnapshot[] }`

**Steps:**
- [ ] **Step 1: เขียน failing tests ใน `src/lib/builderHistory.test.ts`**
  - `cloneWidget` คืน `id` ใหม่ ไม่ซ้ำกับ `existing`, คง `kind`, `layout.w/h`, `accent`, `unitIds`, `metricIds`, `denomId`, `title`, `metricId`, `unitId`, `from`, `to`, `compare`, `text`
  - `cloneWidget` ออฟเซต `x/y` +2% และ clamp ไม่ให้เกินขอบ 100
  - `cloneWidget` เลื่อนหลบเมื่อตำแหน่งใหม่ทับ widget เดิม
  - `insertAfterWidget` แทรกหลังเป้าหมาย / ต่อท้ายเมื่อ `afterId` เป็น `null` หรือไม่พบ
  - `pushSnapshot` ตัดทางซ้ายเมื่อเกิน `limit`; `popSnapshot` คืน `null` เมื่อว่าง
- [ ] **Step 2: รัน `pnpm test` ให้เห็น fail ก่อน**
- [ ] **Step 3: implement ใน `presets.tsx` และ `builderHistory.ts`**
  - ใช้ `round`/`clamp`/`MIN_W`/`MIN_H` ที่มีอยู่
  - ตรวจการทับกันด้วย `overlap` แบบ simple rectangle intersection (ไม่ต้องใช้ `snap.ts`)
- [ ] **Step 4: รัน `pnpm test` ให้ผ่าน**

---

### Task 2: Clipboard State & Actions in Builder

**Files:**
- Modify: `src/pages/Builder.tsx`

**Interfaces:**
- State: `const clipboardRef = useRef<Widget | null>(null);` (ไม่ใส่ใน state เพื่อไม่ re-render)
- Actions (ใช้ helper จาก Task 1):
  - `copySelected()` — ถ้าไม่มี `selectedWidget` return; `clipboardRef.current = structuredClone(selectedWidget)`; toast `คัดลอกองค์ประกอบแล้ว`
  - `cutSelected()` — เรียก `copySelected()`; ถ้าสำเร็จให้ `remove(selectedId)` และ toast `ตัดองค์ประกอบแล้ว`
  - `pasteClipboard()` — ถ้าไม่มี clipboard return; `cloneWidget(clipboardRef.current, widgets)`; แทรกด้วย `insertAfterWidget` หลัง `selectedId ?? null`; `setSelectedId(newWidget.id)`; `setEditingId(null)`; `setActiveFocus(null)`; toast `วางองค์ประกอบแล้ว`
  - `duplicate(w)` — เปลี่ยนไปใช้ `cloneWidget(w, widgets)` + `insertAfterWidget(prev, w.id, clone)` แทน logic เดิม เพื่อให้ปุ่ม ⧉ กับ `Ctrl+D` ทำงานเหมือนกัน
- เก็บ clipboard ข้ามการเปลี่ยนหน้าได้ (ref อยู่ระดับ component ไม่ผูกกับ `activePageId`)
- ถ้า `source !== null` (modal เปิด) ให้ action ทั้งหมด no-op

**Steps:**
- [ ] **Step 1: เพิ่ม `clipboardRef` และ action ทั้งสี่ใน `Builder.tsx`**
- [ ] **Step 2: แทนที่ `duplicate` เดิมด้วย helper ใหม่**
- [ ] **Step 3: ตรวจ `pasteClipboard` ใช้ `widgets` ล่าสุดจาก `widgetsRef.current` เพื่อกัน stale closure ตอนกดรัว**
- [ ] **Step 4: รัน `pnpm exec tsc --noEmit`**

---

### Task 3: Unified Keyboard Handler

**Files:**
- Modify: `src/pages/Builder.tsx`

**Steps:**
- [ ] **Step 1: รวม `useEffect` คีย์บอร์ดของ keyboard เดิม (บรรทัด ~493–536) กับ `Escape` ของ modal (`source`) เป็น handler เดียวบน `window`**
  - guard ต้น handler:
    ```ts
    const t = e.target as HTMLElement | null;
    if (t?.closest('input, textarea, select, [contenteditable="true"]')) return;
    if (source) { if (e.key === 'Escape') setSource(null); return; }
    if (e.key === 'Escape') {
      if (editingId) { setEditingId(null); setFormError(''); return; }
      if (selectedId) { setSelectedId(null); return; }
      return;
    }
    ```
  - ตรวจ `e.ctrlKey || e.metaKey`:
    - `key.toLowerCase() === 'c'` → `copySelected()`
    - `'x'` → `cutSelected()`
    - `'v'` → `pasteClipboard()`
    - `'d'` → `duplicate(selectedWidget)` (กัน browser bookmark ด้วย `e.preventDefault()`)
    - `'z'` → undo / redo (`shiftKey`) (Task 5; ระหว่าง Task 3 ให้ต่อ stub หรือทำ Task 5 ก่อน)
    - `'y'` → redo
    - คีย์อื่น `return` (ไม่ intercept)
  - คีย์ลูกศร / `Delete` / `Backspace` ใช้ logic เดิม แต่ย้ายเข้า handler เดียวและเรียก `remove(selectedId)` แทนการ filter เอง เพื่อล้าง `editingId`/`activeFocus` ให้เหมือนคลิกปุ่มลบ
  - ใส่ `e.preventDefault()` เฉพาะคีย์ที่เราจัดการจริง และ `return` ทันทีเมื่อจัดการแล้ว
  - dependency: `[selectedId, selectedWidget, editingId, source, activePageId, ...]` — ระวัง stale closure; ใช้ `widgetsRef.current` และ `selectedIdRef` หรือรวม logic ในฟังก์ชันที่อ้างค่าปัจจุบัน
- [ ] **Step 2: ลบ `useEffect` Escape ของ `source` เดิมและ keyboard effect เดิม เพื่อไม่ให้มีสอง listener**
- [ ] **Step 3: ตรวจว่า `Ctrl+C` ในช่องกรอกข้อความยังคัดลอกข้อความปกติ (guard ทำงาน)**
- [ ] **Step 4: รัน `pnpm exec tsc --noEmit` และ `pnpm run lint`**

---

### Task 4: Click-Outside Deselect

**Files:**
- Modify: `src/pages/Builder.tsx`

**ปัญหาเดิม:** `paper-canvas` ล้าง selection เฉพาะเมื่อ `e.target === e.currentTarget` ทำให้คลิกหัวกระดาษ ท้ายกระดาษ พื้นที่ว่างรอบกระดาษ แถบเครื่องมือ หรือช่องว่าง sidebar ไม่ยกเลิก selection และคลิก chart ภายใน widget ก็ไม่ควรยกเลิก selection

**Steps:**
- [ ] **Step 1: เพิ่ม `pointerdown` listener บน `document` เมื่อ `selectedId !== null` (หรือติดตลอดแล้วเช็ก state)**
  - ถ้า `source` เปิดอยู่ หรือ `interaction` กำลังทำงาน ให้ return
  - ถ้า target อยู่ภายใน `.builder-widget` → ไม่ต้องทำอะไร (การคลิก widget อื่นจะ `setSelectedId(w.id)` ตามเดิม)
  - ถ้า target อยู่ภายใน control ที่ไม่ควรปิด selection: `button, a, input, textarea, select, label, [contenteditable="true"], [role="toolbar"], .modal, .modal-backdrop` → return
  - ล้าง selection เมื่อคลิกพื้นที่ว่างของ `.paper`, `.paper-canvas`, `.paper-head`, `.paper-foot`, `.builder-canvas` และ `.builder-side` (รวมช่องว่างและข้อความที่ไม่มี control)
  - พื้นที่ `builder-canvas-head`, `.page-tabs`, `.paper-tools`, `.align-bar` มีแต่ control หรือปุ่ม — ถ้าคลิกพื้นหลังว่างให้ล้าง selection ได้เช่นกัน
  - เรียก `clearPageSelection()` (ล้าง `selectedId`, `editingId`, `interaction`; ไม่ล้าง `activeFocus`? ให้ล้าง `activeFocus` ด้วยเมื่อ selectedId ถูกล้าง — หรือคง `activeFocus` ไว้ไม่ให้ modal เปิดค้าง; modal แยกอยู่แล้ว)
  - อย่าใช้ `click` event หลัง `pointerdown` ของ widget เพราะจะทำให้ selection ใหม่ถูกล้างทันที — ใช้ `pointerdown` และตรวจ target เดียวกัน
- [ ] **Step 2: ลบ `onPointerDown` เดิมบน `.paper-canvas` ที่เช็ก `e.target === e.currentTarget` (ซ้ำซ้อน)**
- [ ] **Step 3: ตรวจว่า `onPointerDown={() => setSelectedId(w.id)}` บน `<article>` ยังทำงาน (คลิกการ์ดอื่น = เลือกการ์ดนั้น ไม่ใช่ unselect)**
- [ ] **Step 4: ตรวจว่า `beginInteraction` ที่มี `e.stopPropagation()` ไม่ถูก document listener ล้าง selection ระหว่างลาก**
- [ ] **Step 5: อัปเดต hint ใต้ `paper-tools`** เป็น `ลากย้าย/ปรับขนาด · ลูกศรขยับ · Alt ปิดจัดแนว · Ctrl+C/V · คลิกพื้นที่ว่างเพื่อยกเลิกเลือก`

---

### Task 5: Undo/Redo History (Snapshot)

**Files:**
- Modify: `src/pages/Builder.tsx`
- Use helpers from `src/lib/builderHistory.ts`

**Interfaces:**
- `const [past, setPast] = useState<BuilderSnapshot[]>([]);`
- `const [future, setFuture] = useState<BuilderSnapshot[]>([]);`
- `recordHistory()` — เรียกก่อน mutation ที่เปลี่ยน layout/รายการ widget/หน้า: `setPast((p) => pushSnapshot(p, { pages, activePageId })); setFuture([]);` (ใช้ค่าปัจจุบันจาก ref เพื่อกัน stale)
- `undo()` — pop `past`; push snapshot ปัจจุบันลง `future`; restore `pages`, `activePageId`; `clearPageSelection()`
- `redo()` — กลับกัน

**Mutation points ที่ต้องเรียก `recordHistory()`:**
- `submit` (เพิ่ม/แก้ไข), `remove`, `duplicate`, cut, paste, `moveLayer`, `alignSelected`, `paintSelected`
- `beginInteraction` เฉพาะตอนเริ่ม `move`/`resize` (บันทึก snapshot ก่อนเริ่มลาก; ไม่บันทึกทุก `pointermove`)
- `changeOrientation`, `changePaper` เมื่อมีการจัดวางใหม่, `arrangePage`, `resetAll`, `addPage`, `removePage`, `addTemplatePage`
- `updateRect` (ช่อง X/Y/W/H) — บันทึกก่อนแก้ (อาจถี่ได้; ยอมรับได้หรือ debounce 300ms — เลือกบันทึกก่อนแก้)

**Steps:**
- [ ] **Step 1: เพิ่ม state และฟังก์ชัน record/undo/redo**
- [ ] **Step 2: เรียก `recordHistory()` ที่ mutation points ทั้งหมด**
- [ ] **Step 3: ต่อคีย์ `Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z`, `Ctrl/Cmd+Y` ใน handler รวม**
- [ ] **Step 4: ตรวจว่า `interaction` ระหว่างลากไม่สร้าง history ซ้อน**
- [ ] **Step 5: รัน `pnpm exec tsc --noEmit` และ `pnpm run lint`**

---

### Task 6: E2E Tests & Verification

**Files:**
- Modify: `e2e/app.spec.ts`

**Test cases ที่ต้องเพิ่ม (1–2 tests):**
- [ ] **Step 1: Test คัดลอก/วาง/ตัด/ทำสำเนา**
  - เปิดหน้า Builder เพิ่ม widget ผ่านฟอร์ม 1 ชิ้น (หรือใช้ default)
  - คลิก widget → `page.keyboard.press('ControlOrMeta+C')` → `ControlOrMeta+V` → จำนวน `.builder-widget` เพิ่ม 1 และ widget ใหม่ถูกเลือก (`.builder-widget.selected`)
  - `ControlOrMeta+D` → จำนวนเพิ่มอีก 1
  - `ControlOrMeta+X` → จำนวนลด 1, ไม่มี `.selected`
  - `ControlOrMeta+V` → จำนวนกลับมาเพิ่ม 1
  - ตรวจว่าวางข้ามหน้าได้: copy ที่หน้า 1 → คลิกแท็บหน้า 2 → paste → `.builder-widget` ในหน้า 2 เพิ่ม
- [ ] **Step 2: Test click-outside และ Escape**
  - เลือก widget → `.builder-widget.selected` มี 1
  - คลิกพื้นที่ว่างของ `.paper-canvas` (เช่น มุมล่างขวา) → `.builder-widget.selected` มี 0
  - เลือกใหม่ → กด `Escape` → ไม่มี `.selected`
  - เปิด modal ช่องกรอกข้อความแล้วกด `Escape` → modal ปิด แต่ widget ยังถูกเลือก (ถ้า implement ตามลำดับ)
  - โฟกัสในช่อง `input` ของ sidebar แล้วกด `ControlOrMeta+C` → ไม่มี toast ว่า "คัดลอกองค์ประกอบแล้ว" และจำนวน widget ไม่เปลี่ยน
- [ ] **Step 3: Test Undo/Redo**
  - เพิ่ม widget → `ControlOrMeta+Z` → จำนวนลดลง → `ControlOrMeta+Shift+Z` → จำนวนกลับมา
- [ ] **Step 4: รันชุดตรวจทั้งหมด**
  - `pnpm exec tsc --noEmit`
  - `pnpm run lint`
  - `pnpm test`
  - `pnpm run test:server`
  - `pnpm exec vite build` (แล้วลบ `dist/`)
  - `pnpm run test:e2e` (ถ้า Vite dev พอร์ต 5173 ทำงานอยู่ ให้ปิดก่อนเพราะ `vite:command-lock`; แล้วเปิดใหม่หลังรันเสร็จ; ลบ `test-results/`)

## Review Focus

- **ไม่แย่งคีย์ของช่องกรอก:** `Ctrl+C/V/X/Z` ใน input/textarea/select/contenteditable ต้องทำงานแบบข้อความปกติ
- **ไม่แย่งคีย์เมื่อไม่มี selection:** `Ctrl+C` โดยไม่เลือก widget ต้องไม่ preventDefault และไม่เขียน clipboard
- **คลิกเลือก vs คลิกล้าง:** คลิก widget อื่นต้องเลือกตัวใหม่; คลิก toolbar/ปุ่ม/modals ต้องไม่ล้าง selection; ลาก (pointerdown + move) ต้องไม่ถูกล้างกลางทาง
- **Clipboard ข้ามหน้า:** copy หน้า 1 → เปลี่ยนหน้า → paste ต้องได้ widget พร้อม config เดิม
- **Undo หลัง drag/resize:** 1 การลาก = 1 history entry ไม่ใช่ทุก pointermove
- **A11y:** `Escape` และคีย์ลัดไม่ทำให้ focus หลุด; ปุ่มและ toolbar เดิมคง `aria-*`; Axe ไม่มี serious/critical เพิ่ม
- **ไม่เปลี่ยน schema:** `Widget` และ `BuilderPage` เดิมไม่เพิ่ม field ใหม่; layout ที่บันทึกใน localStorage และ share URL ยังใช้ได้เหมือนเดิม
