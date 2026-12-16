import { unconfirmedBenchmarks } from '../lib/rates';

/** แจ้งเตือนเมื่อจำนวนเตียงหรือเกณฑ์เป้าหมายยังไม่ได้รับการยืนยันจากฝ่ายการพยาบาล */
export function BenchmarkNotice() {
  const { beds, targets, fromSample } = unconfirmedBenchmarks();
  if (!beds.length && !targets.length) return null;
  const parts: string[] = [];
  if (beds.length) parts.push(`จำนวนเตียง (${beds.join(', ')})`);
  if (targets.length) parts.push(`เกณฑ์เป้าหมาย (${targets.length} อัตรา)`);
  return (
    <div className="notice warn no-print" role="status">
      <strong>ค่าอ้างอิงยังไม่ได้รับการยืนยันจากฝ่ายการพยาบาล</strong>
      <span>
        {fromSample ? 'ค่าที่แสดงเป็นค่าจากชุดข้อมูลตัวอย่าง ไม่ใช่ค่าจริง: ' : 'ยังไม่ได้ยืนยัน: '}
        {parts.join(' · ')} — โปรดยืนยันก่อนนำไปใช้ตัดสินใจ
      </span>
    </div>
  );
}
