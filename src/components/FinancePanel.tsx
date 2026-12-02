import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Icon } from './Icons';
import { PanelHead } from './PanelHead';
import { nf } from '../lib/model';

interface Props {
  prescriptions: number;
  cssdPieces: number;
  onOpen: (unitId: string, metricId: string) => void;
}

const keyOpen = (open: () => void) => (e: ReactKeyboardEvent) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    open();
  }
};

export function FinancePanel({ prescriptions, cssdPieces, onOpen }: Props) {
  const openPrescriptions = () => onOpen('HOSP', 'hosp_opd_prescriptions');
  const openCssd = () => onOpen('CSSD', 'cssd_wash_pieces');
  return (
    <section className="panel w4">
      <PanelHead num={14} en="FINANCIAL & REVENUE" th="การเงินและรายรับ" />
      <div className="empty-panel">
        <Icon name="money" size={26} />
        <strong>ยังไม่มีข้อมูลการเงินในชุดรายงานนี้</strong>
        <span>ต้องเพิ่มไฟล์รายได้/ต้นทุน/สิทธิ์เบิกจ่าย หรือเชื่อมระบบการเงินก่อน</span>
      </div>
      <div className="mini-stats two">
        <div className="stat-click" role="button" tabIndex={0} title="เปิดตารางข้อมูล" onClick={openPrescriptions} onKeyDown={keyOpen(openPrescriptions)}>
          <span>ใบสั่งยา/OPD</span><b>{nf(prescriptions)}</b><em>ฉบับ (ปริมาณงาน)</em>
        </div>
        <div className="stat-click" role="button" tabIndex={0} title="เปิดตารางข้อมูล" onClick={openCssd} onKeyDown={keyOpen(openCssd)}>
          <span>งานจ่ายกลาง (ล้าง)</span><b>{nf(cssdPieces)}</b><em>ชิ้น</em>
        </div>
      </div>
      <p className="caption">ตัวเลขนี้เป็นปริมาณงาน ไม่ใช่รายได้ และไม่ควรใช้แทนการวิเคราะห์การเงิน</p>
    </section>
  );
}
