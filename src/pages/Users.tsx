import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { ApiError, apiFetch } from '../lib/api';
import { DATA, dateLabel } from '../lib/model';
import type { RoleId } from '../lib/model';

interface UserAccount {
  user: string;
  role: RoleId;
  active: boolean;
  units: string[];
  lockedUntil: string | null;
  updatedAt: string;
}

interface AuditEvent {
  id: number;
  at: string;
  user: string;
  role: string;
  action: string;
  detail: Record<string, unknown>;
}

const ROLE_LABEL: Record<RoleId, string> = {
  nurse: 'พยาบาลวิชาชีพ',
  exec: 'ผู้บริหาร',
  data: 'ผู้รับผิดชอบข้อมูล',
};

const ROLES: RoleId[] = ['nurse', 'exec', 'data'];

function UnitPicker({
  units,
  value,
  onChange,
  idPrefix,
}: {
  units: { id: string; short: string }[];
  value: string[];
  onChange: (next: string[]) => void;
  idPrefix: string;
}) {
  return (
    <div className="unit-picker">
      {units.map((unit) => (
        <label key={unit.id} className="unit-check">
          <input
            id={`${idPrefix}-${unit.id}`}
            type="checkbox"
            checked={value.includes(unit.id)}
            onChange={(e) =>
              onChange(e.target.checked ? [...value, unit.id] : value.filter((u) => u !== unit.id))
            }
          />
          <span>{unit.short}</span>
        </label>
      ))}
    </div>
  );
}

function UserRow({
  account,
  units,
  onSaved,
}: {
  account: UserAccount;
  units: { id: string; short: string }[];
  onSaved: (message: string) => void;
}) {
  const [role, setRole] = useState<RoleId>(account.role);
  const [active, setActive] = useState(account.active);
  const [selected, setSelected] = useState<string[]>(account.units);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const dirty =
    role !== account.role || active !== account.active || [...selected].sort().join(',') !== [...account.units].sort().join(',');

  async function save() {
    setSaving(true);
    setError('');
    try {
      await apiFetch(`/api/users/${encodeURIComponent(account.user)}`, {
        method: 'PATCH',
        body: JSON.stringify({ role, active, units: selected }),
      });
      onSaved(`บันทึก ${account.user} แล้ว`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'บันทึกไม่สำเร็จ');
    } finally {
      setSaving(false);
    }
  }

  async function resetPassword() {
    if (password.length < 10) {
      setError('รหัสผ่านต้องยาวอย่างน้อย 10 ตัวอักษร');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await apiFetch(`/api/users/${encodeURIComponent(account.user)}`, {
        method: 'PATCH',
        body: JSON.stringify({ password }),
      });
      setPassword('');
      onSaved(`ตั้งรหัสผ่านใหม่ให้ ${account.user} แล้ว — เซสชันเดิมถูกยกเลิก`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'ตั้งรหัสผ่านไม่สำเร็จ');
    } finally {
      setSaving(false);
    }
  }

  async function unlockAccount() {
    setSaving(true);
    setError('');
    try {
      await apiFetch(`/api/users/${encodeURIComponent(account.user)}`, {
        method: 'PATCH',
        body: JSON.stringify({ unlock: true }),
      });
      onSaved(`ปลดล็อก ${account.user} แล้ว`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'ปลดล็อกไม่สำเร็จ');
    } finally {
      setSaving(false);
    }
  }

  return (
    <tr>
      <td className="strong">
        {account.user}
        {account.lockedUntil ? (
          <>
            {' '}
            <span className="badge high">ล็อกถึง {dateLabel(account.lockedUntil.slice(0, 10))}</span>{' '}
            <button type="button" className="link" onClick={unlockAccount} disabled={saving}>
              ปลดล็อก
            </button>
          </>
        ) : null}
      </td>
      <td>
        <select value={role} onChange={(e) => setRole(e.target.value as RoleId)} aria-label={`สิทธิ์ของ ${account.user}`}>
          {ROLES.map((r) => (
            <option key={r} value={r}>{ROLE_LABEL[r]}</option>
          ))}
        </select>
      </td>
      <td>
        <label className="check-inline">
          <input
            type="checkbox"
            checked={active}
            onChange={(e) => setActive(e.target.checked)}
            aria-label={`เปิดใช้งาน ${account.user}`}
          />
          <span>{active ? 'ใช้งาน' : 'ปิด'}</span>
        </label>
      </td>
      <td>
        <details>
          <summary>{selected.length ? `${selected.length} หน่วย` : 'ไม่กำหนด'}</summary>
          <UnitPicker units={units} value={selected} onChange={setSelected} idPrefix={`row-${account.user}`} />
        </details>
      </td>
      <td>
        <button type="button" className="btn small" onClick={save} disabled={saving || !dirty}>
          บันทึก
        </button>
        {error ? <p className="form-error">{error}</p> : null}
      </td>
      <td>
        <details>
          <summary className="link">ตั้งรหัสใหม่</summary>
          <div className="inline-reset">
            <input
              type="password"
              className="text-input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="อย่างน้อย 10 ตัวอักษร"
              autoComplete="new-password"
            />
            <button type="button" className="btn small" onClick={resetPassword} disabled={saving}>
              บันทึก
            </button>
          </div>
        </details>
      </td>
    </tr>
  );
}

