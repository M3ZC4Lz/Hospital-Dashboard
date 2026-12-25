import { useState } from 'react';
import { AltTable, ChartTableSwitch, Heatmap } from './Charts';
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
  targetPending: boolean;
  smallN: boolean;
  definitionStatus: RateDef['definitionStatus'];
  definitionNote: string;
  onClick: () => void;
}

export function rateRows(
  defs: RateDef[],
  periods: string[],
  role: RoleId,
  onOpen: (metricId: string, unitId: string, unitIds: string[], defId: string) => void,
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
        targetPending: v.targetPending,
        smallN: v.smallN,
        definitionStatus: def.definitionStatus,
        definitionNote: def.definitionNote,
        onClick: () => onOpen(def.openMetric, def.units[0], def.units, def.id),
      } satisfies RateRowView;
    });
}

function formatRate(row: RateRowView): string {
  if (row.value === null) return '—';
  return nf(row.value, row.value < 10 ? 2 : 1);
}

/** รายการอัตราพร้อมแถบเทียบ ตัวตั้ง/ตัวหาร และเกณฑ์เป้าหมาย */
export function RateList({ rows, compact, selectedId }: { rows: RateRowView[]; compact?: boolean; selectedId?: string | null }) {
  const [sort, setSort] = useState<RateSort>('priority');
  // แถวที่ไม่มีเป้าหมายใช้สเกลร่วมกัน ส่วนแถวมีเป้าหมายใช้ 2 เท่าของเป้า เพื่อให้ขีดเป้าหมายอยู่กลางแถบเสมอ
  const fallbackMax = Math.max(1, ...rows.map((r) => (r.target === null ? r.value ?? 0 : 0)));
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
      {ordered.map((row) => {
        const scaleMax = row.target !== null ? row.target * 2 : fallbackMax;
        return (
        <button
          type="button"
          key={row.id}
          className={`rate-row${row.passes === false ? ' failing' : ''}${selectedId === row.id ? ' selected' : ''}`}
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
              style={{ width: `${row.value === null ? 0 : Math.min(Math.max((row.value / scaleMax) * 100, 2), 100)}%` }}
            />
            {row.target !== null ? <b className="rate-target" style={{ left: '50%' }} /> : null}
          </span>
          <span className="rate-meta">
            {row.den === null ? 'ไม่มีตัวหารในช่วงนี้' : `ตัวหาร ${nf(row.den)}`}
            {row.months ? ` · ${row.months} เดือน` : ''}
            {row.missingMonths ? ` · ขาด ${row.missingMonths} เดือน` : ''}
            {row.smallN ? ' · ตัวส่วนน้อยกว่าที่ควรสรุป' : ''}
            {row.target !== null
              ? ` · เป้า ${row.passes === false ? 'ไม่ผ่าน' : 'ผ่าน'} ≤ ${nf(row.target)}`
              : ''}
            {row.definitionStatus === 'pending' ? <b className="rate-flag">{DEFINITION_PENDING_LABEL}</b> : null}
          </span>
        </button>
        );
      })}
    </div>
    </>
  );
}

function groupDefs(values: RateValue[]): RateDef[] {
  return values.map((v) => v.def);
}

export function RateGroupPanel({
  group,
  periods,
  role,
  selectedId,
  onOpen,
  width = 'w7',
  chip,
}: {
  group: RateGroup;
  periods: string[];
  role: RoleId;
  selectedId?: string | null;
  onOpen: (metricId: string, unitId: string, unitIds: string[], defId: string) => void;
  width?: 'w5' | 'w6' | 'w7';
  chip?: string;
}) {
  const rows = rateRows(groupDefs(computeRates(group, periods)), periods, role, onOpen);
  const pending = rows.filter((r) => r.definitionStatus === 'pending').length;
  const hasTarget = rows.some((r) => r.target !== null);
  const missingTargets = rows.filter((r) => r.target === null && !r.targetPending).length;
  const pendingTargets = rows.filter((r) => r.targetPending).length;
  return (
    <section className={`panel ${width}`}>
      <PanelHead
        th={RATE_GROUP_LABEL[group]}
        right={<span className="panel-chip">{chip ?? 'ช่วงที่เลือก'}</span>}
      />
      <RateList rows={rows} selectedId={selectedId} />
      <p className="caption">
        “—” = คำนวณไม่ได้ ไม่ใช่ศูนย์
        {hasTarget ? ' · ขีดดำ = เกณฑ์เป้าหมาย' : ''}
        {pending ? ` · ${pending} อัตรารอยืนยันนิยาม` : ''}
        {missingTargets ? ' · ยังไม่กำหนดเกณฑ์เป้าหมาย' : ''}
        {pendingTargets ? ' · เกณฑ์เป้าหมายรอยืนยัน' : ''}
      </p>
    </section>
  );
}

