import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

const pageLoaders = {
  dashboard: () => import('./pages/Dashboard'),
  builder: () => import('./pages/Builder'),
  explorer: () => import('./pages/Explorer'),
  quality: () => import('./pages/Quality'),
  report: () => import('./pages/Report'),
  users: () => import('./pages/Users'),
  dictionary: () => import('./pages/Dictionary'),
  entry: () => import('./pages/Entry'),
  records: () => import('./pages/Records'),
};
const Dashboard = lazy(pageLoaders.dashboard);
const Builder = lazy(pageLoaders.builder);
const Explorer = lazy(pageLoaders.explorer);
const Quality = lazy(pageLoaders.quality);
const Report = lazy(pageLoaders.report);
const Users = lazy(pageLoaders.users);
const Dictionary = lazy(pageLoaders.dictionary);
const Entry = lazy(pageLoaders.entry);
const Records = lazy(pageLoaders.records);
import { IS_SAMPLE_DATA, META, ROLES, dateLabel } from './lib/model';
import type { RoleId } from './lib/model';
import { unresolvedConflicts, useConflictRegistry } from './lib/conflicts';
import { CAN_USE_FILE_MODE, dataSourceInfo, switchToFileData, isFileMode, switchToLiveData } from './lib/dataSource';
import { ApiError, apiFetch, getSession, logout, logoutAll } from './lib/api';
import type { SessionUser } from './lib/api';
import Login from './components/Login';
import { ErrorBoundary } from './components/ErrorBoundary';
import { DatabaseUnavailable } from './components/DatabaseUnavailable';

type PageId = 'dashboard' | 'report' | 'entry' | 'records' | 'builder' | 'explorer' | 'quality' | 'users' | 'dictionary';

const prefetchedPages = new Set<PageId>();

/** โหลดโค้ดหน้าล่วงหน้า (ตอน idle หรือตอนชี้เมาส์ที่เมนู) เพื่อให้เปิดหน้าได้เร็ว */
function prefetchPage(id: PageId): void {
  if (prefetchedPages.has(id)) return;
  prefetchedPages.add(id);
  void pageLoaders[id]().catch(() => {
    prefetchedPages.delete(id);
  });
}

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
    label: 'แดชบอร์ดภาพรวม',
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
    label: 'บันทึกข้อมูลรายเดือน',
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
    label: 'ออกแบบแดชบอร์ด',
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
    label: 'ตรวจสอบคุณภาพข้อมูล',
    icon: (
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d="M10 2.5 16.5 5v5c0 4-2.8 6.4-6.5 7.5C6.3 16.4 3.5 14 3.5 10V5Z" />
        <path d="m7 9.8 2 2 4-4.2" />
      </svg>
    ),
  },
  {
    id: 'users',
    label: 'ผู้ใช้และสิทธิ์',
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
    label: 'พจนานุกรมข้อมูล',
    icon: (
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d="M4 3.5h9.5A2.5 2.5 0 0 1 16 6v10.5H6.5A2.5 2.5 0 0 1 4 14Z" />
        <path d="M4 13.5h12" />
      </svg>
    ),
  },
];

const NAV_GROUPS = [
  { label: 'ภาพรวม', ids: ['dashboard', 'report'] as PageId[] },
  { label: 'จัดการข้อมูล', ids: ['entry', 'records', 'explorer', 'quality', 'dictionary'] as PageId[] },
  { label: 'จัดการระบบ', ids: ['builder', 'users'] as PageId[] },
];

function GuideLink() {
  return (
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
  );
}

interface AppBootProps {
  bootSession?: SessionUser | null;
  bootApiOffline?: boolean;
}

