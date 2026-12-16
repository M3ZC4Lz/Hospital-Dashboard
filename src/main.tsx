import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import '@fontsource/sarabun/300.css';
import '@fontsource/sarabun/400.css';
import '@fontsource/sarabun/500.css';
import '@fontsource/sarabun/600.css';
import '@fontsource/sarabun/700.css';
import './styles.css';
import './styles-builder.css';
import './styles-print.css';
import { isFileMode, loadRemoteDataset } from './lib/dataSource';
import { getSession } from './lib/api';

async function boot() {
  const root = createRoot(document.getElementById('root')!);
  root.render(
    <div className="boot-screen" role="status" aria-live="polite">
      <span className="boot-spinner" aria-hidden="true" />
      <span>กำลังโหลดข้อมูล…</span>
    </div>,
  );
  try {
    // อย่าขอข้อมูลก่อนยืนยันสิทธิ์ ไม่อย่างนั้นจะได้ 401 และตกไปใช้ไฟล์สำรองโดยไม่ตั้งใจ
    if (isFileMode()) return;
    const session = await getSession().catch(() => null);
    if (session) await loadRemoteDataset();
  } finally {
    root.render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
  }
}

void boot();
