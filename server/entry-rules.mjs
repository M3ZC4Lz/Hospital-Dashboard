export const ENTRY_FLAGS = ['ok', 'zero', 'no_data', 'na'];

export const FLAG_LABEL = {
  ok: 'มีค่า',
  zero: 'ศูนย์',
  no_data: 'ไม่มีข้อมูล',
  na: 'ไม่เกี่ยวข้อง',
};

const APPROVED_FLAGS = new Set(ENTRY_FLAGS);

function pad(n) {
  return String(n).padStart(2, '0');
}

/** งวดปัจจุบัน/ก่อนหน้า ตามเวลาไทย (ใช้คำนวณช่วงที่ nurse แก้ได้) */
export function periodWindow(today = new Date()) {
  const bkk = new Date(today.getTime() + 7 * 60 * 60 * 1000);
  const y = bkk.getUTCFullYear();
  const m = bkk.getUTCMonth() + 1;
  const current = `${y}-${pad(m)}`;
  const prevY = m === 1 ? y - 1 : y;
  const prevM = m === 1 ? 12 : m - 1;
  return { current, previous: `${prevY}-${pad(prevM)}` };
}

export function canEditPeriod({ role, period, today = new Date() }) {
  // ผู้รับผิดชอบข้อมูลเปิดงวดปีใหม่/ปีถัดไปได้เอง ส่วนบทบาทอื่นยังจำกัดช่วงเวลา
  if (role === 'data') return { ok: true };
  const { current, previous } = periodWindow(today);
  if (period > current) return { ok: false, reason: 'future' };
  if (role !== 'nurse') return { ok: false, reason: 'role' };
  if (period === current || period === previous) return { ok: true };
  return { ok: false, reason: 'backdate' };
}

export function validateEntry({ metric, value, flag = 'ok', previous = null }) {
  const errors = [];
  const warnings = [];

  if (!metric) {
    errors.push({ code: 'unknown_metric', message: 'ไม่พบตัวชี้วัดในทะเบียน' });
    return { errors, warnings };
  }
  if (!APPROVED_FLAGS.has(flag)) {
    errors.push({ code: 'bad_flag', message: `สถานะ ${flag} ไม่รองรับการกรอก` });
    return { errors, warnings };
  }

  if (flag !== 'ok') {
    if (value !== null && value !== undefined) {
      errors.push({ code: 'value_with_flag', message: 'ช่องที่ไม่ใช่ “มีค่า” ต้องไม่ใส่ตัวเลข' });
    }
    return { errors, warnings };
  }

  if (typeof value !== 'number' || !Number.isFinite(value)) {
    errors.push({ code: 'not_number', message: 'ต้องเป็นตัวเลข' });
    return { errors, warnings };
  }

  const unit = String(metric.unit ?? '').trim();
  const isDelta = String(metric.id).startsWith('delta');
  if (value < 0 && !isDelta) {
    errors.push({ code: 'negative', message: 'ค่าติดลบไม่ได้สำหรับตัวชี้วัดนี้' });
  }
  if ((unit === '%' || unit === 'อัตรา') && value > 100) {
    errors.push({ code: 'range', message: 'ค่าร้อยละต้องอยู่ระหว่าง 0–100' });
  }

  if (typeof previous === 'number' && previous > 0) {
    if (value === 0) {
      warnings.push({
        code: 'zero_after_positive',
        message: 'เดือนก่อนมีค่า แต่เดือนนี้เป็น 0 — ตรวจว่าตั้งใจหรือไม่',
      });
    } else if (Math.abs(value - previous) / previous > 0.5) {
      warnings.push({
        code: 'big_change',
        message: `ค่าเปลี่ยน ${Math.round((Math.abs(value - previous) / previous) * 100)}% จากเดือนก่อน`,
      });
    }
  }

  return { errors, warnings };
}

export function flagToStatus(flag) {
  if (flag === 'no_data') return 'no_data';
  if (flag === 'na') return 'na';
  if (flag === 'zero') return 'zero';
  return 'ok';
}
