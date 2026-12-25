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
  selectedId?: string | null;
  onOpen: (unitId: string, metricId: string) => void;
  onSelectTotal?: () => void;
  onSelectSat?: () => void;
}

export function QualityPanel({ periods, threshold, qualityHidden, qualityShown, satLast, selectedId, onOpen, onSelectTotal, onSelectSat }: Props) {
  const satValues = periods
    .map((p) => cell('OPD2', 'satisfaction', p)?.[3])
    .filter((v): v is number => v !== null && v !== undefined);
  const satMixed = satValues.some((v) => v <= 1) && satValues.some((v) => v > 1);
  return (
    <section className="panel w5">
      <PanelHead
        th="คุณภาพ ความปลอดภัย และความพึงพอใจ"
        right={<span className="panel-chip">N = {threshold}</span>}
      />
      {qualityHidden ? (
        <div className="lock-box">
          <Icon name="shield" size={22} />
          <strong>ถูกจำกัดสิทธิ์</strong>
          <span>ต้องมีสิทธิ์ผู้รับผิดชอบข้อมูล</span>
        </div>
      ) : (
        <>
          <div
            className={`quality-total clickable${selectedId === 'total' ? ' selected' : ''}`}
            role="button"
            tabIndex={0}
            aria-pressed={selectedId === 'total'}
            title="เปิดตารางข้อมูล"
            onClick={() => onSelectTotal?.()}
            onKeyDown={(ev) => {
              if (ev.key === 'Enter' || ev.key === ' ') {
                ev.preventDefault();
                onSelectTotal?.();
              }
            }}
          >
            <span>เหตุการณ์ที่รายงาน (6 ประเภท)</span>
            <b>{qualityShown.text}</b>
            <em>{qualityShown.text === 'ปกปิด' ? 'มีค่าปกปิดอยู่' : 'ครั้ง'}</em>
          </div>
          <div className="quality-grid">
            {EVENT_DEFS.map((e) => {
              const vals = periods
                .map((p) => cell(e.unit, e.metric, p)?.[3])
                .filter((v): v is number => v !== null && v !== undefined);
              const metricDef = METRIC_MAP.get(e.metric);
              const shown = metricDef
                ? aggregateDisplay(metricDef, vals, threshold)
                : { text: '—', suppressed: false };
              const open = () => onOpen(e.unit, e.metric);
              return (
                <div
                  key={e.metric}
                  className={`quality-item clickable${selectedId === e.metric ? ' selected' : ''}`}
                  role="button"
                  tabIndex={0}
                  aria-pressed={selectedId === e.metric}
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
      <div
        className={`sat-row clickable${selectedId === 'satisfaction' ? ' selected' : ''}`}
        role="button"
        tabIndex={0}
        aria-pressed={selectedId === 'satisfaction'}
        title="เปิดตารางข้อมูล"
        onClick={() => onSelectSat?.()}
        onKeyDown={(ev) => {
          if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            onSelectSat?.();
          }
        }}
      >
        <b>{satLast === null ? '—' : nf(satLast, 2)}</b>
        {satMixed ? (
          <span className="badge pending">หน่วยไม่ตรงกัน · รอตรวจสอบ</span>
        ) : (
          <span className="badge info">ร้อยละ</span>
        )}
      </div>
      <p className="caption">
        {satMixed
          ? 'มีทั้งสัดส่วนและร้อยละ จึงยังไม่เฉลี่ยหรือเปรียบเทียบ'
          : 'เป็นร้อยละในหน่วยเดียวกัน เปรียบเทียบแนวโน้มได้'}
      </p>
    </section>
  );
}

