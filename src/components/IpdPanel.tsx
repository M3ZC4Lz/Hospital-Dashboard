import { PanelHead } from './PanelHead';
import { nf } from '../lib/model';

interface Props {
  bedDays: number;
  bedShare: { label: string; value: number; color: string }[];
  bedTotal: number;
  donutStops: string;
  ipdAlos: number | null;
}

export function IpdPanel({ bedDays, bedShare, bedTotal, donutStops, ipdAlos }: Props) {
  return (
    <section className="panel w4">
      <PanelHead num={5} en="IPD & BED MANAGEMENT" th="ผู้ป่วยในและการใช้เตียง" />
      <div className="donut-wrap">
        <div className="donut" style={{ background: `conic-gradient(${donutStops})` }} role="img" aria-label="สัดส่วนวันนอนรายหอผู้ป่วย">
          <span>{nf(bedDays)}<em>วันนอน</em></span>
        </div>
        <div className="donut-legend">
          {bedShare.map((b) => (
            <div key={b.label}>
              <i style={{ background: b.color }} />
              <span>{b.label}</span>
              <b>{nf(b.value)}</b>
              <em>{nf((b.value / bedTotal) * 100, 1)}%</em>
            </div>
          ))}
        </div>
      </div>
      <div className="mini-stats two">
        <div title="คำนวณจากวันนอนและจำนวนจำหน่ายหลายตัวชี้วัด"><span>ALOS (W.5/W.6/NS)</span><b>{ipdAlos === null ? '—' : nf(ipdAlos, 1)}</b><em>วัน/ราย</em></div>
        <div title="ต้องมีจำนวนเตียงที่เปิดใช้ต่อหอ (src/data/benchmarks.json → beds)"><span>อัตราครองเตียง</span><b>—</b><em>รอจำนวนเตียง</em></div>
      </div>
      <p className="caption">ALOS คำนวณจากวันนอน ÷ จำนวนจำหน่าย ตามนิยามที่เสนอ รอผู้รับผิดชอบยืนยัน</p>
    </section>
  );
}
