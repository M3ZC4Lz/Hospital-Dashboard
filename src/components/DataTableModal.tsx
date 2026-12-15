import { useEffect, useMemo, useRef, useState } from 'react';
import {
  DATA,
  META,
  METRIC_MAP,
  aggHint,
  aggLabel,
  canViewMetric,
  cell,
  dateLabel,
  nf,
  periodLabel,
  statusLabel,
} from '../lib/model';
import type { RoleId } from '../lib/model';
import { copyText, syncTableUrl, tableUrl } from '../lib/tableQuery';
import type { DataQuery } from '../lib/tableQuery';
import { buildTableRows, rowsToCsv, tableRawRows } from '../lib/tableRows';
import { useModalFocus } from '../lib/useModalFocus';
import { WorkbookSheetGrid } from './WorkbookSheetGrid';
import { findPeriodColumn, findValueRow, loadWorkbook } from '../lib/workbook';
import type { WorkbookData } from '../lib/workbook';

type Tab = 'raw' | 'metric' | 'sheet';

export function DataTableModal({
  query,
  role,
  threshold,
  onClose,
}: {
  query: DataQuery;
  role: RoleId;
  threshold: number;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<Tab>('raw');
  const [copied, setCopied] = useState<{ kind: 'csv' | 'link'; ok: boolean } | null>(null);
  const [workbook, setWorkbook] = useState<WorkbookData | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const targetRef = useRef<HTMLTableRowElement>(null);
  const metric = METRIC_MAP.get(query.metricId);
  const unit = DATA.units.find((u) => u.id === query.unitId);
  const clicked = unit ? cell(unit.id, query.metricId, query.period) : undefined;
  const sourceRow =
    clicked ??
    DATA.rows.find((r) => r[2] === query.metricId && r[0] === query.period) ??
    DATA.rows.find((r) => r[2] === query.metricId);
  const sheetName = sourceRow ? DATA.sources[sourceRow[5]]?.sheet : '';
  const isAll = query.unitId === 'ALL';

  useEffect(() => {
    syncTableUrl(query);
    return () => syncTableUrl(null);
  }, [query]);

  useModalFocus(dialogRef, onClose);

  const metricRows = useMemo(() => tableRawRows(query, 'metric'), [query]);
  const sheetRows = useMemo(() => tableRawRows(query, 'sheet'), [query]);
  const tableTab = tab === 'sheet' ? 'sheet' : 'metric';
  const rows = useMemo(
    () => (metric ? buildTableRows(query, tableTab, threshold) : []),
    [metric, query, tableTab, threshold],
  );
  const rawSheet = useMemo(
    () => (workbook ? workbook.sheets.find((s) => s.name.trim() === sheetName.trim()) ?? null : null),
    [workbook, sheetName],
  );
  const periodCol = useMemo(
    () => (rawSheet ? findPeriodColumn(rawSheet, query.period) : null),
    [rawSheet, query.period],
  );
  const samePeriodRow = DATA.rows.find((r) => r[2] === query.metricId && r[0] === query.period && (query.unitId === 'ALL' || r[1] === query.unitId));
  const expectedValue = clicked?.[3] ?? samePeriodRow?.[3] ?? sourceRow?.[3] ?? null;
  const highlightRow = useMemo(
    () => (rawSheet && periodCol ? findValueRow(rawSheet, periodCol, expectedValue) : null),
    [rawSheet, periodCol, expectedValue],
  );
  const highlight = periodCol && highlightRow ? { row: highlightRow, col: periodCol } : null;
  const firstTargetKey = rows.find((r) => r.target)?.key ?? null;

  useEffect(() => {
    loadWorkbook().then(setWorkbook).catch(() => setWorkbook(null));
  }, []);

  useEffect(() => {
    if (tab === 'raw') return;
    const box = scrollRef.current;
    const row = targetRef.current;
    if (!box || !row) return;
    box.scrollTop =
      row.getBoundingClientRect().top -
      box.getBoundingClientRect().top +
      box.scrollTop -
      box.clientHeight / 2 +
      row.clientHeight / 2;
  }, [tab, firstTargetKey]);

  if (!metric || !canViewMetric(role, metric)) {
    return (
      <div className="modal-backdrop" onClick={onClose}>
        <div
          ref={dialogRef}
          className="modal"
          role="dialog"
          aria-modal="true"
          tabIndex={-1}
          onClick={(e) => e.stopPropagation()}
        >
          <header className="modal-head">
            <h2>{metric ? 'ไม่มีสิทธิ์ดูตัวชี้วัดนี้' : 'ไม่พบตัวชี้วัดนี้ในชุดข้อมูล'}</h2>
            <button type="button" className="icon-btn" onClick={onClose} aria-label="ปิด">×</button>
          </header>
        </div>
      </div>
    );
  }

  const copyCsv = async () => {
    const ok = await copyText(rowsToCsv(rows));
    setCopied({ kind: 'csv', ok });
    window.setTimeout(() => setCopied(null), 1600);
  };

  const copyLink = async () => {
    const ok = await copyText(tableUrl(query));
    setCopied({ kind: 'link', ok });
    window.setTimeout(() => setCopied(null), 1600);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        ref={dialogRef}
        className={`modal data-modal${tab === 'raw' ? ' is-raw' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label="ตารางข้อมูล"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="modal-head">
          <div>
            <h2>ตารางข้อมูล</h2>
            <p className="data-subtitle">
              {metric.name}
              {isAll ? ' · ทุกหน่วยงาน' : unit ? ` · ${unit.name}` : ''} · {periodLabel(query.period)}
            </p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="ปิด">×</button>
        </header>

        <div className="data-tabs" role="tablist" aria-label="มุมมองตารางข้อมูล">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'raw'}
            className={`data-tab${tab === 'raw' ? ' active' : ''}`}
            onClick={() => setTab('raw')}
          >
            ตารางต้นฉบับ
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'metric'}
            className={`data-tab${tab === 'metric' ? ' active' : ''}`}
            onClick={() => setTab('metric')}
          >
            ข้อมูลตัวชี้วัด ({nf(metricRows.length)})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'sheet'}
            className={`data-tab${tab === 'sheet' ? ' active' : ''}`}
            onClick={() => setTab('sheet')}
          >
            ชีตต้นทาง {sheetName ? `“${sheetName}”` : ''} ({nf(sheetRows.length)})
          </button>
        </div>

        <div className="data-source-line">
          <span><b>ไฟล์:</b> {META.sourceFile}</span>
          <span><b>ชีต:</b> {sheetName || '—'}</span>
          <span><b>รุ่น:</b> {META.dataVersion} · นำเข้า {dateLabel(META.importedAt)}</span>
        </div>

        {tab === 'raw' ? (
          <div className="data-raw">
            {rawSheet ? (
              <>
                <WorkbookSheetGrid sheet={rawSheet} highlight={highlight} />
                <p className="data-note">
                  ไฮไลต์ = ช่องค่าที่ตรงกับ {metric.name} · {periodLabel(query.period)}
                  {highlightRow ? ` (แถว ${highlightRow})` : ' (ไม่พบช่องที่ตรงกัน)'}
                </p>
              </>
            ) : (
              <div className="data-empty">
                {workbook ? 'ไม่พบชีตต้นทางในสำเนาไฟล์ Excel' : 'กำลังโหลดสำเนาไฟล์ Excel…'}
              </div>
            )}
          </div>
        ) : rows.length === 0 ? (
          <div className="data-empty">ไม่พบแถวข้อมูลสำหรับตัวชี้วัด/หน่วยงานนี้</div>
        ) : (
          <div className="data-scroll" ref={scrollRef}>
            <table className="data compact">
              <thead>
                <tr>
                  <th>งวด</th>
                  <th>หน่วยงาน</th>
                  <th>ตัวชี้วัด</th>
                  <th className="right">ค่า</th>
                  <th>หน่วย</th>
                  <th>สถานะ</th>
                  <th>แหล่งข้อมูล</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr
                    key={r.key}
                    ref={r.key === firstTargetKey ? targetRef : undefined}
                    className={r.target ? 'row-highlight' : undefined}
                  >
                    <td>{periodLabel(r.period)}</td>
                    <td>{r.unit}</td>
                    <td className="muted-cell">{r.metric}</td>
                    <td className={`right strong${r.suppressed ? ' suppressed' : ''}`}>
                      {r.value}
                      {r.target ? <span className="row-flag">ค่าที่คลิก</span> : null}
                    </td>
                    <td>{r.unitLabel}</td>
                    <td><span className={`status s-${r.status}`}>{statusLabel(r.status)}</span></td>
                    <td className="muted-cell">{r.sheet}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <p className="data-note">
          {tab === 'raw'
            ? 'ตารางต้นฉบับแสดงค่าดิบตามตำแหน่งในไฟล์ Excel (อาจต่างจากค่าที่ปรับหน่วยแล้วในตัวชี้วัด)'
            : 'แสดงแถวข้อมูลที่นำเข้าจากไฟล์ Excel โดยตรง (ข้อมูลรวมระดับเดือน/หน่วยงาน ไม่มีข้อมูลรายบุคคล)'}
          {tab === 'metric' ? ' · เรียงจากใหม่ไปเก่า' : null}
          {tab === 'sheet' ? ' · ครบทุกตัวชี้วัดในชีตนั้น' : null}
        </p>

        <details className="data-lineage">
          <summary>ที่มาและนิยามของข้อมูล</summary>
          <div className="lineage-grid">
            <div><span>หน่วยงาน</span><b>{isAll ? 'ทุกหน่วยงาน' : `${unit?.name ?? query.unitId} (${unit?.short ?? query.unitId})`}</b></div>
            <div><span>รหัสตัวชี้วัด</span><b className="mono">{query.metricId}</b></div>
            <div><span>บทบาทชีต</span><b>{sourceRow ? (DATA.sources[sourceRow[5]]?.role === 'reference' ? 'ชีตตรวจเทียบ' : 'แหล่งข้อมูลหลัก') : '—'}</b></div>
            <div><span>วิธีรวมยอด</span><b>{aggLabel(metric.agg)}</b></div>
            <div><span>สถานะ ณ งวดที่คลิก</span><b>{clicked ? statusLabel(clicked[4]) : 'ไม่พบข้อมูล'}</b></div>
          </div>
          <p className="lineage-def">{metric.definition}</p>
          <p className="lineage-hint">{aggHint(metric)}</p>
          {metric.formula ? (
            <p className="lineage-formula">
              สูตร: {metric.formula}
              {metric.numerator ? ` · ตัวตั้ง: ${metric.numerator}` : ''}
              {metric.denominator ? ` · ตัวหาร: ${metric.denominator}` : ''}
            </p>
          ) : null}
        </details>

        <footer className="modal-actions">
          <button type="button" className="btn" onClick={copyCsv}>
            {copied?.kind === 'csv' ? (copied.ok ? 'คัดลอก CSV แล้ว' : 'คัดลอกไม่สำเร็จ') : 'คัดลอก CSV'}
          </button>
          <button type="button" className="btn" onClick={copyLink}>
            {copied?.kind === 'link' ? (copied.ok ? 'คัดลอกลิงก์แล้ว' : 'คัดลอกไม่สำเร็จ') : 'คัดลอกลิงก์ตาราง'}
          </button>
          <a
            className="btn"
            href={`?page=explorer&metric=${encodeURIComponent(query.metricId)}`}
            target="_blank"
            rel="noreferrer"
          >
            เปิดในหน้าสำรวจข้อมูล
          </a>
          <button type="button" className="btn primary" onClick={onClose}>ปิด</button>
        </footer>
      </div>
    </div>
  );
}
