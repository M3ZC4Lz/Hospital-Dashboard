import { useState } from 'react';
import type { FormEvent } from 'react';
import { ApiError, login } from '../lib/api';
import { CAN_USE_FILE_MODE } from '../lib/dataSource';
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
        setError('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้');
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
            <h1>เข้าสู่ระบบ</h1>
            <p className="login-sub">โรงพยาบาลมิตรภาพสามัคคี</p>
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

        {apiOffline ? (
          <div className="login-foot">
            <div className="notice warn" role="status">
              <strong>เซิร์ฟเวอร์หรือฐานข้อมูลไม่พร้อมใช้งาน</strong>
              <span>
                {CAN_USE_FILE_MODE
                  ? 'ยังเข้าสู่ระบบไม่ได้ · เปิดไฟล์สำรองเพื่ออ่านข้อมูลล่าสุดแบบอ่านอย่างเดียว'
                  : 'ระบบไม่สามารถเชื่อมต่อคลังข้อมูลกลาง PostgreSQL ได้ในขณะนี้'}
              </span>
            </div>
            {CAN_USE_FILE_MODE ? (
              <button type="button" className="btn small" onClick={onFileMode}>
                เปิดไฟล์สำรอง (สำหรับพัฒนา)
              </button>
            ) : null}
          </div>
        ) : null}
      </main>
    </div>
  );
}
