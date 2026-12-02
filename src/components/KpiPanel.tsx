import { Icon } from './Icons';
import type { IconName } from './Icons';
import { PanelHead } from './PanelHead';
import { nf } from '../lib/model';

export interface KpiTile {
  id: string;
  icon: IconName;
  tone: string;
  label: string;
  value: string;
  unit: string;
  metricId: string;
  unitId: string;
  note?: string;
  delta?: { pct: number; label: string } | null;
}

interface Props {
  tiles: KpiTile[];
  periodCount: number;
  roleLabel: string;
  onOpen: (unitId: string, metricId: string) => void;
}

export function KpiPanel({ tiles, periodCount, roleLabel, onOpen }: Props) {
  return (
    <>
        <section className="panel w12">
          <PanelHead
            num={1}
            en="HOSPITAL KPI SUMMARY"
            th="ภาพรวมตัวชี้วัดโรงพยาบาล"
            right={<span className="panel-chip">{periodCount} เดือน · {roleLabel}</span>}
          />
          <div className="tiles">
            {tiles.map((t) => (
              <article
                className={`tile tone-${t.tone} clickable`}
                key={t.id}
                role="button"
                tabIndex={0}
                title="เปิดตารางข้อมูล"
                onClick={() => onOpen(t.unitId, t.metricId)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onOpen(t.unitId, t.metricId);
                  }
                }}
              >
                <span className="tile-icon"><Icon name={t.icon} size={18} /></span>
                <div className="tile-label">{t.label}</div>
                <div className="tile-value">
                  {t.value}
                  <span>{t.unit}</span>
                </div>
                {t.delta ? (
                  <div className="tile-delta">
                    <b className={t.delta.pct >= 0 ? 'up' : 'down'}>{t.delta.pct >= 0 ? '▲' : '▼'} {nf(Math.abs(t.delta.pct), 1)}%</b>
                    <em>{t.delta.label}</em>
                  </div>
                ) : (
                  <div className="tile-delta"><em>ไม่มีช่วงเทียบ</em></div>
                )}
                {t.note ? <div className="tile-note">{t.note}</div> : null}
              </article>
            ))}
          </div>
        </section>
    </>
  );
}
