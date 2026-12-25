import { isFileMode } from '../lib/dataSource';
import { useEffect } from 'react';

interface Props {
  onFileMode?: () => void;
  canUseFile?: boolean;
}

export function DatabaseUnavailable({ onFileMode, canUseFile = false }: Props) {
  useEffect(() => {
    let active = true;
    const check = async () => {
      try {
        const res = await fetch('/api/health', { cache: 'no-store', signal: AbortSignal.timeout(5000) });
        if (res.ok && active) window.location.reload();
      } catch { /* ลองใหม่ในรอบถัดไป */ }
    };
    const timer = window.setInterval(() => void check(), 10000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);
  return (
    <div className="db-down-shell">
      <main className="db-down-card" role="alert" aria-labelledby="db-down-title">
        <div className="db-down-mark" aria-hidden="true">
          <span />
          <span />
        </div>
        <p className="db-down-eyebrow">คลังข้อมูลกลาง · PostgreSQL</p>
        <h1 id="db-down-title">ศูนย์ข้อมูลยังไม่พร้อมใช้งาน</h1>
        <p className="db-down-lead">
          ระบบยังโหลดข้อมูลกลางไม่ได้ในขณะนี้ ระบบจะลองเชื่อมต่ออีกครั้งอัตโนมัติ
        </p>
        <p className="db-down-note">
          ลองตรวจสอบการเชื่อมต่ออีกครั้ง หากยังใช้งานไม่ได้ กรุณาแจ้งผู้ดูแลระบบหรือผู้รับผิดชอบข้อมูล
        </p>
        <div className="db-down-actions">
          <button type="button" className="btn primary" onClick={() => window.location.reload()}>
            ตรวจสอบการเชื่อมต่ออีกครั้ง
          </button>
          {canUseFile && onFileMode ? (
            <button type="button" className="btn" onClick={onFileMode}>
              {isFileMode() ? 'อ่านไฟล์สำรองอยู่' : 'เปิดไฟล์สำรอง (สำหรับพัฒนา)'}
            </button>
          ) : null}
        </div>
      </main>
    </div>
  );
}
