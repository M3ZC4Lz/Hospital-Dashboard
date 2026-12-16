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
const SHORT_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

function monthMatch(text: string, monthIndex: number): boolean {
  const clean = text.replace(/\s+/g, '');
  return clean.includes(FULL_MONTHS[monthIndex]) || clean.includes(SHORT_MONTHS[monthIndex]);
}

/** หาคอลัมน์ของเดือนในชีต โดยเลือกหัวตารางที่ระบุปี พ.ศ. ตรงกับงวดถ้ามี */
export function findPeriodColumn(sheet: WorkbookSheet, period: string): number | null {
  const [year, month] = period.split('-').map(Number);
  const monthIndex = month - 1;
  const thYear = String(year + 543);
  const shortYear = thYear.slice(-2);
  let fallback: number | null = null;

  for (const [, c, value] of sheet.cells) {
    if (typeof value !== 'string') continue;
    if (!monthMatch(value, monthIndex)) continue;
    const clean = value.replace(/\s+/g, '');
    const hasYear = clean.includes(thYear) || clean.includes(shortYear);
    if (hasYear) return c;
    if (fallback === null) fallback = c;
  }
  return fallback;
}

/** หาแถวที่มีค่าตรงกับค่าที่คลิกในคอลัมน์เดือน */
export function findValueRow(sheet: WorkbookSheet, column: number, value: number | null): number | null {
  if (value === null) return null;
  for (const [r, c, cell] of sheet.cells) {
    if (c !== column) continue;
    if (typeof cell === 'number' && Math.abs(cell - value) < 0.000001) return r;
  }
  return null;
}
