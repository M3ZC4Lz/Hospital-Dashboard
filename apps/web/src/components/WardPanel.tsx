import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { PanelHead } from './PanelHead';
import { nf } from '../lib/model';

export interface WardRow {
  unit: string;
  unitId: string;
  metric: string;
  admissions: number | null;
  discharges: number | null;
  bedDays: number | null;
  status: string;
  tone: string;
}

export type WardCellKind = 'admit' | 'discharge' | 'beddays' | 'alos' | 'row';

interface Props {
  rows: WardRow[];
  selected?: { unitId: string; cell: string } | null;
  onOpenCell: (row: WardRow, cell: WardCellKind) => void;
}

const keyOpen = (open: () => void) => (e: ReactKeyboardEvent) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    open();
  }
};

export function WardPanel({ rows, selected, onOpenCell }: Props) {
  if (!rows.some((r) => r.admissions !== null || r.discharges !== null || r.bedDays !== null)) return null;
  return (
    <section className="panel w7">
      <PanelHead th="ผลการดำเนินงานรายหอผู้ป่วย" right={<span className="panel-chip">ช่วงที่เลือก</span>} />
      <div className="table-scroll flush">
        <table className="data compact">
          <thead>
            <tr>
              <th>หน่วยงาน</th>
              <th className="right">รับใหม่/ผู้ป่วย</th>
              <th className="right">จำหน่าย</th>
              <th className="right">วันนอน</th>
              <th className="right">ALOS</th>
              <th>สถานะ</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const rowSelected = selected?.unitId === r.unitId;
              const cellOpen = (kind: WardCellKind) => () => onOpenCell(r, kind);
              const cellClass = (kind: string) =>
                `right cell-click${rowSelected && selected?.cell === kind ? ' cell-selected' : ''}`;
              return (
                <tr
                  key={r.unit}
                  className={`row-click${rowSelected ? ' selected' : ''}`}
                  tabIndex={0}
                  title="เปิดตารางข้อมูลของหอผู้ป่วย"
                  onClick={cellOpen('row')}
                  onKeyDown={keyOpen(cellOpen('row'))}
                >
                  <td className="strong">{r.unit}</td>
                  <td
                    className={cellClass('admit')}
                    role="button"
                    tabIndex={0}
                    aria-label={`เปิดข้อมูลรับใหม่ ${r.unit}`}
                    onClick={(e) => { e.stopPropagation(); cellOpen('admit')(); }}
                    onKeyDown={(e) => { e.stopPropagation(); keyOpen(cellOpen('admit'))(e); }}
                  >
                    {r.admissions === null ? '—' : nf(r.admissions)}
                  </td>
                  <td
                    className={cellClass('discharge')}
                    role="button"
                    tabIndex={0}
                    aria-label={`เปิดข้อมูลจำหน่าย ${r.unit}`}
                    onClick={(e) => { e.stopPropagation(); cellOpen('discharge')(); }}
                    onKeyDown={(e) => { e.stopPropagation(); keyOpen(cellOpen('discharge'))(e); }}
                  >
                    {r.discharges === null ? '—' : nf(r.discharges)}
                  </td>
                  <td
                    className={cellClass('beddays')}
                    role="button"
                    tabIndex={0}
                    aria-label={`เปิดข้อมูลวันนอน ${r.unit}`}
                    onClick={(e) => { e.stopPropagation(); cellOpen('beddays')(); }}
                    onKeyDown={(e) => { e.stopPropagation(); keyOpen(cellOpen('beddays'))(e); }}
                  >
                    {r.bedDays === null ? '—' : nf(r.bedDays)}
                  </td>
                  <td
                    className={cellClass('alos')}
                    role="button"
                    tabIndex={0}
                    aria-label={`เปิดข้อมูล ALOS ${r.unit}`}
                    onClick={(e) => { e.stopPropagation(); cellOpen('alos')(); }}
                    onKeyDown={(e) => { e.stopPropagation(); keyOpen(cellOpen('alos'))(e); }}
                  >
                    {r.discharges && r.bedDays ? nf(r.bedDays / r.discharges, 1) : '—'}
                  </td>
                  <td><span className={`badge ${r.tone}`}>{r.status}</span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="caption">ALOS ใช้เฉพาะหอที่มีข้อมูลจำหน่ายครบ</p>
    </section>
  );
}
