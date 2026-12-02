import { useState } from 'react';
import type { FormEvent } from 'react';
import { ApiError, login } from '../lib/api';
import type { SessionUser } from '../lib/api';

interface LoginProps {
  onSuccess: (user: SessionUser) => void;
  onFileMode: () => void;
  apiOffline: boolean;
}

export default function Login({ onSuccess, onFileMode, apiOffline }: LoginProps) {
  const [user, setUser] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      onSuccess(await login(user.trim(), password));
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ — ตรวจว่า API ทำงานอยู่');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-shell">
      <main className="login-card">
        <div className="login-brand">
          <div className="brand-mark" aria-hidden="true">
            <span />
            <span />
          </div>
          <div>
            <div className="eyebrow">Hospital Management Dashboard</div>
            <h1>เข้าสู่ระบบรายงานฝ่ายการพยาบาล</h1>
            <p className="login-sub">โรงพยาบาลมิตรภาพสามัคคี · ข้อมูลรวมระดับเดือน ไม่มีข้อมูลผู้ป่วยรายบุคคล</p>
          </div>
        </div>

        <form className="login-form" onSubmit={submit}>
          <label className="field" htmlFor="login-user">
            <span>ชื่อผู้ใช้</span>
            <input
              id="login-user"
              name="username"
              className="text-input"
              autoComplete="username"
              autoFocus
              required
              value={user}
              onChange={(e) => setUser(e.target.value)}
            />
          </label>
          <label className="field" htmlFor="login-password">
            <span>รหัสผ่าน</span>
            <input
              id="login-password"
              name="password"
              type="password"
              className="text-input"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>

          {error ? (
            <div className="notice warn" role="alert">
              <strong>เข้าสู่ระบบไม่สำเร็จ</strong>
              <span>{error}</span>
            </div>
          ) : null}

          <button type="submit" className="btn primary" disabled={busy || !user.trim() || !password}>
            {busy ? 'กำลังเข้าสู่ระบบ…' : 'เข้าสู่ระบบ'}
          </button>
        </form>

        <div className="login-foot">
          <span>สิทธิ์ถูกกำหนดจากเซิร์ฟเวอร์ ไม่สามารถสลับเองในเบราว์เซอร์</span>
          <button type="button" className="btn small" onClick={onFileMode}>
            {apiOffline ? 'เปิดไฟล์สำรอง (อ่านอย่างเดียว)' : 'ดูข้อมูลจากไฟล์สำรอง'}
          </button>
        </div>

        {import.meta.env.DEV ? (
          <p className="login-hint">
            บัญชีนำร่องสำหรับพัฒนา: pilot-nurse / pilot-exec / pilot-data — รหัสผ่านเริ่มต้นอยู่ใน README
          </p>
        ) : null}
      </main>
    </div>
  );
}
