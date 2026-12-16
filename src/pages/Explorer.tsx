import { useEffect, useMemo, useState } from 'react';
import {
  ALL_PERIODS,
  DATA,
  META,
  METRIC_MAP,
  MONTHLY_2026,
  ROLES,
  aggLabel,
  canViewCategory,
  canViewMetric,

  cell,
  display,
  nf,
  nowLabel,
  periodLabel,
  periodRange,
  quarterLabel,
  statusLabel,
  unitsWithMetric,
  yearLabel,
} from '../lib/model';
import type { RoleId, Status } from '../lib/model';
import { downloadCsv, toCsvWithMeta } from '../lib/csv';
import { Sparkline } from '../components/Sparkline';
import { calendarYearRange, fiscalYearRange, thaiFiscalYearOf } from '../lib/fiscalYear';

type GroupBy = 'month' | 'quarter' | 'year' | 'unit';
type SortKey = 'period' | 'value';

interface ResultRow {
  key: string;
  sortPeriod: string;
  periodLabel: string;
  unitId: string;
  value: number | null;
  status: Status;
  source: string;
  cells: number;
  protected?: boolean;
}

interface Columns {
  period: boolean;
  unit: boolean;
  metric: boolean;
  value: boolean;
  measure: boolean;
  status: boolean;
  source: boolean;
}

const DEFAULT_COLUMNS: Columns = {
  period: true,
  unit: true,
  metric: true,
  value: true,
  measure: true,
  status: true,
  source: true,
};

interface SavedView {
  name: string;
  metricId: string;
  units: string[];
  from: string;
  to: string;
  groupBy: GroupBy;
  columns: Columns;
  sort: SortKey;
  dir: 'asc' | 'desc';
  dataVersion?: string;
}

const STORAGE_KEY = 'nursing.views.v1';

