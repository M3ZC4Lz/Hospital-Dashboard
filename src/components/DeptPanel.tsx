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
  return (
    <section className="panel w5">
      <PanelHead num={3} en="PATIENT BY DEPARTMENT" th="จำนวนผู้รับบริการแยกตามหน่วยงาน" right={<span className="panel-chip">{periodLabel(last)}</span>} />
      <BarChart
        items={items}
        selected={selectedId}
        onSelect={onSelect}
        formatValue={(v) => nf(v)}
        label="จำนวนผู้รับบริการตามหน่วยงาน"
      />
      <p className="caption">คน/ราย ตามหน่วยบริการ · บางหน่วยงานนับคนต่างนิยาม (LR = มารดา, NS = ทารก) จึงไม่ควรนำไปบวกเป็นยอดเดียว</p>
    </section>
  );
}
