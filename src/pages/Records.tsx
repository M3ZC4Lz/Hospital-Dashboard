import { useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch } from '../lib/api';
import { cachedApiGet } from '../lib/apiCache';
import { isFileMode } from '../lib/dataSource';
import { WorkbookSheetGrid } from '../components/WorkbookSheetGrid';
import { loadWorkbook } from '../lib/workbook';
import type { WorkbookData } from '../lib/workbook';
import { toCsv, downloadCsv } from '../lib/csv';
import { buildXlsx } from '../lib/xlsx';
import { formatCell } from '../lib/records';
import type { RecordRow } from '../lib/records';
import {
  DATA,
  METRIC_MAP,
  META,
  aggHint,
  canViewMetric,
  metricsForUnit,
  nf,
  periodLabel,
  periodRange,
  periodShort,
} from '../lib/model';
import type { Metric, RoleId } from '../lib/model';

type View = 'matrix' | 'list' | 'sheet';
type Origin = 'all' | 'web' | 'seed';

interface Props {
  role: RoleId;
}

interface HistoryRow {
  changedAt: string;
  changedBy: string;
  oldValue: number | null;
  newValue: number | null;
  oldFlag: string | null;
  newFlag: string | null;
  reason: string | null;
}

const STATUS_LABEL: Record<string, string> = {
  ok: 'มีค่า',
  zero: 'ศูนย์',
  no_data: 'ไม่มีข้อมูล',
  na: 'ไม่เกี่ยวข้อง',
  awaiting: 'รอส่ง',
  check: 'รอตรวจ',
};

function currentPeriod(): string {
  const bkk = new Date(Date.now() + 7 * 60 * 60 * 1000);
  return `${bkk.getUTCFullYear()}-${String(bkk.getUTCMonth() + 1).padStart(2, '0')}`;
}

function initialYear(): string {
  const sp = new URLSearchParams(window.location.search);
  const y = sp.get('year');
  if (y && /^\d{4}$/.test(y)) return y;
  // ลิงก์เดิมที่ใช้ from=YYYY-MM ยังใช้ได้
  const f = sp.get('from');
  if (f && /^\d{4}-\d{2}$/.test(f)) return f.slice(0, 4);
  const curYear = currentPeriod().slice(0, 4);
  const metaYear = META.coverageEnd.slice(0, 4);
  return curYear >= metaYear ? curYear : metaYear;
}

function staticRecords(
  role: RoleId,
  filters: { from: string; to: string; unit: string; metric: string; origin: Origin; status: string },
): RecordRow[] {
  if (filters.origin === 'web') return [];
  return DATA.rows
    .filter((r) => r[0] >= filters.from && r[0] <= filters.to)
    .filter((r) => !filters.unit || filters.unit === 'all' || r[1] === filters.unit)
    .filter((r) => !filters.metric || r[2] === filters.metric)
    .filter((r) => {
      const m = METRIC_MAP.get(r[2]);
      return !m || canViewMetric(role, m);
    })
    .map(([period, unit, metric, value, status]) => ({
      period,
      unit,
      metric,
      value,
      flag: status,
      status,
      origin: 'seed' as const,
      updatedBy: 'seed',
      updatedAt: `${META.importedAt}T00:00:00.000Z`,
      version: 1,
    }))
    .filter((r) => !filters.status || r.status === filters.status);
}

