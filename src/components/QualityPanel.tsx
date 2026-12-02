import { Icon } from './Icons';
import { PanelHead } from './PanelHead';
import { EVENT_DEFS } from '../lib/dashboardView';
import { METRIC_MAP, aggregateDisplay, cell, nf } from '../lib/model';

interface Props {
  periods: string[];
  threshold: number;
  qualityHidden: boolean;
  qualityShown: { text: string; suppressed: boolean };
  satLast: number | null;
  onOpen: (unitId: string, metricId: string) => void;
}

export function QualityPanel({ periods, threshold, qualityHidden, qualityShown, satLast, onOpen }: Props) {
  const satValues = periods
    .map((p) => cell('OPD2', 'satisfaction', p)?.[3])
    .filter((v): v is number => v !== null && v !== undefined);
  const satMixed = satValues.some((v) => v <= 1) && satValues.some((v) => v > 1);
  return (
    <section className="panel w5">
      <PanelHead
        num={13}
        en="QUALITY & PATIENT SATISFACTION"
        th="คุณภาพ ความปลอดภัย และความพึงพอใจ"
        right={<span className="panel-chip">N = {threshold}</span>}
      />
      {qualityHidden ? (
        <div className="lock-box">
          <Icon name="shield" size={22} />
          <strong>ถูกจำกัดสิทธิ์</strong>
          <span>หมวดคุณภาพและความปลอดภัยต้องได้รับอนุมัติจากผู้รับผิดชอบข้อมูล</span>
        </div>
      ) : (
        <>
          <div className="quality-total">
            <span>เหตุการณ์ที่รายงาน (6 ประเภท)</span>
            <b>{qualityShown.text}</b>
            <em>{qualityShown.text === 'ปกปิด' ? 'มีค่าที่ถูกปกปิดอยู่ในรายการ' : 'ครั้ง · ใช้เพื่อพัฒนาคุณภาพ'}</em>
          </div>
          <div className="quality-grid">
            {EVENT_DEFS.map((e) => {
              const vals = periods
                .map((p) => cell(e.unit, e.metric, p)?.[3])
                .filter((v): v is number => v !== null && v !== undefined);
              const shown = aggregateDisplay(METRIC_MAP.get(e.metric)!, vals, threshold);
              const open = () => onOpen(e.unit, e.metric);
              return (
                <div
                  key={e.metric}
                  className="quality-item clickable"
                  role="button"
                  tabIndex={0}
                  title="เปิดตารางข้อมูล"
                  onClick={open}
                  onKeyDown={(ev) => {
                    if (ev.key === 'Enter' || ev.key === ' ') {
                      ev.preventDefault();
                      open();
                    }
                  }}
                >
                  <span>{e.label}</span>
                  <b className={shown.suppressed ? 'suppressed' : undefined}>{shown.text}</b>
                </div>
              );
            })}
          </div>
        </>
      )}
      <div className="subhead">ความพึงพอใจ OPD 2 (ตามที่รายงาน)</div>
      <div className="sat-row">
        <b>{satLast === null ? '—' : nf(satLast, 2)}</b>
        {satMixed ? (
          <span className="badge pending">หน่วยปน · รอตรวจสอบ</span>
        ) : (
          <span className="badge info">หน่วยสอดคล้อง · ร้อยละ</span>
        )}
      </div>
      <p className="caption">
        {satMixed
          ? 'ไฟล์ต้นทางมีทั้งสัดส่วน (0.925) และร้อยละ (94.17) จึงยังไม่เปิดให้เฉลี่ยหรือเปรียบเทียบ'
          : 'ค่าทุกรายการเป็นร้อยละ (%) ในหน่วยเดียวกัน จึงเปรียบเทียบแนวโน้มได้'}
      </p>
    </section>
  );
}

