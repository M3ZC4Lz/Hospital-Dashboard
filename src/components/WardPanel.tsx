import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { PanelHead } from './PanelHead';
import { nf } from '../lib/model';

export interface WardRow {
  unit: string;
  unitId: string;
  metric: string;
  admissions: number;
  discharges: number | null;
  bedDays: number | null;
  status: string;
  tone: string;
}

interface Props {
  rows: WardRow[];
  onOpen: (row: WardRow) => void;
}

const keyOpen = (open: () => void) => (e: ReactKeyboardEvent) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    open();
  }
};

export function WardPanel({ rows, onOpen }: Props) {
  return (
    <section className="panel w7">
      <PanelHead num={7} en="WARD PERFORMANCE" th="ผลการดำเนินงานรายหอผู้ป่วย" right={<span className="panel-chip">ช่วงที่เลือก</span>} />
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
              const open = () => onOpen(r);
              return (
                <tr
                  key={r.unit}
                  className="row-click"
                  tabIndex={0}
                  title="เปิดตารางข้อมูลของหอผู้ป่วย"
                  onClick={open}
                  onKeyDown={keyOpen(open)}
                >
                  <td className="strong">{r.unit}</td>
                  <td className="right">{nf(r.admissions)}</td>
                  <td className="right">{r.discharges === null ? '—' : nf(r.discharges)}</td>
                  <td className="right">{r.bedDays === null ? '—' : nf(r.bedDays)}</td>
                  <td className="right">{r.discharges && r.bedDays ? nf(r.bedDays / r.discharges, 1) : '—'}</td>
                  <td><span className={`badge ${r.tone}`}>{r.status}</span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="caption">ALOS ใช้เฉพาะหอที่มีจำนวนจำหน่ายครบ · W.4/LR ยังไม่มีข้อมูลจำหน่ายที่เทียบได้</p>
    </section>
  );
}
