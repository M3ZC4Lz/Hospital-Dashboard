import { useEffect, useMemo, useState } from 'react';
import { apiFetch, ApiError } from '../lib/api';
import {
  cachedApiGet,
  invalidateAfterEntrySave,
  invalidateAfterPeriodLock,
  invalidateApiCache,
} from '../lib/apiCache';
import {
  buildEntryPayload,
  ENTRY_FLAG_LABEL,
  entryProgress,
  findEmptyOkMetrics,
  isPeriodEditable,
} from '../lib/entryForm';
import type { EntryDraft, EntryFlag } from '../lib/entryForm';
import { enqueue, flushQueue, loadQueue } from '../lib/entryQueue';
import {
  DATA,
  METRIC_MAP,
  MONTHLY_2026,
  TH_MONTHS,
  metricsForUnit,
  periodLabel,
  periodRange,
  shiftPeriod,
} from '../lib/model';
import type { Metric, RoleId } from '../lib/model';

interface Props {
  role: RoleId;
  allowedUnits?: string[];
}

interface PeriodInfo {
  period: string;
  locked: number;
}

interface EntryValue {
  metric: string;
  value: number | null;
  flag: EntryFlag;
  note: string | null;
  updatedBy: string | null;
  updatedAt: string | null;
  version: number;
}

interface HistoryRow {
  period: string;
  unit: string;
  metric: string;
  oldValue: number | null;
  newValue: number | null;
  oldFlag: string | null;
  newFlag: string | null;
  reason: string | null;
  note: string | null;
  changedBy: string;
  changedAt: string;
}

type Tab = 'form' | 'status' | 'history';

/** งวดล่าสุดที่มีข้อมูลจริง — ใช้เป็นค่าเริ่มต้นแทนเดือนปัจจุบันที่อาจยังว่าง */
const LAST_COVERED = MONTHLY_2026[MONTHLY_2026.length - 1];

function currentPeriod(): string {
  const bkk = new Date(Date.now() + 7 * 60 * 60 * 1000);
  return `${bkk.getUTCFullYear()}-${String(bkk.getUTCMonth() + 1).padStart(2, '0')}`;
}

function previousPeriod(): string {
  const bkk = new Date(Date.now() + 7 * 60 * 60 * 1000);
  const year = bkk.getUTCFullYear();
  const month = bkk.getUTCMonth() + 1;
  const py = month === 1 ? year - 1 : year;
  const pm = month === 1 ? 12 : month - 1;
  return `${py}-${String(pm).padStart(2, '0')}`;
}

function draftKey(period: string, unit: string): string {
  return `nursing.entry.draft.${period}.${unit}`;
}

