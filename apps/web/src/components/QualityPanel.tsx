import { Icon } from './Icons';
import { PanelHead } from './PanelHead';
import { EVENT_DEFS } from '../lib/dashboardView';
import { METRIC_MAP, aggregateDisplay, cell, nf, periodLabel, periodShort } from '../lib/model';

interface Props {
  periods: string[];
  qualityHidden: boolean;
  qualityShown: { text: string };
  satLast: number | null;
  selectedId?: string | null;
  onOpen: (unitId: string, metricId: string) => void;
  onSelectTotal?: () => void;
  onSelectSat?: () => void;
}

export function QualityPanel({ periods, qualityHidden, qualityShown, satLast, selectedId, onOpen, onSelectTotal, onSelectSat }: Props) {
  const last = periods[periods.length - 1];
  const range = periods.length > 1
    ? `${periodShort(periods[0])}–${periodShort(last)}`
    : last ? periodLabel(last) : 'ไม่ได้เลือกงวด';
  const coveredMonths = periods.filter((p) => EVENT_DEFS.some((e) => {
    const v = cell(e.unit, e.metric, p)?.[3];
    return v !== null && v !== undefined;
  })).length;
  const satValues = periods
    .map((p) => cell('OPD2', 'satisfaction', p)?.[3])
    .filter((v): v is number => v !== null && v !== undefined);
  const satMixed = satValues.some((v) => v <= 1) && satValues.some((v) => v > 1);
  return (
    <section className="panel w5">
      <PanelHead th="คุณภาพ ความปลอดภัย และความพึงพอใจ" />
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
            <span>รวมรายการเหตุการณ์ที่รายงาน ({EVENT_DEFS.length} ประเภท)</span>
            <b>{qualityShown.text}</b>
            <em>ครั้ง</em>
            <small>{range} · มีข้อมูล {coveredMonths}/{periods.length} เดือน · ผลรวมตามประเภทที่รายงาน</small>
          </div>
          <div className="quality-grid">
            {EVENT_DEFS.map((e) => {
              const vals = periods
                .map((p) => cell(e.unit, e.metric, p)?.[3])
                .filter((v): v is number => v !== null && v !== undefined);
              const metricDef = METRIC_MAP.get(e.metric);
              const shown = metricDef && vals.length ? aggregateDisplay(metricDef, vals) : { text: '—' };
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
                  <b>{shown.text}</b>
                </div>
              );
            })}
          </div>
        </>
      )}
      <div className="subhead">ความพึงพอใจ OPD 2 · {last ? periodLabel(last) : 'ไม่ได้เลือกงวด'}</div>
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
        <span className={satMixed || satLast !== null ? 'badge pending' : 'badge info'}>
          {satLast === null ? 'ไม่มีค่าในงวดนี้' : 'ค่าตามรายงาน · รอยืนยันหน่วย'}
        </span>
      </div>
      <p className="caption">
        {satMixed
          ? 'ข้อมูลอาจปนสัดส่วนและร้อยละ ควรตรวจสอบหน่วยก่อนเปรียบเทียบ'
          : 'แสดงค่ารายงานงวดล่าสุดที่เลือก เปิดตารางเพื่อดูแหล่งอ้างอิง'}
      </p>
    </section>
  );
}

