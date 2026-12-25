import { useEffect, useMemo, useRef, useState } from 'react';
import {
  DATA,
  METRIC_MAP,
  aggHint,
  aggLabel,
  canViewMetric,
  cell,
  dateLabel,
  periodLabel,
  periodRange,
  periodShort,
  display,
  nf,
  shiftPeriod,
  statusLabel,
  unitsWithMetric,
  META,
} from '../lib/model';
import type { RoleId } from '../lib/model';
import { copyText, syncTableUrl, tableUrl } from '../lib/tableQuery';
import type { DataQuery, DataTargetItem } from '../lib/tableQuery';
import { downloadCsv, toCsv } from '../lib/csv';
import { useModalFocus } from '../lib/useModalFocus';
import { Icon } from './Icons';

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
  onClose,
}: {
  query: DataQuery;
  role: RoleId;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState<{ kind: 'csv' | 'link' | 'sheet'; ok: boolean } | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const targetRef = useRef<HTMLButtonElement>(null);
  const metric = METRIC_MAP.get(query.metricId);
  const isAll = query.unitId === 'ALL';
  const [activeIndex, setActiveIndex] = useState(0);
  const [selectedPeriod, setSelectedPeriod] = useState(query.period);
  const [highlightAll, setHighlightAll] = useState(true);

  const targetItems = useMemo(() => {
    const items = initialItems(query).flatMap((it) => {
      const m = METRIC_MAP.get(it.metricId);
      const dependencies = [m?.numerator, m?.denominator].filter((id): id is string =>
        Boolean(id && METRIC_MAP.has(id) && DATA.rows.some((r) => r[1] === it.unitId && r[2] === id)));
      return [it, ...dependencies.map((metricId) => ({ unitId: it.unitId, metricId }))];
    });
    const seen = new Set<string>();
    return items.filter((it) => {
      const key = `${it.unitId}|${it.metricId}`;
      const m = METRIC_MAP.get(it.metricId);
      if (seen.has(key) || !m || !canViewMetric(role, m)) return false;
      seen.add(key);
      return true;
    });
  }, [query, role]);

  useEffect(() => {
    setSelectedPeriod(query.period);
    const preferred = targetItems.findIndex(
      (it) =>
        it.metricId === query.metricId &&
        (query.unitId === 'ALL' || it.unitId === query.unitId) &&
        cell(it.unitId, it.metricId, query.period) != null,
    );
    setActiveIndex(preferred >= 0 ? preferred : 0);
  }, [query, targetItems]);

  const safeIndex = targetItems.length ? Math.min(activeIndex, targetItems.length - 1) : 0;
  const activeItem = targetItems[safeIndex] ?? { unitId: query.unitId, metricId: query.metricId };
  const activeMetric = METRIC_MAP.get(activeItem.metricId) ?? metric;
  const activeUnit = DATA.units.find((u) => u.id === activeItem.unitId);
  const activeUnitId = activeItem.unitId;
  const activeMetricId = activeItem.metricId;
  const activePeriods = useMemo(() => query.periods?.length
    ? [...query.periods].sort()
    : periodRange(`${query.period.slice(0, 4)}-01`, `${query.period.slice(0, 4)}-12`), [query]);

  const clicked =
    activeUnitId !== 'ALL' ? cell(activeUnitId, activeMetricId, selectedPeriod) : undefined;
  const sourceRow =
    activeUnitId === 'ALL'
      ? undefined
      : clicked ?? DATA.rows.find((r) => r[1] === activeUnitId && r[2] === activeMetricId);

  useEffect(() => {
    syncTableUrl(query);
    return () => syncTableUrl(null);
  }, [query]);

  useModalFocus(dialogRef, onClose);

  const activeKey = `${activeItem.unitId}|${activeItem.metricId}`;
  const cellText = (item: DataTargetItem, period: string) => {
    const m = METRIC_MAP.get(item.metricId);
    const r = cell(item.unitId, item.metricId, period);
    return r && m ? display(m, r[3], r[4]).text : '—';
  };
  const rowLabel = (item: DataTargetItem) => {
    const u = DATA.units.find((x) => x.id === item.unitId)?.short ?? item.unitId;
    const m = METRIC_MAP.get(item.metricId)?.name ?? item.metricId;
    return `${u} · ${m}`;
  };
  const sumItems = initialItems(query).filter((it, i, all) =>
    all.findIndex((x) => x.unitId === it.unitId && x.metricId === it.metricId) === i &&
    targetItems.some((x) => x.unitId === it.unitId && x.metricId === it.metricId));
  const isSumItem = (item: DataTargetItem) => query.aggregate === 'sum' &&
    sumItems.some((x) => x.unitId === item.unitId && x.metricId === item.metricId);
  const sumValues = (items: DataTargetItem[], periods: string[]) => {
    let total = 0;
    let count = 0;
    for (const item of items) for (const p of periods) {
      const value = cell(item.unitId, item.metricId, p)?.[3];
      if (value !== null && value !== undefined) { total += value; count++; }
    }
    return count ? total : null;
  };
  const totalText = (v: number | null) => v === null ? '—' : nf(v, Number.isInteger(v) ? 0 : 2);
  const grandTotal = sumValues(sumItems, activePeriods);
  const coveredMonths = activePeriods.filter((p) => sumValues(sumItems, [p]) !== null).length;
  const previousTotal = query.comparePreviousYear
    ? sumValues(sumItems, activePeriods.map((p) => shiftPeriod(p, -12))) : null;
  const matrixLines = () => {
    const lines = targetItems.map((item) => [rowLabel(item), ...activePeriods.map((p) => cellText(item, p)),
      ...(query.aggregate ? [isSumItem(item) ? totalText(sumValues([item], activePeriods)) : '—'] : [])]);
    if (query.aggregate) lines.push(['รวมช่วงเวลา', ...activePeriods.map((p) => totalText(sumValues(sumItems, [p]))), totalText(grandTotal)]);
    return lines;
  };
  const matrixHeaders = ['หน่วยงาน / ตัวชี้วัด', ...activePeriods.map(periodLabel), ...(query.aggregate ? ['รวมช่วงเวลา'] : [])];
  const matrixCsv = () => toCsv(matrixLines(), matrixHeaders);

  useEffect(() => {
    const box = scrollRef.current;
    const selected = targetRef.current;
    if (!box || !selected) return;
    const cellBox = selected.getBoundingClientRect();
    const viewport = box.getBoundingClientRect();
    if (cellBox.left < viewport.left || cellBox.right > viewport.right) {
      box.scrollLeft += cellBox.left - viewport.left - box.clientWidth / 2;
    }
  }, [activeKey, selectedPeriod]);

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
    const ok = await copyText(matrixCsv().replace(/^\uFEFF/, ''));
    setCopied({ kind: 'csv', ok });
    window.setTimeout(() => setCopied(null), 1600);
  };

  const copyLink = async () => {
    const ok = await copyText(tableUrl(query));
    setCopied({ kind: 'link', ok });
    window.setTimeout(() => setCopied(null), 1600);
  };

  const copySheet = async () => {
    const tsv = [matrixHeaders, ...matrixLines()]
      .map((line) => line.map((v) => v.replace(/[\t\r\n]/g, ' ')).join('\t')).join('\r\n');
    const ok = await copyText(tsv);
    setCopied({ kind: 'sheet', ok });
    window.setTimeout(() => setCopied(null), 1600);
  };

  const activeIsAll = isAll && targetItems.length <= 1;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        ref={dialogRef}
        className="modal data-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="reference-dialog-title"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="modal-head ref-dialog-head">
          <div className="ref-heading">
            <span className="ref-heading-icon"><Icon name="file" size={24} /></span>
            <div>
            <span className="ref-eyebrow">รายละเอียดตัวชี้วัด</span>
            <h2 id="reference-dialog-title">ตารางอ้างอิงข้อมูล</h2>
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
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="ปิด">×</button>
        </header>

        <div className="ref-workspace">
        {targetItems.length > 1 ? (
          <div className="data-unit-switcher" role="group" aria-label="สลับหน่วยงาน">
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
          <span><b>แหล่งข้อมูล:</b> ฐานข้อมูลกลาง</span>
          <span><b>รุ่น:</b> {META.dataVersion} · นำเข้า {dateLabel(META.importedAt)}</span>
        </div>

        {query.aggregate ? (
          <div className="ref-summary">
            <div><span>รวมช่วงเวลาที่เลือก</span><strong>{totalText(grandTotal)} {metric.unit}</strong></div>
            <span>มีข้อมูล {coveredMonths}/{activePeriods.length} เดือน</span>
            <label><input type="checkbox" checked={highlightAll} onChange={(e) => setHighlightAll(e.target.checked)} /> ไฮไลต์เซลล์ที่รวมยอด</label>
            {query.comparePreviousYear ? (
              <div className="ref-comparison">
                <span>ยอดช่วงเดียวกันปีก่อน {totalText(previousTotal)} {metric.unit}</span>
                <span>{grandTotal !== null && previousTotal !== null && previousTotal !== 0
                  ? `เปลี่ยนแปลง ${nf(((grandTotal - previousTotal) / previousTotal) * 100, 1)}%`
                  : 'ยังคำนวณการเปลี่ยนแปลงไม่ได้'}</span>
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="ref-table-heading">
          <strong>ข้อมูลรายเดือน</strong>
          <span>เลือกเซลล์เพื่อดูรายละเอียดต้นทาง</span>
        </div>
        {targetItems.length === 0 ? (
          <div className="data-empty">ไม่พบแถวข้อมูลสำหรับตัวชี้วัด/หน่วยงานนี้</div>
        ) : (
          <div className="ref-sheet-scroll" ref={scrollRef}>
            <table className="ref-sheet">
              <thead>
                <tr>
                  <th scope="col">หน่วยงาน / ตัวชี้วัด</th>
                  {activePeriods.map((p) => <th scope="col" key={p}>{periodShort(p)}</th>)}
                  {query.aggregate ? <th scope="col" className="ref-total">รวมช่วงเวลา</th> : null}
                </tr>
              </thead>
              <tbody>
                {targetItems.map((item, i) => (
                  <tr key={`${item.unitId}|${item.metricId}`}>
                    <th scope="row">{rowLabel(item)}</th>
                    {activePeriods.map((p) => {
                      const selected = i === safeIndex && p === selectedPeriod;
                      const contributes = highlightAll && isSumItem(item) && cell(item.unitId, item.metricId, p)?.[3] != null;
                      return <td key={p} className={selected ? 'ref-cell-selected' : contributes ? 'ref-cell-used' : undefined}>
                        <button type="button" ref={selected ? targetRef : undefined} aria-pressed={selected}
                          aria-label={`${rowLabel(item)} ${periodLabel(p)} ${cellText(item, p)}`}
                          onClick={() => { setActiveIndex(i); setSelectedPeriod(p); }}
                          onKeyDown={(e) => {
                            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
                              e.preventDefault();
                              void copyText(cellText(item, p));
                              return;
                            }
                            const offsets: Record<string, [number, number]> = {
                              ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0],
                            };
                            const offset = offsets[e.key];
                            if (!offset) return;
                            const row = i + offset[0];
                            const col = activePeriods.indexOf(p) + offset[1];
                            if (row < 0 || row >= targetItems.length || col < 0 || col >= activePeriods.length) return;
                            e.preventDefault();
                            const table = e.currentTarget.closest('table');
                            table?.querySelectorAll('tbody tr')[row]?.querySelectorAll('button')[col]?.focus();
                            setActiveIndex(row);
                            setSelectedPeriod(activePeriods[col]);
                          }}
                          onCopy={(e) => { e.preventDefault(); e.clipboardData.setData('text/plain', cellText(item, p)); }}>
                          {cellText(item, p)}
                        </button>
                      </td>;
                    })}
                    {query.aggregate ? <td className="ref-total">{isSumItem(item) ? totalText(sumValues([item], activePeriods)) : '—'}</td> : null}
                  </tr>
                ))}
              </tbody>
              {query.aggregate ? <tfoot><tr>
                <th scope="row">รวมรายเดือน</th>
                {activePeriods.map((p) => <td key={p}>{totalText(sumValues(sumItems, [p]))}</td>)}
                <td className="ref-total">{totalText(grandTotal)}</td>
              </tr></tfoot> : null}
            </table>
          </div>
        )}

        <div className="ref-cell-detail" role="status">
          <strong>{periodLabel(selectedPeriod)} · {rowLabel(activeItem)}</strong>
          <span>ค่า {cellText(activeItem, selectedPeriod)} {shownMetric.unit} · {clicked ? statusLabel(clicked[4]) : 'ไม่มีข้อมูล'}</span>
          <span>ชีตต้นทาง {clicked ? DATA.sources[clicked[5]]?.sheet ?? '—' : '—'}</span>
        </div>

        <details className="data-lineage">
          <summary>ที่มาและนิยามของข้อมูล</summary>
          <div className="lineage-grid">
            <div><span>หน่วยงาน</span><b>{activeIsAll ? 'ทุกหน่วยงาน' : `${shownUnit?.name ?? activeUnitId} (${shownUnit?.short ?? activeUnitId})`}</b></div>
            <div><span>รหัสตัวชี้วัด</span><b className="mono">{shownMetric.id}</b></div>
            <div><span>บทบาทแหล่งข้อมูล</span><b>{sourceRow ? (DATA.sources[sourceRow[5]]?.role === 'reference' ? 'ข้อมูลอ้างอิง' : 'แหล่งข้อมูลหลัก') : '—'}</b></div>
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
        </div>

        <footer className="modal-actions">
          <button type="button" className="btn primary" onClick={copySheet}>
            {copied?.kind === 'sheet' ? (copied.ok ? 'คัดลอกตารางแล้ว' : 'คัดลอกไม่สำเร็จ') : 'คัดลอกตารางไป Excel'}
          </button>
          <button type="button" className="btn" onClick={copyCsv}>
            {copied?.kind === 'csv' ? (copied.ok ? 'คัดลอก CSV แล้ว' : 'คัดลอกไม่สำเร็จ') : 'คัดลอก CSV'}
          </button>
          <button type="button" className="btn" onClick={() => downloadCsv('reference-table.csv', matrixCsv())}>
            ส่งออก CSV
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
          <button type="button" className="btn" onClick={onClose}>ปิด</button>
        </footer>
      </div>
    </div>
  );
}