export default function Entry({ role, allowedUnits }: Props) {
  const units = useMemo(
    () =>
      DATA.units.filter(
        (u) => u.id !== 'HOSP' && (role === 'data' || !allowedUnits || allowedUnits.includes(u.id)),
      ),
    [role, allowedUnits],
  );
  const unitIds = useMemo(() => units.map((u) => u.id), [units]);
  const defaultUnit = unitIds.includes('W5') ? 'W5' : unitIds[0] ?? 'W5';

  const [tab, setTab] = useState<Tab>('form');
  const [focusMetric] = useState(
    () => new URLSearchParams(window.location.search).get('metric') ?? '',
  );
  const [periods, setPeriods] = useState<PeriodInfo[]>(
    MONTHLY_2026.map((period) => ({ period, locked: 0 })),
  );
  const [period, setPeriod] = useState(() => {
    const q = new URLSearchParams(window.location.search).get('period');
    if (q && /^\d{4}-\d{2}$/.test(q) && (role === 'data' || q <= currentPeriod())) return q;
    // พยาบาลเริ่มที่งวดก่อนหน้า (งวดที่ต้องส่ง) ผู้ดูแลข้อมูลเริ่มที่งวดล่าสุดที่มีข้อมูล
    return role === 'nurse' ? previousPeriod() : LAST_COVERED;
  });
  const [unit, setUnit] = useState(() => {
    const q = new URLSearchParams(window.location.search).get('unit');
    return q && unitIds.includes(q) ? q : defaultUnit;
  });
  const [values, setValues] = useState<EntryValue[]>([]);
  const [draft, setDraft] = useState<EntryDraft>({});
  const [online, setOnline] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [restoredDraft, setRestoredDraft] = useState(false);
  const [warnings, setWarnings] = useState<{ metric: string; message: string }[]>([]);
  const [reason, setReason] = useState('');
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [statusRows, setStatusRows] = useState<
    { unit: string; label: string; filled: number; total: number; missing: string[] }[]
  >([]);
  const [queued, setQueued] = useState(() => loadQueue().length);

  const metrics = useMemo(() => metricsForUnit(unit, role), [unit, role]);
  const categories = useMemo(() => {
    const groups = new Map<string, Metric[]>();
    for (const m of metrics) {
      const list = groups.get(m.category) ?? [];
      list.push(m);
      groups.set(m.category, list);
    }
    return [...groups.entries()];
  }, [metrics]);

  const periodInfo = periods.find((p) => p.period === period);
  const periodYear = period.slice(0, 4);
  const periodMonth = period.slice(5, 7);
  // ปีที่เลือกได้ = ปีที่มีข้อมูล + ปีปัจจุบัน + ปีล่วงหน้า 3 ปี (เฉพาะผู้รับผิดชอบข้อมูล)
  const yearOptions = useMemo(() => {
    const set = new Set<string>();
    for (const p of periods) set.add(p.period.slice(0, 4));
    const curYear = Number(currentPeriod().slice(0, 4));
    set.add(String(curYear));
    set.add(periodYear);
    if (role === 'data') {
      for (let i = 1; i <= 3; i += 1) set.add(String(curYear + i));
    }
    return [...set].sort();
  }, [periods, role, periodYear]);
  const monthOptions = useMemo(
    () => periodRange(`${periodYear}-01`, `${periodYear}-12`),
    [periodYear],
  );
  const windowOk = isPeriodEditable(role, period);
  const locked = Boolean(periodInfo?.locked);
  const readOnly = !online || !windowOk || (locked && role !== 'data');
  const progress = entryProgress(
    metrics.map((m) => m.id),
    [
      ...values,
      ...Object.entries(draft).map(([metric, d]) => ({
        metric,
        value: d.value === '' ? null : Number(d.value),
        flag: d.flag,
      })),
    ],
  );

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const res = await cachedApiGet<{ periods: PeriodInfo[] }>('/api/periods', 60_000);
      if (cancelled) return;
      setOnline(true);
      return res.periods;
    };
    load()
      .then((remote) => {
        if (!remote || cancelled) return;
        const list = [...remote];
        // งวดที่ยังไม่มีแถวในฐานข้อมูลแต่แก้ได้: งวดก่อนหน้าและงวดปัจจุบัน
        for (const extra of [previousPeriod(), currentPeriod()]) {
          if (!list.some((p) => p.period === extra)) {
            list.push({ period: extra, locked: 0 });
          }
        }
        list.sort((a, b) => a.period.localeCompare(b.period));
        setPeriods(list);
        const known = list.some((p) => p.period === period);
        // ผู้รับผิดชอบข้อมูลเลือกงวดอนาคต/ปีใหม่ที่ยังไม่มีแถวได้เลย
        const futureForData = role === 'data' && /^\d{4}-\d{2}$/.test(period);
        if (!known && !futureForData) {
          // งวดจาก URL ไม่ถูกต้อง → งวดล่าสุดที่มีข้อมูล ไม่เกินงวดที่เผยแพร่แล้ว
          const covered = list.filter((p) => p.period <= LAST_COVERED);
          setPeriod(covered[covered.length - 1]?.period ?? LAST_COVERED);
        }
      })
      .catch(() => {
        if (!cancelled) setOnline(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refreshPeriods = async () => {
    try {
      invalidateApiCache(['/api/periods', '/api/records']);
      const res = await apiFetch<{ periods: PeriodInfo[] }>('/api/periods');
      invalidateApiCache('/api/periods');
      setPeriods((prev) => {
        const list = [...res.periods];
        for (const extra of [previousPeriod(), currentPeriod()]) {
          if (!list.some((p) => p.period === extra)) list.push({ period: extra, locked: 0 });
        }
        for (const p of prev) {
          if (!list.some((x) => x.period === p.period)) list.push(p);
        }
        return list.sort((a, b) => a.period.localeCompare(b.period));
      });
    } catch {
      /* ใช้รายการงวดเดิมต่อไป */
    }
  };

  useEffect(() => {
    if (!online) return;
    let cancelled = false;
    setLoading(true);
    setLoadError('');
    setWarnings([]);
    cachedApiGet<{ values: EntryValue[] }>(`/api/entries?period=${period}&unit=${unit}`, 5_000)
      .then((res) => {
        if (cancelled) return;
        setValues(res.values);
        try {
          const raw = localStorage.getItem(draftKey(period, unit));
          const parsed = raw ? (JSON.parse(raw) as EntryDraft) : {};
          setDraft(parsed);
          setRestoredDraft(Object.keys(parsed).length > 0);
        } catch {
          setDraft({});
          setRestoredDraft(false);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setValues([]);
        if (err instanceof ApiError && err.status === 403) {
          setLoadError('ไม่มีสิทธิ์อ่านข้อมูลของหน่วยงานนี้');
        } else {
          setLoadError('โหลดข้อมูลไม่สำเร็จ');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [online, period, unit, role]);

  useEffect(() => {
    if (!online || readOnly) return;
    localStorage.setItem(draftKey(period, unit), JSON.stringify(draft));
  }, [draft, period, unit, online, readOnly]);

  const clearFlushedDrafts = async (flushed: { period: string; unit: string }[]) => {
    let touchesCurrent = false;
    for (const item of flushed) {
      try {
        localStorage.removeItem(draftKey(item.period, item.unit));
      } catch {
        /* ไม่มี localStorage */
      }
      if (item.period === period && item.unit === unit) touchesCurrent = true;
    }
    if (touchesCurrent) {
      setDraft({});
      setRestoredDraft(false);
      invalidateApiCache(['/api/entries', '/api/records']);
      const res = await apiFetch<{ values: EntryValue[] }>(`/api/entries?period=${period}&unit=${unit}`).catch(() => null);
      if (res) setValues(res.values);
    }
  };

  // ส่งรายการที่ค้างจากตอนออฟไลน์เมื่อกลับมาออนไลน์
  useEffect(() => {
    let cancelled = false;
    const attempt = async () => {
      if (!navigator.onLine || !loadQueue().length) return;
      const result = await flushQueue();
      if (cancelled) return;
      setQueued(loadQueue().length);
      if (result.flushed.length) await clearFlushedDrafts(result.flushed);
      if (cancelled) return;
      if (result.sent) {
        setMessage(`ส่งข้อมูลที่ค้างไว้แล้ว ${result.sent} รายการ`);
      } else if (result.error) {
        setError(`ยังส่งข้อมูลค้างไม่ได้: ${result.error}`);
      }
    };
    void attempt();
    window.addEventListener('online', attempt);
    return () => {
      cancelled = true;
      window.removeEventListener('online', attempt);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // เตือนก่อนออกจากหน้าเมื่อยังมีร่างที่ไม่ได้บันทึก
  useEffect(() => {
    if (!Object.keys(draft).length) return;
    const guard = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [draft]);

  const copyPreviousMonth = async () => {
    setError('');
    setMessage('');
    const prev = shiftPeriod(period, -1);
    try {
      const res = await cachedApiGet<{ values: EntryValue[] }>(`/api/entries?period=${prev}&unit=${unit}`, 5_000);
      const prevMap = new Map(res.values.map((v) => [v.metric, v]));
      const nextDraft: EntryDraft = { ...draft };
      let copied = 0;
      for (const m of metrics) {
        const cur = valueOf(m.id);
        const isEmpty = cur.flag === 'ok' && cur.value.trim() === '';
        if (!isEmpty) continue;
        const src = prevMap.get(m.id);
        if (!src || (src.flag === 'ok' && src.value === null)) continue;
        nextDraft[m.id] = {
          value: src.flag === 'ok' && src.value !== null ? String(src.value) : '',
          flag: src.flag,
        };
        copied += 1;
      }
      if (!copied) {
        setMessage(`ไม่มีช่องว่างที่คัดลอกจาก ${periodLabel(prev)} ได้`);
        return;
      }
      setDraft(nextDraft);
      setMessage(`คัดลอก ${copied} ช่องว่างจาก ${periodLabel(prev)} แล้ว — ตรวจก่อนกดบันทึก`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'คัดลอกค่าเดือนก่อนไม่สำเร็จ');
    }
  };

  const discardDraft = () => {
    try {
      localStorage.removeItem(draftKey(period, unit));
    } catch {
      /* ไม่มี localStorage */
    }
    setDraft({});
    setRestoredDraft(false);
    setError('');
  };

  // มาจากหน้า “รายการข้อมูล”: เลื่อนไปยังตัวชี้วัดที่เลือก
  useEffect(() => {
    if (!focusMetric || loading || loadError) return;
    const el = document.getElementById(`metric-${focusMetric}`);
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [focusMetric, loading, loadError, values]);

  const valueOf = (metric: string) => {
    const edited = draft[metric];
    if (edited) return edited;
    const row = values.find((v) => v.metric === metric);
    return row
      ? { value: row.value === null ? '' : String(row.value), flag: row.flag }
      : { value: '', flag: 'ok' as EntryFlag };
  };

  const setValue = (metric: string, patch: Partial<{ value: string; flag: EntryFlag }>) => {
    const existing = values.find((v) => v.metric === metric);
    const prev = valueOf(metric);
    const next = { ...prev, ...patch };
    setDraft((d) => {
      if (!existing && next.flag === 'ok' && next.value.trim() === '') {
        const copy = { ...d };
        delete copy[metric];
        return copy;
      }
      return { ...d, [metric]: next };
    });
  };

  const save = async (confirmWarnings = false) => {
    setError('');
    setMessage('');
    if (!windowOk || (locked && role !== 'data')) {
      setError('งวดนี้แก้ไขไม่ได้');
      return;
    }
    if (locked && !reason.trim()) {
      setError('งวดนี้ถูกล็อก — ระบุเหตุผลก่อนบันทึก');
      return;
    }
    const emptyOk = findEmptyOkMetrics(draft);
    if (emptyOk.length) {
      const names = emptyOk.map((id) => METRIC_MAP.get(id)?.name ?? id).join(', ');
      setError(`กรุณาใส่ตัวเลข หรือเปลี่ยนสถานะเป็น “ไม่มีข้อมูล” / “ไม่เกี่ยวข้อง” (${names})`);
      return;
    }
    const versions = new Map(values.map((v) => [v.metric, v.version]));
    const payload = buildEntryPayload(draft).map((item) => {
      const version = versions.get(item.metric);
      return version === undefined ? item : { ...item, version };
    });
    if (!payload.length) {
      setError('ยังไม่มีค่าที่แก้ไข');
      return;
    }
    try {
      await apiFetch('/api/entries', {
        method: 'PUT',
        body: JSON.stringify({
          period,
          unit,
          reason: reason.trim() || undefined,
          confirmWarnings,
          values: payload,
        }),
      });
      setDraft({});
      localStorage.removeItem(draftKey(period, unit));
      setRestoredDraft(false);
      setWarnings([]);
      setReason('');
      setMessage('บันทึกและเผยแพร่แล้ว');
      invalidateAfterEntrySave();
      const res = await apiFetch<{ values: EntryValue[] }>(`/api/entries?period=${period}&unit=${unit}`);
      setValues(res.values);
      // งวดที่เพิ่งสร้าง (เช่น ปีถัดไป) ต้องขึ้นในตัวเลือกทันที
      await refreshPeriods();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        const body = err.body as {
          warnings?: { metric: string; message: string }[];
          conflicts?: { metric: string; current: number | null; value: number | null }[];
          error?: string;
        };
        if (body.conflicts?.length) {
          const names = body.conflicts.map((c) => METRIC_MAP.get(c.metric)?.name ?? c.metric).join(', ');
          setWarnings([]);
          setError(`${body.error ?? 'ข้อมูลถูกแก้ไขโดยผู้ใช้อื่น'} (${names}) — โหลดค่าล่าสุดแล้ว ตรวจและบันทึกอีกครั้ง`);
          invalidateApiCache('/api/entries');
          const res = await apiFetch<{ values: EntryValue[] }>(`/api/entries?period=${period}&unit=${unit}`);
          setValues(res.values);
          return;
        }
        setWarnings(body.warnings ?? []);
        setError('มีคำเตือน — ตรวจแล้วกด “ยืนยันและบันทึก”');
      } else if (err instanceof ApiError && err.status === 400) {
        const body = err.body as { errors?: { metric: string; message: string }[] };
        setError(body.errors?.map((e) => `${METRIC_MAP.get(e.metric)?.name ?? e.metric}: ${e.message}`).join(' · ') || err.message);
      } else if (err instanceof TypeError || !navigator.onLine) {
        const queue = enqueue({
          period,
          unit,
          reason: reason.trim() || undefined,
          confirmWarnings,
          values: payload,
        });
        setQueued(queue.length);
        setMessage('ออฟไลน์ — เก็บข้อมูลไว้ในเครื่องและจะส่งอัตโนมัติเมื่อเชื่อมต่อได้');
      } else {
        setError(err instanceof Error ? err.message : 'บันทึกไม่สำเร็จ');
      }
    }
  };

  const loadStatus = async () => {
    setLoading(true);
    setError('');
    try {
      const rows = await Promise.all(
        units.map(async (u) => {
          const ms = metricsForUnit(u.id, role);
          try {
            const res = await cachedApiGet<{ values: EntryValue[] }>(
              `/api/entries?period=${period}&unit=${u.id}`,
              5_000,
            );
            const p = entryProgress(ms.map((m) => m.id), res.values);
            return { unit: u.id, label: u.short, ...p };
          } catch {
            return { unit: u.id, label: u.short, filled: 0, total: ms.length, missing: ms.map((m) => m.id) };
          }
        }),
      );
      setStatusRows(rows);
    } finally {
      setLoading(false);
    }
  };

  const loadHistory = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await cachedApiGet<{ history: HistoryRow[] }>(
        `/api/entries/history?period=${period}&unit=${unit}`,
        5_000,
      );
      setHistory(res.history);
    } finally {
      setLoading(false);
    }
  };

  const toggleLock = async () => {
    setError('');
    try {
      const action = locked ? 'unlock' : 'lock';
      await apiFetch(`/api/periods/${period}/${action}`, { method: 'POST', body: '{}' });
      invalidateAfterPeriodLock();
      const res = await apiFetch<{ periods: PeriodInfo[] }>('/api/periods');
      setPeriods(res.periods);
      setMessage(locked ? 'ปลดล็อกงวดแล้ว' : 'ล็อกงวดแล้ว');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'เปลี่ยนสถานะล็อกไม่สำเร็จ');
    }
  };

  useEffect(() => {
    if (tab === 'status' && online) void loadStatus();
    if (tab === 'history' && online) void loadHistory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, period, online]);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>บันทึกข้อมูลรายเดือน</h1>
          <p className="page-sub">บันทึกแล้วเผยแพร่ทันที · มีประวัติทุกครั้ง</p>
        </div>
        <div className="page-actions">
          <span className={`pill${online ? ' strong' : ' warn'}`}>
            {online === null ? 'กำลังเชื่อมต่อ' : online ? 'เชื่อมต่อเซิร์ฟเวอร์' : 'โหมดอ่านอย่างเดียว'}
          </span>
        </div>
      </div>

      <div className="view-bar" role="tablist" aria-label="มุมมองการกรอกข้อมูล">
        {([
          ['form', 'กรอกข้อมูล'],
          ['status', 'ภาพรวมการกรอก'],
          ['history', 'ประวัติ'],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={`view-tab${tab === id ? ' active' : ''}`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="card entry-toolbar">
        <label className="field">
          <span>ปีข้อมูล</span>
          <select value={periodYear} onChange={(e) => setPeriod(`${e.target.value}-${periodMonth}`)}>
            {yearOptions.map((y) => (
              <option key={y} value={y}>พ.ศ. {Number(y) + 543}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>เดือน</span>
          <select value={periodMonth} onChange={(e) => setPeriod(`${periodYear}-${e.target.value}`)}>
            {monthOptions.map((p) => {
              const info = periods.find((x) => x.period === p);
              return (
                <option key={p} value={p.slice(5, 7)}>
                  {TH_MONTHS[Number(p.slice(5, 7)) - 1]}{info?.locked ? ' · ล็อก' : ''}
                </option>
              );
            })}
          </select>
        </label>
        <label className="field">
          <span>หน่วยงาน</span>
          <select value={unit} onChange={(e) => setUnit(e.target.value)}>
            {units.map((u) => (
              <option key={u.id} value={u.id}>{u.short} — {u.name}</option>
            ))}
          </select>
        </label>
        <div className="entry-progress">
          <span>ความครบ</span>
          {progress.total === 0 ? (
            <>
              <b>—</b>
              <em>ไม่มีตัวชี้วัด</em>
            </>
          ) : (
            <>
              <b>{progress.filled}/{progress.total}</b>
              {progress.filled === progress.total ? <em>ครบ</em> : <em>ขาด {progress.missing.length}</em>}
            </>
          )}
        </div>
      </div>

      {online === false ? (
        <div className="notice warn">
          <strong>ยังเชื่อมต่อเซิร์ฟเวอร์ไม่ได้</strong>
          <span>ตอนนี้ดูข้อมูลได้อย่างเดียว ตรวจการเชื่อมต่อหรือแจ้งผู้ดูแลระบบ แล้วลองใหม่อีกครั้ง</span>
          <button type="button" className="link" onClick={() => window.location.reload()}>
            ลองใหม่
          </button>
        </div>
      ) : null}
      {online && !windowOk ? (
        <div className="notice warn">
          <strong>งวดนี้อยู่นอกช่วงที่แก้ได้</strong>
          <span>พยาบาลแก้ได้เฉพาะงวดปัจจุบันและงวดก่อนหน้า · ผู้รับผิดชอบข้อมูลแก้ได้ทุกงวด</span>
        </div>
      ) : null}
      {online && locked ? (
        <div className="notice warn">
          <strong>งวดนี้ถูกล็อก</strong>
          <span>{role === 'data' ? 'แก้ได้แต่ต้องระบุเหตุผล' : 'ติดต่อผู้รับผิดชอบข้อมูลหากต้องแก้'}</span>
        </div>
      ) : null}
      {restoredDraft ? (
        <div className="notice info">
          <strong>พบร่างที่ยังไม่ได้บันทึก</strong>
          <span>กู้คืนค่าที่กรอกค้างไว้แล้ว · กด “ล้างร่าง” เพื่อยกเลิก</span>
          <button type="button" className="link" onClick={discardDraft}>ล้างร่าง</button>
        </div>
      ) : null}
      {error ? <div className="notice warn"><strong>บันทึกไม่สำเร็จ</strong><span>{error}</span></div> : null}
      {message ? (
        <div className="notice success">
          <strong>{message}</strong>
          <span>
            ดูผลได้ที่ <a href={`?page=dashboard&unit=${unit}`}>แดชบอร์ด</a> หรือ{' '}
            <a href={`?page=records&unit=${unit}&view=list`}>ตารางข้อมูล</a>
          </span>
        </div>
      ) : null}

      {queued ? (
        <div className="notice warn">
          <strong>มี {queued} รายการรอส่งจากตอนออฟไลน์</strong>
          <span>เก็บไว้ในเบราว์เซอร์นี้และจะส่งเมื่อเชื่อมต่อได้</span>
          <button
            type="button"
            className="link"
            onClick={async () => {
              const result = await flushQueue();
              setQueued(loadQueue().length);
              if (result.flushed.length) await clearFlushedDrafts(result.flushed);
              if (result.sent) setMessage(`ส่งข้อมูลที่ค้างไว้แล้ว ${result.sent} รายการ`);
              else if (result.error) setError(`ยังส่งไม่ได้: ${result.error}`);
            }}
          >
            ลองส่งอีกครั้ง
          </button>
        </div>
      ) : null}

      {tab === 'form' ? (
        loading && !metrics.length ? (
          <div className="empty">กำลังโหลด…</div>
        ) : !online ? (
          <div className="empty">ต้องเชื่อมต่อเซิร์ฟเวอร์เพื่อกรอกข้อมูล</div>
        ) : loadError ? (
          <div className="empty">
            {loadError}{' '}
            <button type="button" className="link" onClick={() => window.location.reload()}>
              ลองใหม่
            </button>
          </div>
        ) : (
          <>
            {categories.map(([categoryId, list]) => (
              <section className="card entry-card" key={categoryId}>
                <div className="card-head">
                  <div>
                    <h2>{DATA.categories[categoryId] ?? categoryId}</h2>
                    <p>{list.length} ตัวชี้วัด</p>
                  </div>
                </div>
                <div className="entry-rows">
                  {list.map((m) => {
                    const v = valueOf(m.id);
                    return (
                      <div
                        className={`entry-row${focusMetric === m.id ? ' focus' : ''}`}
                        id={`metric-${m.id}`}
                        key={m.id}
                      >
                        <div className="entry-label">
                          <b>{m.name}</b>
                          <span>{m.unit || '—'}</span>
                        </div>
                        <input
                          className="text-input"
                          inputMode="decimal"
                          value={v.flag === 'ok' ? v.value : ''}
                          disabled={readOnly || v.flag !== 'ok'}
                          onChange={(e) => setValue(m.id, { value: e.target.value })}
                          aria-label={m.name}
                        />
                        <select
                          value={v.flag}
                          disabled={readOnly}
                          onChange={(e) => setValue(m.id, { flag: e.target.value as EntryFlag, value: '' })}
                          aria-label={`สถานะ ${m.name}`}
                        >
                          {(Object.keys(ENTRY_FLAG_LABEL) as EntryFlag[]).map((f) => (
                            <option key={f} value={f}>{ENTRY_FLAG_LABEL[f]}</option>
                          ))}
                        </select>
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}

            {warnings.length ? (
              <div className="notice warn">
                <strong>คำเตือน {warnings.length} รายการ</strong>
                {warnings.map((w) => (
                  <span key={`${w.metric}-${w.message}`}>
                    {METRIC_MAP.get(w.metric)?.name ?? w.metric}: {w.message}
                  </span>
                ))}
              </div>
            ) : null}

            {role === 'data' && locked ? (
              <label className="field">
                <span>เหตุผลการแก้ไขงวดที่ล็อก</span>
                <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="ระบุเหตุผล" />
              </label>
            ) : null}

            <div className="entry-actions">
              <button
                type="button"
                className="btn"
                onClick={() => void copyPreviousMonth()}
                disabled={readOnly}
                title="เติมเฉพาะช่องที่ยังว่างจากงวดก่อนหน้า"
              >
                คัดลอกค่าเดือนก่อน
              </button>
              <button type="button" className="btn" onClick={discardDraft} disabled={!Object.keys(draft).length}>
                ยกเลิกการแก้ไข
              </button>
              <button
                type="button"
                className="btn primary"
                onClick={() => void save(Boolean(warnings.length))}
                disabled={readOnly || !Object.keys(draft).length}
              >
                {warnings.length ? 'ยืนยันและบันทึก' : 'บันทึกและเผยแพร่'}
              </button>
            </div>
          </>
        )
      ) : null}

      {tab === 'status' ? (
        <section className="card">
          <div className="card-head">
            <div>
              <h2>ภาพรวมการกรอก {periodLabel(period)}</h2>
              <p>นับช่องที่มีค่าหรือระบุสถานะแล้ว</p>
            </div>
            <div className="builder-actions">
              {role === 'data' ? (
                <button type="button" className="btn small" onClick={() => void toggleLock()}>
                  {locked ? 'ปลดล็อกงวด' : 'ล็อกงวด'}
                </button>
              ) : null}
              <button type="button" className="btn small" onClick={() => void loadStatus()} disabled={!online}>
                รีเฟรช
              </button>
            </div>
          </div>
          <div className="table-scroll">
            <table className="data">
              <thead>
                <tr><th>หน่วยงาน</th><th>กรอกแล้ว</th><th>ทั้งหมด</th><th>ขาด</th><th /></tr>
              </thead>
              <tbody>
                {statusRows.map((r) => (
                  <tr key={r.unit}>
                    <td className="strong">{r.label}</td>
                    <td>{r.filled}</td>
                    <td>{r.total}</td>
                    <td>{r.missing.length}</td>
                    <td>
                      <button
                        type="button"
                        className="link"
                        onClick={() => {
                          setUnit(r.unit);
                          setTab('form');
                        }}
                      >
                        ไปกรอก
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {tab === 'history' ? (
        <section className="card">
          <div className="card-head">
            <div>
              <h2>ประวัติการแก้ไข</h2>
              <p>{periodLabel(period)} · {units.find((u) => u.id === unit)?.short}</p>
            </div>
            <button type="button" className="btn small" onClick={() => void loadHistory()} disabled={!online}>
              รีเฟรช
            </button>
          </div>
          <div className="table-scroll">
            <table className="data">
              <thead>
                <tr>
                  <th>เวลา</th><th>ตัวชี้วัด</th><th>เดิม</th><th>ใหม่</th><th>ผู้แก้</th><th>เหตุผล</th>
                </tr>
              </thead>
              <tbody>
                {history.length === 0 ? (
                  <tr><td colSpan={6} className="empty-cell">ยังไม่มีประวัติ</td></tr>
                ) : history.map((h, i) => (
                  <tr key={`${h.changedAt}-${i}`}>
                    <td className="mono">{h.changedAt.slice(0, 16).replace('T', ' ')}</td>
                    <td>{METRIC_MAP.get(h.metric)?.name ?? h.metric}</td>
                    <td>{h.oldValue ?? h.oldFlag ?? '—'}</td>
                    <td>{h.newValue ?? h.newFlag ?? '—'}</td>
                    <td>{h.changedBy}</td>
                    <td>{h.reason ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

    </div>
  );
}
