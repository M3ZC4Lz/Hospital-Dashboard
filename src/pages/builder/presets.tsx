import { ALL_PERIODS, DATA, METRIC_MAP, MONTHLY_2026, periodLabel } from '../../lib/model';
import type { AlignMode, Box } from '../../lib/snap';
import type { DataQuery } from '../../lib/tableQuery';

export type Kind =
  | 'kpi'
  | 'trend'
  | 'area'
  | 'multiline'
  | 'bar'
  | 'donut'
  | 'grouped'
  | 'stacked'
  | 'gauge'
  | 'rate'
  | 'heatmap'
  | 'rates'
  | 'table'
  | 'text';

export const KINDS: Kind[] = [
  'kpi', 'trend', 'area', 'multiline', 'bar', 'donut', 'grouped', 'stacked', 'gauge', 'rate', 'heatmap', 'rates', 'table', 'text',
];

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Widget {
  id: string;
  kind: Kind;
  layout: Rect;
  title: string;
  metricId: string;
  unitId: string;
  from: string;
  to: string;
  compare: boolean;
  text: string;
  /** หน่วยงานหลายรายการ (donut, rate, multiline ตามหน่วยงาน) */
  unitIds?: string[];
  /** ตัวชี้วัดหลายรายการ (multiline ตามตัวชี้วัด) */
  metricIds?: string[];
  /** ตัวหารของอัตรา (rate) */
  denomId?: string;
  /** สีเน้นเฉพาะองค์ประกอบนี้ — ว่าง = ใช้สีตามสไตล์ของหน้า */
  accent?: string;
}

export interface BuilderPage {
  id: string;
  name: string;
  widgets: Widget[];
}

export interface SharedLayout {
  pages: BuilderPage[];
  page: PageSettings;
  activeId: string;
  print: boolean;
}

export type DashStyle = 'formal' | 'minimal' | 'underline' | 'boxed' | 'band' | 'mono';

export const DASH_STYLES: { id: DashStyle; label: string; hint: string; swatch: [string, string] }[] = [
  { id: 'formal', label: 'ทางการ', hint: 'เส้นคู่ใต้หัวกระดาษ การ์ดขอบบาง', swatch: ['#f8fafc', '#374151'] },
  { id: 'minimal', label: 'มินิมอล', hint: 'ไม่มีเส้นหัวกระดาษ การ์ดแบน', swatch: ['#ffffff', '#9ca3af'] },
  { id: 'underline', label: 'เส้นคั่น', hint: 'หัวกระดาษมีเส้นคั่นเส้นเดียว', swatch: ['#ffffff', '#111827'] },
  { id: 'boxed', label: 'กรอบ', hint: 'หัวกระดาษอยู่ในกรอบเส้น', swatch: ['#f8fafc', '#6b7280'] },
  { id: 'band', label: 'แถบเทา', hint: 'แถบเทาอ่อนเต็มความกว้างหัวกระดาษ', swatch: ['#f3f4f6', '#111827'] },
  { id: 'mono', label: 'ขาวดำ (ประหยัดหมึก)', hint: 'เทาทั้งหมด ไม่มีสี เหมาะกับการพิมพ์', swatch: ['#e5e7eb', '#111827'] },
];

export const ACCENT_PRESETS: { value: string; label: string }[] = [
  { value: '#0f766e', label: 'เทล' },
  { value: '#2563eb', label: 'น้ำเงิน' },
  { value: '#b45309', label: 'อำพัน' },
  { value: '#334155', label: 'เทา' },
];

/** ชุดสีเทาสำหรับสไตล์ขาวดำ — ใช้เมื่อไม่ได้กำหนดสีเน้น */
export const GRAY_SERIES = ['#111827', '#6b7280', '#9ca3af', '#374151', '#d1d5db', '#4b5563', '#e5e7eb', '#1f2937'];

/** ผสมสีกับพื้นขาวเพื่อทำพื้นอ่อนของหัวกระดาษ */
export function tint(hex: string, ratio: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return '#f8fafc';
  const n = parseInt(m[1], 16);
  const mix = (c: number) => Math.round(c + (255 - c) * ratio);
  return `rgb(${mix((n >> 16) & 255)} ${mix((n >> 8) & 255)} ${mix(n & 255)})`;
}

export interface PageSettings {
  paper: 'A4' | 'A3' | 'A5' | 'Letter';
  orientation: 'portrait' | 'landscape';
  margin: 'narrow' | 'normal' | 'wide';
  style: DashStyle;
  header: boolean;
  footer: boolean;
  title: string;
  subtitle: string;
  headerAlign: 'left' | 'center' | 'right';
  /** ข้อความมุมขวาของหัวกระดาษ — ว่าง = ใช้ค่าอัตโนมัติ */
  meta: string;
  /** สีเน้นที่ผู้ใช้กำหนดเอง — ว่าง = ใช้สีตามสไตล์ */
  accent: string;
  /** ข้อความท้ายกระดาษซ้าย/ขวา — ว่าง = ใช้ค่าอัตโนมัติ */
  footerLeft: string;
  footerRight: string;
}

