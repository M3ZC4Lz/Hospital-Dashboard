export interface WorkbookSheet {
  name: string;
  maxRow: number;
  maxCol: number;
  merged: [number, number, number, number][];
  cells: [number, number, string | number][];
}

export interface WorkbookData {
  sourceFile: string;
  sheetCount: number;
  sheets: WorkbookSheet[];
}

export interface SheetHighlightResult {
  focus: { row: number; col: number } | null;
  highlightCols: number[];
  highlightRows: number[];
  targetCells: { row: number; col: number }[];
}

export interface SheetHighlightOptions {
  periods: string[];
  focusPeriod: string;
  metricId: string;
  metricName: string;
  metricShort: string;
  unitId: string;
  unitShort: string;
  expectedValues: Record<string, number | null>;
}

let cache: Promise<WorkbookData> | null = null;

export function loadWorkbook(): Promise<WorkbookData> {
  if (!cache) {
    cache = fetch('/api/workbook', { credentials: 'same-origin' }).then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json() as Promise<WorkbookData>;
    });
  }
  return cache;
}

const FULL_MONTHS = [
  'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
  'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม',
];
const SHORT_MONTHS = ['มค', 'กพ', 'มีค', 'เมย', 'พค', 'มิย', 'กค', 'สค', 'กย', 'ตค', 'พย', 'ธค'];

function cleanText(text: string): string {
  return text.replace(/[\s.]/g, '').toLowerCase();
}

/** แยกเดือนและปี พ.ศ. จากข้อความหัวตาราง เช่น "ต.ค", "มค. 69", "มิ.ย69" */
export function parsePeriodHeader(text: string): { monthIndex: number; yearBE: number | null } | null {
  const clean = cleanText(text);
  if (!clean) return null;
  let monthIndex = -1;
  for (let i = 0; i < FULL_MONTHS.length; i += 1) {
    if (clean.includes(FULL_MONTHS[i])) {
      monthIndex = i;
      break;
    }
  }
  if (monthIndex < 0) {
    for (let i = 0; i < SHORT_MONTHS.length; i += 1) {
      if (clean.startsWith(SHORT_MONTHS[i])) {
        monthIndex = i;
        break;
      }
    }
  }
  if (monthIndex < 0) return null;
  const fullYear = clean.match(/25\d{2}/);
  if (fullYear) return { monthIndex, yearBE: Number(fullYear[0]) };
  const shortYear = clean.match(/(6\d|7\d)/);
  if (shortYear) return { monthIndex, yearBE: 2500 + Number(shortYear[0]) };
  return { monthIndex, yearBE: null };
}

interface YearMaps {
  rowYear: { row: number; year: number }[];
  colYear: { col: number; year: number }[];
}

function yearMaps(sheet: WorkbookSheet): YearMaps {
  const markers: { row: number; col: number; year: number }[] = [];
  for (const [r, c, value] of sheet.cells) {
    if (typeof value !== 'string') continue;
    if (!/25\d{2}/.test(value)) continue;
    if (!/(ปี|พ\.?ศ)/.test(value)) continue;
    const year = Number(value.match(/25\d{2}/)![0]);
    markers.push({ row: r, col: c, year });
  }
  const byRow = new Map<number, { col: number; year: number }[]>();
  for (const m of markers) {
    const list = byRow.get(m.row) ?? [];
    list.push({ col: m.col, year: m.year });
    byRow.set(m.row, list);
  }
  let widest: { row: number; cols: { col: number; year: number }[] } | null = null;
  for (const [row, cols] of byRow) {
    if (!widest || cols.length > widest.cols.length || (cols.length === widest.cols.length && row < widest.row)) {
      widest = { row, cols };
    }
  }
  // หลายปีในแนวนอน (เช่น ไตเทียม) มี marker หลายคอลัมน์ในแถวเดียวกัน
  if (widest && widest.cols.length >= 2) {
    return {
      rowYear: [],
      colYear: [...widest.cols].sort((a, b) => a.col - b.col),
    };
  }
  // หลายปีในแนวตั้ง (เช่น ปชส.) ใช้ marker ตามแถว
  return {
    rowYear: markers.map((m) => ({ row: m.row, year: m.year })).sort((a, b) => a.row - b.row),
    colYear: [],
  };
}

function blockYearForRow(map: YearMaps, row: number): number | null {
  let found: number | null = null;
  for (const m of map.rowYear) {
    if (m.row <= row) found = m.year;
    else break;
  }
  return found;
}

