import { BarChart } from './Charts';
import type { BarItem } from './Charts';
import { PanelHead } from './PanelHead';
import { nf, periodLabel } from '../lib/model';

interface Props {
  last: string;
  items: BarItem[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}

export function DeptPanel({ last, items, selectedId, onSelect }: Props) {
  if (!items.length) return null;
  return (
    <section className="panel w5">
      <PanelHead th="จำนวนผู้รับบริการแยกตามหน่วยงาน" right={<span className="panel-chip">{periodLabel(last)}</span>} />
      <BarChart
        items={items}
        selected={selectedId}
        onSelect={onSelect}
        formatValue={(v) => nf(v)}
        label="จำนวนผู้รับบริการตามหน่วยงาน"
      />
      <p className="caption">บางหน่วยนับต่างนิยาม (LR = มารดา, NS = ทารก) ไม่ควรบวกเป็นยอดเดียว</p>
    </section>
  );
}