export default function Records({ role }: Props) {
  const [view, setView] = useState<View>(() => {
    const v = new URLSearchParams(window.location.search).get('view');
    return v === 'list' || v === 'sheet' ? v : 'matrix';
  });
  const [unit, setUnit] = useState(() => {
    const q = new URLSearchParams(window.location.search).get('unit');
    // “ทุกหน่วยงาน” ใช้ได้เฉพาะมุมมองรายหน่วย
    if (q === 'all') return view === 'matrix' ? q : 'W5';
    return q && DATA.units.some((u) => u.id === q) ? q : 'W5';
  });
  const [origin, setOrigin] = useState<Origin>(() => {
    const q = new URLSearchParams(window.location.search).get('origin');
    return q === 'web' || q === 'seed' ? q : 'all';
  });
  const [year, setYear] = useState(initialYear);
  const [dataPeriods, setDataPeriods] = useState<string[]>(() => [
    ...new Set(DATA.rows.map((r) => r[0])),
  ]);
  const [metric] = useState(() => {
    const q = new URLSearchParams(window.location.search).get('metric');
    return q && METRIC_MAP.has(q) ? q : '';
  });
  const [status] = useState(() => {
    const q = new URLSearchParams(window.location.search).get('status');
    return q && STATUS_LABEL[q] ? q : '';
  });
  const [rows, setRows] = useState<RecordRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [online, setOnline] = useState<boolean | null>(null);
  const [error, setError] = useState('');
  const [exportedFile, setExportedFile] = useState('');
  const exportSeq = useRef(0);
  const [detail, setDetail] = useState<RecordRow | null>(null);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [workbook, setWorkbook] = useState<WorkbookData | null>(null);
  const [sheetName, setSheetName] = useState('');
  const [sheetLoading, setSheetLoading] = useState(false);
  const [sheetError, setSheetError] = useState('');
  const [sheetTick, setSheetTick] = useState(0);
  const [reloadTick, setReloadTick] = useState(0);

  const units = useMemo(() => DATA.units.filter((u) => u.id !== 'HOSP'), []);
  const matrixRows = useMemo(() => {
    if (!unit) return [];
    if (unit === 'all') {
      return units.flatMap((u) =>
        metricsForUnit(u.id, role).map((m) => ({
          key: `${u.id}|${m.id}`,
          unitId: u.id,
          label: m.name,
          sublabel: m.unit,
        })),
      );
    }
    return metricsForUnit(unit, role).map((m) => ({
      key: `${unit}|${m.id}`,
      unitId: unit,
      label: m.name,
      sublabel: m.unit,
    }));
  }, [unit, role, units]);
  const periods = useMemo(() => periodRange(`${year}-01`, `${year}-12`), [year]);
  const from = periods[0];
  const to = periods[periods.length - 1];
  const visiblePeriods = periods;
  // แต่ละปีเป็นหน้าแยก: ปีที่มีข้อมูล + ปีปัจจุบัน + ปีจาก URL
  const years = useMemo(() => {
    const set = new Set<string>();
    for (const p of dataPeriods) set.add(p.slice(0, 4));
    for (const r of DATA.rows) set.add(r[0].slice(0, 4));
    set.add(year);
    set.add(currentPeriod().slice(0, 4));
    set.add(META.coverageEnd.slice(0, 4));
    return [...set].filter((y) => /^\d{4}$/.test(y)).sort();
  }, [dataPeriods, year]);
  const listMetrics = useMemo(() => {
    if (!unit || unit === 'all') return [];
    const order: string[] = [];
    const seen = new Set<string>();
    for (const r of DATA.rows) {
      if (r[1] !== unit || seen.has(r[2])) continue;
      seen.add(r[2]);
      order.push(r[2]);
    }
    return order
      .map((id) => METRIC_MAP.get(id))
      .filter((m): m is Metric => Boolean(m && canViewMetric(role, m)));
  }, [unit, role]);
  const listCells = useMemo(() => {
    const map = new Map<string, RecordRow>();
    for (const r of rows) map.set(`${r.metric}|${r.period}`, r);
    return map;
  }, [rows]);
  const matrix = useMemo(() => {
    const cells = new Map<string, Map<string, RecordRow | undefined>>();
    for (const row of matrixRows) {
      const byPeriod = new Map<string, RecordRow | undefined>();
      for (const p of visiblePeriods) byPeriod.set(p, undefined);
      cells.set(row.key, byPeriod);
    }
    for (const row of rows) {
      cells.get(`${row.unit}|${row.metric}`)?.set(row.period, row);
    }
    return cells;
  }, [matrixRows, visiblePeriods, rows]);

  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.set('view', view);
    url.searchParams.set('unit', unit);
    url.searchParams.set('origin', origin);
    url.searchParams.set('year', year);
    url.searchParams.delete('from');
    url.searchParams.delete('to');
    if (metric) url.searchParams.set('metric', metric);
    else url.searchParams.delete('metric');
    if (status) url.searchParams.set('status', status);
    else url.searchParams.delete('status');
    window.history.replaceState(null, '', url);
  }, [view, unit, origin, year, metric, status]);

  // ปีใหม่ที่เพิ่งบันทึกต้องขึ้นเป็นหน้าใหม่ทันที
  useEffect(() => {
    if (isFileMode()) {
      setDataPeriods([...new Set(DATA.rows.map((r) => r[0]))]);
      return;
    }
    cachedApiGet<{ periods: { period: string }[] }>('/api/periods', 60_000)
      .then((res) => setDataPeriods(res.periods.map((p) => p.period)))
      .catch(() => {
        /* ใช้ปีจากข้อมูลเดิมต่อไป */
      });
  }, [reloadTick]);

  useEffect(() => {
    setLoading(true);
    setError('');
    if (view === 'sheet') {
      setLoading(false);
      return;
    }
    if (isFileMode()) {
      const fallback = staticRecords(role, { from, to, unit, metric, origin, status });
      setOnline(false);
      setRows(fallback.slice(0, 5000));
      setTotal(fallback.length);
      setLoading(false);
      return;
    }
    const query = new URLSearchParams({ from, to, origin });
    if (view === 'matrix') {
      if (unit !== 'all') query.set('unit', unit);
    } else if (unit) {
      query.set('unit', unit);
    }
    query.set('limit', '5000');
    cachedApiGet<{ total: number; records: RecordRow[] }>(`/api/records?${query.toString()}`, 8_000)
      .then((res) => {
        setOnline(true);
        setRows(res.records);
        setTotal(res.total);
      })
      .catch(() => {
        setOnline(false);
        const fallback = staticRecords(role, { from, to, unit, metric, origin, status });
        setRows(fallback.slice(0, 5000));
        setTotal(fallback.length);
        setError('');
      })
      .finally(() => setLoading(false));
  }, [view, unit, origin, from, to, metric, status, role, reloadTick]);

  // กลับมาที่แท็บนี้แล้วโหลดค่าใหม่ เพื่อรับข้อมูลที่เพิ่งบันทึกจากหน้า “กรอกข้อมูล”
  // เว้นอย่างน้อย 10 วินาที กันการยิงซ้ำเมื่อสลับแท็บไปมาเร็ว ๆ
  const lastAutoReload = useRef(Date.now());
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastAutoReload.current < 10_000) return;
      lastAutoReload.current = now;
      setReloadTick((n) => n + 1);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  useEffect(() => {
    if (view !== 'sheet' || workbook) return;
    if (isFileMode()) {
      setSheetError('โหมดไฟล์สำรองไม่รวมสำเนา Excel — เชื่อมต่อเซิร์ฟเวอร์เพื่อเปิดดู');
      return;
    }
    setSheetLoading(true);
    setSheetError('');
    loadWorkbook()
      .then((data) => {
        setWorkbook(data);
        setSheetName((prev) => prev || data.sheets[0]?.name || '');
      })
      .catch(() => setSheetError('โหลดสำเนาไฟล์ Excel ไม่สำเร็จ'))
      .finally(() => setSheetLoading(false));
  }, [view, workbook, sheetTick]);

  useEffect(() => {
    if (!detail) return;
    cachedApiGet<{ history: HistoryRow[] }>(
      `/api/entries/history?period=${detail.period}&unit=${detail.unit}&metric=${detail.metric}`,
      15_000,
    )
      .then((res) => setHistory(res.history))
      .catch(() => setHistory([]));
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDetail(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [detail]);

  // เปลี่ยนตัวกรองแล้ว ข้อความยืนยันของไฟล์เดิมไม่ควรค้างอยู่
  useEffect(() => {
    exportSeq.current += 1;
    setExportedFile('');
  }, [view, unit, origin, year, metric, status]);

  const exportCsv = async () => {
    setError('');
    setExportedFile('');
    // กันผลลัพธ์จากการกดส่งออกครั้งก่อนมาทับข้อความของครั้งล่าสุด
    const seq = ++exportSeq.current;
    const filename = `records-${year}.csv`;
    const query = new URLSearchParams({ from, to, origin, limit: '5000' });
    // unit=all ไม่ใช่รหัสหน่วยงาน — ส่งไปจะได้ผลลัพธ์ว่าง
    if (unit && unit !== 'all') query.set('unit', unit);
    if (metric) query.set('metric', metric);
    if (status) query.set('status', status);
    try {
      let allRecords: RecordRow[];
      if (isFileMode()) {
        allRecords = staticRecords(role, { from, to, unit, metric, origin, status });
      } else {
        allRecords = [];
        let pageOffset = 0;
        while (true) {
          query.set('offset', String(pageOffset));
          const res = await apiFetch<{ total: number; records: RecordRow[] }>(`/api/records?${query.toString()}`);
          allRecords.push(...res.records);
          pageOffset += res.records.length;
          if (res.records.length === 0 || allRecords.length >= res.total) break;
        }
      }
      // “ทุกหน่วยงาน” ใน CSV ต้องตรงกับ matrix (ไม่รวมภาพรวม/HOSP และหน่วยที่ไม่มีในเมทริกซ์)
      const records = unit === 'all' ? allRecords.filter((r) => units.some((u) => u.id === r.unit)) : allRecords;
      const body = records.map((r) => [
        r.period,
        DATA.units.find((u) => u.id === r.unit)?.short ?? r.unit,
        METRIC_MAP.get(r.metric)?.name ?? r.metric,
        r.value,
        STATUS_LABEL[r.status] ?? r.status,
        r.origin === 'web' ? 'เว็บ' : 'Excel',
        r.origin === 'web' ? r.updatedBy : 'นำเข้า',
        r.updatedAt,
      ]);
      downloadCsv(
        filename,
        toCsv(body, ['งวด', 'หน่วยงาน', 'ตัวชี้วัด', 'ค่า', 'สถานะ', 'แหล่ง', 'ผู้แก้', 'เวลา']),
      );
      if (seq === exportSeq.current) setExportedFile(filename);
    } catch {
      if (seq === exportSeq.current) setError('ส่งออกไม่สำเร็จ');
    }
  };

  const exportXlsx = async () => {
    setError('');
    setExportedFile('');
    try {
      const data = workbook ?? (await loadWorkbook());
      const bytes = buildXlsx(data.sheets);
      const blob = new Blob([bytes.buffer as ArrayBuffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `สถิติรายงานประจำเดือน-${META.dataVersion}.xlsx`;
      link.click();
      URL.revokeObjectURL(url);
      setExportedFile(`${data.sheets.length} ชีต · ${META.dataVersion}`);
    } catch {
      setError('ส่งออกไม่สำเร็จ');
    }
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>ตารางข้อมูล</h1>
          <p className="page-sub">ดูค่าที่กรอกและนำเข้า</p>
        </div>
        <div className="page-actions">
          <span className={`pill${online ? ' strong' : ' warn'}`}>
            {online === null ? 'กำลังโหลด' : online ? `${nf(total)} รายการ` : 'ไฟล์สำรอง · อ่านอย่างเดียว'}
          </span>
          <button
            type="button"
            className="btn"
            onClick={() => void (view === 'sheet' ? exportXlsx() : exportCsv())}
            title={view === 'sheet' ? 'ดาวน์โหลดทุกชีตตามต้นฉบับเป็นไฟล์ Excel' : 'ส่งออกข้อมูลตามตัวกรองเป็นไฟล์ CSV'}
          >
            {view === 'sheet' ? 'ส่งออก Excel' : 'ส่งออก CSV'}
          </button>
        </div>
      </div>

      <div className="view-bar" role="tablist" aria-label="มุมมองตาราง">
        {([
          ['matrix', 'รายหน่วย'],
          ['list', 'รายการข้อมูล'],
          ['sheet', 'ตามไฟล์ Excel'],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={view === id}
            className={`view-tab${view === id ? ' active' : ''}`}
            onClick={() => {
              setView(id);
              if (id === 'matrix' && !unit) setUnit('W5');
              if (id === 'list' && (unit === 'all' || !unit)) setUnit('W5');
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {view !== 'sheet' ? (
      <>
      <div className="view-bar year-bar" role="tablist" aria-label="เลือกปีข้อมูล">
        {years.map((y) => (
          <button
            key={y}
            type="button"
            role="tab"
            aria-selected={year === y}
            className={`view-tab${year === y ? ' active' : ''}`}
            onClick={() => setYear(y)}
          >
            ปี {Number(y) + 543}
          </button>
        ))}
      </div>
      <div className="card record-filters">
        <label className="field">
          <span>หน่วยงาน</span>
          <select value={unit} onChange={(e) => setUnit(e.target.value)}>
            {view === 'matrix' ? <option value="all">ทุกหน่วยงาน</option> : null}
            {units.map((u) => <option key={u.id} value={u.id}>{u.short}</option>)}
          </select>
        </label>
        <label className="field">
          <span>แหล่งข้อมูล</span>
          <select value={origin} onChange={(e) => setOrigin(e.target.value as Origin)}>
            <option value="all">ทั้งหมด</option>
            <option value="web">กรอกในเว็บ</option>
            <option value="seed">Excel</option>
          </select>
        </label>
      </div>
      </>
      ) : null}

      {online === false && !isFileMode() ? (
        <div className="notice warn compact">
          <strong>แสดงข้อมูลจากไฟล์สำรองในเครื่อง</strong>
          <span>เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ · ข้อมูลอ่านได้อย่างเดียว</span>
          <button type="button" className="link" onClick={() => setReloadTick((n) => n + 1)}>
            ลองใหม่
          </button>
        </div>
      ) : null}
      {error ? (
        <div className="notice warn">
          <strong>ดำเนินการไม่สำเร็จ</strong>
          <span>{error}</span>
          <button type="button" className="link" onClick={() => { setError(''); setReloadTick((n) => n + 1); }}>
            ลองใหม่
          </button>
        </div>
      ) : null}
      {exportedFile ? (
        <div className="notice success" role="status">
          <strong>ส่งออกแล้ว:</strong> <span>{exportedFile}</span>
        </div>
      ) : null}
      {loading ? <div className="page-loading" role="status">กำลังโหลด…</div> : null}

      {view === 'matrix' && !loading ? (
        <section className="card matrix-card">
          <div className="card-head">
            <div>
              <h2>{unit === 'all' ? 'ทุกหน่วยงาน' : units.find((u) => u.id === unit)?.name ?? unit}</h2>
              <p>
                {unit === 'all' ? `${units.length} หน่วยงาน · ${matrixRows.length} แถว` : `${matrixRows.length} ตัวชี้วัด`}
                {' · '}{from === to ? periodShort(from) : `${periodShort(from)}–${periodShort(to)}`}
              </p>
            </div>
          </div>
          <div className="matrix-wrap">
            <table className="matrix-table">
              <thead>
                <tr>
                  <th className="matrix-metric">ตัวชี้วัด</th>
                  {visiblePeriods.map((p) => <th key={p}>{periodShort(p)}</th>)}
                </tr>
              </thead>
              <tbody>
                {matrixRows.map((m) => (
                  <tr key={m.key}>
                    <th className="matrix-metric" scope="row">
                      <b>{m.label}</b>
                      <span>
                        {unit === 'all'
                          ? `${units.find((u) => u.id === m.unitId)?.short ?? m.unitId} · ${m.sublabel || '—'}`
                          : m.sublabel || '—'}
                      </span>
                    </th>
                    {visiblePeriods.map((p) => {
                      const row = matrix.get(m.key)?.get(p);
                      return (
                        <td key={p} className={`matrix-cell status-${row?.status ?? 'missing'}`}>
                          <button
                            type="button"
                            title={row ? `${STATUS_LABEL[row.status] ?? row.status} · ${row.origin === 'web' ? 'เว็บ' : 'Excel'}` : 'ไม่มีข้อมูล'}
                            onClick={() => row && setDetail(row)}
                            disabled={!row}
                          >
                            {formatCell(row, (v) => nf(v))}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {view === 'list' && !loading ? (
        <section className="card matrix-card">
          <div className="card-head">
            <div>
              <h2>{units.find((u) => u.id === unit)?.name ?? unit}</h2>
              <p>
                {listMetrics.length} ตัวชี้วัด · {from === to ? periodShort(from) : `${periodShort(from)}–${periodShort(to)}`}
                {' · '}คลิกช่องเพื่อไปแก้ในหน้า “กรอกข้อมูล” (คอลัมน์รวมคำนวณจากค่าปัจจุบัน)
              </p>
            </div>
          </div>
          <div className="matrix-wrap">
            <table className="matrix-table excel-live-table">
              <thead>
                <tr>
                  <th className="matrix-metric">ตัวชี้วัด</th>
                  {visiblePeriods.map((p) => <th key={p}>{periodShort(p)}</th>)}
                  <th className="matrix-total-head">รวม</th>
                </tr>
              </thead>
              <tbody>
                {listMetrics.length === 0 ? (
                  <tr><td colSpan={visiblePeriods.length + 2} className="empty-cell">ไม่พบข้อมูลตามตัวกรอง</td></tr>
                ) : listMetrics.map((m) => {
                  const total = m.agg === 'sum'
                    ? visiblePeriods.reduce((sum, p) => {
                        const r = listCells.get(`${m.id}|${p}`);
                        return r && r.value !== null ? sum + r.value : sum;
                      }, 0)
                    : null;
                  const hasTotalValue = m.agg === 'sum' && visiblePeriods.some((p) => {
                    const r = listCells.get(`${m.id}|${p}`);
                    return Boolean(r && r.value !== null);
                  });
                  return (
                    <tr key={m.id}>
                      <th className="matrix-metric" scope="row">
                        <b>{m.name}</b>
                        <span>{m.unit || '—'}</span>
                      </th>
                      {visiblePeriods.map((p) => {
                        const row = listCells.get(`${m.id}|${p}`);
                        const canEdit = role !== 'exec';
                        return (
                          <td key={p} className={`matrix-cell status-${row?.status ?? 'missing'}`}>
                            <button
                              type="button"
                              title={
                                row
                                  ? `${STATUS_LABEL[row.status] ?? row.status} · ${row.origin === 'web' ? `เว็บ (${row.updatedBy ?? '—'})` : 'Excel'}${canEdit ? ' · คลิกเพื่อแก้ไข' : ''}`
                                  : canEdit
                                    ? 'ยังไม่มีข้อมูล · คลิกเพื่อกรอก'
                                    : 'ไม่มีข้อมูล'
                              }
                              onClick={() => {
                                if (canEdit) {
                                  window.location.href = `?page=entry&period=${p}&unit=${unit}&metric=${m.id}`;
                                } else if (row) {
                                  setDetail(row);
                                }
                              }}
                              disabled={!canEdit && !row}
                            >
                              {formatCell(row, (v) => nf(v))}
                            </button>
                          </td>
                        );
                      })}
                      <td className="matrix-total" title={m.agg === 'sum' ? 'ผลรวมจากค่าปัจจุบัน' : aggHint(m)}>
                        {hasTotalValue ? nf(total) : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {view === 'sheet' ? (
        <section className="card sheet-card">
          <div className="card-head">
            <div>
              <h2>สำเนาไฟล์ต้นฉบับ</h2>
              <p>
                {workbook
                  ? `${workbook.sourceFile} · ${workbook.sheetCount} ชีต · ค่าดิบจากไฟล์`
                  : 'กำลังโหลดไฟล์…'}
              </p>
            </div>
          </div>
          {sheetLoading ? <div className="page-loading" role="status">กำลังโหลด…</div> : null}
          {sheetError ? (
            <div className="notice warn">
              <strong>โหลดไม่สำเร็จ</strong>
              <span>{sheetError}</span>
              {!isFileMode() ? (
                <button
                  type="button"
                  className="link"
                  onClick={() => {
                    setSheetError('');
                    setWorkbook(null);
                    setSheetTick((n) => n + 1);
                  }}
                >
                  ลองใหม่
                </button>
              ) : null}
            </div>
          ) : null}
          {workbook ? (
            <>
              <div className="sheet-tabs" role="tablist" aria-label="ชีตในไฟล์ Excel">
                {workbook.sheets.map((s) => (
                  <button
                    key={s.name}
                    type="button"
                    role="tab"
                    aria-selected={sheetName === s.name}
                    className={`sheet-tab${sheetName === s.name ? ' active' : ''}`}
                    onClick={() => setSheetName(s.name)}
                  >
                    {s.name}
                  </button>
                ))}
              </div>
              {workbook.sheets.filter((s) => s.name === sheetName).map((s) => (
                <WorkbookSheetGrid key={s.name} sheet={s} />
              ))}
            </>
          ) : null}
        </section>
      ) : null}

      {detail ? (
        <div className="modal-backdrop" role="presentation" onClick={(e) => { if (e.target === e.currentTarget) setDetail(null); }}>
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="record-detail-title">
            <div className="modal-head">
              <div>
                <h2 id="record-detail-title">{METRIC_MAP.get(detail.metric)?.name ?? detail.metric}</h2>
                <p className="data-subtitle">
                  {periodLabel(detail.period)} · {DATA.units.find((u) => u.id === detail.unit)?.short ?? detail.unit}
                </p>
              </div>
              <button type="button" className="icon-btn" onClick={() => setDetail(null)} aria-label="ปิด">×</button>
            </div>
            <dl className="detail-list two-col">
              <div><dt>ค่า</dt><dd className="big">{formatCell(detail, (v) => nf(v, 2))}</dd></div>
              <div><dt>สถานะ</dt><dd>{STATUS_LABEL[detail.status] ?? detail.status}</dd></div>
              <div><dt>แหล่งข้อมูล</dt><dd>{detail.origin === 'web' ? 'กรอกในเว็บ' : 'นำเข้าจาก Excel'}</dd></div>
              <div><dt>ผู้แก้ล่าสุด</dt><dd>{detail.origin === 'web' ? (detail.updatedBy ?? '—') : 'นำเข้าจาก Excel'}</dd></div>
              <div><dt>เวลา</dt><dd>{detail.updatedAt ?? '—'}</dd></div>
              <div><dt>รุ่น</dt><dd>v{detail.version}</dd></div>
            </dl>
            <div className="src-block">
              <h3>ประวัติ</h3>
              {history.length === 0 ? <p className="src-note">ยังไม่มีประวัติ</p> : (
                <div className="table-scroll">
                  <table className="data compact">
                    <thead><tr><th>เวลา</th><th>เดิม</th><th>ใหม่</th><th>ผู้แก้</th><th>เหตุผล</th></tr></thead>
                    <tbody>
                      {history.map((h, i) => (
                        <tr key={`${h.changedAt}-${i}`}>
                          <td className="mono">{h.changedAt.slice(0, 16).replace('T', ' ')}</td>
                          <td>{h.oldValue ?? h.oldFlag ?? '—'}</td>
                          <td>{h.newValue ?? h.newFlag ?? '—'}</td>
                          <td>{h.changedBy}</td>
                          <td>{h.reason ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            <div className="modal-actions">
              <button type="button" className="btn" onClick={() => setDetail(null)}>ปิด</button>
              {role !== 'exec' ? (
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => {
                    window.location.href = `?page=entry&period=${detail.period}&unit=${detail.unit}`;
                  }}
                >
                  ไปแก้ไข
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