export default function App({ bootSession, bootApiOffline }: AppBootProps = {}) {
  const [page, setPage] = useState<PageId>(() => {
    const p = new URLSearchParams(window.location.search).get('page');
    return p === 'report' || p === 'entry' || p === 'records' || p === 'builder' || p === 'explorer' || p === 'quality' || p === 'users' || p === 'dictionary' ? p : 'dashboard';
  });
  const [session, setSession] = useState<SessionUser | null>(bootSession ?? null);
  const [authState, setAuthState] = useState<'checking' | 'ready'>(() =>
    isFileMode() || bootSession !== undefined ? 'ready' : 'checking',
  );
  const [apiOffline, setApiOffline] = useState(bootApiOffline ?? false);
  const [dbDown, setDbDown] = useState(false);
  const [presenting, setPresenting] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const [pwCurrent, setPwCurrent] = useState('');
  const [pwNext, setPwNext] = useState('');
  const [pwError, setPwError] = useState('');
  const [pwSuccess, setPwSuccess] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const { registry } = useConflictRegistry();
  const openHigh = unresolvedConflicts(registry, 'high').length;
  const accountMenuRef = useRef<HTMLDetailsElement>(null);
  const hamburgerRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const closeAccountMenu = () => {
    if (accountMenuRef.current) accountMenuRef.current.open = false;
  };
  const closeMobileMenu = useCallback(() => {
    setMobileMenuOpen(false);
    window.requestAnimationFrame(() => hamburgerRef.current?.focus());
  }, []);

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
    const onDown = () => setDbDown(true);
    window.addEventListener('nursing:db-unavailable', onDown);
    return () => window.removeEventListener('nursing:db-unavailable', onDown);
  }, []);

  useEffect(() => {
    if (!dbDown) return;
    let active = true;
    const check = async () => {
      try {
        const response = await fetch('/api/health', { cache: 'no-store', signal: AbortSignal.timeout(5000) });
        if (response.ok && active) setDbDown(false);
      } catch { /* ลองใหม่ในรอบถัดไป */ }
    };
    const timer = window.setInterval(() => void check(), 10000);
    return () => { active = false; window.clearInterval(timer); };
  }, [dbDown]);

  useEffect(() => {
    if (isFileMode() || bootSession !== undefined) return;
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
  }, [bootSession]);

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
      if (e.key === 'Escape') {
        if (mobileMenuOpen) return;
        setPresenting(false);
        if (accountMenuRef.current) accountMenuRef.current.open = false;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileMenuOpen]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const el = accountMenuRef.current;
      if (!el || !el.open) return;
      if (e.target instanceof Node && !el.contains(e.target)) el.open = false;
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, []);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [page]);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 900px)');
    const onChange = () => {
      if (!mq.matches) setMobileMenuOpen(false);
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (mobileMenuOpen) {
      document.body.style.overflow = 'hidden';
      const first = drawerRef.current?.querySelector<HTMLElement>('button, a');
      first?.focus();
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [mobileMenuOpen]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeMobileMenu();
        return;
      }
      if (e.key !== 'Tab' || !drawerRef.current) return;
      const focusables = Array.from(
        drawerRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'),
      ).filter((el) => el.offsetParent !== null);
      if (!focusables.length) {
        e.preventDefault();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (!drawerRef.current.contains(active)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileMenuOpen, closeMobileMenu]);

  const role: RoleId = session?.role ?? 'nurse';
  const activeRole = ROLES.find((r) => r.id === role) ?? ROLES[0];
  const source = dataSourceInfo();
  const updatedLabel = dateLabel((source.updatedAt || META.importedAt).slice(0, 10));

  const renderNav = (onSelect: (id: PageId) => void) => (
    <>
      {NAV_GROUPS.map((group) => {
        const items = NAV.filter(
          (item) =>
            group.ids.includes(item.id) &&
            (item.id !== 'entry' || role !== 'exec') &&
            (item.id !== 'users' || role === 'data'),
        );
        if (!items.length) return null;
        return (
          <div className="nav-group" key={group.label}>
            <div className="nav-group-label">{group.label}</div>
            {items.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`nav-item${page === item.id ? ' active' : ''}`}
                onClick={() => onSelect(item.id)}
                onMouseEnter={() => prefetchPage(item.id)}
                onFocus={() => prefetchPage(item.id)}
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
          </div>
        );
      })}
    </>
  );

  // หลังเข้าสู่ระบบแล้ว วอร์มโค้ดหน้าอื่นทีละหน้าในเวลาว่าง
  useEffect(() => {
    if (!isFileMode() && !session) return;
    const allowed = NAV.filter(
      (item) =>
        (item.id !== 'entry' || role !== 'exec') && (item.id !== 'users' || role === 'data'),
    ).map((item) => item.id);
    let cancelled = false;
    let timer = 0;
    let index = 0;
    const step = () => {
      if (cancelled || index >= allowed.length) return;
      prefetchPage(allowed[index]);
      index += 1;
      timer = window.setTimeout(step, 400);
    };
    const start = () => {
      if (!cancelled) step();
    };
    if (typeof window.requestIdleCallback === 'function') {
      const idleId = window.requestIdleCallback(start, { timeout: 2000 });
      return () => {
        cancelled = true;
        window.clearTimeout(timer);
        window.cancelIdleCallback(idleId);
      };
    }
    timer = window.setTimeout(start, 800);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [session, role]);

  async function signOut() {
    await logout();
    setSession(null);
  }

  if (dbDown && !session) {
    return (
      <DatabaseUnavailable
        canUseFile={CAN_USE_FILE_MODE}
        onFileMode={switchToFileData}
      />
    );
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
          {renderNav((id) => setPage(id))}
        </nav>

        <div className="sidebar-guide">
          <GuideLink />
        </div>
      </aside>

      {mobileMenuOpen ? (
        <>
          <div className="mobile-drawer-backdrop" aria-hidden="true" onClick={closeMobileMenu} />
          <aside
            className="mobile-drawer"
            id="mobile-drawer"
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label="เมนู"
          >
            <div className="drawer-head">
              <div>
                <div className="drawer-title">เมนู</div>
                <div className="drawer-sub">โรงพยาบาลมิตรภาพสามัคคี</div>
              </div>
              <button type="button" className="icon-btn" onClick={closeMobileMenu} aria-label="ปิดเมนู">
                ×
              </button>
            </div>
            <nav className="nav drawer-nav" aria-label="เมนูหลัก">
              {renderNav((id) => {
                setPage(id);
                closeMobileMenu();
              })}
            </nav>
            <div className="drawer-guide">
              <GuideLink />
            </div>
          </aside>
        </>
      ) : null}

      <div className="main-wrap">
        <header className="topbar">
          <div className="topbar-left">
            <div className="topbar-brand mobile-brand">
              <div className="brand-mark brand-mark-sm" aria-hidden="true">
                <span />
                <span />
              </div>
              <span className="topbar-brand-name">ฝ่ายการพยาบาล</span>
            </div>
            <span className={`pill${source.source === 'api' ? ' strong' : ' soft'} desktop-only`} title={source.source === 'api' ? `อ่านข้อมูลสดจากฐานข้อมูลกลาง ${source.driver === 'postgres' ? 'PostgreSQL' : 'SQLite'}` : 'อ่านไฟล์สำรองในเครื่องสำหรับพัฒนา แก้ไขไม่ได้'}>
              {source.source === 'api'
                ? source.driver === 'postgres'
                  ? 'คลังข้อมูลกลาง · PostgreSQL'
                  : 'ข้อมูลสด · SQLite (โหมดพัฒนา)'
                : 'ไฟล์สำรอง · อ่านอย่างเดียว'}
            </span>
            <span className="status-updated desktop-only">อัปเดต {updatedLabel}</span>
            {IS_SAMPLE_DATA ? <span className="pill strong desktop-only">ข้อมูลทดสอบ</span> : null}
          </div>
          <div className="topbar-right">
            {presenting ? (
              <button type="button" className="btn small desktop-only" onClick={() => setPresenting(false)}>
                ออกจากโหมดนำเสนอ
              </button>
            ) : null}
            {session ? (
              <details className="account-menu" ref={accountMenuRef}>
                <summary className="user-chip" title="สิทธิ์ถูกกำหนดจากเซิร์ฟเวอร์" aria-label={`บัญชี ${session.user} ${activeRole.label}`}>
                  <svg className="user-icon" viewBox="0 0 20 20" aria-hidden="true">
                    <circle cx="10" cy="7" r="3" />
                    <path d="M4 17c0-3.3 2.7-5 6-5s6 1.7 6 5" />
                  </svg>
                  <span className="user-name">{session.user}</span>
                  <span className="user-role">{activeRole.label}</span>
                </summary>
                <div className="account-menu-list">
                  <div className="account-menu-head mobile-only">
                    <strong>{session.user}</strong>
                    <span>{activeRole.label}</span>
                  </div>
                  {presenting ? (
                    <button
                      type="button"
                      className="btn small mobile-only"
                      onClick={() => {
                        closeAccountMenu();
                        setPresenting(false);
                      }}
                    >
                      ออกจากโหมดนำเสนอ
                    </button>
                  ) : null}
                  {role === 'data' && CAN_USE_FILE_MODE ? (
                    <button
                      type="button"
                      className="btn small"
                      title={isFileMode() ? 'กลับไปอ่านข้อมูลจากเซิร์ฟเวอร์กลาง' : 'สลับไปอ่านไฟล์สำรองในเครื่อง (สำหรับพัฒนา)'}
                      onClick={() => {
                        closeAccountMenu();
                        if (isFileMode()) switchToLiveData(); else switchToFileData();
                      }}
                    >
                      {isFileMode() ? 'กลับไปข้อมูลสด' : 'ใช้ไฟล์สำรอง'}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="btn small"
                    onClick={() => {
                      closeAccountMenu();
                      setPwOpen(true);
                      setPwCurrent('');
                      setPwNext('');
                      setPwError('');
                      setPwSuccess('');
                    }}
                  >
                    เปลี่ยนรหัส
                  </button>
                  <button type="button" className="btn small" onClick={() => { closeAccountMenu(); void signOut(); }}>
                    ออกจากระบบ
                  </button>
                  <button
                    type="button"
                    className="btn small"
                    title="ยกเลิกเซสชันทั้งหมดของบัญชีนี้บนทุกอุปกรณ์"
                    onClick={async () => {
                      closeAccountMenu();
                      await logoutAll();
                      setSession(null);
                    }}
                  >
                    ออกจากทุกเครื่อง
                  </button>
                </div>
              </details>
            ) : null}
            <button
              type="button"
              className="icon-btn mobile-menu-btn"
              ref={hamburgerRef}
              aria-label="เปิดเมนู"
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-drawer"
              onClick={() => {
                closeAccountMenu();
                setMobileMenuOpen(true);
              }}
            >
              <svg viewBox="0 0 20 20" aria-hidden="true">
                <path d="M3 5h14M3 10h14M3 15h14" />
              </svg>
            </button>
          </div>
        </header>
        <div className="topbar-status-row mobile-only">
          <span className={`pill${source.source === 'api' ? ' strong' : ' soft'}`}>
            {source.source === 'api'
              ? source.driver === 'postgres'
                ? '● ข้อมูลสด · PostgreSQL'
                : '● ข้อมูลสด · SQLite'
              : '● ไฟล์สำรอง · อ่านอย่างเดียว'}
          </span>
          <span className="status-updated">อัปเดต {updatedLabel}</span>
          {IS_SAMPLE_DATA ? <span className="pill strong">ข้อมูลทดสอบ</span> : null}
        </div>

        <main className="main" id="main-content">
          {dbDown ? (
            <div className="notice warn no-print" role="status">
              <strong>การเชื่อมต่อขัดข้องชั่วคราว</strong>
              <span>กำลังแสดงข้อมูลที่โหลดไว้ล่าสุด การบันทึกอาจไม่สำเร็จ ระบบจะลองเชื่อมต่ออีกครั้งอัตโนมัติ</span>
            </div>
          ) : null}
          <ErrorBoundary key={page}>
          <Suspense fallback={<div className="page-loading" role="status">กำลังโหลดหน้า…</div>}>
            {page === 'dashboard' ? (
              <Dashboard
                role={role}
                presenting={presenting}
                togglePresenting={() => setPresenting((v) => !v)}
                onNavigatePage={(p) => setPage(p)}
              />
            ) : null}
            {page === 'report' ? <Report /> : null}
            {page === 'entry' ? (role === 'exec' ? <EntryDenied onBack={() => setPage('dashboard')} /> : <Entry role={role} allowedUnits={session?.units} />) : null}            {page === 'records' ? <Records role={role} /> : null}
            {page === 'builder' ? <Builder role={role} /> : null}
            {page === 'explorer' ? <Explorer role={role} /> : null}
            {page === 'quality' ? (
              <Quality role={role} />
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