export const STORAGE_KEY = 'nursing.builder.v1';
export const PAGES_KEY = 'nursing.builder.pages.v1';
export const PAGE_KEY = 'nursing.builder.page.v2';
export const PAGE_SIZES: Record<PageSettings['paper'], [number, number]> = {
  A4: [210, 297],
  A3: [297, 420],
  A5: [148, 210],
  Letter: [215.9, 279.4],
};
export const MARGIN_MM: Record<PageSettings['margin'], number> = { narrow: 8, normal: 14, wide: 22 };
export const DEFAULT_PAGE: PageSettings = {
  paper: 'A4',
  orientation: 'portrait',
  margin: 'normal',
  style: 'formal',
  header: true,
  footer: true,
  title: 'แดชบอร์ดฝ่ายการพยาบาล',
  subtitle: 'โรงพยาบาลมิตรภาพสามัคคี · ข้อมูลรวมระดับเดือน/หน่วยงาน',
  headerAlign: 'center',
  meta: '',
  accent: '',
  footerLeft: '',
  footerRight: '',
};
export const DEFAULT_W: Record<Kind, number> = { kpi: 23, trend: 50, area: 50, multiline: 100, bar: 42, donut: 36, grouped: 50, stacked: 50, gauge: 32, rate: 48, heatmap: 62, rates: 62, table: 50, text: 32 };
export const DEFAULT_H: Record<Kind, number> = { kpi: 24, trend: 46, area: 46, multiline: 46, bar: 38, donut: 40, grouped: 46, stacked: 46, gauge: 26, rate: 30, heatmap: 40, rates: 44, table: 40, text: 20 };
export const MULTI_UNIT_KINDS: Kind[] = ['donut', 'rate', 'multiline'];
export const MIN_W = 10;
export const MIN_H = 8;
export const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const;
export type HandleDir = (typeof HANDLES)[number];

export const PRESET_W: Record<'portrait' | 'landscape', Record<Kind, number>> = {
  portrait: { kpi: 48, text: 48, trend: 100, area: 100, multiline: 100, table: 100, bar: 100, donut: 48, grouped: 100, stacked: 100, gauge: 48, rate: 48, heatmap: 100, rates: 100 },
  landscape: { kpi: 23, text: 25, trend: 48, area: 48, multiline: 100, table: 49, bar: 49, donut: 30, grouped: 48, stacked: 48, gauge: 30, rate: 30, heatmap: 49, rates: 49 },
};
export const PRESET_H: Record<'portrait' | 'landscape', Record<Kind, number>> = {
  portrait: { kpi: 19, text: 19, trend: 36, area: 36, multiline: 36, table: 36, bar: 36, donut: 36, grouped: 36, stacked: 36, gauge: 20, rate: 20, heatmap: 40, rates: 42 },
  landscape: { kpi: 30, text: 30, trend: 51, area: 51, multiline: 51, table: 45, bar: 45, donut: 45, grouped: 45, stacked: 45, gauge: 30, rate: 30, heatmap: 45, rates: 48 },
};
export const PRESET_ORDER: Record<'portrait' | 'landscape', Kind[]> = {
  portrait: ['kpi', 'text', 'trend', 'grouped', 'table', 'bar', 'stacked', 'heatmap', 'gauge', 'rates'],
  landscape: ['kpi', 'trend', 'text', 'grouped', 'table', 'bar', 'stacked', 'heatmap', 'gauge', 'rates'],
};
/** A5 มีพื้นที่แนวตั้งจำกัด ต้องเผื่อความสูงการ์ด KPI/ข้อความมากกว่าปกติ */
export const COMPACT_H: Record<'portrait' | 'landscape', Record<Kind, number>> = {
  portrait: { kpi: 29, text: 29, trend: 33, area: 33, multiline: 33, table: 34, bar: 34, donut: 34, grouped: 33, stacked: 33, gauge: 26, rate: 26, heatmap: 34, rates: 38 },
  landscape: { kpi: 55, text: 55, trend: 51, area: 51, multiline: 51, table: 43, bar: 43, donut: 43, grouped: 43, stacked: 43, gauge: 44, rate: 44, heatmap: 43, rates: 48 },
};