function blockYearForCol(map: YearMaps, col: number): number | null {
  let found: number | null = null;
  for (const m of map.colYear) {
    if (m.col <= col) found = m.year;
    else break;
  }
  return found;
}

/** หาคอลัมน์ของเดือนในชีต โดยเลือกหัวตารางที่ระบุปี พ.ศ. ตรงกับงวดถ้ามี */
export function findPeriodColumn(sheet: WorkbookSheet, period: string): number | null {
  const [year, month] = period.split('-').map(Number);
  const monthIndex = month - 1;
  const thYear = year + 543;
  const maps = yearMaps(sheet);
  const explicitCandidates: number[] = [];
  const blockCandidates: number[] = [];
  const fallbackCandidates: number[] = [];

  for (const [r, c, value] of sheet.cells) {
    if (typeof value !== 'string') continue;
    const parsed = parsePeriodHeader(value);
    if (!parsed || parsed.monthIndex !== monthIndex) continue;
    if (parsed.yearBE !== null) {
      if (parsed.yearBE === thYear) explicitCandidates.push(c);
      continue;
    }
    const rowBlock = blockYearForRow(maps, r);
    const colBlock = blockYearForCol(maps, c);
    if (rowBlock !== null && rowBlock !== thYear) continue;
    if (colBlock !== null && colBlock !== thYear) continue;
    if (rowBlock !== null || colBlock !== null) blockCandidates.push(c);
    else fallbackCandidates.push(c);
  }
  if (explicitCandidates.length) return Math.min(...explicitCandidates);
  if (blockCandidates.length) return Math.min(...blockCandidates);
  if (fallbackCandidates.length && maps.rowYear.length === 0 && maps.colYear.length === 0) {
    return Math.min(...fallbackCandidates);
  }
  return null;
}

/** หาแถวที่มีค่าตรงกับค่าที่คลิกในคอลัมน์เดือน */
export function findValueRow(sheet: WorkbookSheet, column: number, value: number | null): number | null {
  if (value === null) return null;
  for (const [r, c, cellValue] of sheet.cells) {
    if (c !== column) continue;
    if (typeof cellValue === 'number' && Math.abs(cellValue - value) < 0.000001) return r;
  }
  return null;
}

const METRIC_LABEL_KEYWORDS: Record<string, string[]> = {
  discharge: ['จำหน่าย'],
  new_admit: ['รับใหม่'],
  er_obgyn: ['สูติ'],
  er_surgery: ['ศัลยกรรม'],
  er_medicine: ['อายุรกรรม'],
  lr_forceps: ['forceps'],
  lr_vacuum: ['vacu'],
  kt_sessions: ['ครั้ง'],
  kt_patients_person: ['คน'],
  w4_patients: ['w.4', 'w4'],
  or_patients: ['or'],
  porter_patients: ['ศูนย์เปล'],
  service_person: ['รับบริการ', 'ยอดรวม'],
};

function keywordList(options: SheetHighlightOptions): string[] {
  const base = METRIC_LABEL_KEYWORDS[options.metricId] ?? [];
  const extra = [options.metricName, options.metricShort, options.unitShort]
    .map((s) => cleanText(s))
    .filter((s) => s.length >= 2);
  return [...base.map((s) => cleanText(s)), ...extra];
}

function rowLabel(sheet: WorkbookSheet, row: number, periodCol: number): string {
  const parts: string[] = [];
  for (const [r, c, value] of sheet.cells) {
    if (r !== row || c >= periodCol) continue;
    if (typeof value === 'string') parts.push(value);
    else if (typeof value === 'number') parts.push(String(value));
  }
  return cleanText(parts.join(' '));
}

function pickRow(
  sheet: WorkbookSheet,
  col: number,
  expected: number,
  keywords: string[],
): number | null {
  const candidates: { row: number; score: number }[] = [];
  for (const [r, c, value] of sheet.cells) {
    if (c !== col || typeof value !== 'number') continue;
    if (Math.abs(value - expected) > 0.000001) continue;
    const label = rowLabel(sheet, r, col);
    let score = 0;
    for (const kw of keywords) {
      if (kw && label.includes(kw)) score += kw.length;
    }
    candidates.push({ row: r, score });
  }
  if (!candidates.length) return null;
  candidates.sort((a, b) => b.score - a.score || a.row - b.row);
  return candidates[0].row;
}

