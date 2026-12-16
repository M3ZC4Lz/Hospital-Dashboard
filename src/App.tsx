import { lazy, Suspense, useEffect, useState } from 'react';
import type { ReactNode } from 'react';

const Dashboard = lazy(() => import('./pages/Dashboard'));
const Builder = lazy(() => import('./pages/Builder'));
const Explorer = lazy(() => import('./pages/Explorer'));
const Quality = lazy(() => import('./pages/Quality'));
const Report = lazy(() => import('./pages/Report'));
const Users = lazy(() => import('./pages/Users'));
const Dictionary = lazy(() => import('./pages/Dictionary'));
const Entry = lazy(() => import('./pages/Entry'));
const Records = lazy(() => import('./pages/Records'));
import { IS_SAMPLE_DATA, META, ROLES, dateLabel } from './lib/model';
import type { RoleId } from './lib/model';
import { unresolvedConflicts, useConflictRegistry } from './lib/conflicts';
import { dataSourceInfo, switchToFileData, isFileMode, switchToLiveData } from './lib/dataSource';
import { ApiError, apiFetch, getSession, logout, logoutAll } from './lib/api';
import type { SessionUser } from './lib/api';
import Login from './components/Login';
import { ErrorBoundary } from './components/ErrorBoundary';

type PageId = 'dashboard' | 'report' | 'entry' | 'records' | 'builder' | 'explorer' | 'quality' | 'users' | 'dictionary';

function EntryDenied({ onBack }: { onBack: () => void }) {
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>ไม่มีสิทธิ์เข้าถึงการกรอกข้อมูล</h1>
          <p className="page-sub">หน้านี้ใช้ได้เฉพาะพยาบาลวิชาชีพและผู้รับผิดชอบข้อมูล</p>
        </div>
      </div>
      <button type="button" className="btn primary" onClick={onBack}>กลับแดชบอร์ด</button>
    </div>
  );
}

const NAV: { id: PageId; label: string; icon: ReactNode }[] = [
  {
    id: 'dashboard',
    label: 'แดชบอร์ด',
    icon: (
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <rect x="2.5" y="2.5" width="6" height="6" rx="1.5" />
        <rect x="11.5" y="2.5" width="6" height="6" rx="1.5" />
        <rect x="2.5" y="11.5" width="6" height="6" rx="1.5" />
        <rect x="11.5" y="11.5" width="6" height="6" rx="1.5" />
      </svg>
    ),
  },
  {
    id: 'report',
    label: 'รายงานสรุป',
    icon: (
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d="M5 2.5h7l3 3v12H5Z" />
        <path d="M12 2.5v3.5h3.5M7.5 9.5h5M7.5 12.5h5M7.5 15.5h3" />
      </svg>
    ),
  },
  {
    id: 'entry',
    label: 'กรอกข้อมูล',
    icon: (
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d="M4 3.5h8.5A2.5 2.5 0 0 1 15 6v10.5H6.5A2.5 2.5 0 0 1 4 14Z" />
        <path d="M7 7h5M7 10h5M7 13h3" />
      </svg>
    ),
  },
  {
    id: 'records',
    label: 'ตารางข้อมูล',
    icon: (
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <rect x="2.5" y="3.5" width="15" height="13" rx="1.5" />
        <path d="M2.5 8h15M2.5 12.5h15M7.5 8v8.5M12.5 8v8.5" />
      </svg>
    ),
  },
  {
    id: 'builder',
    label: 'จัดเรียงแดชบอร์ด',
    icon: (
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d="M3 5h14M3 10h14M3 15h14" />
        <circle cx="7" cy="5" r="1.8" />
        <circle cx="13" cy="10" r="1.8" />
        <circle cx="8" cy="15" r="1.8" />
      </svg>
    ),
  },
  {
    id: 'explorer',
    label: 'สำรวจข้อมูล',
    icon: (
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d="M3 4h14M3 8h9M3 12h12M3 16h7" />
      </svg>
    ),
  },
  {
    id: 'quality',
    label: 'คุณภาพข้อมูล',
    icon: (
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d="M10 2.5 16.5 5v5c0 4-2.8 6.4-6.5 7.5C6.3 16.4 3.5 14 3.5 10V5Z" />
        <path d="m7 9.8 2 2 4-4.2" />
      </svg>
    ),
  },
  {
    id: 'users',
    label: 'ผู้ใช้',
    icon: (
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <circle cx="7.5" cy="6.5" r="2.5" />
        <path d="M3 16c0-2.5 2-4 4.5-4s4.5 1.5 4.5 4" />
        <circle cx="14" cy="7" r="2" />
        <path d="M12.5 12.2c2.3-.3 4.5 1.1 4.5 3.8" />
      </svg>
    ),
  },
  {
    id: 'dictionary',
    label: 'พจนานุกรม',
    icon: (
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d="M4 3.5h9.5A2.5 2.5 0 0 1 16 6v10.5H6.5A2.5 2.5 0 0 1 4 14Z" />
        <path d="M4 13.5h12" />
      </svg>
    ),
  },
];

