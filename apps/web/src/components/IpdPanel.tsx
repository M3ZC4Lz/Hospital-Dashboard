import { PanelHead } from './PanelHead';
import { DonutChart } from './DonutChart';
import { nf } from '../lib/model';

interface Props {
  bedDays: number | null;
  bedShare: { id: string; label: string; value: number; color: string }[];
  ipdAlos: number | null;
  selectedUnitId?: string | null;
  selectedAlos?: boolean;
  onSelectUnit?: (unitId: string) => void;
  onSelectAlos?: () => void;
}

export function IpdPanel({
  bedDays,
  bedShare,
  ipdAlos,
  selectedUnitId,
  selectedAlos,
  onSelectUnit,
  onSelectAlos,
}: Props) {
  if (bedDays === null && !bedShare.length && ipdAlos === null) return null;
  return (
    <section className="panel w4">
      <PanelHead th="ผู้ป่วยในและการใช้เตียง" />
      <DonutChart
        items={bedShare}
        selected={selectedUnitId}
        onSelect={(id) => onSelectUnit?.(id)}
        label="สัดส่วนวันนอนรายหอผู้ป่วย"
        centerValue={bedDays === null ? '—' : nf(bedDays)}
        centerSub="วันนอน"
      />
      <div className="mini-stats two">
        <div
          className={`stat-click${selectedAlos ? ' selected' : ''}`}
          role="button"
          tabIndex={0}
          aria-pressed={selectedAlos}
          title="คำนวณจากวันนอนและจำนวนจำหน่ายหลายตัวชี้วัด"
          onClick={() => onSelectAlos?.()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onSelectAlos?.();
            }
          }}
        >
          <span>ALOS (W.5/W.6/NS)</span><b>{ipdAlos === null ? '—' : nf(ipdAlos, 1)}</b><em>วัน/ราย</em>
        </div>
        <div title="ต้องมีจำนวนเตียงที่เปิดใช้ต่อหอ (apps/web/src/data/benchmarks.json → beds)"><span>อัตราครองเตียง</span><b>—</b><em>ดูรายหอในหัวข้ออัตราครองเตียง</em></div>
      </div>
      <p className="caption">ALOS = วันนอน ÷ จำหน่าย · รอยืนยันนิยาม</p>
    </section>
  );
}
