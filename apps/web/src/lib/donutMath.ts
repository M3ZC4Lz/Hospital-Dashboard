export interface DonutArc {
  id: string;
  label: string;
  value: number;
  color: string;
  pct: number;
  startAngle: number;
  endAngle: number;
  path: string;
  isFullCircle: boolean;
}

function polar(cx: number, cy: number, r: number, angleDeg: number): [number, number] {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
}

function ringPath(
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  startAngle: number,
  endAngle: number,
  fullCircle: boolean,
): string {
  const [ox1, oy1] = polar(cx, cy, outerR, startAngle);
  const [ox2, oy2] = polar(cx, cy, outerR, endAngle);
  const [ix2, iy2] = polar(cx, cy, innerR, endAngle);
  const [ix1, iy1] = polar(cx, cy, innerR, startAngle);
  if (fullCircle) {
    const mid = startAngle + 180;
    const [omx, omy] = polar(cx, cy, outerR, mid);
    const [imx, imy] = polar(cx, cy, innerR, mid);
    return [
      `M${ox1.toFixed(2)},${oy1.toFixed(2)}`,
      `A${outerR},${outerR} 0 1 1 ${omx.toFixed(2)},${omy.toFixed(2)}`,
      `A${outerR},${outerR} 0 1 1 ${ox1.toFixed(2)},${oy1.toFixed(2)}`,
      `L${ix1.toFixed(2)},${iy1.toFixed(2)}`,
      `A${innerR},${innerR} 0 1 0 ${imx.toFixed(2)},${imy.toFixed(2)}`,
      `A${innerR},${innerR} 0 1 0 ${ix1.toFixed(2)},${iy1.toFixed(2)}`,
      'Z',
    ].join(' ');
  }
  const large = endAngle - startAngle > 180 ? 1 : 0;
  return [
    `M${ox1.toFixed(2)},${oy1.toFixed(2)}`,
    `A${outerR},${outerR} 0 ${large} 1 ${ox2.toFixed(2)},${oy2.toFixed(2)}`,
    `L${ix2.toFixed(2)},${iy2.toFixed(2)}`,
    `A${innerR},${innerR} 0 ${large} 0 ${ix1.toFixed(2)},${iy1.toFixed(2)}`,
    'Z',
  ].join(' ');
}

export function buildDonutArcs(
  items: { id: string; label: string; value: number; color: string }[],
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
): DonutArc[] {
  const positive = items.filter((i) => i.value > 0);
  const total = positive.reduce((sum, i) => sum + i.value, 0);
  if (total <= 0) return [];
  const single = positive.length === 1;
  let angle = 0;
  return positive.map((item) => {
    const pct = (item.value / total) * 100;
    const sweep = (item.value / total) * 360;
    const startAngle = angle;
    const endAngle = angle + sweep;
    angle = endAngle;
    const fullCircle = single || sweep >= 359.999;
    return {
      id: item.id,
      label: item.label,
      value: item.value,
      color: item.color,
      pct,
      startAngle,
      endAngle,
      path: ringPath(cx, cy, outerR, innerR, startAngle, endAngle, fullCircle),
      isFullCircle: fullCircle,
    };
  });
}
