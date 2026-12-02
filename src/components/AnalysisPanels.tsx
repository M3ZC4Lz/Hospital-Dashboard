import { useState } from 'react';
import { Heatmap } from './Charts';
import { PanelHead } from './PanelHead';
import { TH_MONTHS_SHORT, cell, nf } from '../lib/model';
import type { RoleId } from '../lib/model';
import {
  DEFINITION_PENDING_LABEL,
  RATE_GROUP_LABEL,
  RATE_SORT_LABEL,
  computeRate,
  computeRates,
  occupancyRows,
  rateVisible,
  sortRateRows,
} from '../lib/rates';
import type { RateDef, RateGroup, RateSort, RateValue } from '../lib/rates';

export interface RateRowView {
  id: string;
  label: string;
  formula: string;
  note: string;
  value: number | null;
  unitLabel: string;
  den: number | null;
  months: number;
  missingMonths: number;
  target: number | null;
  passes: boolean | null;
  smallN: boolean;
  definitionStatus: RateDef['definitionStatus'];
  definitionNote: string;
  onClick: () => void;
}

export function rateRows(
  defs: RateDef[],
  periods: string[],
  role: RoleId,
  onOpen: (metricId: string, unitId: string) => void,
): RateRowView[] {
  return defs
    .filter((def) => rateVisible(role, def))
    .map((def) => {
      const v: RateValue = computeRate(def, periods);
      return {
        id: def.id,
        label: def.label,
        formula: def.formula,
        note: def.note,
        value: v.value,
        unitLabel: def.unitLabel,
        den: v.den,
        months: v.months,
        missingMonths: v.missingMonths,
        target: v.target,
        passes: v.passes,
        smallN: v.smallN,
        definitionStatus: def.definitionStatus,
        definitionNote: def.definitionNote,
        onClick: () => onOpen(def.openMetric, def.units[0]),
      } satisfies RateRowView;
    });
}

function formatRate(row: RateRowView): string {
  if (row.value === null) return '—';
  return nf(row.value, row.value < 10 ? 2 : 1);
}

/** รายการอัตราพร้อมแถบเทียบ ตัวตั้ง/ตัวหาร และเกณฑ์เป้าหมาย */
export function RateList({ rows, compact }: { rows: RateRowView[]; compact?: boolean }) {
  const [sort, setSort] = useState<RateSort>('priority');
  const max = Math.max(1, ...rows.map((r) => r.value ?? 0));
  if (!rows.length) {
    return (
      <div className="lock-inline">ต้องมีสิทธิ์ผู้รับผิดชอบข้อมูลเพื่อดูอัตรากลุ่มนี้</div>
    );
  }
  const ordered = sortRateRows(rows, sort);
  const anyIssue = rows.some((r) => r.value === null || r.passes === false || r.smallN);
  return (
    <>
      {!compact && rows.length > 1 ? (
        <div className="rate-toolbar no-print">
          <label className="rate-sort">
            <span>จัดเรียง</span>
            <select value={sort} onChange={(e) => setSort(e.target.value as RateSort)}>
              {(Object.keys(RATE_SORT_LABEL) as RateSort[]).map((mode) => (
                <option key={mode} value={mode}>{RATE_SORT_LABEL[mode]}</option>
              ))}
            </select>
          </label>
          <span className="rate-sort-note">
            {sort === 'priority'
              ? anyIssue
                ? 'รายการที่ต้องตรวจก่อนอยู่ลำดับแรก'
                : 'ทุกอัตราคำนวณได้และผ่านเกณฑ์'
              : 'ค่าที่คำนวณไม่ได้อยู่ท้ายสุด'}
          </span>
        </div>
      ) : null}
    <div className={`rate-list${compact ? ' compact' : ''}`} role="list">
      {ordered.map((row) => (
        <button
          type="button"
          key={row.id}
          className={`rate-row${row.passes === false ? ' failing' : ''}`}
          role="listitem"
          onClick={row.onClick}
          title={`${row.label} · ${row.formula} — ${row.definitionNote}`}
        >
          <span className="rate-name">
            {row.label}
            <em>{row.formula}</em>
          </span>
          <span className="rate-value">
            {formatRate(row)}
            <b>{row.value === null ? '' : row.unitLabel}</b>
          </span>
          <span className="rate-track" aria-hidden="true">
            <i
              className={row.value === null ? 'empty' : row.passes === false ? 'bad' : row.target !== null ? 'ok' : ''}
              style={{ width: `${row.value === null ? 0 : Math.max((row.value / max) * 100, 2)}%` }}
            />
          </span>
          <span className="rate-meta">
            {row.den === null ? 'ไม่มีตัวหารในช่วงนี้' : `ตัวหาร ${nf(row.den)}`}
            {row.months ? ` · ${row.months} เดือน` : ''}
            {row.missingMonths ? ` · ขาด ${row.missingMonths} เดือน` : ''}
            {row.smallN ? ' · ตัวส่วนน้อยกว่าที่ควรสรุป' : ''}
            {row.target === null ? ' · ยังไม่กำหนดเกณฑ์' : ` · เป้า ${row.passes === false ? 'ไม่ผ่าน' : 'ผ่าน'} ≤ ${nf(row.target)}`}
            {row.definitionStatus === 'pending' ? <b className="rate-flag">{DEFINITION_PENDING_LABEL}</b> : null}
          </span>
        </button>
      ))}
    </div>
    </>
  );
}

function groupDefs(values: RateValue[]): RateDef[] {
  return values.map((v) => v.def);
}

