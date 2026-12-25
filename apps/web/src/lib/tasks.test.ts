import { describe, expect, test } from 'vitest';
import { defaultDueDate, dueState } from './tasks';

const today = new Date(2026, 11, 2); // 2 ธ.ค. 2026

describe('dueState', () => {
  test('ไม่มีกำหนดส่ง', () => {
    expect(dueState(null, today)).toBe('none');
  });

  test('เลยกำหนดแล้ว', () => {
    expect(dueState('2026-12-01', today)).toBe('overdue');
  });

  test('ครบกำหนดวันนี้หรือภายใน 3 วัน', () => {
    expect(dueState('2026-12-02', today)).toBe('soon');
    expect(dueState('2026-12-05', today)).toBe('soon');
  });

  test('ยังเหลือเวลามากกว่า 3 วัน', () => {
    expect(dueState('2026-12-06', today)).toBe('later');
  });
});

describe('defaultDueDate', () => {
  test('ค่าเริ่มต้นคือ 7 วันข้างหน้า และข้ามเดือนได้', () => {
    expect(defaultDueDate(7, new Date(2026, 11, 28))).toBe('2027-01-04');
  });
});
