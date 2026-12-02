import { describe, expect, test } from 'vitest';
import { buildXlsx, columnName, crc32, sheetNames } from './xlsx';
import type { WorkbookSheet } from './workbook';

describe('crc32', () => {
  test('ตรงกับค่ามาตรฐาน', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });
});

describe('columnName', () => {
  test('แปลงเลขคอลัมน์เป็นตัวอักษรแบบ Excel', () => {
    expect(columnName(1)).toBe('A');
    expect(columnName(26)).toBe('Z');
    expect(columnName(27)).toBe('AA');
    expect(columnName(52)).toBe('AZ');
  });
});

describe('sheetNames', () => {
  test('ลบอักขระต้องห้าม จำกัด 31 ตัว และไม่ซ้ำ', () => {
    expect(sheetNames([{ name: 'ICU ' }, { name: 'A/B:C*D?[E]' }])).toEqual(['ICU', 'A B C D  E']);
    const long = 'ก'.repeat(40);
    expect(sheetNames([{ name: long }, { name: long }])[1]).toHaveLength(31);
    expect(sheetNames([{ name: long }, { name: long }])[0]).not.toBe(sheetNames([{ name: long }, { name: long }])[1]);
  });
});

const sheets: WorkbookSheet[] = [
  {
    name: 'ทดสอบ',
    maxRow: 3,
    maxCol: 3,
    merged: [[1, 1, 1, 3]],
    cells: [
      [1, 1, 'หัวข้อ & <ทดสอบ>'],
      [2, 1, 12.5],
      [2, 2, 0],
      [3, 3, 'x'],
    ],
  },
];

describe('buildXlsx', () => {
  test('สร้าง ZIP ที่มีส่วนประกอบ XLSX ครบ', () => {
    const bytes = buildXlsx(sheets);
    const text = new TextDecoder().decode(bytes);
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    for (const part of ['[Content_Types].xml', 'xl/workbook.xml', 'xl/styles.xml', 'xl/worksheets/sheet1.xml']) {
      expect(text).toContain(part);
    }
    expect(text).toContain('หัวข้อ &amp; &lt;ทดสอบ&gt;');
    expect(text).toContain('<v>12.5</v>');
    expect(text).toContain('<mergeCell ref="A1:C1"/>');
  });
});