export function RateGroupPanel({
  num,
  en,
  group,
  periods,
  role,
  onOpen,
  width = 'w7',
  chip,
}: {
  num: number;
  en: string;
  group: RateGroup;
  periods: string[];
  role: RoleId;
  onOpen: (metricId: string, unitId: string) => void;
  width?: 'w5' | 'w6' | 'w7';
  chip?: string;
}) {
  const rows = rateRows(groupDefs(computeRates(group, periods)), periods, role, onOpen);
  const pending = rows.filter((r) => r.definitionStatus === 'pending').length;
  return (
    <section className={`panel ${width}`}>
      <PanelHead
        num={num}
        en={en}
        th={RATE_GROUP_LABEL[group]}
        right={<span className="panel-chip">{chip ?? 'ช่วงที่เลือก'}</span>}
      />
      <RateList rows={rows} />
      <p className="caption">
        อัตรา = ตัวตั้ง ÷ ตัวหาร ของช่วงที่เลือก ไม่ใช่ค่าเฉลี่ยของอัตรารายเดือน · “—” คือคำนวณไม่ได้ ไม่ใช่ศูนย์ · คลิกแถวเพื่อเปิดตารางข้อมูลต้นทาง
        {pending
          ? ` · ${pending} อัตรายังรอยืนยันนิยามกับผู้รับผิดชอบข้อมูล (ชี้ที่แถวเพื่ออ่านสิ่งที่ต้องยืนยัน)`
          : ' · นิยามและตัวตั้ง/ตัวหารอ้างอิงตามพจนานุกรม'}
      </p>
    </section>
  );
}

export function BedOccupancyPanel({
  num,
  periods,
  width = 'w5',
}: {
  num: number;
  periods: string[];
  width?: 'w5' | 'w6' | 'w7';
}) {
  const rows = occupancyRows(periods);
  const known = rows.filter((r) => r.value !== null);
  const missing = rows.filter((r) => r.value === null);
  return (
    <section className={`panel ${width}`}>
      <PanelHead
        num={num}
        en="BED OCCUPANCY"
        th="อัตราครองเตียงรายหอผู้ป่วย"
        right={<span className="panel-chip">{missing.length ? 'ยังขาดจำนวนเตียง' : 'เทียบกับเตียงที่เปิดใช้'}</span>}
      />
      {known.length ? (
        <div className="occupancy-list" role="list">
          {known.map((row) => (
            <div key={row.unit} className="occupancy-row" role="listitem">
              <span>{row.label}</span>
              <span className="occupancy-track">
                <i style={{ width: `${Math.min(row.value ?? 0, 100)}%` }} />
              </span>
              <b>{nf(row.value, 1)}%</b>
              <em>
                {nf(row.bedDays)} วันนอน ÷ ({nf(row.beds)} เตียง × {nf(row.bedCapacity)} วัน)
              </em>
            </div>
          ))}
        </div>
      ) : null}
      {missing.length ? (
        <div className="occupancy-empty">
          <strong>ยังไม่มีจำนวนเตียงที่เปิดใช้ในไฟล์</strong>
          <span>
            เพิ่มจำนวนเตียงต่อหอที่ <code>src/data/benchmarks.json</code> ช่อง <code>beds</code> แล้วอัตราจะคำนวณเอง
            (ตอนนี้ยังไม่คำนวณเพื่อไม่ให้ได้ตัวเลขที่ไม่มีที่มา)
          </span>
          <span className="muted-line">หอที่รอจำนวนเตียง: {missing.map((r) => r.label).join(' · ')}</span>
        </div>
      ) : null}
      <p className="caption">
        อัตราครองเตียง = วันนอน ÷ (จำนวนเตียง × จำนวนวันในช่วงที่เลือก)
        {missing.length ? ' · ต้องยืนยันจำนวนเตียงกับผู้รับผิดชอบข้อมูลก่อนเผยแพร่' : ' · จำนวนเตียงอ้างอิงจาก benchmarks'}
      </p>
    </section>
  );
}

export function SeasonalityPanel({
  num,
  periods,
  unitId,
  unitShort,
  metricId,
  metricName,
  onSelect,
}: {
  num: number;
  periods: string[];
  unitId: string;
  unitShort: string;
  metricId: string;
  metricName: string;
  onSelect: (period: string) => void;
}) {
  const years = Array.from(new Set(periods.map((p) => p.slice(0, 4)))).sort();
  const first = years[0] ?? periods[0]?.slice(0, 4) ?? '2026';
  const rows = [String(Number(first) - 1), ...years].map((y) => ({ id: y, label: `พ.ศ. ${Number(y) + 543}` }));
  const columns = TH_MONTHS_SHORT.map((label, i) => ({ id: String(i + 1).padStart(2, '0'), label }));
  return (
    <section className="panel w6">
      <PanelHead
        num={num}
        en="SEASONALITY BY MONTH AND YEAR"
        th="รูปแบบตามฤดูกาลรายเดือนและรายปี"
        right={<span className="panel-chip">{metricName.length > 22 ? `${metricName.slice(0, 22)}…` : metricName}</span>}
      />
      <Heatmap
        rows={rows}
        columns={columns}
        valueFor={(yearId, monthId) => cell(unitId, metricId, `${yearId}-${monthId}`)?.[3] ?? null}
        onSelect={(yearId, monthId) => onSelect(`${yearId}-${monthId}`)}
        formatValue={(v) => nf(v)}
        label={`${metricName} ของ ${unitShort} รายเดือนและรายปี`}
      />
      <p className="caption">
        แถว = ปี พ.ศ. · คอลัมน์ = เดือน · ช่อง “—” คือยังไม่มีข้อมูลในช่วงนั้น ไม่ใช่ศูนย์ · คลิกช่องเพื่อเปิดตารางข้อมูล
      </p>
    </section>
  );
}
