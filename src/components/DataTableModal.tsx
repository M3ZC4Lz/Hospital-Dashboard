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
  unitsWithMetric,
} from '../lib/model';
import type { RoleId } from '../lib/model';
import { copyText, syncTableUrl, tableUrl } from '../lib/tableQuery';
import type { DataQuery, DataTargetItem } from '../lib/tableQuery';
import { buildTableRows, rowsToCsv, tableRawRows } from '../lib/tableRows';
import { useModalFocus } from '../lib/useModalFocus';
import { WorkbookSheetGrid } from './WorkbookSheetGrid';
import { loadWorkbook, resolveSheetHighlight } from '../lib/workbook';
import type { WorkbookData } from '../lib/workbook';

type Tab = 'raw' | 'metric' | 'sheet';

function initialItems(query: DataQuery): DataTargetItem[] {
  if (query.items?.length) return query.items;
  if (query.unitIds?.length) return query.unitIds.map((unitId) => ({ unitId, metricId: query.metricId }));
  if (query.unitId === 'ALL') {
    return unitsWithMetric(query.metricId).map((unitId) => ({ unitId, metricId: query.metricId }));
  }
  return [{ unitId: query.unitId, metricId: query.metricId }];
}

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
  const [workbookLoaded, setWorkbookLoaded] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const targetRef = useRef<HTMLTableRowElement>(null);
  const metric = METRIC_MAP.get(query.metricId);
  const unit = DATA.units.find((u) => u.id === query.unitId);
  const isAll = query.unitId === 'ALL';
  const [activeIndex, setActiveIndex] = useState(0);

  const targetItems = useMemo(
    () =>
      initialItems(query).filter((it) => {
        const m = METRIC_MAP.get(it.metricId);
        return m != null && canViewMetric(role, m);
      }),
    [query, role],
  );

  useEffect(() => {
    const items = initialItems(query).filter((it) => {
      const m = METRIC_MAP.get(it.metricId);
      return m != null && canViewMetric(role, m);
    });
    const preferred = items.findIndex(
      (it) =>
        it.metricId === query.metricId &&
        (query.unitId === 'ALL' || it.unitId === query.unitId) &&
        cell(it.unitId, it.metricId, query.period) != null,
    );
    setActiveIndex(preferred >= 0 ? preferred : 0);
  }, [query, role]);

  const safeIndex = targetItems.length ? Math.min(activeIndex, targetItems.length - 1) : 0;
  const activeItem = targetItems[safeIndex] ?? { unitId: query.unitId, metricId: query.metricId };
  const activeMetric = METRIC_MAP.get(activeItem.metricId) ?? metric;
  const activeQuery: DataQuery = useMemo(
    () => ({ ...query, unitId: activeItem.unitId, metricId: activeItem.metricId }),
    [query, activeItem.unitId, activeItem.metricId],
  );
  const activeUnit = DATA.units.find((u) => u.id === activeItem.unitId);
  const activeUnitId = activeItem.unitId;
  const activeMetricId = activeItem.metricId;
  const activePeriods = useMemo(
    () => (query.periods?.length ? query.periods : [query.period]),
    [query],
  );

  const clicked =
    activeUnitId !== 'ALL' ? cell(activeUnitId, activeMetricId, query.period) : undefined;
  const samePeriodRow =
    activeUnitId === 'ALL'
      ? undefined
      : DATA.rows.find(
          (r) => r[1] === activeUnitId && r[2] === activeMetricId && r[0] === query.period,
        );
  const sameUnitRow =
    activeUnitId === 'ALL'
      ? undefined
      : DATA.rows.find((r) => r[1] === activeUnitId && r[2] === activeMetricId);
  const sourceRow = clicked ?? samePeriodRow ?? sameUnitRow;
  const sheetName = sourceRow ? DATA.sources[sourceRow[5]]?.sheet ?? '' : '';

  useEffect(() => {
    syncTableUrl(query);
    return () => syncTableUrl(null);
  }, [query]);

  useModalFocus(dialogRef, onClose);

  const metricRows = useMemo(() => tableRawRows(query, 'metric'), [query]);
  const sheetRows = useMemo(() => tableRawRows(activeQuery, 'sheet'), [activeQuery]);
  const tableTab = tab === 'sheet' ? 'sheet' : 'metric';
  const rows = useMemo(
    () =>
      metric
        ? buildTableRows(
            tableTab === 'sheet' ? activeQuery : query,
            tableTab,
            threshold,
          )
        : [],
    [metric, query, activeQuery, tableTab, threshold],
  );
  const rawSheet = useMemo(
    () => (workbook ? workbook.sheets.find((s) => s.name.trim() === sheetName.trim()) ?? null : null),
    [workbook, sheetName],
  );

  const expectedValues = useMemo(() => {
    const values: Record<string, number | null> = {};
    for (const period of activePeriods) {
      if (activeUnitId === 'ALL') {
        values[period] = null;
        continue;
      }
      const row = cell(activeUnitId, activeMetricId, period);
      values[period] = row ? row[3] : null;
    }
    return values;
  }, [activePeriods, activeUnitId, activeMetricId]);

  const highlightResult = useMemo(() => {
    if (!rawSheet || !activeMetric || activeUnitId === 'ALL') {
      return { focus: null, highlightCols: [], highlightRows: [], targetCells: [] };
    }
    return resolveSheetHighlight(rawSheet, {
      periods: activePeriods,
      focusPeriod: query.period,
      metricId: activeMetricId,
      metricName: activeMetric.name,
      metricShort: activeMetric.short,
      unitId: activeUnitId,
      unitShort: activeUnit?.short ?? activeUnitId,
      expectedValues,
    });
  }, [
    rawSheet,
    activeMetric,
    activePeriods,
    query.period,
    activeMetricId,
    activeUnitId,
    activeUnit,
    expectedValues,
  ]);
  const firstTargetKey = rows.find((r) => r.target)?.key ?? null;

  useEffect(() => {
    let alive = true;
    loadWorkbook()
      .then((data) => {
        if (alive) setWorkbook(data);
      })
      .catch(() => {
        if (alive) setWorkbook(null);
      })
      .finally(() => {
        if (alive) setWorkbookLoaded(true);
      });
    return () => {
      alive = false;
    };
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
  }, [tab, firstTargetKey, activeNodeKey(activeItem)]);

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

  const shownMetric = activeMetric ?? metric;
  const shownUnit = activeUnit;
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

  const targetCount = highlightResult.targetCells.length;
  const activeIsAll = isAll && targetItems.length <= 1;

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
              {shownMetric.name}
              {activeIsAll
                ? ' · ทุกหน่วยงาน'
                : shownUnit
                  ? ` · ${shownUnit.name}`
                  : ` · ${activeUnitId}`}{' '}
              · {periodLabel(query.period)}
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

        {targetItems.length > 1 ? (
          <div className="data-unit-switcher" role="group" aria-label="สลับหน่วยงานหรือชีตต้นทาง">
            {targetItems.map((it, i) => {
              const itUnit = DATA.units.find((u) => u.id === it.unitId);
              const itMetric = METRIC_MAP.get(it.metricId);
              return (
                <button
                  key={`${it.unitId}|${it.metricId}`}
                  type="button"
                  className={`data-unit-btn${i === safeIndex ? ' active' : ''}`}
                  aria-pressed={i === safeIndex}
                  onClick={() => setActiveIndex(i)}
                >
                  {itUnit?.short ?? it.unitId}
                  {itMetric && query.items?.length ? ` · ${itMetric.short}` : ''}
                </button>
              );
            })}
          </div>
        ) : null}

        <div className="data-source-line">
          <span><b>ไฟล์:</b> {META.sourceFile}</span>
          <span><b>ชีต:</b> {sheetName || '—'}</span>
          <span><b>รุ่น:</b> {META.dataVersion} · นำเข้า {dateLabel(META.importedAt)}</span>
        </div>

        {tab === 'raw' ? (
          <div className="data-raw">
            {rawSheet ? (
              <>
                <WorkbookSheetGrid
                  sheet={rawSheet}
                  highlight={highlightResult.focus}
                  highlightCols={highlightResult.highlightCols}
                  highlightRows={highlightResult.highlightRows}
                  targetCells={highlightResult.targetCells}
                />
                <p className="data-note">
                  ไฮไลต์ = ช่องค่าที่ตรงกับ {shownMetric.name} · {periodLabel(query.period)}
                  {activePeriods.length > 1 ? ` และอีก ${nf(activePeriods.length)} งวด` : ''}
                  {targetCount
                    ? ` (${nf(targetCount)} ช่อง)`
                    : ' (ไม่พบช่องที่ตรงกัน)'}
                  {highlightResult.focus ? ` · แถว ${highlightResult.focus.row} คอลัมน์ ${highlightResult.focus.col}` : ''}
                </p>
              </>
            ) : (
              <div className="data-empty">
                {workbookLoaded
                  ? workbook
                    ? 'ไม่พบชีตต้นทางในสำเนาไฟล์ Excel'
                    : 'โหลดสำเนาไฟล์ Excel ไม่สำเร็จ'
                  : 'กำลังโหลดสำเนาไฟล์ Excel…'}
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
            <div><span>หน่วยงาน</span><b>{activeIsAll ? 'ทุกหน่วยงาน' : `${shownUnit?.name ?? activeUnitId} (${shownUnit?.short ?? activeUnitId})`}</b></div>
            <div><span>รหัสตัวชี้วัด</span><b className="mono">{shownMetric.id}</b></div>
            <div><span>บทบาทชีต</span><b>{sourceRow ? (DATA.sources[sourceRow[5]]?.role === 'reference' ? 'ชีตตรวจเทียบ' : 'แหล่งข้อมูลหลัก') : '—'}</b></div>
            <div><span>วิธีรวมยอด</span><b>{aggLabel(shownMetric.agg)}</b></div>
            <div><span>สถานะ ณ งวดที่คลิก</span><b>{clicked ? statusLabel(clicked[4]) : 'ไม่พบข้อมูล'}</b></div>
          </div>
          <p className="lineage-def">{shownMetric.definition}</p>
          <p className="lineage-hint">{aggHint(shownMetric)}</p>
          {shownMetric.formula ? (
            <p className="lineage-formula">
              สูตร: {shownMetric.formula}
              {shownMetric.numerator ? ` · ตัวตั้ง: ${shownMetric.numerator}` : ''}
              {shownMetric.denominator ? ` · ตัวหาร: ${shownMetric.denominator}` : ''}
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
            href={`?page=explorer&metric=${encodeURIComponent(shownMetric.id)}`}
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

function activeNodeKey(item: DataTargetItem): string {
  return `${item.unitId}|${item.metricId}`;
}