export function BedOccupancyPanel({
  periods,
  width = 'w5',
  selectedUnitId,
  onSelect,
}: {
  periods: string[];
  width?: 'w5' | 'w6' | 'w7';
  selectedUnitId?: string | null;
  onSelect?: (unitId: string, metricId: string) => void;
}) {
  const rows = occupancyRows(periods);
  const known = rows.filter((r) => r.value !== null);
  const missing = rows.filter((r) => r.value === null);
  const noBeds = known.length === 0;
  return (
    <section className={`panel ${width}`}>
      <PanelHead
        th="อัตราครองเตียงรายหอผู้ป่วย"
        right={<span className="panel-chip">{noBeds ? 'ยังไม่กำหนดจำนวนเตียง' : 'เทียบกับเตียงที่เปิดใช้'}</span>}
      />
      {known.length ? (
        <div className="occupancy-list" role="list">
          {known.map((row) => (
            <button
              type="button"
              key={row.unit}
              className={`occupancy-row${selectedUnitId === row.unit ? ' selected' : ''}`}
              role="listitem"
              title="เปิดตารางข้อมูล"
              onClick={() => onSelect?.(row.unit, row.unit === 'ICU' ? 'icu_bed_days' : 'ward_bed_days')}
            >
              <span>{row.label}</span>
              <span className="occupancy-track">
                <i style={{ width: `${Math.min(row.value ?? 0, 100)}%` }} />
              </span>
              <b>{nf(row.value, 1)}%</b>
              <em>
                {nf(row.bedDays)} วันนอน ÷ ({nf(row.beds)} เตียง × {nf(row.bedCapacity)} วัน)
              </em>
            </button>
          ))}
        </div>
      ) : null}
      {missing.length ? (
        <div className="occupancy-empty">
          <strong>{noBeds ? 'ยังไม่กำหนดจำนวนเตียง' : 'ไม่มีข้อมูลบางหน่วยงาน'}</strong>
          <span>
            {noBeds
              ? 'ต้องกำหนดจำนวนเตียงของแต่ละหอผู้ป่วยก่อน จึงจะคำนวณอัตราครองเตียงได้'
              : 'หน่วยงานที่เหลือยังไม่มีวันนอนในช่วงเวลาที่เลือก'}
          </span>
          <span className="muted-line">รอ: {missing.map((r) => r.label).join(' · ')}</span>
        </div>
      ) : null}
      <p className="caption">
        อัตราครองเตียง = วันนอน ÷ (เตียง × วัน)
        {noBeds ? ' · ยังไม่กำหนดจำนวนเตียง' : ''}
      </p>
    </section>
  );
}

export function SeasonalityPanel({
  periods,
  unitId,
  unitShort,
  metricId,
  metricName,
  selected,
  onSelect,
}: {
  periods: string[];
  unitId: string;
  unitShort: string;
  metricId: string;
  metricName: string;
  selected?: { rowId: string; colId: string } | null;
  onSelect: (period: string) => void;
}) {
  const years = Array.from(new Set(periods.map((p) => p.slice(0, 4)))).sort();
  const first = years[0] ?? periods[0]?.slice(0, 4) ?? '2026';
  const rows = [String(Number(first) - 1), ...years].map((y) => ({ id: y, label: `พ.ศ. ${Number(y) + 543}` }));
  const columns = TH_MONTHS_SHORT.map((label, i) => ({ id: String(i + 1).padStart(2, '0'), label }));
  return (
    <section className="panel w6">
      <PanelHead
        th="รูปแบบตามฤดูกาลรายเดือนและรายปี"
        right={<span className="panel-chip">{metricName.length > 22 ? `${metricName.slice(0, 22)}…` : metricName}</span>}
      />
      <ChartTableSwitch
        label={`${metricName} ของ ${unitShort} รายเดือนและรายปี`}
        chart={
          <Heatmap
            rows={rows}
            columns={columns}
            valueFor={(yearId, monthId) => cell(unitId, metricId, `${yearId}-${monthId}`)?.[3] ?? null}
            selected={selected}
            onSelect={(yearId, monthId) => onSelect(`${yearId}-${monthId}`)}
            formatValue={(v) => nf(v)}
            label={`${metricName} ของ ${unitShort} รายเดือนและรายปี`}
          />
        }
        table={
          <AltTable
            open
            caption={`${metricName} · ${unitShort}`}
            columns={['ปี', ...TH_MONTHS_SHORT]}
            highlight={selected?.rowId}
            onSelectRow={(yearId) => onSelect(`${yearId}-${(periods[periods.length - 1]?.slice(5) ?? '10')}`)}
            rows={rows.map((r) => ({
              key: r.id,
              cells: [
                r.label,
                ...columns.map((c) => {
                  const v = cell(unitId, metricId, `${r.id}-${c.id}`)?.[3] ?? null;
                  return v === null ? '—' : nf(v);
                }),
              ],
            }))}
          />
        }
      />
      <p className="caption">แถว = ปี · คอลัมน์ = เดือน · — = ไม่มีข้อมูล (ไม่ใช่ศูนย์)</p>
    </section>
  );
}
