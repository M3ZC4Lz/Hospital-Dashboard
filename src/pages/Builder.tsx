import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import { BarChart, GaugeChart, GroupedBarChart, Heatmap, StackedBarChart, TrendChart } from '../components/Charts';
import type { TrendSeries } from '../components/Charts';
import { DataTableModal } from '../components/DataTableModal';
import { RateList, rateRows } from '../components/AnalysisPanels';
import { RATE_DEFS, RATE_GROUP_LABEL } from '../lib/rates';
import type { RateGroup } from '../lib/rates';
import { DonutChart } from '../components/DonutChart';
import { readTableQuery } from '../lib/tableQuery';
import type { DataQuery } from '../lib/tableQuery';
import { Icon } from '../components/Icons';
import {
  ALL_PERIODS,
  DATA,
  META,
  METRIC_MAP,
  MONTHLY_2026,
  canViewMetric,
  categoryLabel,
  cell,
  display,
  metricsForUnit,
  nf,
  periodLabel,
  periodRange,
  periodShort,
  shiftPeriod,
  statusLabel,
  unitsWithMetric,
  valueOf,
} from '../lib/model';
import type { Metric, RoleId, Status } from '../lib/model';
import { alignBox, NO_GUIDES, snapMove, snapResize } from '../lib/snap';
import type { AlignMode, Box, Guides } from '../lib/snap';

type Kind =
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

