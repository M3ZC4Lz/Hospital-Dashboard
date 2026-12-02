import { useMemo, useState } from 'react';
import {
  DATA,
  METRIC_MAP,
  aggLabel,
  categoryLabel,
  nf,
} from '../lib/model';
import type { Agg } from '../lib/model';

export default function Dictionary({ role }: { role: string }) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [agg, setAgg] = useState('all');
  const [status, setStatus] = useState('all');

  const metrics = useMemo(() => {
    const q = query.trim().toLowerCase();
    return DATA.metrics.filter((m) => {
      if (role !== 'data' && m.category === 'quality') return false;
      if (category !== 'all' && m.category !== category) return false;
      if (agg !== 'all' && m.agg !== agg) return false;
      if (status !== 'all' && m.status !== status) return false;
      if (!q) return true;
      return `${m.name} ${m.definition} ${m.id}`.toLowerCase().includes(q);
    });
  }, [query, category, agg, status, role]);

  const counts = useMemo(() => {
    const byAgg = new Map<string, number>();
    for (const m of DATA.metrics) byAgg.set(m.agg, (byAgg.get(m.agg) ?? 0) + 1);
    return byAgg;
  }, []);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="eyebrow">มาตรฐานข้อมูล</div>
          <h1>พจนานุกรมตัวชี้วัดและหน่วยงาน</h1>
          <p className="page-sub">
            {DATA.metrics.length} ตัวชี้วัด · {DATA.units.length} หน่วยงาน · ชนิดการรวมยอดกำหนดวิธีสรุปที่ระบบเปิดให้ใช้
          </p>
        </div>
      </div>

      <section className="card">
        <div className="explorer-controls">
          <label className="field grow">
            <span>ค้นหา</span>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="ชื่อตัวชี้วัด หรือคำในนิยาม"
              className="text-input"
            />
          </label>
          <label className="field">
            <span>หมวด</span>
            <select value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="all">ทุกหมวด</option>
              {Object.entries(DATA.categories)
                .filter(([id]) => id !== 'quality' || role === 'data')
                .map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
          <label className="field">
            <span>ชนิดการรวมยอด</span>
            <select value={agg} onChange={(e) => setAgg(e.target.value)}>
              <option value="all">ทุกชนิด</option>
              {Array.from(counts.keys()).map((a) => (
                <option key={a} value={a}>{aggLabel(a as Agg)} ({counts.get(a)})</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>สถานะ</span>
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="all">ทุกสถานะ</option>
              <option value="approved">รับรองแล้ว</option>
              <option value="pending">รอตรวจสอบ</option>
            </select>
          </label>
        </div>
        <p className="caption">{nf(metrics.length)} รายการตรงกับตัวกรอง</p>
      </section>

      <section className="card">
        <div className="table-scroll">
          <table className="data">
            <thead>
              <tr>
                <th>ตัวชี้วัด</th>
                <th>หมวด</th>
                <th>หน่วย</th>
                <th>ชนิดการรวมยอด</th>
                <th>สูตร / ตัวตั้ง–ตัวหาร</th>
                <th>นิยาม</th>
                <th>สถานะ</th>
              </tr>
            </thead>
            <tbody>
              {metrics.map((m) => (
                <tr key={m.id}>
                  <td>
                    <div className="strong">{m.name}</div>
                    <div className="mono muted">{m.id}</div>
                  </td>
                  <td>{categoryLabel(m.category)}</td>
                  <td>{m.unit}</td>
                  <td><span className={`badge agg-${m.agg}`}>{aggLabel(m.agg)}</span></td>
                  <td className="formula-cell">
                    {m.formula ?? '—'}
                    {m.numerator ? (
                      <div className="mono muted">
                        ตัวตั้ง: {METRIC_MAP.get(m.numerator)?.name ?? m.numerator}
                        {m.denominator ? ` · ตัวหาร: ${METRIC_MAP.get(m.denominator)?.name ?? m.denominator}` : ''}
                      </div>
                    ) : null}
                  </td>
                  <td className="definition-cell">{m.definition}</td>
                  <td>
                    <span className={`badge ${m.status === 'approved' ? 'approved' : 'pending'}`}>
                      {m.status === 'approved' ? 'รับรองแล้ว' : 'รอตรวจสอบ'}
                    </span>
                  </td>
                </tr>
              ))}
              {metrics.length === 0 ? (
                <tr><td colSpan={7} className="empty-cell">ไม่พบตัวชี้วัดตามตัวกรอง</td></tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>

      <h2 className="section-title">หน่วยงาน</h2>
      <section className="card">
        <div className="table-scroll">
          <table className="data">
            <thead>
              <tr><th>รหัส</th><th>ชื่อหน่วยงาน</th><th>กลุ่ม</th><th>ชีตต้นทาง</th><th>หมายเหตุ</th></tr>
            </thead>
            <tbody>
              {DATA.units.map((u) => (
                <tr key={u.id}>
                  <td className="mono">{u.id}</td>
                  <td className="strong">{u.name}</td>
                  <td>{u.group}</td>
                  <td>{u.sourceSheet}</td>
                  <td className="muted-cell">{u.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <h2>ชนิดการรวมยอด</h2>
            <p>ตัวสำรวจเสนอเฉพาะวิธีสรุปที่ถูกต้องตามชนิดนี้ และแจ้งเหตุผลเมื่อวิธีที่ต้องการไม่เหมาะ</p>
          </div>
        </div>
        <div className="agg-cards">
          <div><span className="badge agg-sum">ผลรวมได้</span><p>รวมข้ามเดือนและข้ามหน่วยงานได้เมื่อหน่วยวัดเดียวกัน เช่น จำนวนครั้งการให้บริการ</p></div>
          <div><span className="badge agg-no_month_sum">ห้ามรวมข้ามเดือน</span><p>เช่น จำนวน “คน” ที่อาจเป็นบุคคลเดียวกันมารับบริการหลายเดือน</p></div>
          <div><span className="badge agg-no_unit_sum">ห้ามรวมข้ามหน่วยงาน</span><p>เช่น การรับใหม่/ย้าย/จำหน่ายที่อาจนับซ้ำเมื่อย้ายระหว่างหน่วยงาน</p></div>
          <div><span className="badge agg-rate">อัตรา/ค่าเฉลี่ย</span><p>คำนวณจากตัวตั้งและตัวหารตามนิยาม ไม่นำตัวอัตราไปบวกหรือเฉลี่ยโดยตรง</p></div>
          <div><span className="badge agg-pending">รอตรวจสอบ</span><p>แสดงค่าได้เฉพาะรายเดือน/รายหน่วยงานตามที่นำเข้า ไม่เปิดให้รวมหรือเปรียบเทียบ</p></div>
        </div>
      </section>
    </div>
  );
}