export default function Users() {
  const units = useMemo(() => DATA.units.filter((u) => u.id !== 'HOSP').map((u) => ({ id: u.id, short: u.short })), []);
  const [tab, setTab] = useState<'users' | 'audit'>('users');
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [newUser, setNewUser] = useState('');
  const [newRole, setNewRole] = useState<RoleId>('nurse');
  const [newPassword, setNewPassword] = useState('');
  const [newUnits, setNewUnits] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);

  async function load() {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<{ users: UserAccount[] }>('/api/users');
      setUsers(res.users);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'โหลดรายชื่อผู้ใช้ไม่สำเร็จ');
    } finally {
      setLoading(false);
    }
  }

  async function loadAudit() {
    setAuditLoading(true);
    setError('');
    try {
      const res = await apiFetch<{ events: AuditEvent[] }>('/api/audit');
      setEvents(res.events);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'โหลดบันทึกเหตุการณ์ไม่สำเร็จ');
    } finally {
      setAuditLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  useEffect(() => {
    if (tab === 'audit') void loadAudit();
  }, [tab]);

  async function create(event: FormEvent) {
    event.preventDefault();
    setCreating(true);
    setError('');
    setMessage('');
    try {
      await apiFetch('/api/users', {
        method: 'POST',
        body: JSON.stringify({ user: newUser, role: newRole, password: newPassword, units: newUnits }),
      });
      setNewUser('');
      setNewPassword('');
      setNewUnits([]);
      setMessage('สร้างบัญชีแล้ว');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'สร้างบัญชีไม่สำเร็จ');
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>ผู้ใช้และสิทธิ์การเข้าถึง</h1>
          <p className="page-sub">กำหนดสิทธิ์และหน่วยงานที่แก้ไขได้ · เปลี่ยนแล้วเซสชันเดิมถูกยกเลิก</p>
        </div>
      </div>

      <div className="view-bar" role="tablist" aria-label="มุมมองผู้ใช้และเหตุการณ์">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'users'}
          className={`view-tab${tab === 'users' ? ' active' : ''}`}
          onClick={() => setTab('users')}
        >
          จัดการบัญชี
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'audit'}
          className={`view-tab${tab === 'audit' ? ' active' : ''}`}
          onClick={() => setTab('audit')}
        >
          บันทึกเหตุการณ์
        </button>
      </div>

      {error ? <div className="notice warn"><strong>ดำเนินการไม่สำเร็จ</strong><span>{error}</span></div> : null}
      {message ? <div className="notice success"><strong>{message}</strong></div> : null}

      {tab === 'users' ? (
        <>
      <section className="card">
        <div className="card-head">
          <div>
            <h2>เพิ่มบัญชีใหม่</h2>
            <p>ตัวพิมพ์เล็ก ใช้ a-z, 0-9, จุด และขีดกลาง</p>
          </div>
        </div>
        <form className="user-create" onSubmit={create}>
          <label className="field">
            <span>ชื่อผู้ใช้</span>
            <input
              className="text-input"
              value={newUser}
              onChange={(e) => setNewUser(e.target.value)}
              required
              minLength={3}
              maxLength={40}
              autoComplete="off"
            />
          </label>
          <label className="field">
            <span>สิทธิ์</span>
            <select value={newRole} onChange={(e) => setNewRole(e.target.value as RoleId)}>
              {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
            </select>
          </label>
          <label className="field grow">
            <span>รหัสผ่านเริ่มต้น</span>
            <input
              type="password"
              className="text-input"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
              minLength={10}
              autoComplete="new-password"
            />
          </label>
          <div className="field grow">
            <span>หน่วยงานที่แก้ไขได้</span>
            <UnitPicker units={units} value={newUnits} onChange={setNewUnits} idPrefix="new" />
          </div>
          <button type="submit" className="btn primary" disabled={creating || !newUser || newPassword.length < 10}>
            {creating ? 'กำลังสร้าง…' : 'สร้างบัญชี'}
          </button>
        </form>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <h2>บัญชีทั้งหมด</h2>
            <p>{loading ? 'กำลังโหลด…' : `${users.length} บัญชี · ${users.filter((u) => u.active).length} ใช้งานอยู่`}</p>
          </div>
        </div>
        <div className="table-scroll">
          <table className="data compact">
            <thead>
              <tr>
                <th scope="col">ชื่อผู้ใช้</th>
                <th scope="col">สิทธิ์</th>
                <th scope="col">สถานะ</th>
                <th scope="col">หน่วยงาน</th>
                <th scope="col">บันทึก</th>
                <th scope="col">รหัสผ่าน</th>
              </tr>
            </thead>
            <tbody>
              {users.map((account) => (
                <UserRow key={account.user} account={account} units={units} onSaved={(msg) => { setMessage(msg); void load(); }} />
              ))}
            </tbody>
          </table>
        </div>
      </section>
        </>
      ) : (
        <section className="card">
          <div className="card-head">
            <div>
              <h2>บันทึกเหตุการณ์ล่าสุด (200 รายการ)</h2>
              <p>{auditLoading ? 'กำลังโหลด…' : `${events.length} เหตุการณ์`}</p>
            </div>
            <button type="button" className="btn small" onClick={() => void loadAudit()} disabled={auditLoading}>
              รีเฟรช
            </button>
          </div>
          <div className="table-scroll">
            <table className="data compact">
              <thead>
                <tr>
                  <th scope="col">เวลา</th>
                  <th scope="col">ผู้ใช้</th>
                  <th scope="col">สิทธิ์</th>
                  <th scope="col">กิจกรรม</th>
                  <th scope="col">รายละเอียด</th>
                </tr>
              </thead>
              <tbody>
                {events.length === 0 ? (
                  <tr><td colSpan={5} className="empty-cell">ยังไม่มีบันทึกเหตุการณ์</td></tr>
                ) : events.map((ev) => (
                  <tr key={ev.id}>
                    <td className="mono">{ev.at.slice(0, 19).replace('T', ' ')}</td>
                    <td className="strong">{ev.user}</td>
                    <td>{ev.role}</td>
                    <td className="mono">{ev.action}</td>
                    <td className="muted-cell mono">{JSON.stringify(ev.detail)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
