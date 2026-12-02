import { useMemo, useState } from 'react';
import {
  META,
  MONTHLY_2026,
  UNIT_MAP,
  cell,
  dateLabel,
  nf,
  nowLabel,
  periodLabel,
  periodShort,
  shiftPeriod,
  statusLabel,
  valueOf,
} from '../lib/model';

interface ReportRow {
  label: string;
  unit: string;
  metric: string;
  unitLabel: string;
}

const ROWS: ReportRow[] = [
  { label: 'ผู้มารับบริการทั้งหมด', unit: 'HOSP', metric: 'hosp_visitors_visit', unitLabel: 'ครั้ง' },
  { label: 'ผู้ป่วยใน', unit: 'HOSP', metric: 'hosp_inpatients', unitLabel: 'ราย' },
  { label: 'วันนอนทั้งหมด', unit: 'HOSP', metric: 'hosp_bed_days', unitLabel: 'วัน' },
  { label: 'ผู้ป่วยนอก OPD 1', unit: 'OPD1', metric: 'service_person', unitLabel: 'คน' },
  { label: 'ผู้ป่วยนอก OPD 2', unit: 'OPD2', metric: 'service_person', unitLabel: 'คน' },
  { label: 'อุบัติเหตุ–ฉุกเฉิน ER', unit: 'ER', metric: 'service_person', unitLabel: 'คน' },
  { label: 'ผู้คลอด LR', unit: 'LR', metric: 'lr_deliveries', unitLabel: 'ราย' },
  { label: 'รับใหม่ W.5', unit: 'W5', metric: 'new_admit', unitLabel: 'ราย' },
  { label: 'รับใหม่ W.6', unit: 'W6', metric: 'new_admit', unitLabel: 'ราย' },
  { label: 'ผู้ป่วย ICU', unit: 'ICU', metric: 'icu_patients_total', unitLabel: 'ราย' },
  { label: 'ผู้รับบริการไตเทียม', unit: 'KT', metric: 'kt_patients_person', unitLabel: 'คน' },
  { label: 'ไตเทียม', unit: 'KT', metric: 'kt_sessions', unitLabel: 'ครั้ง' },
  { label: 'ห้องผ่าตัด OR', unit: 'OR', metric: 'or_patients', unitLabel: 'คน' },
  { label: 'จ่ายกลาง — ล้าง', unit: 'CSSD', metric: 'cssd_wash_pieces', unitLabel: 'ชิ้น' },
];

export default function Report() {
  const [period, setPeriod] = useState(META.coverageEnd);
  const periods = useMemo(() => MONTHLY_2026.filter((p) => p <= period), [period]);
  const previous = shiftPeriod(period, -1);

  const rows = useMemo(
    () =>
      ROWS.map((row) => {
        const current = cell(row.unit, row.metric, period);
        const value = current?.[3] ?? null;
        const prev = valueOf(row.unit, row.metric, previous);
        let delta: number | null = null;
        if (value !== null && prev !== null && prev !== 0) delta = ((value - prev) / prev) * 100;
        const total = periods.reduce((sum, p) => sum + (valueOf(row.unit, row.metric, p) ?? 0), 0);
        return {
          ...row,
          value,
          status: current ? statusLabel(current[4]) : 'ไม่มีข้อมูล',
          delta,
          total,
        };
      }),
    [period, periods, previous],
  );

  return (
    <div className="page report-page">
      <div className="print-head">
        <strong>{META.hospital} · {META.department}</strong>
        <span>รายงานสรุปประจำเดือน · {periodLabel(period)} · พิมพ์เมื่อ {nowLabel()}</span>
      </div>

      <div className="page-head">
        <div>
          <div className="eyebrow">MONTHLY REPORT</div>
          <h1>รายงานสรุปฝ่ายการพยาบาล</h1>
          <p className="page-sub">
            ตัวเลขจากชุดข้อมูลกลางชุดเดียวกับแดชบอร์ด · ข้อมูลรวมระดับเดือน ไม่มีข้อมูลผู้ป่วยรายบุคคล
          </p>
        </div>
        <div className="page-actions report-toolbar">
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

      <section className="card">
        <div className="card-head">
          <div>
            <h2>สรุปตัวชี้วัดหลัก</h2>
            <p>เทียบกับ {periodLabel(previous)} · ยอดสะสมตั้งแต่ ม.ค. 2569 ถึงงวดที่เลือก</p>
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
                  <td className="right">{nf(row.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="caption">
          “—” ในช่องเทียบเดือนก่อนหมายถึงเดือนก่อนไม่มีค่า หรือค่าเป็นศูนย์จนคำนวณร้อยละไม่ได้ ·
          ช่องที่ไม่มีข้อมูลจะแสดงสถานะแทนเลขศูนย์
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
        แหล่งข้อมูล: {META.sourceFile} · นำเข้า {dateLabel(META.importedAt)} · รุ่น {META.dataVersion} ·
        ตัวเลขที่ขัดแย้งระหว่างชีตแสดงในหน้าคุณภาพข้อมูล
      </p>
    </div>
  );
}