export const KIND_LABEL: Record<Kind, string> = {
  kpi: 'การ์ดตัวเลข (KPI)',
  trend: 'กราฟเส้นแนวโน้ม',
  area: 'กราฟพื้นที่ (Area)',
  multiline: 'กราฟเส้นหลายชุดข้อมูล',
  bar: 'กราฟแท่งเปรียบเทียบหน่วยงาน',
  donut: 'กราฟโดนัทสัดส่วนหน่วยงาน',
  rate: 'มาตรวัดอัตรา (ตัวตั้ง ÷ ตัวหาร)',
  grouped: 'กราฟแท่งคู่แนวตั้ง (เทียบปีก่อน)',
  stacked: 'กราฟแท่งซ้อนแนวตั้ง (วันนอน)',
  gauge: 'มาตรวัดอัตราสำคัญ',
  heatmap: 'ฮีตแมปวันนอนรายหอผู้ป่วย',
  rates: 'ตารางอัตราสำคัญ (ICU / ผู้ป่วยใน / สูติ)',
  table: 'ตารางข้อมูล',
  text: 'กล่องข้อความ / หัวข้อ',
};

export function newId(): string {
  return `w${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

function layoutsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

/** สร้างสำเนาองค์ประกอบพร้อม id ใหม่และเลื่อนตำแหน่งหลบองค์ประกอบอื่น */
export function cloneWidget(source: Widget, existing: Widget[]): Widget {
  const others = existing.filter((w) => w.id !== source.id);
  const { w, h } = source.layout;
  let layout = source.layout;
  for (let attempt = 1; attempt <= 10; attempt += 1) {
    const ox = round(clamp(source.layout.x + 2 * attempt, 0, 100 - w));
    const oy = round(clamp(source.layout.y + 2 * attempt, 0, 100 - h));
    layout = { x: ox, y: oy, w, h };
    if (!others.some((other) => layoutsOverlap(layout, other.layout))) break;
  }
  return { ...source, id: newId(), layout: { ...layout } };
}

export function insertAfterWidget(prev: Widget[], afterId: string | null, widget: Widget): Widget[] {
  const i = afterId ? prev.findIndex((w) => w.id === afterId) : -1;
  const next = [...prev];
  next.splice(i < 0 ? next.length : i + 1, 0, widget);
  return next;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function round(value: number): number {
  return Math.round(value * 10) / 10;
}

export const ALIGN_BUTTONS: { mode: AlignMode; label: string }[] = [
  { mode: 'left', label: 'ชิดซ้าย' },
  { mode: 'hcenter', label: 'กึ่งกลางแนวนอน' },
  { mode: 'right', label: 'ชิดขวา' },
  { mode: 'top', label: 'ชิดบน' },
  { mode: 'vcenter', label: 'กึ่งกลางแนวตั้ง' },
  { mode: 'bottom', label: 'ชิดล่าง' },
  { mode: 'center', label: 'กึ่งกลางหน้า' },
];

/** กล่องตามการลากโดยยังไม่ดูดแนว */
export function rawBox(s: Rect, mode: 'move' | 'resize', dir: HandleDir | '', dx: number, dy: number): Box {
  if (mode === 'move') {
    return {
      x: clamp(s.x + dx, 0, 100 - s.w),
      y: clamp(s.y + dy, 0, 100 - s.h),
      w: s.w,
      h: s.h,
    };
  }
  let x = s.x;
  let y = s.y;
  let width = s.w;
  let height = s.h;
  if (dir.includes('e')) width = clamp(s.w + dx, MIN_W, 100 - s.x);
  if (dir.includes('s')) height = clamp(s.h + dy, MIN_H, 100 - s.y);
  if (dir.includes('w')) {
    const nx = clamp(s.x + dx, 0, s.x + s.w - MIN_W);
    width = s.w + (s.x - nx);
    x = nx;
  }
  if (dir.includes('n')) {
    const ny = clamp(s.y + dy, 0, s.y + s.h - MIN_H);
    height = s.h + (s.y - ny);
    y = ny;
  }
  return { x, y, w: width, h: height };
}

export function defaultWidgets(): Widget[] {
  return [
    {
      id: 'w-visits',
      kind: 'kpi',
      layout: { x: 0, y: 0, w: 48, h: 19 },
      title: 'ผู้รับบริการทั้งหมด',
      metricId: 'hosp_visitors_visit',
      unitId: 'HOSP',
      from: '2026-01',
      to: MONTHLY_2026[MONTHLY_2026.length - 1],
      compare: true,
      text: '',
    },
    {
      id: 'w-trend',
      kind: 'trend',
      layout: { x: 0, y: 21, w: 100, h: 36 },
      title: 'แนวโน้มผู้รับบริการ',
      metricId: 'hosp_visitors_visit',
      unitId: 'HOSP',
      from: '2026-01',
      to: MONTHLY_2026[MONTHLY_2026.length - 1],
      compare: true,
      text: '',
    },
    {
      id: 'w-bar',
      kind: 'bar',
      layout: { x: 0, y: 59, w: 100, h: 36 },
      title: 'วันนอนรายหอผู้ป่วย',
      metricId: 'ward_bed_days',
      unitId: 'W5',
      from: '2026-01',
      to: MONTHLY_2026[MONTHLY_2026.length - 1],
      compare: false,
      text: '',
    },
    {
      id: 'w-text',
      kind: 'text',
      layout: { x: 50, y: 0, w: 48, h: 19 },
      title: 'หมายเหตุของแดชบอร์ดนี้',
      metricId: 'hosp_visitors_visit',
      unitId: 'HOSP',
      from: '2026-01',
      to: MONTHLY_2026[MONTHLY_2026.length - 1],
      compare: false,
      text: 'แดชบอร์ดนี้สร้างจากข้อมูลกลางที่นำเข้าจากไฟล์ Excel ของฝ่ายการพยาบาล\nลากหัวการ์ดเพื่อย้าย และลากมุมเพื่อย่อ/ขยายได้อย่างอิสระ',
    },
  ];
}

export const EXEC_METRICS: { metricId: string; unitId: string; title: string }[] = [
  { metricId: 'hosp_visitors_visit', unitId: 'HOSP', title: 'ผู้รับบริการทั้งหมด' },
  { metricId: 'hosp_inpatients', unitId: 'HOSP', title: 'ผู้ป่วยใน' },
  { metricId: 'service_person', unitId: 'ER', title: 'ผู้ป่วยฉุกเฉิน ER' },
  { metricId: 'new_admit', unitId: 'W5', title: 'รับใหม่ W.5' },
  { metricId: 'ward_bed_days', unitId: 'W5', title: 'วันนอน W.5' },
  { metricId: 'kt_sessions', unitId: 'KT', title: 'ไตเทียม (ครั้ง)' },
];

/** หน้าเดียวสำหรับผู้บริหาร: KPI 6 ตัว + ตารางอัตรา + หมายเหตุที่มาของข้อมูล */
export function execSummaryWidgets(): Widget[] {
  const from = MONTHLY_2026[0];
  const to = MONTHLY_2026[MONTHLY_2026.length - 1];
  const base = { layout: { x: 0, y: 0, w: 48, h: 19 }, from, to, compare: true, text: '' };
  return [
    ...EXEC_METRICS.map((m, i) => ({
      ...base,
      id: `exec-kpi-${i + 1}`,
      kind: 'kpi' as Kind,
      title: m.title,
      metricId: m.metricId,
      unitId: m.unitId,
    })),
    {
      ...base,
      id: 'exec-rates',
      kind: 'rates' as Kind,
      title: 'อัตราสำคัญที่คำนวณจากตัวตั้ง ÷ ตัวหาร',
      metricId: 'icu_vap',
      unitId: 'ICU',
      compare: false,
    },
    {
      ...base,
      id: 'exec-note',
      kind: 'text' as Kind,
      title: 'อ่านหน้านี้อย่างไร',
      metricId: 'hosp_visitors_visit',
      unitId: 'HOSP',
      compare: false,
      text:
        'ทุกตัวเลขมาจากข้อมูลกลางที่นำเข้าจากไฟล์ Excel ของฝ่ายการพยาบาล ไม่มีการกรอกค่าเองในแดชบอร์ด\n“—” หมายถึงยังไม่มีข้อมูลหรือคำนวณไม่ได้ ไม่ใช่ศูนย์\nอัตราคำนวณจากผลรวมของช่วงที่เลือก (ตัวตั้ง ÷ ตัวหาร) ไม่ใช่ค่าเฉลี่ยของอัตรารายเดือน\nเกณฑ์เป้าหมายกำหนดได้ที่ src/data/benchmarks.json ช่อง targets และจำนวนเตียงที่ช่อง beds',
    },
  ];
}

export type ArrangeMode = 'grid' | 'two' | 'single';
export const ARRANGE_LABEL: Record<ArrangeMode, string> = {
  grid: 'ตารางผสม (ค่าเริ่มต้น)',
  two: 'สองคอลัมน์',
  single: 'คอลัมน์เดียว (เรียงลงมา)',
};
export const FULL_WIDTH_KINDS: Kind[] = ['heatmap', 'rates', 'multiline', 'table'];

export function arrangeWidths(orientation: PageSettings['orientation'], mode: ArrangeMode): Record<Kind, number> {
  if (mode === 'grid') return PRESET_W[orientation];
  const out = {} as Record<Kind, number>;
  for (const kind of KINDS) {
    if (mode === 'single') out[kind] = 100;
    else if (kind === 'kpi' || kind === 'text') out[kind] = 23;
    else if (FULL_WIDTH_KINDS.includes(kind)) out[kind] = 100;
    else out[kind] = 49;
  }
  return out;
}

export interface LayoutTemplate {
  id: string;
  name: string;
  hint: string;
  build: () => Widget[];
}

export function tplWidget(
  id: string,
  kind: Kind,
  title: string,
  metricId: string,
  unitId: string,
  extra: Partial<Widget> = {},
): Widget {
  return {
    id,
    kind,
    layout: { x: 0, y: 0, w: DEFAULT_W[kind], h: DEFAULT_H[kind] },
    title,
    metricId,
    unitId,
    from: MONTHLY_2026[0],
    to: MONTHLY_2026[MONTHLY_2026.length - 1],
    compare: false,
    text: '',
    ...extra,
  };
}

export const LAYOUT_TEMPLATES: LayoutTemplate[] = [
  {
    id: 'exec',
    name: 'สรุปผู้บริหาร',
    hint: 'KPI 6 ตัว + อัตรา + หมายเหตุ',
    build: execSummaryWidgets,
  },
  {
    id: 'ops',
    name: 'ปฏิบัติการ',
    hint: 'ปริมาณงานรายหน่วย ความเร็วและแนวโน้ม',
    build: () => [
      tplWidget('ops-kpi-1', 'kpi', 'OPD 1 ผู้รับบริการ', 'service_person', 'OPD1', { compare: true }),
      tplWidget('ops-kpi-2', 'kpi', 'ER ผู้รับบริการ', 'service_person', 'ER', { compare: true }),
      tplWidget('ops-kpi-3', 'kpi', 'ไตเทียม (ครั้ง)', 'kt_sessions', 'KT', { compare: true }),
      tplWidget('ops-kpi-4', 'kpi', 'รับใหม่ W.6', 'new_admit', 'W6', { compare: true }),
      tplWidget('ops-trend', 'trend', 'แนวโน้ม OPD 1', 'service_person', 'OPD1', { compare: true }),
      tplWidget('ops-grouped', 'grouped', 'เทียบปีก่อน ผู้รับบริการทั้งหมด', 'hosp_visitors_visit', 'HOSP', { compare: true }),
      tplWidget('ops-bar', 'bar', 'วันนอนรายหอผู้ป่วย', 'ward_bed_days', 'W5'),
      tplWidget('ops-table', 'table', 'ตาราง ER รายเดือน', 'service_person', 'ER'),
    ],
  },
  {
    id: 'ward',
    name: 'เจาะลึกหอผู้ป่วย',
    hint: 'วันนอน ฮีตแมป และสัดส่วนรายหอ',
    build: () => [
      tplWidget('ward-kpi-1', 'kpi', 'วันนอน W.6', 'ward_bed_days', 'W6', { compare: true }),
      tplWidget('ward-kpi-2', 'kpi', 'รับใหม่ W.5', 'new_admit', 'W5', { compare: true }),
      tplWidget('ward-heat', 'heatmap', 'ฮีตแมปวันนอนรายหอ', 'ward_bed_days', 'W5'),
      tplWidget('ward-stacked', 'stacked', 'วันนอนรายหอ (ซ้อน)', 'ward_bed_days', 'W5'),
      tplWidget('ward-donut', 'donut', 'สัดส่วนวันนอนรายหอ', 'ward_bed_days', 'W5', {
        unitIds: ['W5', 'W6', 'NS', 'ICU', 'W4'],
      }),
      tplWidget('ward-bar', 'bar', 'เปรียบเทียบวันนอน', 'ward_bed_days', 'W5'),
    ],
  },
  {
    id: 'structure',
    name: 'สัดส่วนและโครงสร้าง',
    hint: 'โดนัท 2 ชุด แท่งซ้อน และข้อความอธิบาย',
    build: () => [
      tplWidget('str-donut-1', 'donut', 'สัดส่วนรับใหม่รายหอ', 'new_admit', 'W5', {
        unitIds: ['W5', 'W6', 'NS'],
      }),
      tplWidget('str-donut-2', 'donut', 'สัดส่วนวันนอนรายหอ', 'ward_bed_days', 'W5', {
        unitIds: ['W5', 'W6', 'NS', 'ICU', 'W4'],
      }),
      tplWidget('str-stacked', 'stacked', 'วันนอนรายหอ (ซ้อน)', 'ward_bed_days', 'W5'),
      tplWidget('str-text', 'text', 'วิธีอ่านสัดส่วน', 'hosp_visitors_visit', 'HOSP', {
        text: 'สัดส่วนคำนวณจากยอดรวมของช่วงที่เลือก ไม่ใช่ค่าเฉลี่ยรายเดือน\nหอที่ไม่มีข้อมูลแสดงเป็นไม่มีข้อมูล ไม่ใช่ศูนย์',
      }),
    ],
  },
  {
    id: 'quality',
    name: 'คุณภาพและความเสี่ยง',
    hint: 'Revisit ตารางอัตรา และข้อควรระวัง',
    build: () => [
      tplWidget('q-kpi', 'kpi', 'Revisit 24 ชม. (OPD 2)', 'revisit_24h', 'OPD2', { compare: true }),
      tplWidget('q-trend', 'trend', 'แนวโน้ม Revisit 24 ชม.', 'revisit_24h', 'OPD2', { compare: true }),
      tplWidget('q-rates', 'rates', 'อัตราสำคัญ ICU / ผู้ป่วยใน / สูติ', 'icu_vap', 'ICU'),
      tplWidget('q-table', 'table', 'ตารางจำหน่ายผู้ป่วย (W.5)', 'discharge', 'W5'),
      tplWidget('q-text', 'text', 'ข้อควรระวัง', 'hosp_visitors_visit', 'HOSP', {
        text: 'W.5 และ W.6 มีเดือนที่จำหน่ายเป็นศูนย์ต่อเนื่อง ไม่ตีความเป็นศูนย์จริง\nตัวเลขที่ขัดแย้งระหว่างชีตรอผู้รับผิดชอบยืนยันก่อนเผยแพร่',
      }),
    ],
  },
  {
    id: 'blank',
    name: 'หน้าว่าง',
    hint: 'เริ่มจากศูนย์ เพิ่มเองทีละองค์ประกอบ',
    build: () => [],
  },
];

export function presetLayout(
  list: Widget[],
  orientation: PageSettings['orientation'],
  compact = false,
  mode: ArrangeMode = 'grid',
): Widget[] {
  const widths = arrangeWidths(orientation, mode);
  const heights = compact ? COMPACT_H[orientation] : PRESET_H[orientation];
  const rank = new Map(PRESET_ORDER[orientation].map((kind, i) => [kind, i]));
  const sorted = [...list].sort((a, b) => (rank.get(a.kind) ?? 9) - (rank.get(b.kind) ?? 9));
  let x = 0;
  let y = 0;
  let rowH = 0;
  const spots = new Map<string, Rect>();
  for (const w of sorted) {
    const width = clamp(widths[w.kind], MIN_W, 100);
    const height = clamp(heights[w.kind], MIN_H, 100);
    if (x + width > 100.5) {
      x = 0;
      y += rowH + 2;
      rowH = 0;
    }
    spots.set(w.id, { x, y, w: width, h: height });
    x += width + 2;
    rowH = Math.max(rowH, height);
  }
  const bottom = [...spots.values()].reduce((max, s) => Math.max(max, s.y + s.h), 0);
  const scale = bottom > 100 ? 100 / bottom : 1;
  return list.map((w) => {
    const spot = spots.get(w.id)!;
    const y2 = round(spot.y * scale);
    return {
      ...w,
      layout: { x: spot.x, y: y2, w: spot.w, h: round(clamp(spot.h * scale, MIN_H, 100 - y2)) },
    };
  });
}

export function sameLayout(a: Widget[], b: Widget[]): boolean {
  if (a.length !== b.length) return false;
  const byId = new Map(b.map((w) => [w.id, w.layout]));
  return a.every((w) => {
    const r = byId.get(w.id);
    return (
      r !== undefined &&
      Math.abs(r.x - w.layout.x) < 0.25 &&
      Math.abs(r.y - w.layout.y) < 0.25 &&
      Math.abs(r.w - w.layout.w) < 0.25 &&
      Math.abs(r.h - w.layout.h) < 0.25
    );
  });
}

export function normalizeWidgets(parsed: unknown, allowEmpty = false): Widget[] {
  if (!Array.isArray(parsed)) return allowEmpty ? [] : defaultWidgets();
  let missing = false;
  const out = parsed
    .filter((w) => w && typeof w.id === 'string' && (KINDS as string[]).includes(w.kind))
    .map((w) => {
      const kind = w.kind as Kind;
      const raw = w as Widget & { span?: number };
      const hasRect =
        raw.layout &&
        Number.isFinite(raw.layout.x) &&
        Number.isFinite(raw.layout.y) &&
        Number.isFinite(raw.layout.w) &&
        Number.isFinite(raw.layout.h);
      if (!hasRect) missing = true;
      const spanWidth =
        typeof raw.span === 'number' && raw.span > 0 && raw.span <= 12
          ? Math.min(100, (raw.span / 12) * 100)
          : DEFAULT_W[kind];
      const layout: Rect = hasRect
        ? {
            x: clamp(Number(raw.layout.x), 0, 100 - MIN_W),
            y: clamp(Number(raw.layout.y), 0, 100 - MIN_H),
            w: clamp(Number(raw.layout.w), MIN_W, 100 - clamp(Number(raw.layout.x), 0, 100 - MIN_W)),
            h: clamp(Number(raw.layout.h), MIN_H, 100 - clamp(Number(raw.layout.y), 0, 100 - MIN_H)),
          }
        : { x: 0, y: 0, w: spanWidth, h: DEFAULT_H[kind] };
      return {
        id: w.id,
        kind,
        layout,
        title: typeof w.title === 'string' ? w.title : 'องค์ประกอบ',
        metricId: typeof w.metricId === 'string' ? w.metricId : 'hosp_visitors_visit',
        unitId: typeof w.unitId === 'string' ? w.unitId : 'HOSP',
        from: ALL_PERIODS.includes(w.from) ? w.from : MONTHLY_2026[0],
        to: ALL_PERIODS.includes(w.to) ? w.to : MONTHLY_2026[MONTHLY_2026.length - 1],
        compare: Boolean(w.compare),
        text: typeof w.text === 'string' ? w.text : '',
        unitIds: Array.isArray(w.unitIds) ? w.unitIds.filter((id: string) => DATA.units.some((u) => u.id === id)) : undefined,
        metricIds: Array.isArray(w.metricIds) ? w.metricIds.filter((id: string) => METRIC_MAP.has(id)) : undefined,
        denomId: typeof w.denomId === 'string' && METRIC_MAP.has(w.denomId) ? w.denomId : undefined,
        accent: typeof w.accent === 'string' && /^#[0-9a-f]{6}$/i.test(w.accent) ? w.accent : undefined,
      } satisfies Widget;
    });
  if (!out.length) return allowEmpty ? [] : defaultWidgets();
  return missing ? presetLayout(out, 'portrait') : out;
}

export function loadWidgets(): Widget[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? normalizeWidgets(JSON.parse(raw)) : defaultWidgets();
  } catch {
    return defaultWidgets();
  }
}

export function newPageId(): string {
  return `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

export function normalizePages(value: unknown): BuilderPage[] | null {
  const list = Array.isArray(value) ? value : null;
  if (!list) return null;
  const seen = new Set<string>();
  const pages: BuilderPage[] = [];
  list.forEach((raw, index) => {
    const p = (raw ?? {}) as Partial<BuilderPage>;
    let id = typeof p.id === 'string' && p.id ? p.id : newPageId();
    while (seen.has(id)) id = newPageId();
    seen.add(id);
    pages.push({
      id,
      name: typeof p.name === 'string' && p.name.trim() ? p.name : `หน้า ${index + 1}`,
      widgets: normalizeWidgets(p.widgets, true),
    });
  });
  return pages.length ? pages : null;
}

export function loadPages(): { pages: BuilderPage[]; activeId: string } {
  try {
    const raw = localStorage.getItem(PAGES_KEY);
    if (raw) {
      const data = JSON.parse(raw) as { pages?: unknown; activeId?: unknown } | unknown[];
      const pages = normalizePages(Array.isArray(data) ? data : data.pages);
      if (pages) {
        const activeId =
          !Array.isArray(data) &&
          typeof data.activeId === 'string' &&
          pages.some((p) => p.id === data.activeId)
            ? data.activeId
            : pages[0].id;
        return { pages, activeId };
      }
    }
  } catch {
    // ใช้ข้อมูลชุดเดิมด้านล่าง
  }
  return { pages: [{ id: 'page-1', name: 'หน้า 1', widgets: loadWidgets() }], activeId: 'page-1' };
}

export function nextPageName(pages: BuilderPage[]): string {
  let n = pages.length + 1;
  while (pages.some((p) => p.name === `หน้า ${n}`)) n += 1;
  return `หน้า ${n}`;
}

export function normalizePage(value: unknown): PageSettings {
  const p = (value ?? {}) as Partial<PageSettings>;
  return {
    paper: p.paper && p.paper in PAGE_SIZES ? p.paper : DEFAULT_PAGE.paper,
    orientation:
      p.orientation === 'portrait' || p.orientation === 'landscape' ? p.orientation : DEFAULT_PAGE.orientation,
    margin: p.margin === 'narrow' || p.margin === 'wide' ? p.margin : 'normal',
    style: (() => {
      const s = p.style as string | undefined;
      if (DASH_STYLES.some((x) => x.id === s)) return s as DashStyle;
      if (s === 'ocean' || s === 'warm' || s === 'slate') {
        return s === 'slate' ? 'mono' : 'formal';
      }
      return 'formal';
    })(),
    header: p.header !== false,
    footer: p.footer !== false,
    title: typeof p.title === 'string' ? p.title : DEFAULT_PAGE.title,
    subtitle: typeof p.subtitle === 'string' ? p.subtitle : DEFAULT_PAGE.subtitle,
    headerAlign:
      p.headerAlign === 'left' || p.headerAlign === 'right' ? p.headerAlign : DEFAULT_PAGE.headerAlign,
    meta: typeof p.meta === 'string' ? p.meta : DEFAULT_PAGE.meta,
    accent: typeof p.accent === 'string' && /^#[0-9a-f]{6}$/i.test(p.accent) ? p.accent : DEFAULT_PAGE.accent,
    footerLeft: typeof p.footerLeft === 'string' ? p.footerLeft : DEFAULT_PAGE.footerLeft,
    footerRight: typeof p.footerRight === 'string' ? p.footerRight : DEFAULT_PAGE.footerRight,
  };
}

export function loadPage(): PageSettings {
  try {
    const raw = localStorage.getItem(PAGE_KEY);
    return normalizePage(raw ? JSON.parse(raw) : null);
  } catch {
    return DEFAULT_PAGE;
  }
}

export function persistBuilder(pages: BuilderPage[], activeId: string, page: PageSettings) {
  localStorage.setItem(PAGES_KEY, JSON.stringify({ v: 1, pages, activeId }));
  localStorage.setItem(PAGE_KEY, JSON.stringify(page));
}

export function encodeLayout(pages: BuilderPage[], page: PageSettings, activeId: string): string {
  const json = JSON.stringify({ v: 3, pages, page, activeId });
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  bytes.forEach((b) => {
    bin += String.fromCharCode(b);
  });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeLayout(raw: string): {
  pages: BuilderPage[];
  page: PageSettings;
  activeId: string;
} | null {
  try {
    const b64 = raw.replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(b64);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const data = JSON.parse(new TextDecoder().decode(bytes)) as {
      widgets?: unknown;
      pages?: unknown;
      page?: unknown;
      activeId?: unknown;
    };
    const pages = normalizePages(data.pages) ??
      (Array.isArray(data.widgets)
        ? [{ id: 'page-1', name: 'หน้า 1', widgets: normalizeWidgets(data.widgets, true) }]
        : null);
    if (!pages) return null;
    const activeId =
      typeof data.activeId === 'string' && pages.some((p) => p.id === data.activeId)
        ? data.activeId
        : pages[0].id;
    return { pages, page: normalizePage(data.page), activeId };
  } catch {
    return null;
  }
}

export function readShare(): SharedLayout | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('layout');
    if (!raw) return null;
    const data = decodeLayout(raw);
    if (!data) return null;
    return { ...data, print: params.get('print') === '1' };
  } catch {
    return null;
  }
}

