import { useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch } from '../lib/api';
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
  MONTHLY_2026,
  canViewMetric,
  metricsForUnit,
  nf,
  periodLabel,
  periodShort,
} from '../lib/model';
import type { RoleId } from '../lib/model';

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

const LIMIT = 100;

function currentPeriod(): string {
  const bkk = new Date(Date.now() + 7 * 60 * 60 * 1000);
  return `${bkk.getUTCFullYear()}-${String(bkk.getUTCMonth() + 1).padStart(2, '0')}`;
}

function periodsForYear(): string[] {
  const list = MONTHLY_2026.slice();
  const cur = currentPeriod();
  if (list.length === 0 || cur > list[list.length - 1]) list.push(cur);
  return list;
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
  const [from, setFrom] = useState(() => {
    const q = new URLSearchParams(window.location.search).get('from');
    const available = periodsForYear();
    return q && available.includes(q) ? q : (available[0] ?? '2026-01');
  });
  const [to, setTo] = useState(() => {
    const q = new URLSearchParams(window.location.search).get('to');
    return q && periodsForYear().includes(q) ? q : periodsForYear().slice(-1)[0];
  });
  const [metric, setMetric] = useState(() => {
    const q = new URLSearchParams(window.location.search).get('metric');
    return q && METRIC_MAP.has(q) ? q : '';
  });
  const [status, setStatus] = useState(() => {
    const q = new URLSearchParams(window.location.search).get('status');
    return q && STATUS_LABEL[q] ? q : '';
  });
  const [offset, setOffset] = useState(0);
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

  const units = useMemo(() => DATA.units.filter((u) => u.id !== 'HOSP'), []);
  const metricOptions = useMemo(
    () => DATA.metrics.filter((m) => canViewMetric(role, m)).sort((a, b) => a.name.localeCompare(b.name, 'th')),
    [role],
  );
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
  const periods = useMemo(() => periodsForYear(), []);
  const visiblePeriods = useMemo(() => periods.filter((p) => p >= from && p <= to), [periods, from, to]);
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
    url.searchParams.set('from', from);
    url.searchParams.set('to', to);
    if (metric) url.searchParams.set('metric', metric);
    else url.searchParams.delete('metric');
    if (status) url.searchParams.set('status', status);
    else url.searchParams.delete('status');
    window.history.replaceState(null, '', url);
  }, [view, unit, origin, from, to, metric, status]);

  useEffect(() => {
    setLoading(true);
    setError('');
    if (view === 'sheet') {
      setLoading(false);
      return;
    }
    if (isFileMode()) {
      const fallback = staticRecords(role, { from, to, unit, metric, origin, status });
      const pageSize = view === 'matrix' ? 5000 : LIMIT;
      setOnline(false);
      setRows(fallback.slice(offset, offset + pageSize));
      setTotal(fallback.length);
      setLoading(false);
      return;
    }
    const query = new URLSearchParams({ from, to, origin });
    if (view === 'matrix') {
      if (unit !== 'all') query.set('unit', unit);
      query.set('limit', '5000');
    } else {
      if (unit) query.set('unit', unit);
      if (metric) query.set('metric', metric);
      if (status) query.set('status', status);
      query.set('limit', String(LIMIT));
      query.set('offset', String(offset));
    }
    apiFetch<{ total: number; records: RecordRow[] }>(`/api/records?${query.toString()}`)
      .then((res) => {
        setOnline(true);
        setRows(res.records);
        setTotal(res.total);
      })
      .catch(() => {
        setOnline(false);
        const fallback = staticRecords(role, { from, to, unit, metric, origin, status });
        const pageSize = view === 'matrix' ? 5000 : LIMIT;
        setRows(fallback.slice(offset, offset + pageSize));
        setTotal(fallback.length);
        setError('');
      })
      .finally(() => setLoading(false));
  }, [view, unit, origin, from, to, metric, status, offset, role]);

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
  }, [view, workbook]);

  useEffect(() => {
    if (!detail) return;
    apiFetch<{ history: HistoryRow[] }>(
      `/api/entries/history?period=${detail.period}&unit=${detail.unit}&metric=${detail.metric}`,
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
  }, [view, unit, origin, from, to, metric, status]);

  const exportCsv = async () => {
    setError('');
    setExportedFile('');
    // กันผลลัพธ์จากการกดส่งออกครั้งก่อนมาทับข้อความของครั้งล่าสุด
    const seq = ++exportSeq.current;
    const filename = `records-${from}-${to}.csv`;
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
            {online === null ? 'กำลังโหลด' : online ? `${nf(total)} รายการ` : 'โหมดอ่านอย่างเดียว'}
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
              setOffset(0);
              if (id === 'matrix' && !unit) setUnit('W5');
              if (id === 'list' && unit === 'all') setUnit('W5');
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {view !== 'sheet' ? (
      <div className="card record-filters">
        <label className="field">
          <span>หน่วยงาน</span>
          <select value={unit} onChange={(e) => { setUnit(e.target.value); setOffset(0); }}>
            {view === 'list' ? <option value="">ทุกหน่วยงาน</option> : null}
            {view === 'matrix' ? <option value="all">ทุกหน่วยงาน</option> : null}
            {units.map((u) => <option key={u.id} value={u.id}>{u.short}</option>)}
          </select>
        </label>
        <label className="field">
          <span>ตั้งแต่</span>
          <select value={from} onChange={(e) => { setFrom(e.target.value); setOffset(0); }}>
            {periods.map((p) => <option key={p} value={p}>{periodShort(p)}</option>)}
          </select>
        </label>
        <label className="field">
          <span>ถึง</span>
          <select value={to} onChange={(e) => { setTo(e.target.value); setOffset(0); }}>
            {periods.map((p) => <option key={p} value={p}>{periodShort(p)}</option>)}
          </select>
        </label>
        <label className="field">
          <span>แหล่งข้อมูล</span>
          <select value={origin} onChange={(e) => { setOrigin(e.target.value as Origin); setOffset(0); }}>
            <option value="all">ทั้งหมด</option>
            <option value="web">กรอกในเว็บ</option>
            <option value="seed">Excel</option>
          </select>
        </label>
        {view === 'list' ? (
          <>
            <label className="field">
              <span>ตัวชี้วัด</span>
              <select value={metric} onChange={(e) => { setMetric(e.target.value); setOffset(0); }}>
                <option value="">ทั้งหมด</option>
                {metricOptions.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </label>
            <label className="field">
              <span>สถานะ</span>
              <select value={status} onChange={(e) => { setStatus(e.target.value); setOffset(0); }}>
                <option value="">ทั้งหมด</option>
                <option value="ok">มีค่า</option>
                <option value="zero">ศูนย์</option>
                <option value="no_data">ไม่มีข้อมูล</option>
                <option value="na">ไม่เกี่ยวข้อง</option>
                <option value="check">รอตรวจ</option>
              </select>
            </label>
          </>
        ) : null}
      </div>
      ) : null}

      {error ? <div className="notice warn"><strong>ผิดพลาด</strong><span>{error}</span></div> : null}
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
        <section className="card">
          <div className="table-scroll">
            <table className="data">
              <thead>
                <tr>
                  <th>งวด</th><th>หน่วยงาน</th><th>ตัวชี้วัด</th><th className="right">ค่า</th>
                  <th>สถานะ</th><th>แหล่ง</th><th>ผู้แก้</th><th>เวลา</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr><td colSpan={8} className="empty-cell">ไม่พบข้อมูลตามตัวกรอง</td></tr>
                ) : rows.map((r) => (
                  <tr key={`${r.period}-${r.unit}-${r.metric}`} onClick={() => setDetail(r)} style={{ cursor: 'pointer' }}>
                    <td>{periodShort(r.period)}</td>
                    <td>{DATA.units.find((u) => u.id === r.unit)?.short ?? r.unit}</td>
                    <td>{METRIC_MAP.get(r.metric)?.name ?? r.metric}</td>
                    <td className="right strong">{formatCell(r, (v) => nf(v))}</td>
                    <td><span className={`status s-${r.status === 'check' ? 'awaiting' : r.status}`}>{STATUS_LABEL[r.status] ?? r.status}</span></td>
                    <td>{r.origin === 'web' ? 'เว็บ' : 'Excel'}</td>
                    <td>{r.origin === 'web' ? (r.updatedBy ?? '—') : 'นำเข้า'}</td>
                    <td className="mono">{r.updatedAt ? r.updatedAt.slice(0, 10) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="pager">
            <span>ทั้งหมด {nf(total)} รายการ</span>
            <div>
              <button type="button" className="btn small" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - LIMIT))}>ก่อนหน้า</button>
              <button type="button" className="btn small" disabled={offset + LIMIT >= total} onClick={() => setOffset(offset + LIMIT)}>ถัดไป</button>
            </div>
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
          {sheetError ? <div className="notice warn"><strong>โหลดไม่สำเร็จ</strong><span>{sheetError}</span></div> : null}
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
