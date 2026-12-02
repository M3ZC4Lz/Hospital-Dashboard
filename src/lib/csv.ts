// กัน CSV formula injection (OWASP): เซลล์ที่ขึ้นต้นด้วย = + - @ หรือ tab/CR
// อาจถูก Excel/Sheets ตัดช่องว่างแล้วตีความเป็นสูตร
const FORMULA_LEAD = /^[=+\-@\t\r]/;
// ค่าตัวเลขตามปกติ (-5, +1.5, -2e3, "-1,234.5" จาก Intl.NumberFormat) ไม่ใช่สูตร จึงไม่ต้องเติม
const PLAIN_NUMBER = /^[+-]?(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

function escape(value: string | number | null): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (typeof value === 'string' && FORMULA_LEAD.test(text) && !PLAIN_NUMBER.test(text)) {
    text = `'${text}`;
  }
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function csvBody(rows: (string | number | null)[][], headers: string[]): string {
  return [headers.map(escape).join(','), ...rows.map((row) => row.map(escape).join(','))].join('\r\n');
}

export function toCsv(rows: (string | number | null)[][], headers: string[]): string {
  return `\uFEFF${csvBody(rows, headers)}`;
}

/** เหมือน toCsv แต่มีบรรทัด metadata นำหน้า (ขึ้นต้นด้วย #) ตามด้วยบรรทัดว่าง */
export function toCsvWithMeta(
  metaLines: string[],
  headers: string[],
  rows: (string | number | null)[][],
): string {
  const head = metaLines.length ? [...metaLines.map((line) => `# ${line}`), ''] : [];
  return `\uFEFF${[...head, csvBody(rows, headers)].join('\r\n')}`;
}

export function downloadCsv(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    // หน่วงก่อน revoke: การดาวน์โหลดของเบราว์เซอร์เริ่มแบบ asynchronous
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }
}
