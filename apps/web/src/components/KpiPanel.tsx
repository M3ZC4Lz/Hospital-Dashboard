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
  title: string;
  tiles: KpiTile[];
  periodCount: number;
  selectedId?: string | null;
  onOpen: (tile: KpiTile) => void;
}

export function KpiPanel({ title, tiles, periodCount, selectedId, onOpen }: Props) {
  if (!tiles.length) return null;
  return (
    <>
        <section className="panel w12">
          <PanelHead
            th={title}
            right={<span className="panel-chip">{periodCount} เดือน</span>}
          />
          <div className="tiles">
            {tiles.map((t) => (
              <article
                className={`tile tone-${t.tone} clickable${selectedId === t.id ? ' selected' : ''}`}
                key={t.id}
                role="button"
                tabIndex={0}
                aria-pressed={selectedId === t.id}
                title="เปิดตารางข้อมูล"
                onClick={() => onOpen(t)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onOpen(t);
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
                ) : null}
                {t.note ? <div className="tile-note">{t.note}</div> : null}
              </article>
            ))}
          </div>
        </section>
    </>
  );
}
