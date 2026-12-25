import { describe, expect, it } from 'vitest';
import { alignBox, snapMove, snapResize } from './snap';

const box = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });

describe('snapMove', () => {
  it('ดูดกึ่งกลางเข้าเส้นกึ่งกลางหน้า', () => {
    const r = snapMove(box(29.6, 10, 40, 20), []);
    expect(r.box.x).toBe(30);
    expect(r.guides.x).toEqual([50]);
    expect(r.guides.y).toEqual([]);
  });

  it('ไม่ดูดเมื่อห่างเกินระยะ', () => {
    const r = snapMove(box(20, 10, 20, 20), []);
    expect(r.box.x).toBe(20);
    expect(r.guides.x).toEqual([]);
  });

  it('ดูดขอบซ้ายเข้าขอบของกล่องอื่น', () => {
    const r = snapMove(box(30.6, 5, 10, 10), [box(30, 60, 20, 20)]);
    expect(r.box.x).toBe(30);
    expect(r.guides.x).toContain(30);
  });

  it('ดูดขอบล่างเข้าขอบหน้า 100%', () => {
    const r = snapMove(box(0, 79.5, 10, 20), []);
    expect(r.box.y).toBe(80);
    expect(r.guides.y).toEqual([100]);
  });
});

describe('snapResize', () => {
  it('ดูดขอบขวาเข้าขอบหน้า', () => {
    const r = snapResize(box(10, 10, 89.4, 20), 'e', [], 10, 8);
    expect(r.box.x + r.box.w).toBeCloseTo(100, 5);
    expect(r.guides.x).toEqual([100]);
  });

  it('ไม่ให้ต่ำกว่าขนาดขั้นต่ำ', () => {
    const r = snapResize(box(40, 10, 12, 20), 'w', [], 10, 8);
    expect(r.box.w).toBeGreaterThanOrEqual(10);
    expect(r.box.x + r.box.w).toBeCloseTo(52, 5);
  });
});

describe('alignBox', () => {
  it('กึ่งกลางหน้าทั้งแนวนอนและแนวตั้ง', () => {
    expect(alignBox(box(3, 4, 40, 20), 'center')).toEqual(box(30, 40, 40, 20));
  });

  it('ชิดขวาและชิดล่าง', () => {
    expect(alignBox(box(3, 4, 40, 20), 'right')).toEqual(box(60, 4, 40, 20));
    expect(alignBox(box(3, 4, 40, 20), 'bottom')).toEqual(box(3, 80, 40, 20));
  });
});