const TRANSPOSED_UNIT_ALIASES: Record<string, string[]> = {
  W5: ['5', 'w.5', 'w5'],
  W6: ['6', 'w.6', 'w6'],
  W4: ['w.4', 'w4', '4'],
  NS: ['ns'],
  ICU: ['icu'],
};

function sheetCell(sheet: WorkbookSheet, row: number, col: number): string | number | undefined {
  for (const [r, c, v] of sheet.cells) {
    if (r === row && c === col) return v;
  }
  return undefined;
}

function isTransposedBedSheet(sheet: WorkbookSheet): boolean {
  const headerRow = 2;
  const headerTokens = new Set<string>();
  for (const [r, c, v] of sheet.cells) {
    if (r !== headerRow || c < 2) continue;
    if (typeof v === 'string' || typeof v === 'number') {
      headerTokens.add(String(v).replace(/\s+/g, '').toLowerCase());
    }
  }
  if (headerTokens.has('ns') && (headerTokens.has('6') || headerTokens.has('5'))) return true;
  return false;
}

function resolveTransposed(
  sheet: WorkbookSheet,
  options: SheetHighlightOptions,
): SheetHighlightResult | null {
  const maps = yearMaps(sheet);
  const unitAliases = TRANSPOSED_UNIT_ALIASES[options.unitId] ?? [cleanText(options.unitShort)];
  let unitCol: number | null = null;
  for (const [r, c, v] of sheet.cells) {
    if (r !== 2 || c < 2) continue;
    if (typeof v !== 'string' && typeof v !== 'number') continue;
    const token = String(v).replace(/\s+/g, '').toLowerCase();
    if (unitAliases.includes(token)) {
      unitCol = c;
      break;
    }
  }
  if (unitCol === null) return null;

  const monthRows: { period: string; row: number; value: number }[] = [];
  for (const period of options.periods) {
    const [year, month] = period.split('-').map(Number);
    const thYear = year + 543;
    let foundRow: number | null = null;
    for (const [r, c, v] of sheet.cells) {
      if (c !== 1 || typeof v !== 'string') continue;
      const parsed = parsePeriodHeader(v);
      if (!parsed || parsed.monthIndex !== month - 1) continue;
      const blockYear = blockYearForRow(maps, r);
      if (blockYear !== null && blockYear !== thYear) continue;
      foundRow = r;
      break;
    }
    if (foundRow === null) continue;
    const raw = sheetCell(sheet, foundRow, unitCol);
    const expected = options.expectedValues[period];
    if (expected === null || expected === undefined) {
      if (typeof raw === 'number') monthRows.push({ period, row: foundRow, value: raw });
      continue;
    }
    if (typeof raw === 'number' && Math.abs(raw - expected) < 0.000001) {
      monthRows.push({ period, row: foundRow, value: raw });
    }
  }
  if (!monthRows.length) return null;
  const targetCells = monthRows.map((m) => ({ row: m.row, col: unitCol! }));
  const focus = targetCells.find((_, i) => monthRows[i].period === options.focusPeriod) ?? null;
  return {
    focus,
    highlightCols: [unitCol],
    highlightRows: [...new Set(targetCells.map((t) => t.row))],
    targetCells,
  };
}

export function resolveSheetHighlight(
  sheet: WorkbookSheet,
  options: SheetHighlightOptions,
): SheetHighlightResult {
  if (isTransposedBedSheet(sheet)) {
    const res = resolveTransposed(sheet, options);
    if (res) return res;
  }

  const keywords = keywordList(options);
  const targets: { row: number; col: number; period: string }[] = [];
  for (const period of options.periods) {
    const expected = options.expectedValues[period];
    if (expected === null || expected === undefined) continue;
    const col = findPeriodColumn(sheet, period);
    if (col === null) continue;
    const row = pickRow(sheet, col, expected, keywords);
    if (row !== null) targets.push({ row, col, period });
  }
  if (!targets.length) {
    return { focus: null, highlightCols: [], highlightRows: [], targetCells: [] };
  }
  const focusTarget = targets.find((t) => t.period === options.focusPeriod) ?? targets[0];
  const targetCells = targets.map((t) => ({ row: t.row, col: t.col }));
  return {
    focus: { row: focusTarget.row, col: focusTarget.col },
    highlightCols: [...new Set(targets.map((t) => t.col))],
    highlightRows: [...new Set(targets.map((t) => t.row))],
    targetCells,
  };
}
