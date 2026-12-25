import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
// ใช้เฉพาะน้ำหนักและชุดอักขระที่หน้าจอใช้จริง (ไทย + ลาติน) — ตัด 300 และชุดเวียดนาม/ลาตินขยายออก
import '@fontsource/sarabun/thai-400.css';
import '@fontsource/sarabun/latin-400.css';
import '@fontsource/sarabun/thai-500.css';
import '@fontsource/sarabun/latin-500.css';
import '@fontsource/sarabun/thai-600.css';
import '@fontsource/sarabun/latin-600.css';
import '@fontsource/sarabun/thai-700.css';
import '@fontsource/sarabun/latin-700.css';
import './styles.css';
import './styles-builder.css';
import './styles-print.css';
import { isFileMode, loadRemoteDataset } from './lib/dataSource';
import { loadEmbeddedDataset } from './lib/model';
import { getSession } from './lib/api';

async function boot() {
  const root = createRoot(document.getElementById('root')!);
  // แสดงหน้าจอโหลดทันที ไม่รอคำขอลับหลัง
  root.render(
    <div className="boot-screen" role="status" aria-live="polite">
      <span className="boot-spinner" aria-hidden="true" />
      <span>กำลังโหลดข้อมูล…</span>
    </div>,
  );
  let session = null;
  let apiOffline = false;
  let backupFailed = false;
  try {
    // โหมดไฟล์สำรอง/ข้อมูลทดสอบ: model โหลดชุดข้อมูลฝังตัวไปแล้วตอน import
    if (!isFileMode()) {
      // ตรวจสิทธิ์และขอข้อมูลพร้อมกัน ลดเวลารอลงหนึ่งรอบ
      const sessionPromise = getSession()
        .then((user) => ({ user, offline: false }))
        .catch(() => ({ user: null, offline: true }));
      const datasetPromise = loadRemoteDataset().catch(() => null);
      const [auth, dataset] = await Promise.all([sessionPromise, datasetPromise]);
      session = auth.user;
      apiOffline = auth.offline;
      // มีเซสชันแต่เรียก API ไม่ได้: ใช้ชุดข้อมูลฝังตัวเป็นไฟล์สำรอง
      if (session && !dataset) {
        try {
          await loadEmbeddedDataset();
        } catch {
          backupFailed = true;
        }
      }
    }
  } catch {
    backupFailed = true;
  }
  if (backupFailed) {
    root.render(
      <div className="boot-screen" role="alert">
        <strong>โหลดข้อมูลไม่สำเร็จ</strong>
        <span>เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ และอ่านไฟล์สำรองในเครื่องไม่ได้</span>
        <button type="button" className="btn primary" onClick={() => window.location.reload()}>
          ลองใหม่
        </button>
      </div>,
    );
    return;
  }
  root.render(
    <StrictMode>
      <App bootSession={session} bootApiOffline={apiOffline} />
    </StrictMode>,
  );
}

void boot();