export default function App() {
  const [page, setPage] = useState<PageId>(() => {
    const p = new URLSearchParams(window.location.search).get('page');
    return p === 'report' || p === 'entry' || p === 'records' || p === 'builder' || p === 'explorer' || p === 'quality' || p === 'users' || p === 'dictionary' ? p : 'dashboard';
  });
  const [session, setSession] = useState<SessionUser | null>(null);
  const [authState, setAuthState] = useState<'checking' | 'ready'>(() => (isFileMode() ? 'ready' : 'checking'));
  const [apiOffline, setApiOffline] = useState(false);
  const [threshold, setThreshold] = useState<number>(() => {
    const saved = Number(localStorage.getItem('nursing.threshold'));
    return Number.isFinite(saved) && saved >= 1 ? saved : META.suppressionDefaultN;
  });
  const [presenting, setPresenting] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const [pwCurrent, setPwCurrent] = useState('');
  const [pwNext, setPwNext] = useState('');
  const [pwError, setPwError] = useState('');
  const [pwSuccess, setPwSuccess] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const { registry } = useConflictRegistry();
  const openHigh = unresolvedConflicts(registry, 'high').length;

  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get('page') !== page) {
      url.searchParams.set('page', page);
      window.history.replaceState(null, '', url);
    }
  }, [page]);

  useEffect(() => {
    localStorage.removeItem('nursing.role');
  }, []);

  useEffect(() => {
    if (isFileMode()) return;
    let alive = true;
    getSession()
      .then((user) => {
        if (alive && user) setSession(user);
      })
      .catch(() => {
        if (alive) setApiOffline(true);
      })
      .finally(() => {
        if (alive) setAuthState('ready');
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    localStorage.setItem('nursing.threshold', String(threshold));
  }, [threshold]);

  useEffect(() => {
    document.body.classList.toggle('presenting', presenting);
    return () => document.body.classList.remove('presenting');
  }, [presenting]);

  useEffect(() => {
    document.body.classList.toggle('is-report', page === 'report');
    return () => document.body.classList.remove('is-report');
  }, [page]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPresenting(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const role: RoleId = session?.role ?? 'nurse';
  const activeRole = ROLES.find((r) => r.id === role) ?? ROLES[0];
  const source = dataSourceInfo();

  async function signOut() {
    await logout();
    setSession(null);
  }

  if (!isFileMode() && !session) {
    if (authState === 'checking') {
      return (
        <div className="boot-screen" role="status" aria-live="polite">
          <span className="boot-spinner" aria-hidden="true" />
          <span>กำลังตรวจสอบสิทธิ์…</span>
        </div>
      );
    }
    return (
      <Login
        onSuccess={() => window.location.reload()}
        onFileMode={switchToFileData}
        apiOffline={apiOffline}
      />
    );
  }

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">ข้ามไปยังเนื้อหาหลัก</a>
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <span />
            <span />
          </div>
          <div>
            <div className="brand-name">ฝ่ายการพยาบาล</div>
            <div className="brand-sub">โรงพยาบาลมิตรภาพสามัคคี</div>
          </div>
        </div>

        <nav className="nav" aria-label="เมนูหลัก">
          {NAV.filter(
            (item) =>
              (item.id !== 'entry' || role !== 'exec') && (item.id !== 'users' || role === 'data'),
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              className={`nav-item${page === item.id ? ' active' : ''}`}
              onClick={() => setPage(item.id)}
              aria-current={page === item.id ? 'page' : undefined}
            >
              <span className="nav-icon">{item.icon}</span>
              <span className="nav-label">
                {item.label}
                {item.id === 'quality' && openHigh > 0 ? (
                  <span className="nav-badge" title={`${openHigh} รายการสำคัญยังไม่ยืนยัน`}>{openHigh}</span>
                ) : null}
              </span>
            </button>
          ))}
        </nav>

        <div className="sidebar-guide">
          <a
            className="nav-item"
            href="/user-guide/index.html"
            target="_blank"
            rel="noopener"
            title="เปิดคู่มือการใช้งานในแท็บใหม่"
          >
            <span className="nav-icon">
              <svg viewBox="0 0 20 20" aria-hidden="true">
                <path d="M3 4.5c2.3-.8 4.7-.6 7 .7 2.3-1.3 4.7-1.5 7-.7v10.5c-2.3-.8-4.7-.6-7 .7-2.3-1.3-4.7-1.5-7-.7Z" />
                <path d="M10 5.2v11" />
              </svg>
            </span>
            <span className="nav-label">คู่มือการใช้งาน</span>
          </a>
        </div>
      </aside>

      <div className="main-wrap">
        <header className="topbar">
          <div className="topbar-left">
            <span className="pill strong">รายงานฝ่ายการพยาบาล</span>
            <span className={`pill${source.source === 'api' ? ' strong' : ' soft'}`} title={source.source === 'api' ? 'อ่านข้อมูลจากเซิร์ฟเวอร์กลาง' : 'อ่านไฟล์สำรองในเครื่อง แก้ไขไม่ได้'}>
              {source.source === 'api' ? 'ข้อมูลสด' : 'ไฟล์สำรอง'}
            </span>
            <button
              type="button"
              className="btn small"
              title={isFileMode() ? 'กลับไปอ่านข้อมูลจากเซิร์ฟเวอร์กลาง' : 'สลับไปอ่านไฟล์สำรองในเครื่อง (อ่านอย่างเดียว)'}
              onClick={() => (isFileMode() ? switchToLiveData() : switchToFileData())}
            >
              {isFileMode() ? 'กลับไปข้อมูลสด' : 'ใช้ไฟล์สำรอง'}
            </button>
            {IS_SAMPLE_DATA ? <span className="pill strong">ข้อมูลทดสอบ</span> : null}
          </div>
          <div className="topbar-right">
            {presenting ? (
              <button type="button" className="btn small" onClick={() => setPresenting(false)}>
                ออกจากโหมดนำเสนอ
              </button>
            ) : null}
            {session ? (
              <>
                <span className="user-chip" title="สิทธิ์ถูกกำหนดจากเซิร์ฟเวอร์">
                  <span className="user-name">{session.user}</span>
                  <span className="user-role">{activeRole.label}</span>
                </span>
                <button
                  type="button"
                  className="btn small"
                  onClick={() => {
                    setPwOpen(true);
                    setPwCurrent('');
                    setPwNext('');
                    setPwError('');
                    setPwSuccess('');
                  }}
                >
                  เปลี่ยนรหัส
                </button>
                <button type="button" className="btn small" onClick={signOut}>
                  ออกจากระบบ
                </button>
                <button
                  type="button"
                  className="btn small"
                  title="ยกเลิกเซสชันทั้งหมดของบัญชีนี้บนทุกอุปกรณ์"
                  onClick={async () => {
                    await logoutAll();
                    setSession(null);
                  }}
                >
                  ออกจากทุกเครื่อง
                </button>
              </>
            ) : null}
          </div>
        </header>

        <main className="main" id="main-content">
          <ErrorBoundary key={page}>
          <Suspense fallback={<div className="page-loading" role="status">กำลังโหลดหน้า…</div>}>
            {page === 'dashboard' ? (
              <Dashboard
                role={role}
                threshold={threshold}
                presenting={presenting}
                togglePresenting={() => setPresenting((v) => !v)}
                onNavigatePage={(p) => setPage(p)}
              />
            ) : null}
            {page === 'report' ? <Report /> : null}
            {page === 'entry' ? (role === 'exec' ? <EntryDenied onBack={() => setPage('dashboard')} /> : <Entry role={role} allowedUnits={session?.units} />) : null}            {page === 'records' ? <Records role={role} /> : null}
            {page === 'builder' ? <Builder role={role} threshold={threshold} /> : null}
            {page === 'explorer' ? <Explorer role={role} threshold={threshold} /> : null}
            {page === 'quality' ? (
              <Quality threshold={threshold} setThreshold={setThreshold} role={role} />
            ) : null}
            {page === 'dictionary' ? <Dictionary role={role} /> : null}
            {page === 'users' ? (
              role === 'data' ? (
                <Users />
              ) : (
                <div className="page">
                  <div className="notice warn">
                    <strong>ไม่มีสิทธิ์จัดการผู้ใช้</strong>
                    <span>ใช้ได้เฉพาะผู้รับผิดชอบข้อมูล</span>
                  </div>
                </div>
              )
            ) : null}
          </Suspense>
          </ErrorBoundary>

          <footer className="footer">
            <div>
              <strong>ที่มา:</strong> {META.sourceFile} · นำเข้า {dateLabel(META.importedAt)} · รุ่น {META.dataVersion}
            </div>
          </footer>
        </main>
      </div>

      {pwOpen && session ? (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPwOpen(false);
          }}
        >
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="pw-modal-title">
            <div className="modal-head">
              <div>
                <h2 id="pw-modal-title">เปลี่ยนรหัสผ่าน</h2>
                <p className="data-subtitle">บัญชี {session.user} · ยกเลิกเซสชันเครื่องอื่นอัตโนมัติ</p>
              </div>
              <button type="button" className="icon-btn" onClick={() => setPwOpen(false)} aria-label="ปิด">×</button>
            </div>
            <form
              className="login-form"
              onSubmit={async (e) => {
                e.preventDefault();
                setPwError('');
                setPwSuccess('');
                if (pwNext.length < 10) {
                  setPwError('รหัสผ่านใหม่ต้องยาวอย่างน้อย 10 ตัวอักษร');
                  return;
                }
                setPwBusy(true);
                try {
                  await apiFetch('/api/account/password', {
                    method: 'POST',
                    body: JSON.stringify({ currentPassword: pwCurrent, newPassword: pwNext }),
                  });
                  setPwCurrent('');
                  setPwNext('');
                  setPwSuccess('เปลี่ยนรหัสผ่านแล้ว');
                } catch (err) {
                  setPwError(err instanceof ApiError ? err.message : 'เปลี่ยนรหัสผ่านไม่สำเร็จ');
                } finally {
                  setPwBusy(false);
                }
              }}
            >
              <label className="field">
                <span>รหัสผ่านปัจจุบัน</span>
                <input
                  type="password"
                  className="text-input"
                  value={pwCurrent}
                  onChange={(e) => setPwCurrent(e.target.value)}
                  autoComplete="current-password"
                  required
                />
              </label>
              <label className="field">
                <span>รหัสผ่านใหม่ (อย่างน้อย 10 ตัวอักษร)</span>
                <input
                  type="password"
                  className="text-input"
                  value={pwNext}
                  onChange={(e) => setPwNext(e.target.value)}
                  autoComplete="new-password"
                  minLength={10}
                  required
                />
              </label>
              {pwError ? <div className="notice warn"><strong>ไม่สำเร็จ</strong><span>{pwError}</span></div> : null}
              {pwSuccess ? <div className="notice success"><strong>{pwSuccess}</strong></div> : null}
              <div className="modal-actions">
                <button type="button" className="btn" onClick={() => setPwOpen(false)}>ปิด</button>
                <button type="submit" className="btn primary" disabled={pwBusy || !pwCurrent || pwNext.length < 10}>
                  {pwBusy ? 'กำลังบันทึก…' : 'บันทึกรหัสผ่านใหม่'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
