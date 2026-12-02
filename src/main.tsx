import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import '@fontsource/sarabun/300.css';
import '@fontsource/sarabun/400.css';
import '@fontsource/sarabun/500.css';
import '@fontsource/sarabun/600.css';
import '@fontsource/sarabun/700.css';
import './styles.css';
import { loadRemoteDataset } from './lib/dataSource';

async function boot() {
  const root = createRoot(document.getElementById('root')!);
  root.render(
    <div className="boot-screen" role="status" aria-live="polite">
      <span className="boot-spinner" aria-hidden="true" />
      <span>กำลังโหลดข้อมูล…</span>
    </div>,
  );
  try {
    await loadRemoteDataset();
  } finally {
    root.render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
  }
}

void boot();
