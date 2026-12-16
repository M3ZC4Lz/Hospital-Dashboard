import { useMemo, useState } from 'react';
import {
  META,
  MONTHLY_2026,
  UNIT_MAP,
  dateLabel,
  nf,
  nowLabel,
  periodLabel,
  periodShort,
  shiftPeriod,
} from '../lib/model';
import { computeReportRows } from '../lib/reportRows';
import { fiscalYearRange, thaiFiscalYearOf } from '../lib/fiscalYear';
import { BenchmarkNotice } from '../components/BenchmarkNotice';

export default function Report() {
  const [period, setPeriod] = useState(META.coverageEnd);
  const periods = useMemo(() => MONTHLY_2026.filter((p) => p <= period), [period]);
  const previous = shiftPeriod(period, -1);

  const rows = useMemo(() => computeReportRows(period, periods), [period, periods]);

  return (
    <div className="page report-page">
      <div className="print-head">
        <strong>{META.hospital} · {META.department}</strong>
        <span>รายงานสรุปประจำเดือน · {periodLabel(period)} · พิมพ์เมื่อ {nowLabel()}</span>
      </div>

      <div className="page-head">
        <div>
          <h1>รายงานสรุปฝ่ายการพยาบาล</h1>
          <p className="page-sub">ตัวเลขชุดเดียวกับแดชบอร์ด · ระดับเดือน</p>
        </div>
        <div className="page-actions report-toolbar">
          <div className="field">
            <span>ช่วงด่วน</span>
            <div className="chips">
              {(() => {
                const fy = thaiFiscalYearOf(META.coverageEnd);
                const fyRange = fiscalYearRange(fy, MONTHLY_2026);
                return fyRange ? (
                  <button
                    type="button"
                    className="chip no-print"
                    onClick={() => setPeriod(fyRange.to)}
                  >
                    ปีงบฯ {fy}
                  </button>
                ) : null;
              })()}
            </div>
          </div>
          <label className="field">
            <span>งวดรายงาน</span>
            <select value={period} onChange={(e) => setPeriod(e.target.value)}>
              {MONTHLY_2026.map((p) => (
                <option key={p} value={p}>{periodLabel(p)}</option>
              ))}
            </select>
          </label>
          <button type="button" className="btn primary" onClick={() => window.print()}>
            พิมพ์ / บันทึก PDF
          </button>
        </div>
      </div>

      <BenchmarkNotice />

      <section className="card">
        <div className="card-head">
          <div>
            <h2>สรุปตัวชี้วัดหลัก</h2>
            <p>เทียบกับ {periodLabel(previous)} · สะสมถึง {periodLabel(period)}</p>
          </div>
          <span className="pill strong">{periodLabel(period)}</span>
        </div>
        <div className="table-scroll">
          <table className="data compact report-table">
            <thead>
              <tr>
                <th scope="col">ตัวชี้วัด</th>
                <th scope="col">หน่วยงาน</th>
                <th scope="col">หน่วย</th>
                <th scope="col" className="right">{periodShort(period)}</th>
                <th scope="col" className="right">เทียบเดือนก่อน</th>
                <th scope="col" className="right">สะสม {periods.length} เดือน</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={`${row.unit}-${row.metric}`}>
                  <th scope="row">{row.label}</th>
                  <td>{UNIT_MAP.get(row.unit)?.short ?? row.unit}</td>
                  <td>{row.unitLabel}</td>
                  <td className="right">
                    {row.value === null ? (
                      <span className="report-missing">{row.status}</span>
                    ) : (
                      nf(row.value)
                    )}
                  </td>
                  <td className={`right${row.delta !== null && Math.abs(row.delta) >= 20 ? ' report-alert' : ''}`}>
                    {row.delta === null
                      ? '—'
                      : `${row.delta > 0 ? '+' : ''}${row.delta.toFixed(1)}%`}
                  </td>
                  <td
                    className="right"
                    title={row.totalAllowed ? undefined : 'ตัวชี้วัดจำนวนคน ห้ามรวมยอดข้ามเดือน'}
                  >
                    {row.total === null ? '—' : nf(row.total)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="caption">
          — = เทียบไม่ได้หรือห้ามรวมยอดข้ามเดือน (ตัวชี้วัดจำนวนคน) · ช่องที่ไม่มีข้อมูลแสดงสถานะแทน 0
        </p>
      </section>

      <section className="report-signatures">
        <div>
          <span>ผู้จัดทำ</span>
          <i />
          <small>วันที่ ____ / ____ / ____</small>
        </div>
        <div>
          <span>ผู้ตรวจสอบ</span>
          <i />
          <small>วันที่ ____ / ____ / ____</small>
        </div>
        <div>
          <span>ผู้อนุมัติ</span>
          <i />
          <small>วันที่ ____ / ____ / ____</small>
        </div>
      </section>

      <p className="caption">
        ที่มา: {META.sourceFile} · นำเข้า {dateLabel(META.importedAt)} · {META.dataVersion}
      </p>
    </div>
  );
}