const KINDS: Kind[] = [
  'kpi', 'trend', 'area', 'multiline', 'bar', 'donut', 'grouped', 'stacked', 'gauge', 'rate', 'heatmap', 'rates', 'table', 'text',
];

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Widget {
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

interface BuilderPage {
  id: string;
  name: string;
  widgets: Widget[];
}

interface SharedLayout {
  pages: BuilderPage[];
  page: PageSettings;
  activeId: string;
  print: boolean;
}

type DashStyle = 'formal' | 'minimal' | 'underline' | 'boxed' | 'band' | 'mono';

const DASH_STYLES: { id: DashStyle; label: string; hint: string; swatch: [string, string] }[] = [
  { id: 'formal', label: 'ทางการ', hint: 'เส้นคู่ใต้หัวกระดาษ การ์ดขอบบาง', swatch: ['#f8fafc', '#374151'] },
  { id: 'minimal', label: 'มินิมอล', hint: 'ไม่มีเส้นหัวกระดาษ การ์ดแบน', swatch: ['#ffffff', '#9ca3af'] },
  { id: 'underline', label: 'เส้นคั่น', hint: 'หัวกระดาษมีเส้นคั่นเส้นเดียว', swatch: ['#ffffff', '#111827'] },
  { id: 'boxed', label: 'กรอบ', hint: 'หัวกระดาษอยู่ในกรอบเส้น', swatch: ['#f8fafc', '#6b7280'] },
  { id: 'band', label: 'แถบเทา', hint: 'แถบเทาอ่อนเต็มความกว้างหัวกระดาษ', swatch: ['#f3f4f6', '#111827'] },
  { id: 'mono', label: 'ขาวดำ (ประหยัดหมึก)', hint: 'เทาทั้งหมด ไม่มีสี เหมาะกับการพิมพ์', swatch: ['#e5e7eb', '#111827'] },
];

const ACCENT_PRESETS: { value: string; label: string }[] = [
  { value: '#0f766e', label: 'เทล' },
  { value: '#2563eb', label: 'น้ำเงิน' },
  { value: '#b45309', label: 'อำพัน' },
  { value: '#334155', label: 'เทา' },
];

/** ชุดสีเทาสำหรับสไตล์ขาวดำ — ใช้เมื่อไม่ได้กำหนดสีเน้น */
const GRAY_SERIES = ['#111827', '#6b7280', '#9ca3af', '#374151', '#d1d5db', '#4b5563', '#e5e7eb', '#1f2937'];

/** ผสมสีกับพื้นขาวเพื่อทำพื้นอ่อนของหัวกระดาษ */
function tint(hex: string, ratio: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return '#f8fafc';
  const n = parseInt(m[1], 16);
  const mix = (c: number) => Math.round(c + (255 - c) * ratio);
  return `rgb(${mix((n >> 16) & 255)} ${mix((n >> 8) & 255)} ${mix(n & 255)})`;
}

interface PageSettings {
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

const STORAGE_KEY = 'nursing.builder.v1';
const PAGES_KEY = 'nursing.builder.pages.v1';
const PAGE_KEY = 'nursing.builder.page.v2';
const PAGE_SIZES: Record<PageSettings['paper'], [number, number]> = {
  A4: [210, 297],
  A3: [297, 420],
  A5: [148, 210],
  Letter: [215.9, 279.4],
};
const MARGIN_MM: Record<PageSettings['margin'], number> = { narrow: 8, normal: 14, wide: 22 };
const DEFAULT_PAGE: PageSettings = {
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
const DEFAULT_W: Record<Kind, number> = { kpi: 23, trend: 50, area: 50, multiline: 100, bar: 42, donut: 36, grouped: 50, stacked: 50, gauge: 32, rate: 48, heatmap: 62, rates: 62, table: 50, text: 32 };
const DEFAULT_H: Record<Kind, number> = { kpi: 24, trend: 46, area: 46, multiline: 46, bar: 38, donut: 40, grouped: 46, stacked: 46, gauge: 26, rate: 30, heatmap: 40, rates: 44, table: 40, text: 20 };
const MULTI_UNIT_KINDS: Kind[] = ['donut', 'rate', 'multiline'];
const MIN_W = 10;
const MIN_H = 8;
const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const;
type HandleDir = (typeof HANDLES)[number];

const PRESET_W: Record<'portrait' | 'landscape', Record<Kind, number>> = {
  portrait: { kpi: 48, text: 48, trend: 100, area: 100, multiline: 100, table: 100, bar: 100, donut: 48, grouped: 100, stacked: 100, gauge: 48, rate: 48, heatmap: 100, rates: 100 },
  landscape: { kpi: 23, text: 25, trend: 48, area: 48, multiline: 100, table: 49, bar: 49, donut: 30, grouped: 48, stacked: 48, gauge: 30, rate: 30, heatmap: 49, rates: 49 },
};
const PRESET_H: Record<'portrait' | 'landscape', Record<Kind, number>> = {
  portrait: { kpi: 19, text: 19, trend: 36, area: 36, multiline: 36, table: 36, bar: 36, donut: 36, grouped: 36, stacked: 36, gauge: 20, rate: 20, heatmap: 40, rates: 42 },
  landscape: { kpi: 30, text: 30, trend: 51, area: 51, multiline: 51, table: 45, bar: 45, donut: 45, grouped: 45, stacked: 45, gauge: 30, rate: 30, heatmap: 45, rates: 48 },
};
const PRESET_ORDER: Record<'portrait' | 'landscape', Kind[]> = {
  portrait: ['kpi', 'text', 'trend', 'grouped', 'table', 'bar', 'stacked', 'heatmap', 'gauge', 'rates'],
  landscape: ['kpi', 'trend', 'text', 'grouped', 'table', 'bar', 'stacked', 'heatmap', 'gauge', 'rates'],
};
/** A5 มีพื้นที่แนวตั้งจำกัด ต้องเผื่อความสูงการ์ด KPI/ข้อความมากกว่าปกติ */
const COMPACT_H: Record<'portrait' | 'landscape', Record<Kind, number>> = {
  portrait: { kpi: 29, text: 29, trend: 33, area: 33, multiline: 33, table: 34, bar: 34, donut: 34, grouped: 33, stacked: 33, gauge: 26, rate: 26, heatmap: 34, rates: 38 },
  landscape: { kpi: 55, text: 55, trend: 51, area: 51, multiline: 51, table: 43, bar: 43, donut: 43, grouped: 43, stacked: 43, gauge: 44, rate: 44, heatmap: 43, rates: 48 },
};

const KIND_LABEL: Record<Kind, string> = {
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

function newId(): string {
  return `w${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}

const ALIGN_BUTTONS: { mode: AlignMode; label: string }[] = [
  { mode: 'left', label: 'ชิดซ้าย' },
  { mode: 'hcenter', label: 'กึ่งกลางแนวนอน' },
  { mode: 'right', label: 'ชิดขวา' },
  { mode: 'top', label: 'ชิดบน' },
  { mode: 'vcenter', label: 'กึ่งกลางแนวตั้ง' },
  { mode: 'bottom', label: 'ชิดล่าง' },
  { mode: 'center', label: 'กึ่งกลางหน้า' },
];

/** กล่องตามการลากโดยยังไม่ดูดแนว */
function rawBox(s: Rect, mode: 'move' | 'resize', dir: HandleDir | '', dx: number, dy: number): Box {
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

function defaultWidgets(): Widget[] {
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

const EXEC_METRICS: { metricId: string; unitId: string; title: string }[] = [
  { metricId: 'hosp_visitors_visit', unitId: 'HOSP', title: 'ผู้รับบริการทั้งหมด' },
  { metricId: 'hosp_inpatients', unitId: 'HOSP', title: 'ผู้ป่วยใน' },
  { metricId: 'service_person', unitId: 'ER', title: 'ผู้ป่วยฉุกเฉิน ER' },
  { metricId: 'new_admit', unitId: 'W5', title: 'รับใหม่ W.5' },
  { metricId: 'ward_bed_days', unitId: 'W5', title: 'วันนอน W.5' },
  { metricId: 'kt_sessions', unitId: 'KT', title: 'ไตเทียม (ครั้ง)' },
];

/** หน้าเดียวสำหรับผู้บริหาร: KPI 6 ตัว + ตารางอัตรา + หมายเหตุที่มาของข้อมูล */
function execSummaryWidgets(): Widget[] {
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

type ArrangeMode = 'grid' | 'two' | 'single';
const ARRANGE_LABEL: Record<ArrangeMode, string> = {
  grid: 'ตารางผสม (ค่าเริ่มต้น)',
  two: 'สองคอลัมน์',
  single: 'คอลัมน์เดียว (เรียงลงมา)',
};
const FULL_WIDTH_KINDS: Kind[] = ['heatmap', 'rates', 'multiline', 'table'];

function arrangeWidths(orientation: PageSettings['orientation'], mode: ArrangeMode): Record<Kind, number> {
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

interface LayoutTemplate {
  id: string;
  name: string;
  hint: string;
  build: () => Widget[];
}

function tplWidget(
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

const LAYOUT_TEMPLATES: LayoutTemplate[] = [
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

function presetLayout(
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

function sameLayout(a: Widget[], b: Widget[]): boolean {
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

function normalizeWidgets(parsed: unknown, allowEmpty = false): Widget[] {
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

function loadWidgets(): Widget[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? normalizeWidgets(JSON.parse(raw)) : defaultWidgets();
  } catch {
    return defaultWidgets();
  }
}

function newPageId(): string {
  return `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

function normalizePages(value: unknown): BuilderPage[] | null {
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

function loadPages(): { pages: BuilderPage[]; activeId: string } {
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

function nextPageName(pages: BuilderPage[]): string {
  let n = pages.length + 1;
  while (pages.some((p) => p.name === `หน้า ${n}`)) n += 1;
  return `หน้า ${n}`;
}

function normalizePage(value: unknown): PageSettings {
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

function loadPage(): PageSettings {
  try {
    const raw = localStorage.getItem(PAGE_KEY);
    return normalizePage(raw ? JSON.parse(raw) : null);
  } catch {
    return DEFAULT_PAGE;
  }
}

function persistBuilder(pages: BuilderPage[], activeId: string, page: PageSettings) {
  localStorage.setItem(PAGES_KEY, JSON.stringify({ v: 1, pages, activeId }));
  localStorage.setItem(PAGE_KEY, JSON.stringify(page));
}

function encodeLayout(pages: BuilderPage[], page: PageSettings, activeId: string): string {
  const json = JSON.stringify({ v: 3, pages, page, activeId });
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  bytes.forEach((b) => {
    bin += String.fromCharCode(b);
  });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeLayout(raw: string): {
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

function readShare(): SharedLayout | null {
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

type SourceTarget = DataQuery;

interface Interaction {
  id: string;
  mode: 'move' | 'resize';
  dir: HandleDir | '';
  startX: number;
  startY: number;
  start: Rect;
  cw: number;
  ch: number;
}

const LEGACY_LANDSCAPE: Record<string, Rect> = {
  'w-visits': { x: 0, y: 0, w: 23, h: 24 },
  'w-trend': { x: 24, y: 0, w: 50, h: 51 },
  'w-bar': { x: 0, y: 53, w: 49, h: 45 },
  'w-text': { x: 75, y: 0, w: 25, h: 24 },
};

function isLegacyLandscape(list: Widget[]): boolean {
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

function periodOptions() {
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

export default function Builder({ role, threshold }: { role: RoleId; threshold: number }) {
  const shared = useMemo(readShare, []);
  const initial = useMemo(() => {
    const initialPage = shared?.page ?? loadPage();
    const local = shared ? null : loadPages();
    let pages = shared ? shared.pages : local!.pages;
    if (local) {
      pages = pages.map((p) => {
        let widgets = p.widgets;
        if (isLegacyLandscape(widgets)) widgets = presetLayout(widgets, 'portrait');
        if (
          initialPage.paper === 'A5' &&
          sameLayout(widgets, presetLayout(widgets, initialPage.orientation))
        ) {
          widgets = presetLayout(widgets, initialPage.orientation, true);
        }
        return { ...p, widgets };
      });
    }
    return {
      pages,
      page: initialPage,
      activeId: shared ? shared.activeId : local!.activeId,
    };
  }, [shared]);
  const [pages, setPages] = useState<BuilderPage[]>(initial.pages);
  const [activePageId, setActivePageId] = useState(initial.activeId);
  const [page, setPage] = useState<PageSettings>(initial.page);
  const [sharedMode, setSharedMode] = useState(Boolean(shared));
  const activePage = pages.find((p) => p.id === activePageId) ?? pages[0];
  const widgets = activePage.widgets;
  const setWidgets = (updater: Widget[] | ((prev: Widget[]) => Widget[])) => {
    setPages((prev) =>
      prev.map((p) =>
        p.id === activePageId
          ? {
              ...p,
              widgets:
                typeof updater === 'function'
                  ? (updater as (prev: Widget[]) => Widget[])(p.widgets)
                  : updater,
            }
          : p,
      ),
    );
  };
  const [editingId, setEditingId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedWidget = widgets.find((w) => w.id === selectedId) ?? null;
  const [interaction, setInteraction] = useState<Interaction | null>(null);
  const [snapOn, setSnapOn] = useState(true);
  const [guides, setGuides] = useState<Guides>(NO_GUIDES);
  const widgetsRef = useRef<Widget[]>(widgets);

  useEffect(() => {
    widgetsRef.current = widgets;
  }, [widgets]);
  const [source, setSource] = useState<SourceTarget | null>(readTableQuery);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [toast, setToast] = useState('');
  const [arrangeMode, setArrangeMode] = useState<ArrangeMode>('grid');
  const [zoom, setZoom] = useState(1);
  const shellRef = useRef<HTMLDivElement>(null);

  function printNow() {
    const run = () => window.print();
    if (document.fonts?.ready) {
      void document.fonts.ready.then(() => requestAnimationFrame(run));
    } else {
      requestAnimationFrame(run);
    }
  }

  const [kind, setKind] = useState<Kind>('kpi');
  const [unitId, setUnitId] = useState('HOSP');
  const [metricId, setMetricId] = useState('hosp_visitors_visit');
  const [unitIds, setUnitIds] = useState<string[]>(['W5', 'W6', 'NS', 'ICU', 'W4']);
  const [metricIds, setMetricIds] = useState<string[]>(['hosp_visitors_visit']);
  const [denomId, setDenomId] = useState('service_person');
  const [from, setFrom] = useState(MONTHLY_2026[0]);
  const [to, setTo] = useState(MONTHLY_2026[MONTHLY_2026.length - 1]);
  const [rect, setRect] = useState<Rect>({ x: 2, y: 2, w: DEFAULT_W.kpi, h: DEFAULT_H.kpi });
  const [rectTouched, setRectTouched] = useState(false);
  const [title, setTitle] = useState('');
  const [compare, setCompare] = useState(true);
  const [text, setText] = useState('');
  const [widgetAccent, setWidgetAccent] = useState('');
  const [formError, setFormError] = useState('');

  useEffect(() => {
    if (sharedMode) return;
    try {
      persistBuilder(pages, activePageId, page);
      setSaveError(false);
      setSaved(true);
      const t = window.setTimeout(() => setSaved(false), 1400);
      return () => window.clearTimeout(t);
    } catch {
      setSaved(false);
      setSaveError(true);
    }
  }, [pages, activePageId, page, sharedMode]);

  useEffect(() => {
    document.body.classList.add('is-builder');
    return () => document.body.classList.remove('is-builder');
  }, []);

  useEffect(() => {
    if (!shared?.print) return;
    const t = window.setTimeout(() => printNow(), 500);
    return () => window.clearTimeout(t);
  }, [shared]);

  useEffect(() => {
    if (!source) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSource(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [source]);

  useEffect(() => {
    if (!interaction) return;
    const onMove = (e: PointerEvent) => {
      const dx = ((e.clientX - interaction.startX) / interaction.cw) * 100;
      const dy = ((e.clientY - interaction.startY) / interaction.ch) * 100;
      const useSnap = snapOn && !e.altKey;
      const others = widgetsRef.current.filter((w) => w.id !== interaction.id).map((w) => w.layout);
      let box = rawBox(interaction.start, interaction.mode, interaction.dir, dx, dy);
      let next: Guides = NO_GUIDES;
      if (useSnap) {
        const result =
          interaction.mode === 'move'
            ? snapMove(box, others)
            : snapResize(box, interaction.dir, others, MIN_W, MIN_H);
        box = result.box;
        next = result.guides;
      }
      setGuides(next);
      setWidgets((prev) =>
        prev.map((w) =>
          w.id === interaction.id
            ? { ...w, layout: { x: round(box.x), y: round(box.y), w: round(box.w), h: round(box.h) } }
            : w,
        ),
      );
    };
    const onUp = () => {
      setInteraction(null);
      setGuides(NO_GUIDES);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [interaction]);

  const allowedMetrics = useMemo(() => metricsForUnit(unitId, role), [unitId, role]);

  const barMetrics = useMemo(
    () =>
      DATA.metrics.filter(
        (m) => canViewMetric(role, m) && unitsWithMetric(m.id).length >= 2 && m.category !== 'quality',
      ),
    [role],
  );

  const everyMetric = useMemo(() => DATA.metrics.filter((m) => canViewMetric(role, m)), [role]);

  const metricOptions =
    kind === 'bar' ? barMetrics : MULTI_UNIT_KINDS.includes(kind) ? everyMetric : allowedMetrics;

  const [shortSide, longSide] = PAGE_SIZES[page.paper];
  const paperW = page.orientation === 'landscape' ? longSide : shortSide;
  const paperH = page.orientation === 'landscape' ? shortSide : longSide;
  const paperStyle = {
    '--paper-w': `${paperW}mm`,
    '--paper-h': `${paperH}mm`,
    '--paper-pad': `${MARGIN_MM[page.margin]}mm`,
    ...(page.accent
      ? {
          '--paper-rule': page.accent,
          '--paper-title': page.accent,
          '--paper-soft': tint(page.accent, 0.92),
          '--w-accent': page.accent,
          '--w-tool': page.accent,
          '--w-head-fg': page.accent,
          '--w-head-bg': tint(page.accent, 0.92),
        }
      : {}),
  } as CSSProperties;

  useEffect(() => {
    const el = shellRef.current;
    if (!el) return;
    const available = el.clientWidth - 32;
    const px = (paperW / 25.4) * 96;
    if (px > available) setZoom(clamp(available / px, 0.35, 2));
  }, [paperW]);

  const fitWidth = () => {
    const el = shellRef.current;
    if (!el) return;
    const available = el.clientWidth - 32;
    const px = (paperW / 25.4) * 96;
    setZoom(clamp(available / px, 0.35, 2));
  };

  const showToast = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(''), 3200);
  };

  const arrangePage = () => {
    setWidgets((prev) => presetLayout(prev, page.orientation, page.paper === 'A5', arrangeMode));
    showToast(`จัดหน้ากระดาษแบบ “${ARRANGE_LABEL[arrangeMode]}” แนว${page.orientation === 'portrait' ? 'ตั้ง' : 'นอน'}แล้ว`);
  };

  const changeOrientation = (next: PageSettings['orientation']) => {
    const compact = page.paper === 'A5';
    const wasPreset = sameLayout(widgets, presetLayout(widgets, page.orientation, compact));
    setPage((p) => ({ ...p, orientation: next }));
    if (wasPreset) {
      setWidgets((prev) => presetLayout(prev, next, compact));
      showToast(`สลับเป็นแนว${next === 'portrait' ? 'ตั้ง' : 'นอน'} และจัดหน้ากระดาษให้แล้ว`);
    } else {
      showToast('คงตำแหน่งเดิมไว้ — กด “จัดหน้าให้พอดี” เพื่อจัดวางใหม่');
    }
  };

  const changePaper = (next: PageSettings['paper']) => {
    const wasPreset = sameLayout(
      widgets,
      presetLayout(widgets, page.orientation, page.paper === 'A5'),
    );
    setPage((p) => ({ ...p, paper: next }));
    if (wasPreset) {
      setWidgets((prev) => presetLayout(prev, page.orientation, next === 'A5'));
      showToast(`เปลี่ยนเป็นกระดาษ ${next} และจัดหน้ากระดาษให้แล้ว`);
    } else {
      showToast('คงตำแหน่งเดิมไว้ — กด “จัดหน้าให้พอดี” เพื่อจัดวางใหม่');
    }
  };

  const resetForm = (nextKind: Kind) => {
    setEditingId(null);
    setKind(nextKind);
    setTitle('');
    setText('');
    setWidgetAccent('');
    setFormError('');
    const heights = page.paper === 'A5' ? COMPACT_H : PRESET_H;
    setRect({ x: 2, y: 2, w: PRESET_W[page.orientation][nextKind], h: heights[page.orientation][nextKind] });
    setRectTouched(false);
    setCompare(true);
    const firstMetric = nextKind === 'bar' ? barMetrics[0] : allowedMetrics[0];
    if (firstMetric) setMetricId(firstMetric.id);
  };

  const startEdit = (w: Widget) => {
    setEditingId(w.id);
    setSelectedId(w.id);
    setKind(w.kind);
    setUnitId(w.unitId);
    setMetricId(w.metricId);
    setUnitIds(w.unitIds ?? [w.unitId]);
    setMetricIds(w.metricIds ?? [w.metricId]);
    setDenomId(w.denomId ?? 'service_person');
    setFrom(w.from);
    setTo(w.to);
    setRect(w.layout);
    setRectTouched(true);
    setTitle(w.title);
    setCompare(w.compare);
    setText(w.text);
    setWidgetAccent(w.accent ?? '');
    setFormError('');
  };

  const updateRect = (patch: Partial<Rect>) => {
    setRect((prev) => ({ ...prev, ...patch }));
    setRectTouched(true);
  };

  const submit = () => {
    if (kind !== 'text' && kind !== 'multiline' && !METRIC_MAP.has(metricId)) {
      setFormError('เลือกตัวชี้วัดก่อนเพิ่มองค์ประกอบ');
      return;
    }
    if (kind === 'text' && !title.trim() && !text.trim()) {
      setFormError('กรอกหัวข้อหรือเนื้อหาของกล่องข้อความ');
      return;
    }
    if (MULTI_UNIT_KINDS.includes(kind) && kind !== 'multiline' && unitIds.length === 0) {
      setFormError('เลือกหน่วยงานอย่างน้อย 1 รายการ');
      return;
    }
    if (kind === 'rate' && !METRIC_MAP.has(denomId)) {
      setFormError('เลือกตัวหารของอัตราก่อนเพิ่มองค์ประกอบ');
      return;
    }
    const metric = METRIC_MAP.get(metricId);
    const finalTitle = title.trim() || (kind === 'text' ? 'ข้อความ' : metric ? metric.name : 'องค์ประกอบ');
    let layout = rect;
    if (!editingId && !rectTouched) {
      const bottom = widgets.reduce((max, w) => Math.max(max, w.layout.y + w.layout.h), 0);
      layout = {
        ...rect,
        x: 2,
        y: clamp(bottom + 2, 0, 100 - rect.h),
      };
    }
    layout = {
      x: clamp(layout.x, 0, 100 - MIN_W),
      y: clamp(layout.y, 0, 100 - MIN_H),
      w: clamp(layout.w, MIN_W, 100 - clamp(layout.x, 0, 100 - MIN_W)),
      h: clamp(layout.h, MIN_H, 100 - clamp(layout.y, 0, 100 - MIN_H)),
    };
    const draft: Widget = {
      id: editingId ?? newId(),
      kind,
      layout,
      title: finalTitle,
      metricId,
      unitId,
      from,
      to,
      compare,
      text,
      unitIds: MULTI_UNIT_KINDS.includes(kind) ? unitIds : undefined,
      metricIds: kind === 'multiline' ? metricIds : undefined,
      denomId: kind === 'rate' ? denomId : undefined,
      accent: widgetAccent || undefined,
    };
    setWidgets((prev) => (editingId ? prev.map((w) => (w.id === editingId ? draft : w)) : [...prev, draft]));
    setSelectedId(draft.id);
    setFormError('');
    if (!editingId) {
      setTitle('');
      setText('');
      setWidgetAccent('');
    }
    setEditingId(null);
  };

  const beginInteraction = (
    e: ReactPointerEvent<HTMLElement>,
    w: Widget,
    mode: Interaction['mode'],
    dir: HandleDir | '' = '',
  ) => {
    if (mode === 'move' && (e.target as HTMLElement).closest('button')) return;
    const canvas = (e.currentTarget as HTMLElement).closest('.paper-canvas') as HTMLElement | null;
    if (!canvas) return;
    e.preventDefault();
    e.stopPropagation();
    const r = canvas.getBoundingClientRect();
    setSelectedId(w.id);
    setInteraction({
      id: w.id,
      mode,
      dir,
      startX: e.clientX,
      startY: e.clientY,
      start: { ...w.layout },
      cw: r.width || 1,
      ch: r.height || 1,
    });
  };

  const remove = (id: string) => {
    setWidgets((prev) => prev.filter((w) => w.id !== id));
    if (editingId === id) setEditingId(null);
    if (selectedId === id) setSelectedId(null);
  };

  const moveLayer = (id: string, dir: -1 | 1) => {
    setWidgets((prev) => {
      const i = prev.findIndex((w) => w.id === id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= prev.length) return prev;
      const next = [...prev];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  };

  const alignSelected = (mode: AlignMode) => {
    if (!selectedId) {
      showToast('เลือกองค์ประกอบก่อนจัดแนว');
      return;
    }
    setWidgets((prev) =>
      prev.map((w) => {
        if (w.id !== selectedId) return w;
        const b = alignBox(w.layout, mode);
        return { ...w, layout: { x: b.x, y: b.y, w: b.w, h: b.h } };
      }),
    );
  };

  const duplicate = (w: Widget) => {
    const id = newId();
    const layout = {
      x: clamp(round(w.layout.x + 2), 0, 100 - w.layout.w),
      y: clamp(round(w.layout.y + 2), 0, 100 - w.layout.h),
      w: w.layout.w,
      h: w.layout.h,
    };
    setWidgets((prev) => {
      const i = prev.findIndex((x) => x.id === w.id);
      const next = [...prev];
      next.splice(i + 1, 0, { ...w, id, layout });
      return next;
    });
    setSelectedId(id);
  };

  const paintSelected = (value: string) => {
    if (!selectedId) return;
    setWidgets((prev) =>
      prev.map((w) => (w.id === selectedId ? { ...w, accent: value || undefined } : w)),
    );
  };

  useEffect(() => {
    if (!selectedId) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      const step = e.shiftKey ? 2 : 0.5;
      const moves: Record<string, [number, number]> = {
        ArrowLeft: [-step, 0],
        ArrowRight: [step, 0],
        ArrowUp: [0, -step],
        ArrowDown: [0, step],
      };
      const move = moves[e.key];
      if (move) {
        e.preventDefault();
        const [dx, dy] = move;
        setWidgets((prev) =>
          prev.map((w) => {
            if (w.id !== selectedId) return w;
            return {
              ...w,
              layout: {
                ...w.layout,
                x: clamp(round(w.layout.x + dx), 0, 100 - w.layout.w),
                y: clamp(round(w.layout.y + dy), 0, 100 - w.layout.h),
              },
            };
          }),
        );
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        setWidgets((prev) => prev.filter((w) => w.id !== selectedId));
        setEditingId(null);
        setSelectedId(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, activePageId]);

  const clearPageSelection = () => {
    setSelectedId(null);
    setEditingId(null);
    setInteraction(null);
  };

  const switchPage = (id: string) => {
    if (id === activePageId) return;
    setActivePageId(id);
    clearPageSelection();
  };

  const addPage = () => {
    const id = newPageId();
    const name = nextPageName(pages);
    setPages((prev) => [...prev, { id, name, widgets: [] }]);
    setActivePageId(id);
    clearPageSelection();
    showToast('เพิ่มหน้ากระดาษใหม่แล้ว — เพิ่มองค์ประกอบได้เลย');
  };

  const addTemplatePage = (templateId: string) => {
    const tpl = LAYOUT_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) return;
    const id = newPageId();
    const widgets = presetLayout(tpl.build(), page.orientation, page.paper === 'A5', arrangeMode);
    setPages((prev) => [...prev, { id, name: tpl.name, widgets }]);
    setActivePageId(id);
    clearPageSelection();
    showToast(`เพิ่มหน้า “${tpl.name}” แล้ว — ${tpl.hint}`);
  };

  const removePage = () => {
    if (pages.length <= 1) return;
    if (!window.confirm(`ลบ “${activePage.name}” และองค์ประกอบทั้งหมดในหน้านี้?`)) return;
    const index = pages.findIndex((p) => p.id === activePageId);
    const next = pages.filter((p) => p.id !== activePageId);
    setPages(next);
    setActivePageId(next[Math.min(index, next.length - 1)].id);
    clearPageSelection();
    showToast('ลบหน้ากระดาษแล้ว');
  };

  const resetAll = () => {
    const firstPage: BuilderPage = { id: 'page-1', name: 'หน้า 1', widgets: defaultWidgets() };
    setPages([firstPage]);
    setActivePageId(firstPage.id);
    setPage(DEFAULT_PAGE);
    clearPageSelection();
    setFormError('');
    window.setTimeout(fitWidth, 0);
  };

  const adoptSharedLayout = () => {
    if (!sharedMode) return;
    if (!window.confirm('บันทึกแดชบอร์ดที่แชร์มาทับข้อมูลในเครื่องนี้หรือไม่?')) return;
    try {
      persistBuilder(pages, activePageId, page);
      setSaveError(false);
    } catch {
      setSaveError(true);
      showToast('บันทึกไม่สำเร็จ — ยังไม่ทับข้อมูลเดิมในเครื่อง');
      return;
    }
    const url = new URL(window.location.href);
    url.searchParams.delete('layout');
    url.searchParams.delete('print');
    window.history.replaceState(null, '', url);
    setSharedMode(false);
    setSaved(true);
    showToast('บันทึกแดชบอร์ดจากลิงก์ลงเครื่องนี้แล้ว');
  };

  const discardSharedLayout = () => {
    const url = new URL(window.location.href);
    url.searchParams.delete('layout');
    url.searchParams.delete('print');
    window.location.replace(url.toString());
  };

  const buildShareUrl = (withPrint: boolean) => {
    const url = new URL(window.location.href);
    url.search = '';
    url.searchParams.set('page', 'builder');
    url.searchParams.set('layout', encodeLayout(pages, page, activePageId));
    if (withPrint) url.searchParams.set('print', '1');
    return url.toString();
  };

  const copyLink = async (withPrint: boolean) => {
    const url = buildShareUrl(withPrint);
    try {
      await navigator.clipboard.writeText(url);
      setToast(
        withPrint
          ? 'คัดลอกลิงก์สั่งพิมพ์แล้ว — เปิดลิงก์จะเข้าสู่หน้าพิมพ์ทันที'
          : 'คัดลอกลิงก์แชร์แล้ว — ผู้อื่นเปิดแล้วเห็นเลย์เอาต์เดียวกัน',
      );
    } catch {
      window.prompt('คัดลอกลิงก์นี้เพื่อส่งต่อ', url);
      return;
    }
    window.setTimeout(() => setToast(''), 3200);
  };

  return (
    <div className="page builder-page">
      <div className="page-head">
        <div>
          <p className="eyebrow">SELF-SERVICE DASHBOARD</p>
          <h1>จัดเรียงแดชบอร์ด</h1>
          <p className="lead">
            ลากการ์ดวางที่ใดก็ได้บนกระดาษ ลากมุมเพื่อย่อ/ขยายอิสระเหมือนทำเอกสาร Word
            แล้วพิมพ์ บันทึก PDF หรือแชร์เลย์เอาต์ให้ผู้อื่น
          </p>
        </div>
        <div className="page-actions">
          <span className={`save-pill${saved ? ' on' : ''}${saveError ? ' error' : ''}`}>
            <Icon name={saveError ? 'alert' : saved ? 'check' : 'file'} size={14} />
            {sharedMode
              ? 'ลิงก์แชร์ · ยังไม่บันทึกทับ'
              : saveError
                ? 'บันทึกไม่สำเร็จ — พื้นที่เก็บข้อมูลอาจเต็ม'
                : saved
                  ? 'บันทึกอัตโนมัติแล้ว'
                  : 'บันทึกในเบราว์เซอร์นี้'}
          </span>
          <button type="button" className="btn" onClick={resetAll}>คืนค่าเริ่มต้น</button>
        </div>
      </div>

      {sharedMode ? (
        <div className="share-banner" role="status">
          <div className="share-banner-copy">
            <Icon name="alert" size={18} />
            <div>
              <strong>กำลังเปิดแดชบอร์ดจากลิงก์แชร์</strong>
              <span>
                แก้ไขและพิมพ์ได้ตามปกติ แต่จะยังไม่บันทึกทับข้อมูลในเครื่องของคุณ
                จนกว่าจะกด “บันทึกทับข้อมูลในเครื่อง”
              </span>
            </div>
          </div>
          <div className="share-banner-actions">
            <button type="button" className="btn small" onClick={discardSharedLayout}>
              กลับไปแดชบอร์ดของฉัน
            </button>
            <button type="button" className="btn small primary" onClick={adoptSharedLayout}>
              บันทึกทับข้อมูลในเครื่อง
            </button>
          </div>
        </div>
      ) : null}

      <div className="builder-layout">
        <aside className="builder-side">
          {selectedWidget && editingId !== selectedWidget.id ? (
            <div className="quick-color">
              <div className="quick-color-head">
                <span>สีขององค์ประกอบที่เลือก</span>
                <div className="quick-color-title">
                  <b title={selectedWidget.title}>{selectedWidget.title}</b>
                  <button
                    type="button"
                    className="icon-btn"
                    title="ปิดตัวเลือกสี"
                    aria-label="ปิดตัวเลือกสี"
                    onClick={() => setSelectedId(null)}
                  >
                    ×
                  </button>
                </div>
              </div>
              <div className="accent-row" role="radiogroup" aria-label="สีขององค์ประกอบที่เลือก">
                <button
                  type="button"
                  role="radio"
                  aria-checked={!selectedWidget.accent}
                  aria-label="ใช้สีตามสไตล์"
                  title="ใช้สีตามสไตล์"
                  className={`accent-chip auto${!selectedWidget.accent ? ' active' : ''}`}
                  onClick={() => paintSelected('')}
                >
                  ตามสไตล์
                </button>
                {ACCENT_PRESETS.map((a) => (
                  <button
                    key={a.value}
                    type="button"
                    role="radio"
                    aria-checked={selectedWidget.accent === a.value}
                    aria-label={a.label}
                    title={a.label}
                    className={`accent-chip${selectedWidget.accent === a.value ? ' active' : ''}`}
                    onClick={() => paintSelected(a.value)}
                  >
                    <i style={{ background: a.value }} />
                  </button>
                ))}
                <label className="accent-custom" title="เลือกสีเอง">
                  <input
                    type="color"
                    value={selectedWidget.accent || '#374151'}
                    onChange={(e) => paintSelected(e.target.value)}
                    aria-label="เลือกสีขององค์ประกอบเอง"
                  />
                  <span>สีเอง</span>
                </label>
              </div>
            </div>
          ) : null}

          <div className="builder-side-head">
            <h2>{editingId ? 'แก้ไของค์ประกอบ' : 'เพิ่มองค์ประกอบ'}</h2>
            <span>{editingId ? 'บันทึกแล้วจะอัปเดตการ์ดเดิม' : `${pages.length} หน้า · ${widgets.length} องค์ประกอบในหน้านี้`}</span>
          </div>

          <label className="field">
            <span>ประเภทองค์ประกอบ</span>
            <select
              value={kind}
              onChange={(e) => {
                const next = e.target.value as Kind;
                resetForm(next);
              }}
            >
              {(Object.keys(KIND_LABEL) as Kind[]).map((k) => (
                <option key={k} value={k}>{KIND_LABEL[k]}</option>
              ))}
            </select>
          </label>

          {kind === 'text' ? (
            <>
              <label className="field">
                <span>หัวข้อ</span>
                <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="เช่น ข้อสังเกตประจำเดือน" />
              </label>
              <label className="field">
                <span>เนื้อหา (ขึ้นบรรทัดใหม่ได้)</span>
                <textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} />
              </label>
            </>
          ) : (
            <>
              {kind !== 'bar' && kind !== 'stacked' && kind !== 'heatmap' && kind !== 'gauge' && kind !== 'donut' && kind !== 'rate' && kind !== 'rates' ? (
                <label className="field">
                  <span>หน่วยงาน</span>
                  <select
                    value={unitId}
                    onChange={(e) => {
                      const nextUnit = e.target.value;
                      setUnitId(nextUnit);
                      const opts = metricsForUnit(nextUnit, role);
                      if (!opts.some((m: Metric) => m.id === metricId)) {
                        setMetricId((opts[0] ?? DATA.metrics[0]).id);
                      }
                    }}
                  >
                    {DATA.units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                  </select>
                </label>
              ) : null}

              {kind === 'multiline' ? (
                <label className="field">
                  <span>ตัวชี้วัด (เลือกหลายรายการ ค้าง Ctrl/⌘)</span>
                  <select
                    multiple
                    size={6}
                    value={metricIds}
                    onChange={(e) => {
                      const next = Array.from(e.target.selectedOptions, (o) => o.value);
                      setMetricIds(next.length ? next : [metricId]);
                      if (next[0]) setMetricId(next[0]);
                    }}
                  >
                    {Object.keys(DATA.categories)
                      .filter((id) => id !== 'quality' || role === 'data')
                      .map((cat) => {
                        const opts = everyMetric.filter((m) => m.category === cat);
                        if (!opts.length) return null;
                        return (
                          <optgroup key={cat} label={categoryLabel(cat)}>
                            {opts.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                          </optgroup>
                        );
                      })}
                  </select>
                </label>
              ) : null}

              {kind !== 'stacked' && kind !== 'heatmap' && kind !== 'gauge' && kind !== 'multiline' && kind !== 'rates' ? (
              <label className="field">
                <span>ตัวชี้วัด</span>
                <select value={metricId} onChange={(e) => setMetricId(e.target.value)}>
                  {metricOptions.length === 0 ? (
                    <option value="">— ไม่มีตัวชี้วัดที่ใช้ได้ —</option>
                  ) : (
                    Object.keys(DATA.categories)
                      .filter((id) => id !== 'quality' || role === 'data')
                      .map((cat) => {
                        const opts = metricOptions.filter((m) => m.category === cat);
                        if (!opts.length) return null;
                        return (
                          <optgroup key={cat} label={categoryLabel(cat)}>
                            {opts.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                          </optgroup>
                        );
                      }                    )
                  )}
                </select>
              </label>
              ) : null}

              {kind === 'donut' || kind === 'rate' || kind === 'multiline' ? (
                <div className="field">
                  <span>หน่วยงาน (เลือกได้หลายรายการ)</span>
                  <div className="chips">
                    {DATA.units.map((u) => (
                      <button
                        type="button"
                        key={u.id}
                        className={`chip${unitIds.includes(u.id) ? ' active' : ''}`}
                        aria-pressed={unitIds.includes(u.id)}
                        onClick={() =>
                          setUnitIds((prev) => (prev.includes(u.id) ? prev.filter((x) => x !== u.id) : [...prev, u.id]))
                        }
                      >
                        {u.short}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              {kind === 'rate' ? (
                <label className="field">
                  <span>ตัวหาร (ตัวชี้วัดของแต่ละหน่วยงาน)</span>
                  <select value={denomId} onChange={(e) => setDenomId(e.target.value)}>
                    {everyMetric.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </select>
                </label>
              ) : null}

              {kind === 'donut' || kind === 'rate' || kind === 'kpi' || kind === 'bar' || kind === 'gauge' ? (
                <label className="field">
                  <span>เดือนที่แสดง</span>
                  <select value={to} onChange={(e) => setTo(e.target.value)}>
                    {periodOptions()}
                  </select>
                </label>
              ) : (
                <div className="field-row">
                  <label className="field">
                    <span>ตั้งแต่</span>
                    <select value={from} onChange={(e) => { setFrom(e.target.value); if (e.target.value > to) setTo(e.target.value); }}>
                      {periodOptions()}
                    </select>
                  </label>
                  <label className="field">
                    <span>ถึง</span>
                    <select value={to} onChange={(e) => { setTo(e.target.value); if (e.target.value < from) setFrom(e.target.value); }}>
                      {periodOptions()}
                    </select>
                  </label>
                </div>
              )}

              <label className="field">
                <span>ชื่อที่แสดง (ไม่บังคับ)</span>
                <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={kind === 'stacked' || kind === 'heatmap' ? 'วันนอนรายหอผู้ป่วย' : kind === 'gauge' ? 'อัตราสำคัญ' : METRIC_MAP.get(metricId)?.name ?? ''} />
              </label>

              {kind === 'stacked' || kind === 'heatmap' ? (
                <p className="builder-hint mini">แสดงวันนอนของ W.5, W.6, NS, ICU และ W.4 จากชุดข้อมูลกลาง · คลิกแท่ง/ช่องเพื่อเปิดตารางข้อมูล</p>
              ) : null}
              {kind === 'gauge' ? (
                <p className="builder-hint mini">แสดง ER admit rate, OPD 1 admit rate และสัดส่วนวันนอน ICU ของเดือนที่เลือก</p>
              ) : null}

              {kind === 'trend' || kind === 'grouped' ? (
                <label className="check-inline builder-check">
                  <input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} />
                  {kind === 'grouped' ? 'แสดงแท่งเทียบปีก่อน' : 'แสดงเส้นเทียบปีก่อน'}
                </label>
              ) : null}
            </>
          )}

          <div className="field">
            <span>สีเน้นขององค์ประกอบ</span>
            <div className="accent-row" role="radiogroup" aria-label="เลือกสีเน้นขององค์ประกอบ">
              <button
                type="button"
                role="radio"
                aria-checked={!widgetAccent}
                aria-label="ใช้สีตามสไตล์"
                title="ใช้สีตามสไตล์ของหน้า"
                className={`accent-chip auto${!widgetAccent ? ' active' : ''}`}
                onClick={() => setWidgetAccent('')}
              >
                ตามสไตล์
              </button>
              {ACCENT_PRESETS.map((a) => (
                <button
                  key={a.value}
                  type="button"
                  role="radio"
                  aria-checked={widgetAccent === a.value}
                  aria-label={a.label}
                  title={a.label}
                  className={`accent-chip${widgetAccent === a.value ? ' active' : ''}`}
                  onClick={() => setWidgetAccent(a.value)}
                >
                  <i style={{ background: a.value }} />
                </button>
              ))}
              <label className="accent-custom" title="เลือกสีเอง">
                <input
                  type="color"
                  value={widgetAccent || '#374151'}
                  onChange={(e) => setWidgetAccent(e.target.value)}
                  aria-label="เลือกสีเน้นขององค์ประกอบเอง"
                />
                <span>สีเอง</span>
              </label>
            </div>
            <small className="field-hint">มีผลเฉพาะองค์ประกอบนี้ · เว้นว่างเพื่อใช้สีตามสไตล์ของหน้า</small>
          </div>

          <div className="builder-divider" />
          <div className="builder-side-head">
            <h2>ตำแหน่งและขนาด</h2>
            <span>ลากบนกระดาษ หรือกรอกตัวเลขก็ได้</span>
          </div>
          <div className="field-row">
            <label className="field">
              <span>X (%)</span>
              <input type="number" min={0} max={100} step={1} value={rect.x} onChange={(e) => updateRect({ x: Number(e.target.value) })} />
            </label>
            <label className="field">
              <span>Y (%)</span>
              <input type="number" min={0} max={100} step={1} value={rect.y} onChange={(e) => updateRect({ y: Number(e.target.value) })} />
            </label>
          </div>
          <div className="field-row">
            <label className="field">
              <span>กว้าง (%)</span>
              <input type="number" min={MIN_W} max={100} step={1} value={rect.w} onChange={(e) => updateRect({ w: Number(e.target.value) })} />
            </label>
            <label className="field">
              <span>สูง (%)</span>
              <input type="number" min={MIN_H} max={100} step={1} value={rect.h} onChange={(e) => updateRect({ h: Number(e.target.value) })} />
            </label>
          </div>
          <p className="builder-hint mini">ลากหัวการ์ดเพื่อย้าย · ลากจุดมุม/ขอบเพื่อปรับขนาด · กด Esc เพื่อยกเลิกการเลือก</p>

          {formError ? <p className="form-error">{formError}</p> : null}

          <div className="builder-form-actions">
            <button type="button" className="btn primary" onClick={submit}>
              {editingId ? 'บันทึกการแก้ไข' : 'เพิ่มลงแดชบอร์ด'}
            </button>
            {editingId ? (
              <button type="button" className="btn" onClick={() => { setEditingId(null); setFormError(''); }}>ยกเลิก</button>
            ) : null}
          </div>

          <p className="builder-hint">
            ข้อมูลทุกองค์ประกอบดึงจากชุดข้อมูลกลางชุดเดียวกับหน้าแดชบอร์ด (นำเข้า {META.dataVersion})
            ไม่มีการคัดลอกตัวเลขด้วยมือ
          </p>

          <div className="builder-divider" />
          <div className="builder-side-head">
            <h2>หน้ากระดาษ</h2>
            <span>ใช้กับการพิมพ์และ PDF</span>
          </div>

          <div className="field-row">
            <label className="field">
              <span>ขนาดกระดาษ</span>
              <select value={page.paper} onChange={(e) => changePaper(e.target.value as PageSettings['paper'])}>
                <option value="A4">A4</option>
                <option value="A3">A3</option>
                <option value="A5">A5</option>
                <option value="Letter">Letter</option>
              </select>
            </label>
            <label className="field">
              <span>แนวกระดาษ</span>
              <select value={page.orientation} onChange={(e) => changeOrientation(e.target.value as PageSettings['orientation'])}>
                <option value="landscape">แนวนอน</option>
                <option value="portrait">แนวตั้ง</option>
              </select>
            </label>
          </div>

          <label className="field">
            <span>ระยะขอบ</span>
            <select value={page.margin} onChange={(e) => setPage((p) => ({ ...p, margin: e.target.value as PageSettings['margin'] }))}>
              <option value="narrow">แคบ 8 มม.</option>
              <option value="normal">ปกติ 14 มม.</option>
              <option value="wide">กว้าง 22 มม.</option>
            </select>
          </label>

          <div className="field">
            <span>สไตล์แดชบอร์ด</span>
            <div className="style-swatches" role="radiogroup" aria-label="เลือกสไตล์แดชบอร์ด">
              {DASH_STYLES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  role="radio"
                  aria-checked={page.style === s.id}
                  title={`${s.label} — ${s.hint}`}
                  data-id={s.id}
                  className={`style-swatch${page.style === s.id ? ' active' : ''}`}
                  onClick={() => setPage((p) => ({ ...p, style: s.id }))}
                >
                  <span className="swatch-paper" style={{ background: s.swatch[0] }}>
                    <span className="swatch-bar" style={{ background: s.swatch[1] }} />
                  </span>
                  <small>{s.label}</small>
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <span>สีเน้น</span>
            <div className="accent-row" role="radiogroup" aria-label="เลือกสีเน้นของแดชบอร์ด">
              <button
                type="button"
                role="radio"
                aria-checked={!page.accent}
                aria-label="ใช้สีตามสไตล์"
                title="ใช้สีตามสไตล์"
                className={`accent-chip auto${!page.accent ? ' active' : ''}`}
                onClick={() => setPage((p) => ({ ...p, accent: '' }))}
              >
                ตามสไตล์
              </button>
              {ACCENT_PRESETS.map((a) => (
                <button
                  key={a.value}
                  type="button"
                  role="radio"
                  aria-checked={page.accent === a.value}
                  aria-label={a.label}
                  title={a.label}
                  className={`accent-chip${page.accent === a.value ? ' active' : ''}`}
                  onClick={() => setPage((p) => ({ ...p, accent: a.value }))}
                >
                  <i style={{ background: a.value }} />
                </button>
              ))}
              <label className="accent-custom" title="เลือกสีเอง">
                <input
                  type="color"
                  value={page.accent || '#374151'}
                  onChange={(e) => setPage((p) => ({ ...p, accent: e.target.value }))}
                  aria-label="เลือกสีเน้นเอง"
                />
                <span>สีเอง</span>
              </label>
            </div>
            <small className="field-hint">สไตล์เป็นขาวดำ · สีที่เลือกจะทับสีสไตล์ จนกว่าจะกด “ตามสไตล์”</small>
          </div>

          <div className="builder-checks">
            <div className="settings-group">
              <label className="switch-row">
                <span className="switch-copy">
                  <b>แสดงหัวกระดาษ</b>
                  <span>ชื่อรายงาน ช่วงข้อมูล และหน่วยงาน</span>
                </span>
                <input
                  type="checkbox"
                  checked={page.header}
                  onChange={(e) => setPage((p) => ({ ...p, header: e.target.checked }))}
                />
                <span className="switch-track" aria-hidden="true" />
              </label>
              {page.header ? (
                <div className="editor-block">
                  <label className="field">
                    <span>ชื่อหัวกระดาษ</span>
                    <input value={page.title} onChange={(e) => setPage((p) => ({ ...p, title: e.target.value }))} />
                  </label>
                  <label className="field">
                    <span>บรรทัดรอง</span>
                    <textarea
                      rows={2}
                      value={page.subtitle}
                      placeholder={'ขึ้นบรรทัดใหม่ได้ เช่น\nฝ่ายการพยาบาล · โรงพยาบาล…'}
                      onChange={(e) => setPage((p) => ({ ...p, subtitle: e.target.value }))}
                    />
                  </label>
                  <div className="field inline-field">
                    <span>จัดวาง</span>
                    <div className="chips">
                      {([
                        ['left', 'ซ้าย'],
                        ['center', 'กลาง'],
                        ['right', 'ขวา'],
                      ] as const).map(([id, label]) => (
                        <button
                          key={id}
                          type="button"
                          className={`chip${page.headerAlign === id ? ' active' : ''}`}
                          aria-pressed={page.headerAlign === id}
                          onClick={() => setPage((p) => ({ ...p, headerAlign: id }))}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <label className="field">
                    <span>ข้อมูลมุมขวา</span>
                    <textarea
                      rows={2}
                      value={page.meta}
                      placeholder={'เว้นว่าง = อัตโนมัติ\nช่วงข้อมูล · รุ่นข้อมูล · เลขหน้า'}
                      onChange={(e) => setPage((p) => ({ ...p, meta: e.target.value }))}
                    />
                  </label>
                </div>
              ) : null}
            </div>

            <div className="settings-group">
              <label className="switch-row">
                <span className="switch-copy">
                  <b>แสดงท้ายกระดาษ</b>
                  <span>ที่มา หน่วยงาน และรุ่นข้อมูล</span>
                </span>
                <input
                  type="checkbox"
                  checked={page.footer}
                  onChange={(e) => setPage((p) => ({ ...p, footer: e.target.checked }))}
                />
                <span className="switch-track" aria-hidden="true" />
              </label>
              {page.footer ? (
                <div className="editor-block">
                  <label className="field">
                    <span>ข้อความซ้าย</span>
                    <textarea
                      rows={2}
                      value={page.footerLeft}
                      placeholder={`เว้นว่าง = อัตโนมัติ\nที่มา: ${META.sourceFile}`}
                      onChange={(e) => setPage((p) => ({ ...p, footerLeft: e.target.value }))}
                    />
                  </label>
                  <label className="field">
                    <span>ข้อความขวา</span>
                    <textarea
                      rows={2}
                      value={page.footerRight}
                      placeholder={`เว้นว่าง = อัตโนมัติ\n${META.department} · ${META.dataVersion} · ข้อมูลรวมระดับเดือน/หน่วยงาน`}
                      onChange={(e) => setPage((p) => ({ ...p, footerRight: e.target.value }))}
                    />
                  </label>
                </div>
              ) : null}
            </div>
          </div>
        </aside>

        <section className="builder-canvas">
          <div className="builder-canvas-head">
            <div>
              <h2>แดชบอร์ดของฉัน</h2>
              <span>
                {pages.length} หน้า · {widgets.length} องค์ประกอบในหน้านี้ ·{' '}
                {role === 'data' ? 'เห็นทุกหมวด' : 'ซ่อนหมวดคุณภาพ'} · {page.paper}{' '}
                {page.orientation === 'landscape' ? 'แนวนอน' : 'แนวตั้ง'}
              </span>
            </div>
            <div className="builder-actions">
              <button type="button" className="btn small" onClick={() => copyLink(false)}>คัดลอกลิงก์แชร์</button>
              <button type="button" className="btn small" onClick={() => copyLink(true)}>ลิงก์สั่งพิมพ์</button>
              <button type="button" className="btn small primary" onClick={printNow}>พิมพ์ / บันทึก PDF</button>
            </div>
          </div>

          <div className="page-tabs" role="tablist" aria-label="หน้ากระดาษ">
            {pages.map((p) => (
              <button
                key={p.id}
                type="button"
                role="tab"
                aria-selected={p.id === activePageId}
                className={`page-tab${p.id === activePageId ? ' active' : ''}`}
                onClick={() => switchPage(p.id)}
              >
                <span>{p.name}</span>
                <small>{p.widgets.length} การ์ด</small>
              </button>
            ))}
            <button type="button" className="btn small page-add" onClick={addPage}>+ เพิ่มหน้า</button>
            <label className="template-picker">
              <span>+ หน้าจากเทมเพลต</span>
              <select
                value=""
                onChange={(e) => {
                  if (e.target.value) addTemplatePage(e.target.value);
                }}
                aria-label="เลือกเทมเพลตหน้า"
              >
                <option value="">เลือกเทมเพลต…</option>
                {LAYOUT_TEMPLATES.map((t) => (
                  <option key={t.id} value={t.id} title={t.hint}>{t.name}</option>
                ))}
              </select>
            </label>
            {pages.length > 1 ? (
              <button type="button" className="btn small" onClick={removePage}>ลบหน้านี้</button>
            ) : null}
          </div>

          <div className="paper-tools">
            <div className="zoom-group">
              <button type="button" className="icon-btn" onClick={() => setZoom((z) => clamp(round(z - 0.1), 0.35, 2))} aria-label="ย่อ">−</button>
              <span>{Math.round(zoom * 100)}%</span>
              <button type="button" className="icon-btn" onClick={() => setZoom((z) => clamp(round(z + 0.1), 0.35, 2))} aria-label="ขยาย">+</button>
            </div>
            <button type="button" className="btn small" onClick={fitWidth}>พอดีความกว้าง</button>
            <button type="button" className="btn small" onClick={() => setZoom(1)}>100%</button>
            <label className="template-picker">
              <span>รูปแบบจัดวาง</span>
              <select value={arrangeMode} onChange={(e) => setArrangeMode(e.target.value as ArrangeMode)} aria-label="รูปแบบการจัดวาง">
                {(Object.keys(ARRANGE_LABEL) as ArrangeMode[]).map((m) => (
                  <option key={m} value={m}>{ARRANGE_LABEL[m]}</option>
                ))}
              </select>
            </label>
            <button type="button" className="btn small" onClick={arrangePage}>จัดหน้าให้พอดี</button>
            <span className="paper-tools-hint">ลากหัวการ์ด = ย้าย · ลากมุม = ปรับขนาด · ลูกศร = ขยับ 0.5% (Shift = 2%) · Alt = ปิดช่วยจัดแนวชั่วคราว</span>
          </div>

          <div className="align-bar" role="toolbar" aria-label="จัดแนวองค์ประกอบที่เลือก">
            <span className="align-label">จัดแนว{selectedId ? 'องค์ประกอบที่เลือก' : ' (เลือกการ์ดก่อน)'}</span>
            {ALIGN_BUTTONS.map((b) => (
              <button
                key={b.mode}
                type="button"
                className={`btn small align-btn${b.mode === 'center' ? ' strong' : ''}`}
                disabled={!selectedId}
                onClick={() => alignSelected(b.mode)}
              >
                {b.label}
              </button>
            ))}
            <label className="check-inline align-snap">
              <input type="checkbox" checked={snapOn} onChange={(e) => setSnapOn(e.target.checked)} />
              ช่วยจัดแนวอัตโนมัติ
            </label>
          </div>

          <style>{`@page { size: ${page.paper} ${page.orientation}; margin: 0; }`}</style>

          <div className="paper-shell" ref={shellRef}>
            <div className="paper-zoom" style={{ zoom } as CSSProperties}>
              {pages.map((p, pageIndex) => (
              <div
                key={p.id}
                className={`paper${p.id === activePageId ? ' is-active' : ''}`}
                data-paper={page.paper}
                data-style={page.style}
                style={paperStyle}
              >
                {page.header ? (
                  <header className="paper-head" data-align={page.headerAlign}>
                    <div className="paper-head-main">
                      <div
                        className="paper-title paper-edit"
                        contentEditable
                        suppressContentEditableWarning
                        spellCheck={false}
                        role="textbox"
                        aria-label="ชื่อหัวกระดาษ"
                        title="คลิกเพื่อแก้ไขหัวกระดาษ"
                        onBlur={(e) => {
                          const v = e.currentTarget.innerText.trim();
                          setPage((s) => ({ ...s, title: v }));
                        }}
                      >
                        {page.title || DEFAULT_PAGE.title}
                      </div>
                      <div
                        className="paper-sub paper-edit"
                        contentEditable
                        suppressContentEditableWarning
                        spellCheck={false}
                        role="textbox"
                        aria-label="บรรทัดรองหัวกระดาษ"
                        aria-multiline="true"
                        title="คลิกเพื่อแก้ไขบรรทัดรอง"
                        onBlur={(e) => {
                          const v = e.currentTarget.innerText.replace(/\n{3,}/g, '\n\n').trim();
                          setPage((s) => ({ ...s, subtitle: v }));
                        }}
                      >
                        {page.subtitle}
                      </div>
                    </div>
                    <div
                      className="paper-meta paper-edit"
                      contentEditable
                      suppressContentEditableWarning
                      spellCheck={false}
                      role="textbox"
                      aria-label="ข้อมูลมุมขวาของหัวกระดาษ"
                      aria-multiline="true"
                      title="คลิกเพื่อแก้ไขข้อมูลหัวกระดาษ"
                      onBlur={(e) => {
                        const v = e.currentTarget.innerText.replace(/\n{3,}/g, '\n\n').trim();
                        const auto = `${periodLabel(MONTHLY_2026[0])} – ${periodLabel(MONTHLY_2026[MONTHLY_2026.length - 1])}\n${META.dataVersion} · ${page.paper} ${page.orientation === 'landscape' ? 'แนวนอน' : 'แนวตั้ง'}\nหน้า ${pageIndex + 1}/${pages.length}`;
                        setPage((s) => ({ ...s, meta: v === auto ? '' : v }));
                      }}
                    >
                      {page.meta.trim()
                        ? page.meta
                        : `${periodLabel(MONTHLY_2026[0])} – ${periodLabel(MONTHLY_2026[MONTHLY_2026.length - 1])}\n${META.dataVersion} · ${page.paper} ${page.orientation === 'landscape' ? 'แนวนอน' : 'แนวตั้ง'}\nหน้า ${pageIndex + 1}/${pages.length}`}
                    </div>
                  </header>
                ) : null}

                <div
                  className="paper-canvas"
                  onPointerDown={(e) => {
                    if (e.target === e.currentTarget) setSelectedId(null);
                  }}
                >
                  <div className="paper-axis axis-v" aria-hidden="true" />
                  <div className="paper-axis axis-h" aria-hidden="true" />
                  {p.id === activePageId
                    ? [...guides.x.map((x) => (
                        <div key={`gx-${x}`} className="snap-guide v" style={{ left: `${x}%` }} aria-hidden="true" />
                      )), ...guides.y.map((y) => (
                        <div key={`gy-${y}`} className="snap-guide h" style={{ top: `${y}%` }} aria-hidden="true" />
                      ))]
                    : null}

                  {p.widgets.length === 0 ? (
                    <div className="empty-canvas">
                      <Icon name="chart" size={28} />
                      <strong>หน้านี้ยังไม่มีองค์ประกอบ</strong>
                      <span>เลือกประเภทและตัวชี้วัดจากด้านซ้าย แล้วกด “เพิ่มลงแดชบอร์ด”</span>
                    </div>
                  ) : null}

                  {p.widgets.map((w) => {
                    const meta = METRIC_MAP.get(w.metricId);
                    const wUnit = DATA.units.find((u) => u.id === w.unitId);
                    const locked = meta ? !canViewMetric(role, meta) : false;
                    const selected = selectedId === w.id;
                    return (
                      <article
                        key={w.id}
                        className={`panel builder-widget free${selected ? ' selected' : ''}${interaction?.id === w.id ? ' interacting' : ''}`}
                        style={{
                          left: `${w.layout.x}%`,
                          top: `${w.layout.y}%`,
                          width: `${w.layout.w}%`,
                          height: `${w.layout.h}%`,
                          ...(w.accent
                            ? {
                                '--w-accent': w.accent,
                                '--w-tool': w.accent,
                                '--w-head-fg': w.accent,
                                '--w-head-bg': tint(w.accent, 0.92),
                                '--w-border': tint(w.accent, 0.72),
                              }
                            : {}),
                        }}
                        onPointerDown={() => setSelectedId(w.id)}
                      >
                        <header
                          className="widget-head"
                          onPointerDown={(e) => beginInteraction(e, w, 'move')}
                          title="ลากเพื่อย้าย"
                        >
                          <span className="widget-grip" aria-hidden="true">⋮⋮</span>
                          <div className="widget-title">
                            <b>{w.title}</b>
                            <span>
                              {w.kind === 'text'
                                ? 'ข้อความอิสระ'
                                : w.kind === 'stacked' || w.kind === 'heatmap'
                                  ? 'วันนอนหลายหอผู้ป่วย'
                                  : w.kind === 'rates'
                                    ? 'อัตราจากตัวตั้ง ÷ ตัวหาร'
                                  : w.kind === 'gauge'
                                    ? 'อัตราสำคัญ 3 ตัว'
                                    : `${meta?.name ?? 'ตัวชี้วัด'} · ${w.kind === 'bar' ? 'หลายหน่วยงาน' : wUnit?.short ?? ''}`}
                            </span>
                          </div>
                          <div className="widget-tools">
                            {w.kind === 'kpi' || w.kind === 'trend' || w.kind === 'table' || w.kind === 'grouped' ? (
                              <button type="button" className="icon-btn" title="เปิดตารางข้อมูล" onClick={() => setSource({ unitId: w.unitId, metricId: w.metricId, period: w.to })} aria-label="เปิดตารางข้อมูล">
                                <Icon name="file" size={15} />
                              </button>
                            ) : null}
                            <button type="button" className="icon-btn" title="แก้ไข" onClick={() => startEdit(w)} aria-label="แก้ไของค์ประกอบ">
                              <Icon name="edit" size={15} />
                            </button>
                            <button type="button" className="icon-btn" title="ทำสำเนา" onClick={() => duplicate(w)} aria-label="ทำสำเนาองค์ประกอบ">⧉</button>
                            <button type="button" className="icon-btn" title="เลื่อนชั้นขึ้น" onClick={() => moveLayer(w.id, 1)} aria-label="เลื่อนชั้นขึ้น">↑</button>
                            <button type="button" className="icon-btn" title="เลื่อนชั้นลง" onClick={() => moveLayer(w.id, -1)} aria-label="เลื่อนชั้นลง">↓</button>
                            <button type="button" className="icon-btn danger" title="ลบ" onClick={() => remove(w.id)} aria-label="ลบองค์ประกอบ">×</button>
                          </div>
                        </header>

                        <div className="widget-body">
                          {w.kind === 'text' ? (
                            <div className="widget-text">
                              {w.text.split('\n').map((line, i) => (line.trim() ? <p key={i}>{line}</p> : null))}
                            </div>
                          ) : locked ? (
                            <div className="lock-inline"><Icon name="shield" size={16} /> ต้องมีสิทธิ์ผู้รับผิดชอบข้อมูลเพื่อดูตัวชี้วัดนี้</div>
                          ) : meta ? (
                            <WidgetBody widget={w} metric={meta} threshold={threshold} role={role} onOpen={setSource} />
                          ) : (
                            <div className="lock-inline">ไม่พบตัวชี้วัดนี้ในชุดข้อมูลปัจจุบัน</div>
                          )}
                        </div>

                        {selected
                          ? HANDLES.map((dir) => (
                              <span
                                key={dir}
                                className={`resize-handle h-${dir}`}
                                onPointerDown={(e) => beginInteraction(e, w, 'resize', dir)}
                                aria-hidden="true"
                              />
                            ))
                          : null}
                      </article>
                    );
                  })}
                </div>

                {page.footer ? (
                  <footer className="paper-foot">
                    <span
                      className="paper-edit"
                      contentEditable
                      suppressContentEditableWarning
                      spellCheck={false}
                      role="textbox"
                      aria-label="ข้อความท้ายกระดาษด้านซ้าย"
                      aria-multiline="true"
                      title="คลิกเพื่อแก้ไขท้ายกระดาษ"
                      onBlur={(e) => {
                        const v = e.currentTarget.innerText.replace(/\n{3,}/g, '\n\n').trim();
                        const auto = `ที่มา: ${META.sourceFile}`;
                        setPage((s) => ({ ...s, footerLeft: v === auto ? '' : v }));
                      }}
                    >
                      {page.footerLeft.trim() ? page.footerLeft : `ที่มา: ${META.sourceFile}`}
                    </span>
                    <span
                      className="paper-edit"
                      contentEditable
                      suppressContentEditableWarning
                      spellCheck={false}
                      role="textbox"
                      aria-label="ข้อความท้ายกระดาษด้านขวา"
                      aria-multiline="true"
                      title="คลิกเพื่อแก้ไขท้ายกระดาษ"
                      onBlur={(e) => {
                        const v = e.currentTarget.innerText.replace(/\n{3,}/g, '\n\n').trim();
                        const auto = `${META.department} · ${META.dataVersion} · ข้อมูลรวมระดับเดือน/หน่วยงาน`;
                        setPage((s) => ({ ...s, footerRight: v === auto ? '' : v }));
                      }}
                    >
                      {page.footerRight.trim()
                        ? page.footerRight
                        : `${META.department} · ${META.dataVersion} · ข้อมูลรวมระดับเดือน/หน่วยงาน`}
                    </span>
                  </footer>
                ) : null}
              </div>
              ))}
            </div>
          </div>
        </section>
      </div>

      {toast ? (
        <div className="toast" role="status">
          <Icon name="check" size={16} /> {toast}
        </div>
      ) : null}

      {source ? <DataTableModal query={source} role={role} threshold={threshold} onClose={() => setSource(null)} /> : null}
    </div>
  );
}

function WidgetBody({
  widget,
  metric,
  threshold,
  role,
  onOpen,
}: {
  widget: Widget;
  metric: Metric;
  threshold: number;
  role: RoleId;
  onOpen: (t: SourceTarget) => void;
}) {
  const unit = DATA.units.find((u) => u.id === widget.unitId) ?? DATA.units[0];

  if (widget.kind === 'kpi') {
    const row = cell(widget.unitId, metric.id, widget.to);
    const value = row ? row[3] : null;
    const status = (row ? row[4] : 'no_data') as Status;
    const shown = display(metric, value, status, threshold);
    const prev = cell(widget.unitId, metric.id, shiftPeriod(widget.to, -12));
    const prevValue = prev ? prev[3] : null;
    const pct = value !== null && prevValue ? ((value - prevValue) / prevValue) * 100 : null;
    return (
      <button type="button" className="widget-kpi" onClick={() => onOpen({ unitId: widget.unitId, metricId: metric.id, period: widget.to })}>
        <span className="wk-value">
          {shown.text}
          <em>{metric.unit}</em>
        </span>
        <span className="wk-meta">
          {periodLabel(widget.to)} · {unit.short}
          {pct !== null ? <b className={pct >= 0 ? 'up' : 'down'}>{pct >= 0 ? ' ▲' : ' ▼'} {nf(Math.abs(pct), 1)}%</b> : null}
        </span>
        <span className="wk-src">
          <Icon name="file" size={13} /> {row ? DATA.sources[row[5]].sheet : unit.sourceSheet} · ดูที่มา
        </span>
      </button>
    );
  }

  if (widget.kind === 'trend') {
    const periods = periodRange(widget.from, widget.to);
    const series: TrendSeries[] = [
      {
        label: `พ.ศ. ${Number(periods[0].slice(0, 4)) + 543}`,
        color: widget.accent ?? 'var(--w-accent, #374151)',
        points: periods.map((p) => {
          const row = cell(widget.unitId, metric.id, p);
          return { period: p, value: row ? row[3] : null, status: (row ? row[4] : 'awaiting') as Status };
        }),
      },
    ];
    if (widget.compare) {
      const before = periods.map((p) => shiftPeriod(p, -12));
      if (before.some((p) => cell(widget.unitId, metric.id, p))) {
        series.push({
          label: `พ.ศ. ${Number(before[0].slice(0, 4)) + 543}`,
          dashed: true,
          points: periods.map((p, i) => {
            const row = cell(widget.unitId, metric.id, before[i]);
            return { period: p, value: row ? row[3] : null, status: (row ? row[4] : 'awaiting') as Status };
          }),
        });
      }
    }
    return (
      <>
        <div className="chart-legend">
          {series.map((s) => (
            <span key={s.label} className="legend-item">
              <i
                className={s.dashed ? 'swatch dashed' : 'swatch'}
                style={s.dashed ? undefined : { background: s.color ?? 'var(--w-accent, #374151)' }}
              />{' '}
              {s.label}
            </span>
          ))}
          <span className="legend-note">{metric.unit} · {unit.short}</span>
        </div>
        <div className="widget-chart">
          <TrendChart
            series={series}
            periods={periods}
            onSelect={(p) => onOpen({ unitId: widget.unitId, metricId: metric.id, period: p })}
            formatValue={(v) => nf(v)}
            label={`${metric.name} · ${unit.short}`}
          />
        </div>
        <p className="caption">คลิกจุดกราฟเพื่อเปิดตารางข้อมูลของเดือนนั้น</p>
      </>
    );
  }

  if (widget.kind === 'bar') {
    const items = unitsWithMetric(metric.id)
      .filter((id) => DATA.units.some((u) => u.id === id))
      .map((id) => {
        const u = DATA.units.find((x) => x.id === id)!;
        return { id, label: u.short, value: valueOf(id, metric.id, widget.to) ?? 0 };
      })
      .filter((d) => d.value > 0);
    return (
      <>
        <p className="mini-period">{periodLabel(widget.to)} · {metric.name}</p>
        <div className="widget-bars">
          <BarChart
            items={items}
            onSelect={(id) => onOpen({ unitId: id, metricId: metric.id, period: widget.to })}
            formatValue={(v) => nf(v)}
            label={`${metric.name} แยกหน่วยงาน`}
          />
        </div>
        <p className="caption">คลิกแท่งกราฟเพื่อเปิดตารางข้อมูลแต่ละหน่วยงาน</p>
      </>
    );
  }

  if (widget.kind === 'grouped') {
    const periods = periodRange(widget.from, widget.to);
    const before = periods.map((p) => shiftPeriod(p, -12));
    const current = periods.map((p) => cell(widget.unitId, metric.id, p)?.[3] ?? null);
    const previous = before.map((p) => cell(widget.unitId, metric.id, p)?.[3] ?? null);
    if (widget.compare && !previous.some((v) => v !== null)) {
      return <div className="lock-inline">ไม่มีข้อมูลปีก่อนสำหรับตัวชี้วัดนี้</div>;
    }
    return (
      <>
        <div className="widget-chart">
          <GroupedBarChart
            categories={periods}
            categoryLabel={periodShort}
            series={[
              {
                label: `พ.ศ. ${Number(periods[0].slice(0, 4)) + 543}`,
                color: widget.accent ?? GRAY_SERIES[0],
                points: current,
              },
              ...(widget.compare
                ? [{
                    label: `พ.ศ. ${Number(before[0].slice(0, 4)) + 543}`,
                    color: '#cbd5e1',
                    points: previous,
                  }]
                : []),
            ]}
            onSelect={(p) => onOpen({ unitId: widget.unitId, metricId: metric.id, period: p })}
            formatValue={(v) => nf(v)}
            label={`เปรียบเทียบ ${metric.name} กับปีก่อน`}
          />
        </div>
        <p className="caption">แท่งคู่แนวตั้ง · {unit.short} · คลิกเดือนเพื่อเปิดตารางข้อมูล</p>
      </>
    );
  }

  if (widget.kind === 'stacked') {
    const periods = periodRange(widget.from, widget.to);
    const defs = [
      { label: 'W.5', color: widget.accent ?? GRAY_SERIES[0], unit: 'W5', metric: 'ward_bed_days' },
      { label: 'W.6', color: GRAY_SERIES[2], unit: 'W6', metric: 'ward_bed_days' },
      { label: 'NS', color: GRAY_SERIES[1], unit: 'NS', metric: 'ward_bed_days' },
      { label: 'ICU', color: GRAY_SERIES[3], unit: 'ICU', metric: 'icu_bed_days' },
      { label: 'W.4', color: GRAY_SERIES[4], unit: 'W4', metric: 'ward_bed_days' },
    ];
    return (
      <>
        <div className="widget-chart">
          <StackedBarChart
            categories={periods}
            categoryLabel={periodShort}
            series={defs.map((s) => ({
              label: s.label,
              color: s.color,
              points: periods.map((p) => cell(s.unit, s.metric, p)?.[3] ?? null),
            }))}
            onSelect={(p) => onOpen({ unitId: 'W5', metricId: 'ward_bed_days', period: p })}
            formatValue={(v) => nf(v)}
            label="วันนอนรายเดือนแยกตามหอผู้ป่วย"
          />
        </div>
        <p className="caption">แท่งซ้อนแนวตั้ง · คลิกเดือนเพื่อเปิดตารางวันนอน W.5</p>
      </>
    );
  }

  if (widget.kind === 'heatmap') {
    const periods = periodRange(widget.from, widget.to);
    const rows = [
      { id: 'W5', label: 'W.5', metric: 'ward_bed_days' },
      { id: 'W6', label: 'W.6', metric: 'ward_bed_days' },
      { id: 'NS', label: 'NS', metric: 'ward_bed_days' },
      { id: 'ICU', label: 'ICU', metric: 'icu_bed_days' },
      { id: 'W4', label: 'W.4', metric: 'ward_bed_days' },
    ];
    return (
      <>
        <Heatmap
          rows={rows.map((r) => ({ id: r.id, label: r.label }))}
          columns={periods.map((p) => ({ id: p, label: periodShort(p) }))}
          valueFor={(rowId, period) => {
            const row = rows.find((r) => r.id === rowId);
            return row ? cell(row.id, row.metric, period)?.[3] ?? null : null;
          }}
          onSelect={(rowId, period) => {
            const row = rows.find((r) => r.id === rowId);
            if (row) onOpen({ unitId: row.id, metricId: row.metric, period });
          }}
          formatValue={(v) => nf(v)}
          label="ความหนาแน่นวันนอนรายหอผู้ป่วยและเดือน"
          color={widget.accent}
        />
        <p className="caption">คลิกช่องเพื่อเปิดตารางข้อมูล · “—” คือไม่มีข้อมูล ไม่ใช่ศูนย์</p>
      </>
    );
  }

  if (widget.kind === 'gauge') {
    const p = widget.to;
    const num = (u: string, mid: string) => cell(u, mid, p)?.[3] ?? null;
    const er = num('ER', 'service_person');
    const erAdmit = num('ER', 'er_admit_specialty');
    const opd1 = num('OPD1', 'service_person');
    const opd1Admit = num('OPD1', 'opd1_admit_specialty');
    const icu = num('ICU', 'icu_bed_days');
    const ward = ['W5', 'W6', 'NS', 'W4'].reduce((a, u) => a + (num(u, 'ward_bed_days') ?? 0), 0);
    const bedTotal = icu === null ? ward || null : icu + ward;
    return (
      <>
        <GaugeChart
          label="อัตราสำคัญของโรงพยาบาล"
          items={[
            {
              id: 'er',
              label: 'ER admit rate',
              value: er && erAdmit !== null ? (erAdmit / er) * 100 : null,
              note: `${periodLabel(p)} · รับไว้รักษา ÷ ผู้ป่วย ER`,
              color: GRAY_SERIES[0],
              onClick: () => onOpen({ unitId: 'ER', metricId: 'er_admit_specialty', period: p }),
            },
            {
              id: 'opd1',
              label: 'OPD 1 admit rate',
              value: opd1 && opd1Admit !== null ? (opd1Admit / opd1) * 100 : null,
              note: `${periodLabel(p)} · Admit ÷ ผู้ป่วย OPD 1`,
              color: widget.accent ?? GRAY_SERIES[1],
              onClick: () => onOpen({ unitId: 'OPD1', metricId: 'opd1_admit_specialty', period: p }),
            },
            {
              id: 'icu',
              label: 'สัดส่วนวันนอน ICU',
              value: icu !== null && bedTotal ? (icu / bedTotal) * 100 : null,
              note: `${periodLabel(p)} · ICU ÷ วันนอนรวม`,
              color: widget.accent ?? GRAY_SERIES[3],
              onClick: () => onOpen({ unitId: 'ICU', metricId: 'icu_bed_days', period: p }),
            },
          ]}
        />
        <p className="caption">คำนวณจากตัวตั้ง ÷ ตัวหารของเดือนที่เลือก · คลิกมาตรวัดเพื่อเปิดตารางข้อมูล</p>
      </>
    );
  }

  if (widget.kind === 'area') {
    const periods = periodRange(widget.from, widget.to);
    const series: TrendSeries[] = [
      {
        label: metric.name,
        color: widget.accent ?? 'var(--w-accent, #374151)',
        points: periods.map((p) => {
          const row = cell(widget.unitId, metric.id, p);
          return { period: p, value: row ? row[3] : null, status: (row ? row[4] : 'awaiting') as Status };
        }),
      },
    ];
    return (
      <>
        <div className="chart-legend">
          <span className="legend-note">{metric.unit} · {unit.short}</span>
        </div>
        <div className="widget-chart">
          <TrendChart
            series={series}
            periods={periods}
            area
            onSelect={(p) => onOpen({ unitId: widget.unitId, metricId: metric.id, period: p })}
            formatValue={(v) => nf(v)}
            label={`${metric.name} · ${unit.short} (พื้นที่)`}
          />
        </div>
        <p className="caption">พื้นที่ใต้เส้นแสดงขนาดของค่า · คลิกจุดกราฟเพื่อเปิดตารางข้อมูลของเดือนนั้น</p>
      </>
    );
  }

  if (widget.kind === 'multiline') {
    const periods = periodRange(widget.from, widget.to);
    const ids = widget.metricIds?.length ? widget.metricIds : [widget.metricId];
    const byMetric = ids.length > 1;
    const entries = byMetric
      ? ids.map((mid) => ({ label: METRIC_MAP.get(mid)?.name ?? mid, unitId: widget.unitId, metricId: mid }))
      : (widget.unitIds?.length ? widget.unitIds : [widget.unitId]).map((uid) => ({
          label: DATA.units.find((u) => u.id === uid)?.short ?? uid,
          unitId: uid,
          metricId: ids[0],
        }));
    const series: TrendSeries[] = entries.map((e, i) => ({
      label: e.label,
      color: widget.accent && i === 0 ? widget.accent : GRAY_SERIES[i % GRAY_SERIES.length],
      points: periods.map((p) => {
        const row = cell(e.unitId, e.metricId, p);
        return { period: p, value: row ? row[3] : null, status: (row ? row[4] : 'awaiting') as Status };
      }),
    }));
    return (
      <>
        <div className="chart-legend">
          {series.map((s) => (
            <span key={s.label} className="legend-item">
              <i className="swatch" style={{ background: s.color, height: 3 }} /> {s.label}
            </span>
          ))}
          <span className="legend-note">{byMetric ? unit.short : metric.unit}</span>
        </div>
        <div className="widget-chart">
          <TrendChart
            series={series}
            periods={periods}
            onSelect={(p) => onOpen({ unitId: entries[0].unitId, metricId: entries[0].metricId, period: p })}
            formatValue={(v) => nf(v)}
            label={byMetric ? `หลายตัวชี้วัด · ${unit.short}` : `${metric.name} หลายหน่วยงาน`}
          />
        </div>
        <p className="caption">
          {byMetric ? 'เปรียบเทียบหลายตัวชี้วัดของหน่วยงานเดียว' : 'เปรียบเทียบหลายหน่วยงานของตัวชี้วัดเดียว'} · คลิกจุดกราฟเพื่อเปิดตารางของชุดแรก
        </p>
      </>
    );
  }

  if (widget.kind === 'donut') {
    const p = widget.to;
    const uids = widget.unitIds?.length ? widget.unitIds : [widget.unitId];
    const items = uids
      .map((uid, i) => ({
        id: uid,
        label: DATA.units.find((u) => u.id === uid)?.short ?? uid,
        value: valueOf(uid, metric.id, p) ?? 0,
        color: widget.accent && i === 0 ? widget.accent : GRAY_SERIES[i % GRAY_SERIES.length],
      }))
      .filter((d) => d.value > 0);
    return (
      <>
        <p className="mini-period">{periodLabel(p)} · {metric.name}</p>
        <div className="widget-chart">
          <DonutChart
            items={items}
            label={`สัดส่วน ${metric.name} ตามหน่วยงาน`}
            onSelect={(uid) => onOpen({ unitId: uid, metricId: metric.id, period: p })}
          />
        </div>
        <p className="caption">สัดส่วนนับเฉพาะหน่วยที่มีค่า · หน่วยที่ไม่มีข้อมูลไม่ถูกนับเป็นศูนย์ · คลิกรายการเพื่อเปิดตารางข้อมูล</p>
      </>
    );
  }

  if (widget.kind === 'rates') {
    const periods = periodRange(widget.from, widget.to);
    const groups: RateGroup[] = ['icu', 'ipd', 'ob'];
    const blocks = groups
      .map((group) => ({
        group,
        rows: rateRows(
          RATE_DEFS.filter((d) => d.group === group),
          periods,
          role,
          (metricId, unitId) => onOpen({ unitId, metricId, period: widget.to }),
        ),
      }))
      .filter((b) => b.rows.length > 0);
    if (!blocks.length) {
      return <div className="lock-inline"><Icon name="shield" size={16} /> ต้องมีสิทธิ์ผู้รับผิดชอบข้อมูลเพื่อดูอัตราคุณภาพ</div>;
    }
    return (
      <>
        {blocks.map((b) => (
          <div key={b.group} className="rate-group">
            <p className="mini-period">{RATE_GROUP_LABEL[b.group]}</p>
            <RateList rows={b.rows} compact />
          </div>
        ))}
        <p className="caption">อัตรา = ตัวตั้ง ÷ ตัวหาร ของช่วงที่เลือก · “—” คือคำนวณไม่ได้ ไม่ใช่ศูนย์ · คลิกแถวเพื่อเปิดตารางข้อมูล</p>
      </>
    );
  }

  if (widget.kind === 'rate') {
    const p = widget.to;
    const denom = METRIC_MAP.get(widget.denomId ?? '') ?? null;
    if (!denom) return <div className="lock-inline">เลือกตัวหารของอัตราในการตั้งค่า</div>;
    const uids = widget.unitIds?.length ? widget.unitIds : [widget.unitId];
    const items = uids.map((uid, i) => {
      const num = valueOf(uid, metric.id, p);
      const den = valueOf(uid, denom.id, p);
      return {
        id: uid,
        label: DATA.units.find((u) => u.id === uid)?.short ?? uid,
        value: num !== null && den ? (num / den) * 100 : null,
        note: `${periodLabel(p)} · ${metric.name} ÷ ${denom.name}`,
        color: widget.accent && i === 0 ? widget.accent : GRAY_SERIES[i % GRAY_SERIES.length],
        onClick: () => onOpen({ unitId: uid, metricId: metric.id, period: p }),
      };
    });
    return (
      <>
        <div className="widget-chart">
          <GaugeChart label={`${metric.name} ÷ ${denom.name}`} items={items} />
        </div>
        <p className="caption">อัตรา (%) = ตัวตั้ง ÷ ตัวหาร ของเดือนที่เลือก · ไม่แสดงค่าเมื่อด้านใดด้านหนึ่งไม่มีข้อมูล</p>
      </>
    );
  }

  const periods = periodRange(widget.from, widget.to);
  return (
    <div className="widget-table">
      <table className="data compact">
        <thead>
          <tr>
            <th>ช่วงเวลา</th>
            <th className="right">ค่า</th>
            <th>สถานะ</th>
            <th>แหล่งข้อมูล</th>
          </tr>
        </thead>
        <tbody>
          {periods.map((p) => {
            const row = cell(widget.unitId, metric.id, p);
            const shown = display(metric, row ? row[3] : null, (row ? row[4] : 'no_data') as Status, threshold);
            return (
              <tr key={p} onClick={() => onOpen({ unitId: widget.unitId, metricId: metric.id, period: p })}>
                <td>{periodLabel(p)}</td>
                <td className={`right strong${shown.suppressed ? ' suppressed' : ''}`}>{shown.text}</td>
                <td>{row ? statusLabel(row[4]) : 'ไม่มีข้อมูล'}</td>
                <td className="muted-cell">{row ? DATA.sources[row[5]].sheet : '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