export default function Explorer({ role, threshold }: { role: RoleId; threshold: number }) {
  const params = new URLSearchParams(window.location.search);
  const [metricId, setMetricId] = useState(() => {
    const id = params.get('metric');
    return id && METRIC_MAP.has(id) ? id : 'hosp_visitors_visit';
  });
  const [metricQuery, setMetricQuery] = useState('');
  const [units, setUnits] = useState<string[]>(() => {
    const raw = params.get('units');
    return raw ? raw.split(',').filter((u) => DATA.units.some((x) => x.id === u)) : [];
  });
  const [from, setFrom] = useState(() => {
    const v = params.get('from');
    return v && MONTHLY_2026.includes(v) ? v : MONTHLY_2026[0];
  });
  const [to, setTo] = useState(() => {
    const v = params.get('to');
    return v && MONTHLY_2026.includes(v) ? v : MONTHLY_2026[MONTHLY_2026.length - 1];
  });
  const [groupBy, setGroupBy] = useState<GroupBy>(() => {
    const g = params.get('group') as GroupBy | null;
    return g ?? 'month';
  });
  const [sort, setSort] = useState<SortKey>('period');
  const [dir, setDir] = useState<'asc' | 'desc'>('asc');
  const [columns, setColumns] = useState<Columns>(DEFAULT_COLUMNS);
  const [page, setPage] = useState(0);
  const [showEmpty, setShowEmpty] = useState(true);
  const [viewName, setViewName] = useState('');
  const [saved, setSaved] = useState<SavedView[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]') as SavedView[];
    } catch {
      return [];
    }
  });
  const [flash, setFlash] = useState<string | null>(null);

  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 4000);
    return () => clearTimeout(t);
  }, [flash]);

  const metric = METRIC_MAP.get(metricId) ?? DATA.metrics[0];
  const accessibleMetrics = useMemo(
    () => DATA.metrics.filter((m) => canViewMetric(role, m)),
    [role],
  );
  const metricMatches = useMemo(() => {
    const q = metricQuery.trim().toLowerCase();
    if (!q) return accessibleMetrics;
    return accessibleMetrics.filter(
      (m) => m.name.toLowerCase().includes(q) || m.id.toLowerCase().includes(q),
    );
  }, [accessibleMetrics, metricQuery]);
  const periods = useMemo(() => periodRange(from, to), [from, to]);

  useEffect(() => {
    if (metric.agg !== 'sum' && groupBy !== 'month') {
      setGroupBy('month');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [metricId]);

  useEffect(() => {
    setPage(0);
  }, [metricId, units, from, to, groupBy, sort, dir, showEmpty]);

  const scopeUnits = units.length ? units : unitsWithMetric(metric.id);
  const showTrend = groupBy === 'unit';

  // แนวโน้มรายเดือนต่อหน่วยงาน — ค่าไม่มีข้อมูลและค่าที่ถูกปกปิดเป็น null เพื่อไม่ให้กราฟเปิดเผยค่า
  const trends = useMemo(() => {
    const map = new Map<string, (number | null)[]>();
    for (const u of scopeUnits) {
      map.set(
        u,
        periods.map((p) => {
          const v = cell(u, metric.id, p)?.[3] ?? null;
          if (v !== null && metric.category === 'quality' && v > 0 && v < threshold) return null;
          return v;
        }),
      );
    }
    return map;
  }, [scopeUnits, periods, metric.id, metric.category, threshold]);

  const results = useMemo<ResultRow[]>(() => {
    const out: ResultRow[] = [];
    if (groupBy === 'month') {
      for (const u of scopeUnits) {
        for (const p of periods) {
          const row = cell(u, metric.id, p);
          if (!showEmpty && (!row || row[3] === null)) continue;
          out.push({
            key: `${u}|${p}`,
            sortPeriod: p,
            periodLabel: periodLabel(p),
            unitId: u,
            value: row ? row[3] : null,
            status: (row ? row[4] : 'awaiting') as Status,
            source: row ? DATA.sources[row[5]].sheet : '—',
            cells: 1,
          });
        }
      }
      return out;
    }
    const buckets = new Map<string, { label: string; sortPeriod: string; unitId: string; values: number[]; present: number; total: number; sources: Set<string>; hadSuppressed: boolean }>();
    for (const u of scopeUnits) {
      for (const p of periods) {
        const row = cell(u, metric.id, p);
        let key: string;
        let label: string;
        if (groupBy === 'quarter') {
          const [y, m] = p.split('-').map(Number);
          const q = Math.floor((m - 1) / 3) + 1;
          key = `${u}|${y}-Q${q}`;
          label = quarterLabel(p);
        } else if (groupBy === 'year') {
          key = `${u}|${p.slice(0, 4)}`;
          label = yearLabel(p);
        } else {
          key = u;
          label = 'รวมช่วงที่เลือก';
        }
        let b = buckets.get(key);
        if (!b) {
          b = { label, sortPeriod: groupBy === 'unit' ? '' : p, unitId: u, values: [], present: 0, total: 0, sources: new Set(), hadSuppressed: false };
          buckets.set(key, b);
        }
        b.total += 1;
        if (row && row[3] !== null) {
          b.values.push(row[3]);
          b.present += 1;
          b.sources.add(DATA.sources[row[5]].sheet);
          if (metric.category === 'quality' && row[3] > 0 && row[3] < threshold) b.hadSuppressed = true;
        }
      }
    }
    for (const [key, b] of buckets) {
      if (!showEmpty && b.present === 0) continue;
      const value = b.present ? b.values.reduce((a, c) => a + c, 0) : null;
      out.push({
        key,
        sortPeriod: b.sortPeriod,
        periodLabel: groupBy === 'unit' ? `${periodLabel(from)}–${periodLabel(to)}` : b.label,
        unitId: b.unitId,
        value,
        status: b.present === b.total && b.total > 0 ? 'ok' : b.present > 0 ? 'check' : 'awaiting',
        source: Array.from(b.sources).join(', ') || '—',
        cells: b.present,
        protected: b.hadSuppressed,
      });
    }
    return out;
  }, [groupBy, scopeUnits, periods, metric.id, showEmpty, from, to, threshold, metric.category]);

  const sorted = useMemo(() => {
    const copy = [...results];
    copy.sort((a, b) => {
      let cmp: number;
      if (sort === 'value') cmp = (a.value ?? -Infinity) - (b.value ?? -Infinity);
      else cmp = a.sortPeriod.localeCompare(b.sortPeriod) || a.unitId.localeCompare(b.unitId);
      return dir === 'asc' ? cmp : -cmp;
    });
    return copy;
  }, [results, sort, dir]);

  const PER_PAGE = 14;
  const pageCount = Math.max(1, Math.ceil(sorted.length / PER_PAGE));
  const current = Math.min(page, pageCount - 1);
  const pageRows = sorted.slice(current * PER_PAGE, current * PER_PAGE + PER_PAGE);

  const allowedGroups: GroupBy[] = metric.agg === 'sum' ? ['month', 'quarter', 'year', 'unit'] : ['month'];
  const groupLabels: Record<GroupBy, string> = {
    month: 'รายเดือน',
    quarter: 'รายไตรมาส',
    year: 'รายปี',
    unit: 'ตามหน่วยงาน',
  };

  const buildUrl = () => {
    const p = new URLSearchParams({
      page: 'explorer',
      metric: metricId,
      units: units.join(','),
      from,
      to,
      group: groupBy,
    });
    return `${window.location.origin}${window.location.pathname}?${p.toString()}`;
  };

  const share = async () => {
    const url = buildUrl();
    try {
      await navigator.clipboard.writeText(url);
      setFlash('คัดลอกลิงก์แล้ว · ผู้รับเห็นตามสิทธิ์ของตน');
    } catch {
      setFlash(`ลิงก์มุมมอง: ${url}`);
    }
  };

  const saveView = () => {
    const name = viewName.trim() || `${metric.name} · ${periodLabel(from)}–${periodLabel(to)}`;
    const view: SavedView = { name, metricId, units, from, to, groupBy, columns, sort, dir, dataVersion: META.dataVersion };
    const next = [view, ...saved.filter((v) => v.name !== name)].slice(0, 12);
    setSaved(next);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    setViewName('');
    setFlash(`บันทึกมุมมอง “${name}” แล้ว`);
  };

  const loadView = (v: SavedView) => {
    setMetricId(v.metricId);
    setUnits(v.units);
    setFrom(v.from);
    setTo(v.to);
    setGroupBy(v.groupBy);
    setColumns(v.columns);
    setSort(v.sort);
    setDir(v.dir);
    setFlash(`เปิดมุมมอง “${v.name}” แล้ว`);
  };

  const removeView = (name: string) => {
    const next = saved.filter((v) => v.name !== name);
    setSaved(next);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  };

  const exportCsv = () => {
    const header: string[] = [];
    if (columns.period) header.push('ช่วงเวลา');
    if (columns.unit) header.push('หน่วยงาน');
    if (columns.metric) header.push('ตัวชี้วัด');
    if (columns.value) header.push('ค่า');
    if (columns.measure) header.push('หน่วย');
    if (columns.status) header.push('สถานะ');
    if (columns.source) header.push('แหล่งข้อมูล');
    downloadCsv(
      `explore-${metric.id}-${from}_${to}.csv`,
      toCsvWithMeta(
        [
          `รายงาน: สำรวจข้อมูล · ${metric.name}`,
          `ช่วงเวลา: ${periodLabel(from)} – ${periodLabel(to)}`,
          `หน่วยงาน: ${units.length ? units.join(', ') : 'ทุกหน่วยงานที่มีข้อมูล'}`,
          `จัดกลุ่ม: ${groupLabels[groupBy]} · วิธีสรุป: ${aggLabel(metric.agg)}`,
          `รุ่นข้อมูล: ${META.dataVersion} · นำเข้า ${META.importedAt} · ไฟล์ ${META.sourceFile}`,
          `ผู้ส่งออก: ${ROLES.find((r) => r.id === role)?.label ?? role} · ${nowLabel()}`,
          `เกณฑ์ปกปิดค่าน้อย N = ${threshold} (หมวดคุณภาพและความปลอดภัย) · ค่าที่ปกปิดแสดงเป็น <N หรือ “ปกปิด”`,
        ],
        header,
        sorted.map((r) => {
          const cells: (string | number | null)[] = [];
          if (columns.period) cells.push(r.periodLabel);
          if (columns.unit) cells.push(DATA.units.find((u) => u.id === r.unitId)?.short ?? r.unitId);
          if (columns.metric) cells.push(metric.name);
          if (columns.value) {
            cells.push(r.protected ? 'ปกปิด' : display(metric, r.value, r.status, threshold).text);
          }
          if (columns.measure) cells.push(metric.unit);
          if (columns.status) cells.push(statusLabel(r.status));
          if (columns.source) cells.push(r.source);
          return cells;
        }),
      ),
    );
  };

  const toggleColumn = (key: keyof Columns) => setColumns((c) => ({ ...c, [key]: !c[key] }));

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>สำรวจข้อมูล</h1>
          <p className="page-sub">เลือกคอลัมน์ กรอง จัดกลุ่ม และสรุปตามชนิดการรวมยอด</p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn" onClick={share}>คัดลอกลิงก์มุมมอง</button>
          <button type="button" className="btn primary" onClick={exportCsv}>ส่งออก CSV</button>
        </div>
      </div>

      {flash ? <div className="notice success">{flash}</div> : null}

      <section className="card">
        <div className="explorer-controls">
          <label className="field wide">
            <span>ตัวชี้วัด</span>
            <input
              className="text-input metric-search"
              type="search"
              value={metricQuery}
              onChange={(e) => setMetricQuery(e.target.value)}
              placeholder="ค้นหาชื่อหรือรหัสตัวชี้วัด"
              aria-label="ค้นหาตัวชี้วัด"
            />
            <select value={metricId} onChange={(e) => setMetricId(e.target.value)}>
              {metricQuery.trim() && !metricMatches.some((m) => m.id === metricId) ? (
                <option value={metricId}>{metric.name}</option>
              ) : null}
              {Object.entries(DATA.categories)
                .filter(([id]) => canViewCategory(role, id))
                .map(([id, label]) => {
                  const opts = metricMatches.filter((m) => m.category === id);
                  if (!opts.length) return null;
                  return (
                    <optgroup key={id} label={label}>
                      {opts.map((m) => (
                        <option key={m.id} value={m.id}>{m.name}</option>
                      ))}
                    </optgroup>
                  );
                })}
            </select>
          </label>
          <label className="field">
            <span>ตั้งแต่</span>
            <select value={from} onChange={(e) => { setFrom(e.target.value); if (e.target.value > to) setTo(e.target.value); }}>
              {ALL_PERIODS.map((p) => <option key={p} value={p}>{periodLabel(p)}</option>)}
            </select>
          </label>
          <label className="field">
            <span>ถึง</span>
            <select value={to} onChange={(e) => { setTo(e.target.value); if (e.target.value < from) setFrom(e.target.value); }}>
              {ALL_PERIODS.map((p) => <option key={p} value={p}>{periodLabel(p)}</option>)}
            </select>
          </label>
          <div className="field">
            <span>ช่วงด่วน</span>
            <div className="chips">
              {(() => {
                const latestBe = Number(META.coverageEnd.slice(0, 4)) + 543;
                const fy = thaiFiscalYearOf(META.coverageEnd);
                const fyRange = fiscalYearRange(fy, ALL_PERIODS);
                const calRange = calendarYearRange(latestBe, ALL_PERIODS);
                return (
                  <>
                    {calRange ? (
                      <button
                        type="button"
                        className={`chip${from === calRange.from && to === calRange.to ? ' active' : ''}`}
                        onClick={() => { setFrom(calRange.from); setTo(calRange.to); }}
                      >
                        ปี {latestBe}
                      </button>
                    ) : null}
                    {fyRange ? (
                      <button
                        type="button"
                        className={`chip${from === fyRange.from && to === fyRange.to ? ' active' : ''}`}
                        onClick={() => { setFrom(fyRange.from); setTo(fyRange.to); }}
                      >
                        ปีงบฯ {fy}
                      </button>
                    ) : null}
                  </>
                );
              })()}
            </div>
          </div>
          <label className="field">
            <span>จัดกลุ่ม / สรุป</span>
            <select value={groupBy} onChange={(e) => setGroupBy(e.target.value as GroupBy)}>
              {allowedGroups.map((g) => (
                <option key={g} value={g}>{groupLabels[g]}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>เรียงตาม</span>
            <select
              value={`${sort}:${dir}`}
              onChange={(e) => {
                const [s, d] = e.target.value.split(':');
                setSort(s as SortKey);
                setDir(d as 'asc' | 'desc');
              }}
            >
              <option value="period:asc">ช่วงเวลา เก่า → ใหม่</option>
              <option value="period:desc">ช่วงเวลา ใหม่ → เก่า</option>
              <option value="value:desc">ค่ามาก → น้อย</option>
              <option value="value:asc">ค่าน้อย → มาก</option>
            </select>
          </label>
        </div>

        <div className="explorer-row">
          <div className="field grow">
            <span>หน่วยงาน</span>
            <div className="chips">
              <button type="button" className={`chip${units.length === 0 ? ' active' : ''}`} onClick={() => setUnits([])}>
                ทุกหน่วยงาน
              </button>
              {unitsWithMetric(metric.id).map((id) => {
                const u = DATA.units.find((x) => x.id === id)!;
                return (
                  <button
                    key={id}
                    type="button"
                    className={`chip${units.includes(id) ? ' active' : ''}`}
                    onClick={() => setUnits((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))}
                    aria-pressed={units.includes(id)}
                  >
                    {u.short}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="explorer-row">
          <div className="field grow">
            <span>คอลัมน์ที่แสดง</span>
            <div className="chips">
              {([
                ['period', 'ช่วงเวลา'],
                ['unit', 'หน่วยงาน'],
                ['metric', 'ตัวชี้วัด'],
                ['value', 'ค่า'],
                ['measure', 'หน่วย'],
                ['status', 'สถานะ'],
                ['source', 'แหล่งข้อมูล'],
              ] as [keyof Columns, string][]).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`chip${columns[key] ? ' active' : ''}`}
                  onClick={() => toggleColumn(key)}
                  aria-pressed={columns[key]}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <label className="check field">
            <input type="checkbox" checked={showEmpty} onChange={(e) => setShowEmpty(e.target.checked)} />
            <span>แสดงแถวที่ยังไม่มีค่า</span>
          </label>
        </div>

        <div className="agg-panel">
          <span className="pill">{aggLabel(metric.agg)}</span>
          <div className="supported">
            <span className="muted">สรุปได้:</span>
            {allowedGroups.map((g) => <span key={g} className="pill soft">{groupLabels[g]}</span>)}
            {metric.agg !== 'sum' ? (
              <span className="pill warn">ไม่รวมข้ามเดือน/หน่วยงาน</span>
            ) : null}
          </div>
        </div>
        <p className="caption">
          ที่มา: {META.sourceFile} · {META.dataVersion} · N = {threshold} (เฉพาะหมวดคุณภาพ)
        </p>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <h2>ผลลัพธ์</h2>
            <p>{metric.name} · {groupLabels[groupBy]} · {nf(sorted.length)} แถว</p>
          </div>
          <div className="saved-controls no-print">
            <input
              type="text"
              value={viewName}
              onChange={(e) => setViewName(e.target.value)}
              placeholder="ชื่อมุมมองใหม่"
              className="text-input"
              aria-label="ชื่อมุมมอง"
            />
            <button type="button" className="btn" onClick={saveView}>บันทึกมุมมอง</button>
          </div>
        </div>

        <div className="table-scroll">
          <table className="data">
            <thead>
              <tr>
                {columns.period && <th>ช่วงเวลา</th>}
                {columns.unit && <th>หน่วยงาน</th>}
                {columns.metric && <th>ตัวชี้วัด</th>}
                {columns.value && <th className="right">ค่า</th>}
                {showTrend && <th>แนวโน้มรายเดือน</th>}
                {columns.measure && <th>หน่วย</th>}
                {columns.status && <th>สถานะ</th>}
                {columns.source && <th>แหล่งข้อมูล</th>}
              </tr>
            </thead>
            <tbody>
              {pageRows.map((r) => {
                const shown = r.protected
                  ? { text: 'ปกปิด', suppressed: true, numeric: r.value }
                  : display(metric, r.value, r.status, threshold);
                const unit = DATA.units.find((u) => u.id === r.unitId);
                return (
                  <tr key={r.key}>
                    {columns.period && <td>{r.periodLabel}</td>}
                    {columns.unit && <td>{unit?.short ?? r.unitId}</td>}
                    {columns.metric && <td className="muted-cell">{metric.name}</td>}
                    {columns.value && <td className={`right strong${shown.suppressed ? ' suppressed' : ''}`}>{shown.text}</td>}
                    {showTrend && (
                      <td>
                        {trends.get(r.unitId)?.some((v) => v !== null) ? (
                          <Sparkline
                            values={trends.get(r.unitId) ?? []}
                            label={`แนวโน้มรายเดือน ${unit?.short ?? r.unitId} · ${metric.name}`}
                          />
                        ) : (
                          <span className="muted-cell" title="ไม่มีข้อมูลหรือถูกปกปิด">—</span>
                        )}
                      </td>
                    )}
                    {columns.measure && <td>{metric.unit}</td>}
                    {columns.status && <td><span className={`status s-${r.status}`}>{statusLabel(r.status)}</span></td>}
                    {columns.source && <td className="muted-cell">{r.source}</td>}
                  </tr>
                );
              })}
              {pageRows.length === 0 ? (
                <tr><td colSpan={showTrend ? 8 : 7} className="empty-cell">ไม่พบข้อมูลตามตัวกรองที่เลือก</td></tr>
              ) : null}
            </tbody>
          </table>
        </div>

        {showTrend ? (
          <p className="caption">เส้นขาด = งวดที่ไม่มีข้อมูลหรือถูกปกปิด (&lt;N) ไม่ใช่ศูนย์</p>
        ) : null}

        <div className="pager">
          <span className="muted">หน้า {current + 1} จาก {pageCount}</span>
          <div>
            <button type="button" className="btn small" disabled={current === 0} onClick={() => setPage(current - 1)}>ก่อนหน้า</button>
            <button type="button" className="btn small" disabled={current >= pageCount - 1} onClick={() => setPage(current + 1)}>ถัดไป</button>
          </div>
        </div>

        {saved.length ? (
          <div className="saved-views">
            <h3>มุมมองที่บันทึกไว้</h3>
            <ul>
              {saved.map((v) => (
                <li key={v.name}>
                  <button type="button" className="link" onClick={() => loadView(v)}>{v.name}</button>
                  <span className="muted">{METRIC_MAP.get(v.metricId)?.name} · {v.groupBy === 'month' ? 'รายเดือน' : v.groupBy === 'quarter' ? 'รายไตรมาส' : v.groupBy === 'year' ? 'รายปี' : 'ตามหน่วยงาน'}</span>
                  {v.dataVersion && v.dataVersion !== META.dataVersion ? (
                    <span className="badge medium">มีข้อมูลรุ่นใหม่กว่า ({v.dataVersion} → {META.dataVersion})</span>
                  ) : null}
                  <button type="button" className="link danger" onClick={() => removeView(v.name)}>ลบ</button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>
    </div>
  );
}
