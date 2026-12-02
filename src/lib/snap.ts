export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Guides {
  x: number[];
  y: number[];
}

export type AlignMode = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom' | 'center';

export const NO_GUIDES: Guides = { x: [], y: [] };
export const SNAP_TOLERANCE = 0.9;

const PAGE_LINES = [0, 50, 100];
const EPS = 0.01;

interface Hit {
  delta: number;
  target: number;
}

function r1(value: number): number {
  return Math.round(value * 10) / 10;
}

function nearest(values: number[], targets: number[], tol: number): Hit | null {
  let best: Hit | null = null;
  for (const v of values) {
    for (const t of targets) {
      const d = t - v;
      if (Math.abs(d) <= tol && (!best || Math.abs(d) < Math.abs(best.delta))) best = { delta: d, target: t };
    }
  }
  return best;
}

function targetsX(others: Box[]): number[] {
  return [...PAGE_LINES, ...others.flatMap((o) => [o.x, o.x + o.w / 2, o.x + o.w])];
}

function targetsY(others: Box[]): number[] {
  return [...PAGE_LINES, ...others.flatMap((o) => [o.y, o.y + o.h / 2, o.y + o.h])];
}

function hits(values: number[], targets: number[]): number[] {
  const out: number[] = [];
  for (const t of targets) {
    if (values.some((v) => Math.abs(v - t) < EPS) && !out.some((o) => Math.abs(o - t) < EPS)) out.push(t);
  }
  return out;
}

/** เลื่อนกล่อง แล้วดูดเข้าเส้นกึ่งกลางหน้า ขอบหน้า หรือขอบ/กึ่งกลางของกล่องอื่น */
export function snapMove(box: Box, others: Box[], tol = SNAP_TOLERANCE): { box: Box; guides: Guides } {
  const tx = targetsX(others);
  const ty = targetsY(others);
  const mx = nearest([box.x, box.x + box.w / 2, box.x + box.w], tx, tol);
  const my = nearest([box.y, box.y + box.h / 2, box.y + box.h], ty, tol);
  const next: Box = { ...box, x: box.x + (mx?.delta ?? 0), y: box.y + (my?.delta ?? 0) };
  return {
    box: next,
    guides: {
      x: mx ? hits([next.x, next.x + next.w / 2, next.x + next.w], tx) : [],
      y: my ? hits([next.y, next.y + next.h / 2, next.y + next.h], ty) : [],
    },
  };
}

/** ปรับขนาดตามด้านที่ลาก แล้วดูดขอบด้านนั้นเข้าเส้นอ้างอิง */
export function snapResize(
  box: Box,
  dir: string,
  others: Box[],
  minW: number,
  minH: number,
  tol = SNAP_TOLERANCE,
): { box: Box; guides: Guides } {
  const tx = targetsX(others);
  const ty = targetsY(others);
  let left = box.x;
  let right = box.x + box.w;
  let top = box.y;
  let bottom = box.y + box.h;
  const gx: number[] = [];
  const gy: number[] = [];
  if (dir.includes('e')) {
    const m = nearest([right], tx, tol);
    if (m) {
      right += m.delta;
      gx.push(m.target);
    }
  }
  if (dir.includes('w')) {
    const m = nearest([left], tx, tol);
    if (m) {
      left += m.delta;
      gx.push(m.target);
    }
  }
  if (dir.includes('s')) {
    const m = nearest([bottom], ty, tol);
    if (m) {
      bottom += m.delta;
      gy.push(m.target);
    }
  }
  if (dir.includes('n')) {
    const m = nearest([top], ty, tol);
    if (m) {
      top += m.delta;
      gy.push(m.target);
    }
  }
  if (right - left < minW) {
    if (dir.includes('w') && !dir.includes('e')) left = right - minW;
    else right = left + minW;
  }
  if (bottom - top < minH) {
    if (dir.includes('n') && !dir.includes('s')) top = bottom - minH;
    else bottom = top + minH;
  }
  return {
    box: { x: left, y: top, w: right - left, h: bottom - top },
    guides: {
      x: gx.length ? hits([left, right], tx).filter((v) => gx.includes(v)) : [],
      y: gy.length ? hits([top, bottom], ty).filter((v) => gy.includes(v)) : [],
    },
  };
}

/** จัดกล่องเทียบกับกระดาษ (พื้นที่ 0–100%) */
export function alignBox(box: Box, mode: AlignMode): Box {
  const next = { ...box };
  if (mode === 'left') next.x = 0;
  if (mode === 'right') next.x = 100 - box.w;
  if (mode === 'hcenter' || mode === 'center') next.x = (100 - box.w) / 2;
  if (mode === 'top') next.y = 0;
  if (mode === 'bottom') next.y = 100 - box.h;
  if (mode === 'vcenter' || mode === 'center') next.y = (100 - box.h) / 2;
  return { x: r1(next.x), y: r1(next.y), w: box.w, h: box.h };
}
