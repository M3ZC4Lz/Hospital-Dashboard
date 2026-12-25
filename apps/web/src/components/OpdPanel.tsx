import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { BarChart } from './Charts';
import type { BarItem } from './Charts';
import { PanelHead } from './PanelHead';
import { nf, periodLabel } from '../lib/model';

interface Props {
  last: string;
  opd1: number | null;
  opd2Last: number | null;
  opd1Admit: number | null;
  revisitRate: number | null;
  clinics: BarItem[];
  selectedStat?: string | null;
  selectedClinic?: string | null;
  onOpen: (unitId: string, metricId: string) => void;
  onClinic: (id: string) => void;
}

const keyOpen = (open: () => void) => (e: ReactKeyboardEvent) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    open();
  }
};

export function OpdPanel({ last, opd1, opd2Last, opd1Admit, revisitRate, clinics, selectedStat, selectedClinic, onOpen, onClinic }: Props) {
  if (opd1 === null && opd2Last === null && opd1Admit === null && revisitRate === null && !clinics.length) return null;
  const stat = (unitId: string, metricId: string) => () => onOpen(unitId, metricId);
  const opd1Open = stat('OPD1', 'service_person');
  const opd2Open = stat('OPD2', 'service_person');
  const opd1AdmitOpen = stat('OPD1', 'opd1_admit_specialty');
  const revisitOpen = stat('OPD2', 'revisit_24h');
  return (
    <section className="panel w5">
      <PanelHead th="ผู้ป่วยนอกและอัตราสำคัญ" />
      <div className="mini-stats">
        <div className={`stat-click${selectedStat === 'opd1' ? ' selected' : ''}`} role="button" tabIndex={0} aria-pressed={selectedStat === 'opd1'} title="เปิดตารางข้อมูล" onClick={opd1Open} onKeyDown={keyOpen(opd1Open)}>
          <span>OPD 1</span><b>{opd1 === null ? '—' : nf(opd1)}</b><em>คน/เดือน</em>
        </div>
        <div className={`stat-click${selectedStat === 'opd2' ? ' selected' : ''}`} role="button" tabIndex={0} aria-pressed={selectedStat === 'opd2'} title="เปิดตารางข้อมูล" onClick={opd2Open} onKeyDown={keyOpen(opd2Open)}>
          <span>OPD 2</span><b>{opd2Last === null ? '—' : nf(opd2Last)}</b><em>คน/เดือน</em>
        </div>
        <div className={`stat-click${selectedStat === 'opd1admit' ? ' selected' : ''}`} role="button" tabIndex={0} aria-pressed={selectedStat === 'opd1admit'} title="เปิดตารางข้อมูล" onClick={opd1AdmitOpen} onKeyDown={keyOpen(opd1AdmitOpen)}>
          <span>OPD 1 Admit</span><b>{opd1Admit === null ? '—' : nf(opd1Admit)}</b><em>คน/เดือน</em>
        </div>
        <div className={`stat-click${selectedStat === 'revisit' ? ' selected' : ''}`} role="button" tabIndex={0} aria-pressed={selectedStat === 'revisit'} title="เปิดตารางข้อมูล" onClick={revisitOpen} onKeyDown={keyOpen(revisitOpen)}>
          <span>Revisit 24 ชม.</span><b>{revisitRate === null ? '—' : nf(revisitRate, 2)}</b><em>% ของ OPD 2 · ต.ค.</em>
        </div>
      </div>
      <div className="subhead">ผู้รับบริการ OPD 2 แยกคลินิก · {periodLabel(last)}</div>
      <BarChart
        items={clinics}
        selected={selectedClinic}
        onSelect={onClinic}
        formatValue={(v) => nf(v)}
        label="ผู้รับบริการ OPD 2 แยกคลินิก"
      />
      <p className="caption">ยังไม่มีข้อมูลเวลารอ</p>
    </section>
  );
}
