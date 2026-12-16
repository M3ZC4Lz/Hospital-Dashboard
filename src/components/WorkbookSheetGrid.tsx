import { useEffect, useRef } from 'react';
import type { WorkbookSheet } from '../lib/workbook';

function columnName(n: number): string {
  let out = '';
  let x = n;
  while (x > 0) {
    const r = (x - 1) % 26;
    out = String.fromCharCode(65 + r) + out;
    x = Math.floor((x - 1) / 26);
  }
  return out;
}

export function WorkbookSheetGrid({
  sheet,
  highlight,
  highlightCols,
  highlightRows,
  targetCells,
}: {
  sheet: WorkbookSheet;
  highlight?: { row: number; col: number } | null;
  highlightCols?: number[];
  highlightRows?: number[];
  targetCells?: { row: number; col: number }[];
}) {
  const targetRef = useRef<HTMLTableCellElement>(null);
  const colSet = new Set<number>(highlightCols ?? []);
  const rowSet = new Set<number>(highlightRows ?? []);
  const targetSet = new Set<string>((targetCells ?? []).map((t) => `${t.row}:${t.col}`));
  if (highlight) {
    colSet.add(highlight.col);
    rowSet.add(highlight.row);
    targetSet.add(`${highlight.row}:${highlight.col}`);
  }

  useEffect(() => {
    targetRef.current?.scrollIntoView({ block: 'center', inline: 'center' });
  }, [sheet.name, highlight?.row, highlight?.col]);

  const values = new Map<string, string | number>();
  const rowValues = new Map<number, { c: number; v: string | number }[]>();
  for (const [r, c, v] of sheet.cells) {
    values.set(`${r}:${c}`, v);
    const list = rowValues.get(r) ?? [];
    list.push({ c, v });
    rowValues.set(r, list);
  }

  const spans = new Map<string, [number, number]>();
  const covered = new Set<string>();
  for (const [r1, c1, r2, c2] of sheet.merged) {
    if (r1 < 1 || c1 < 1) continue;
    const rs = Math.min(r2, sheet.maxRow) - r1 + 1;
    const cs = Math.min(c2, sheet.maxCol) - c1 + 1;
    if (rs > 1 || cs > 1) spans.set(`${r1}:${c1}`, [rs, cs]);
    for (let r = r1; r <= r2; r += 1) {
      for (let c = c1; c <= c2; c += 1) {
        if (r !== r1 || c !== c1) covered.add(`${r}:${c}`);
      }
    }
  }

  if (!sheet.maxRow || !sheet.maxCol) {
    return <div className="empty">ชีตนี้ว่าง</div>;
  }

  const titleRows = new Map<number, string>();
  for (let r = 1; r <= Math.min(6, sheet.maxRow); r += 1) {
    const list = rowValues.get(r) ?? [];
    if (list.length !== 1 || typeof list[0].v !== 'string') continue;
    if (sheet.merged.some((m) => m[0] === r)) continue;
    const text = list[0].v;
    if ([...text].length >= 30) titleRows.set(r, text);
  }

  const widthFor = (value: string | number): number => {
    if (typeof value === 'number') {
      return Math.min(180, Math.max(64, String(value).length * 8 + 22));
    }
    const chars = [...value].length;
    return Math.min(380, Math.max(56, chars * 7.4 + 18));
  };

  const widths = Array.from({ length: sheet.maxCol }, () => 0);
  for (const [r, c, value] of sheet.cells) {
    if (titleRows.has(r)) continue;
    const span = spans.get(`${r}:${c}`);
    const spanCols = span?.[1] ?? 1;
    const each = widthFor(value) / spanCols;
    for (let cc = c; cc < c + spanCols && cc <= sheet.maxCol; cc += 1) {
      widths[cc - 1] = Math.max(widths[cc - 1], each);
    }
  }
  const colWidths = widths.map((w) => (w === 0 ? 28 : Math.round(Math.max(56, w))));
  const totalWidth = 46 + colWidths.reduce((sum, w) => sum + w, 0);

  const cols = Array.from({ length: sheet.maxCol }, (_, i) => i + 1);
  const rows = Array.from({ length: sheet.maxRow }, (_, i) => i + 1);

  return (
    <div className="sheet-wrap">
      <table className="sheet-table" style={{ width: totalWidth }}>
        <colgroup>
          <col style={{ width: 46 }} />
          {colWidths.map((w, i) => <col key={i} style={{ width: w }} />)}
        </colgroup>
        <thead>
          <tr>
            <th className="sheet-corner" />
            {cols.map((c) => (
              <th key={c} className={`sheet-col${colSet.has(c) ? ' sheet-col-highlight' : ''}`}>
                {columnName(c)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const title = titleRows.get(r);
            if (title) {
              return (
                <tr key={r}>
                  <th className="sheet-row">{r}</th>
                  <td className="sheet-title" colSpan={sheet.maxCol}>{title}</td>
                </tr>
              );
            }
            return (
              <tr key={r} className={rowSet.has(r) ? 'sheet-row-highlight' : undefined}>
                <th className="sheet-row">{r}</th>
                {cols.map((c) => {
                  const key = `${r}:${c}`;
                  if (covered.has(key)) return null;
                  const span = spans.get(key);
                  const value = values.get(key);
                  const isTarget = targetSet.has(key);
                  const colHit =
                    colSet.has(c) ||
                    [...colSet].some((hc) => span != null && hc >= c && hc < c + span[1]);
                  return (
                    <td
                      key={c}
                      ref={isTarget ? targetRef : undefined}
                      colSpan={span?.[1]}
                      rowSpan={span?.[0]}
                      className={`sheet-cell${typeof value === 'number' ? ' num' : ''}${colHit ? ' sheet-col-highlight' : ''}${isTarget ? ' sheet-cell-target' : ''}`}
                    >
                      {value ?? ''}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