export type SourceTarget = DataQuery;

export interface Interaction {
  id: string;
  mode: 'move' | 'resize';
  dir: HandleDir | '';
  startX: number;
  startY: number;
  start: Rect;
  cw: number;
  ch: number;
}

export const LEGACY_LANDSCAPE: Record<string, Rect> = {
  'w-visits': { x: 0, y: 0, w: 23, h: 24 },
  'w-trend': { x: 24, y: 0, w: 50, h: 51 },
  'w-bar': { x: 0, y: 53, w: 49, h: 45 },
  'w-text': { x: 75, y: 0, w: 25, h: 24 },
};

export function isLegacyLandscape(list: Widget[]): boolean {
  return (
    list.length === 4 &&
    list.every((w) => {
      const r = LEGACY_LANDSCAPE[w.id];
      return (
        r !== undefined &&
        Math.abs(r.x - w.layout.x) < 0.25 &&
        Math.abs(r.y - w.layout.y) < 0.25 &&
        Math.abs(r.w - w.layout.w) < 0.25 &&
        Math.abs(r.h - w.layout.h) < 0.25
      );
    })
  );
}

export function periodOptions() {
  const years = new Map<string, string[]>();
  for (const p of ALL_PERIODS) {
    const y = p.slice(0, 4);
    const list = years.get(y) ?? [];
    list.push(p);
    years.set(y, list);
  }
  return [...years.entries()].map(([y, list]) => (
    <optgroup key={y} label={`ปี ${Number(y) + 543}`}>
      {list.map((p) => <option key={p} value={p}>{periodLabel(p)}</option>)}
    </optgroup>
  ));
}

