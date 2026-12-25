import { useMemo, useState } from 'react';
import {
  DECISION_LABEL,
  QUALITY,
  isResolved,
  unresolvedConflicts,
  useConflictRegistry,
} from '../lib/conflicts';
import type { Check, DecisionStatus, Registry } from '../lib/conflicts';
import { META, DATA, dateLabel, nf, nowLabel, periodShort } from '../lib/model';
import type { RoleId } from '../lib/model';
import { completenessMatrix, latestFilled, recentPeriods } from '../lib/completeness';
import { SourcesPanel } from '../components/SourcesPanel';
import { dueState, defaultDueDate, useConflictTasks } from '../lib/tasks';
import type { ConflictTask, TaskMap } from '../lib/tasks';

const SEVERITY_LABEL: Record<string, string> = {
  high: 'ต้องยืนยันก่อนเผยแพร่',
  medium: 'ข้อควรระวัง',
  info: 'ข้อมูลประกอบ',
};

type Filter = 'all' | 'unresolved' | 'resolved';

function DecisionForm({
  itemKey,
  registry,
  decide,
  colSpan,
  onClose,
}: {
  itemKey: string;
  registry: Registry;
  decide: (key: string, decision: Registry[string] | null) => Promise<void>;
  colSpan: number;
  onClose: () => void;
}) {
  const existing = registry[itemKey];
  const [status, setStatus] = useState<DecisionStatus>(existing?.status ?? 'primary');
  const [reviewer, setReviewer] = useState(existing?.reviewer ?? '');
  const [reason, setReason] = useState(existing?.reason ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  return (
    <tr className="decision-row">
      <td colSpan={colSpan}>
        <div className="decision-form">
          <label className="field">
            <span>ผลการพิจารณา</span>
            <select value={status} onChange={(e) => setStatus(e.target.value as DecisionStatus)}>
              {(Object.keys(DECISION_LABEL) as DecisionStatus[]).map((s) => (
                <option key={s} value={s}>{DECISION_LABEL[s]}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>ผู้ยืนยัน</span>
            <input
              type="text"
              className="text-input"
              value={reviewer}
              onChange={(e) => setReviewer(e.target.value)}
              placeholder="ชื่อ–นามสกุล / ตำแหน่ง"
            />
          </label>
          <label className="field grow">
            <span>เหตุผล / หลักฐานอ้างอิง *</span>
            <input
              type="text"
              className="text-input"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="เช่น ตรวจสอบกับทะเบียนรับใหม่แล้ว ค่า 105 ถูกต้อง"
            />
          </label>
          <div className="decision-actions">
            <button
              type="button"
              className="btn primary small"
              disabled={saving}
              onClick={async () => {
                if (!reviewer.trim()) {
                  setError('ต้องระบุชื่อผู้ยืนยัน');
                  return;
                }
                if (!reason.trim()) {
                  setError('ต้องระบุเหตุผล / หลักฐานอ้างอิง');
                  return;
                }
                setSaving(true);
                setError(null);
                try {
                  await decide(itemKey, {
                    status,
                    reviewer: reviewer.trim(),
                    reason: reason.trim(),
                    decidedAt: new Date().toISOString(),
                  });
                  onClose();
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'บันทึกผลไม่สำเร็จ');
                } finally {
                  setSaving(false);
                }
              }}
            >
              {saving ? 'กำลังบันทึก…' : 'บันทึกผล'}
            </button>
            {existing ? (
              <button
                type="button"
                className="btn small"
                disabled={saving}
                onClick={async () => {
                  setSaving(true);
                  setError(null);
                  try {
                    await decide(itemKey, null);
                    onClose();
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'ล้างผลการยืนยันไม่สำเร็จ');
                  } finally {
                    setSaving(false);
                  }
                }}
              >
                ล้างผลการยืนยัน
              </button>
            ) : null}
            <button type="button" className="btn small" onClick={onClose}>ปิด</button>
          </div>
          {error ? <p className="form-error">{error}</p> : null}
        </div>
      </td>
    </tr>
  );
}

function CheckCard({
  check,
  registry,
  decide,
  filter,
  canDecide,
  tasks,
  assign,
}: {
  check: Check;
  registry: Registry;
  decide: (key: string, decision: Registry[string] | null) => Promise<void>;
  filter: Filter;
  canDecide: boolean;
  tasks: TaskMap;
  assign: (key: string, input: { owner: string; dueAt: string | null; note: string } | null) => Promise<void>;
}) {
  const rows = check.items
    .map((cells, i) => ({ cells, key: check.keys[i] }))
    .filter(({ key }) => {
      if (filter === 'unresolved') return !isResolved(registry, key);
      if (filter === 'resolved') return isResolved(registry, key);
      return true;
    });

  if (!rows.length) {
    return (
      <article className={`card check-card ${check.severity}`}>
        <div className="card-head">
          <div><h2>{check.title}</h2></div>
        </div>
        <p className="empty">
          {filter === 'resolved' ? 'ยังไม่มีรายการที่ยืนยันแล้ว' : 'ไม่มีรายการคงค้างในตัวตรวจนี้'}
        </p>
      </article>
    );
  }

  const body = (
    <>
      <div className="check-meta">
        <span className={`badge ${check.severity}`}>{SEVERITY_LABEL[check.severity]}</span>
        <span className="check-count">{rows.length} รายการ</span>
      </div>
      <p className="check-desc">{check.description}</p>
      <div className="table-scroll">
        <table className="data compact">
          <thead>
            <tr>
              {check.columns.map((c) => <th key={c}>{c}</th>)}
              <th>การยืนยัน</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ cells, key }) => (
              <RowGroup
                key={key}
                cells={cells}
                itemKey={key}
                registry={registry}
                decide={decide}
                colSpan={check.columns.length}
                canDecide={canDecide}
                tasks={tasks}
                assign={assign}
              />
            ))}
          </tbody>
        </table>
      </div>
    </>
  );

  if (check.severity === 'high') {
    return (
      <article className="card check-card high">
        <div className="card-head">
          <div><h2>{check.title}</h2></div>
        </div>
        {body}
      </article>
    );
  }

  return (
    <details className={`card check-card ${check.severity}`}>
      <summary>
        <span>{check.title}</span>
        <span className={`badge ${check.severity}`}>{rows.length} รายการ</span>
      </summary>
      {body}
    </details>
  );
}

function TaskForm({
  itemKey,
  task,
  assign,
  colSpan,
  onClose,
}: {
  itemKey: string;
  task: ConflictTask | undefined;
  assign: (key: string, input: { owner: string; dueAt: string | null; note: string } | null) => Promise<void>;
  colSpan: number;
  onClose: () => void;
}) {
  const [owner, setOwner] = useState(task?.owner ?? '');
  const [dueAt, setDueAt] = useState(task?.dueAt ?? defaultDueDate());
  const [note, setNote] = useState(task?.note ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  return (
    <tr className="decision-row">
      <td colSpan={colSpan}>
        <div className="decision-form">
          <label className="field">
            <span>ผู้ติดตาม *</span>
            <input
              type="text"
              className="text-input"
              value={owner}
              onChange={(e) => setOwner(e.target.value)}
              placeholder="ชื่อผู้รับผิดชอบ / หน่วยงาน"
            />
          </label>
          <label className="field">
            <span>กำหนดส่ง</span>
            <input
              type="date"
              className="text-input"
              value={dueAt}
              onChange={(e) => setDueAt(e.target.value)}
            />
          </label>
          <label className="field grow">
            <span>บันทึก</span>
            <input
              type="text"
              className="text-input"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="เช่น ขอเอกสารจากไตเทียมภายในสัปดาห์นี้"
            />
          </label>
          <div className="decision-actions">
            <button
              type="button"
              className="btn primary small"
              disabled={saving}
              onClick={async () => {
                if (!owner.trim()) {
                  setError('ต้องระบุผู้ติดตาม');
                  return;
                }
                setSaving(true);
                setError(null);
                try {
                  await assign(itemKey, {
                    owner: owner.trim(),
                    dueAt: dueAt || null,
                    note: note.trim(),
                  });
                  onClose();
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'บันทึกไม่สำเร็จ');
                } finally {
                  setSaving(false);
                }
              }}
            >
              {saving ? 'กำลังบันทึก…' : 'บันทึกผู้ติดตาม'}
            </button>
            {task ? (
              <button
                type="button"
                className="btn small"
                onClick={() => {
                  assign(itemKey, null).then(onClose, () => setError('ยกเลิกไม่สำเร็จ'));
                }}
              >
                ยกเลิกงาน
              </button>
            ) : null}
            <button type="button" className="btn small" onClick={onClose}>ปิด</button>
          </div>
          {error ? <p className="form-error">{error}</p> : null}
        </div>
      </td>
    </tr>
  );
}

function RowGroup({
  cells,
  itemKey,
  registry,
  decide,
  colSpan,
  canDecide,
  tasks,
  assign,
}: {
  cells: string[];
  itemKey: string;
  registry: Registry;
  decide: (key: string, decision: Registry[string] | null) => Promise<void>;
  colSpan: number;
  canDecide: boolean;
  tasks: TaskMap;
  assign: (key: string, input: { owner: string; dueAt: string | null; note: string } | null) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [taskOpen, setTaskOpen] = useState(false);
  const decision = registry[itemKey];
  const task = tasks[itemKey];
  const state = dueState(task?.dueAt);

  return (
    <>
      <tr>
        {cells.map((cell, j) => (
          <td key={j} className={j === 0 ? 'strong' : undefined}>{cell}</td>
        ))}
        <td className="decision-cell">
          <span className={`badge ${decision ? 'approved' : 'pending'}`}>
            {decision ? DECISION_LABEL[decision.status] : 'ยังไม่ยืนยัน'}
          </span>
          {decision ? (
            <span className="decision-by">{decision.reviewer} · {dateLabel(decision.decidedAt.slice(0, 10))}</span>
          ) : null}
          {task ? (
            <span className={`task-line ${state}`}>
              ติดตาม: {task.owner}
              {task.dueAt ? ` · กำหนด ${dateLabel(task.dueAt)}` : ''}
              {state === 'overdue' ? ' · เกินกำหนด' : state === 'soon' ? ' · ใกล้กำหนด' : ''}
            </span>
          ) : null}
          {canDecide ? (
            <span className="decision-links">
              <button type="button" className="link" onClick={() => { setOpen((v) => !v); setTaskOpen(false); }}>
                {open ? 'ซ่อน' : decision ? 'แก้ไข' : 'ยืนยันรายการนี้'}
              </button>
              <button type="button" className="link" onClick={() => { setTaskOpen((v) => !v); setOpen(false); }}>
                {taskOpen ? 'ซ่อนผู้ติดตาม' : task ? 'แก้ไขผู้ติดตาม' : 'มอบหมายผู้ติดตาม'}
              </button>
            </span>
          ) : null}
        </td>
      </tr>
      {open ? (
        <DecisionForm
          itemKey={itemKey}
          registry={registry}
          decide={decide}
          colSpan={colSpan + 1}
          onClose={() => setOpen(false)}
        />
      ) : null}
      {taskOpen ? (
        <TaskForm
          itemKey={itemKey}
          task={task}
          assign={assign}
          colSpan={colSpan + 1}
          onClose={() => setTaskOpen(false)}
        />
      ) : null}
    </>
  );
}

export default function Quality({
  threshold,
  setThreshold,
  role,
}: {
  threshold: number;
  setThreshold: (n: number) => void;
  role: RoleId;
}) {
  const { registry, decide } = useConflictRegistry();
  const { tasks, assign } = useConflictTasks();
  const [filter, setFilter] = useState<Filter>('unresolved');
  const canDecide = role === 'data';

  const high = QUALITY.checks.filter((c) => c.severity === 'high');
  const rest = QUALITY.checks.filter((c) => c.severity !== 'high');
  const tokenCheck = QUALITY.checks.find((c) => c.id === 'status-markers');
  const tokenTotal = tokenCheck?.items[tokenCheck.items.length - 1]?.[1] ?? '—';
  const sourceSheets = QUALITY.sheetRoles.filter((s) => s.role === 'primary').length;

  const stats = useMemo(() => {
    const unresolved = unresolvedConflicts(registry);
    const unresolvedHigh = unresolved.filter((c) => c.severity === 'high');
    return {
      unresolvedHigh: unresolvedHigh.length,
      overdue: unresolved.filter((c) => dueState(tasks[c.key]?.dueAt) === 'overdue').length,
      unassigned: unresolved.filter((c) => !tasks[c.key]).length,
    };
  }, [registry, tasks]);

  const periods = useMemo(() => recentPeriods(META.coverageEnd, 10), []);
  const matrix = useMemo(
    () =>
      completenessMatrix(
        DATA.rows,
        DATA.units.map((u) => u.id),
        periods,
        Object.fromEntries(DATA.units.filter((u) => u.startsAt).map((u) => [u.id, u.startsAt!])),
      ),
    [periods],
  );
  const unitRows = useMemo(() => {
    const index = new Map(matrix.map((cell) => [`${cell.unit}|${cell.period}`, cell]));
    return DATA.units.map((unit) => {
      const cells = periods.map((period) => index.get(`${unit.id}|${period}`)!);
      return {
        unit,
        cells,
        latest: latestFilled(matrix, unit.id),
        pending: cells.reduce((sum, cell) => sum + cell.pending, 0),
      };
    });
  }, [matrix, periods]);
  const notReporting = unitRows.filter((row) => row.latest !== META.coverageEnd);
  const sourceRows = useMemo(
    () => DATA.sources.map((s, i) => ({ ...s, rows: DATA.rows.filter((r) => r[5] === i).length })),
    [],
  );
  const primarySources = sourceRows.filter((s) => s.role === 'primary');
  const referenceSources = sourceRows.filter((s) => s.role === 'reference');

  return (
    <div className="page">
      <div className="print-head">
        <strong>{META.hospital} · {META.department}</strong>
        <span>รายงานคุณภาพข้อมูลและการนำเข้า · {META.dataVersion} · พิมพ์เมื่อ {nowLabel()}</span>
      </div>

      <div className="page-head">
        <div>
          <h1>คุณภาพข้อมูลและการนำเข้า</h1>
          <p className="page-sub">ตรวจความครบถ้วนและรายการที่ต้องยืนยัน</p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn" onClick={() => window.print()} title="เปิดหน้าต่างพิมพ์ของเบราว์เซอร์ เพื่อพิมพ์หรือบันทึกเป็น PDF">พิมพ์ / บันทึก PDF</button>
        </div>
      </div>

      <section className="kpi-grid four">
        <article className="kpi">
          <div className="kpi-label">แถวข้อมูลกลาง</div>
          <div className="kpi-value">{nf(META.rowCount)}<span className="kpi-unit">แถว</span></div>
        </article>
        <article className="kpi">
          <div className="kpi-label">ชีตแหล่งหลัก</div>
          <div className="kpi-value">{sourceSheets}<span className="kpi-unit">ชีต</span></div>
        </article>
        <article className="kpi">
          <div className="kpi-label">รายการสำคัญรอยืนยัน</div>
          <div className="kpi-value accent">{nf(stats.unresolvedHigh)}<span className="kpi-unit">รายการ</span></div>
        </article>
        <article className="kpi">
          <div className="kpi-label">ช่องสถานะไม่ใช่ตัวเลข</div>
          <div className="kpi-value">{tokenTotal}<span className="kpi-unit">ช่อง</span></div>
        </article>
      </section>

      <div className={`notice compact ${stats.unresolvedHigh || stats.overdue ? 'warn' : 'success'}`}>
        {stats.unresolvedHigh ? (
          <>
            <strong>รายการสำคัญรอยืนยัน {nf(stats.unresolvedHigh)} รายการ</strong>
            <span>
              ต้องยืนยันก่อนเผยแพร่
              {stats.overdue ? ` · เลยกำหนด ${nf(stats.overdue)}` : ''}
              {stats.unassigned ? ` · ยังไม่มอบหมาย ${nf(stats.unassigned)}` : ''}
            </span>
          </>
        ) : (
          <>
            <strong>ยืนยันรายการสำคัญครบแล้ว</strong>
            <span>
              {stats.overdue
                ? `เลยกำหนด ${nf(stats.overdue)} รายการ${stats.unassigned ? ` · ยังไม่มอบหมาย ${nf(stats.unassigned)} รายการ` : ''}`
                : 'ยังควรทบทวนข้อควรระวังเป็นระยะ'}
            </span>
          </>
        )}
      </div>

      <section className="card">
        <div className="card-head">
          <div>
            <h2>ความครบถ้วนรายหน่วย–เดือน</h2>
            <p>ตัวเลข = ช่องที่มีข้อมูล ÷ ตัวชี้วัด · ช่องเทา = ไม่เกี่ยวข้อง</p>
          </div>
          <span className="pill strong">10 งวดล่าสุด</span>
        </div>
        {notReporting.length ? (
          <details className="notice warn compact notice-details">
            <summary>
              <strong>ข้อมูลเดือน {periodShort(META.coverageEnd)} ยังไม่ครบ {notReporting.length} หน่วยงาน</strong>
              <span className="notice-sub">{notReporting.length} หน่วยงานยังไม่มีข้อมูล</span>
            </summary>
            <ul className="notice-list">
              {notReporting.map((row) => (
                <li key={row.unit.id}>{row.unit.name} ({row.unit.short})</li>
              ))}
            </ul>
          </details>
        ) : null}
        <div className="table-scroll">
          <table className="data compact completeness-table">
            <thead>
              <tr>
                <th scope="col">หน่วยงาน</th>
                {periods.map((period) => (
                  <th scope="col" key={period} className="right">{periodShort(period)}</th>
                ))}
                <th scope="col" className="right">ล่าสุด</th>
              </tr>
            </thead>
            <tbody>
              {unitRows.map((row) => (
                <tr key={row.unit.id}>
                  <th scope="row">{row.unit.short}</th>
                  {row.cells.map((cell) => (
                    <td key={cell.period} className="right">
                      {cell.state === 'not_open' ? (
                        <span className="completeness-empty" title="ยังไม่เปิดบริการในงวดนี้">—</span>
                      ) : cell.expected === 0 ? (
                        <span className="completeness-empty" title="ไม่มีตัวชี้วัดที่หน่วยนี้รายงาน">—</span>
                      ) : (
                        <span
                          className={`completeness-cell ${cell.state}`}
                          title={`${cell.filled} จาก ${cell.expected} ตัวชี้วัด · ขาด ${cell.pending}`}
                        >
                          {cell.filled}/{cell.expected}
                        </span>
                      )}
                    </td>
                  ))}
                  <td className="right">{row.latest ? periodShort(row.latest) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="caption">ขาด = ยังไม่มีข้อมูล ไม่ใช่ 0 · ตัวชี้วัดที่ไม่เกี่ยวข้องไม่นับว่าขาด</p>
      </section>


      <section className="card">
        <div className="card-head">
          <div>
            <h2>การปกปิดค่าน้อย</h2>
            <p>ใช้กับหมวดคุณภาพและความปลอดภัย · ค่าที่น้อยกว่า N แสดงเป็น “&lt;N” ทุกที่</p>
          </div>
          <label className="field">
            <span>เกณฑ์ N</span>
            <input
              type="number"
              min={1}
              max={20}
              value={threshold}
              className="text-input small"
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v >= 1 && v <= 20) setThreshold(Math.round(v));
              }}
            />
          </label>
        </div>
        <p className="caption">ยอดรวมที่มีค่าปกปิดอยู่ภายในจะแสดง “ปกปิด” · ค่า 0 จริงยังแสดงเป็น 0</p>
      </section>

      <div className="section-head">
        <h2 className="section-title">รายการที่ต้องยืนยันก่อนเผยแพร่</h2>
        <label className="field">
          <span>แสดง</span>
          <select value={filter} onChange={(e) => setFilter(e.target.value as Filter)}>
            <option value="unresolved">ยังไม่ยืนยัน</option>
            <option value="resolved">ยืนยันแล้ว</option>
            <option value="all">ทั้งหมด</option>
          </select>
        </label>
      </div>
      {!canDecide ? <p className="caption">ยืนยันรายการได้เฉพาะผู้รับผิดชอบข้อมูล</p> : null}
      {high.map((c) => (
        <CheckCard key={c.id} check={c} registry={registry} decide={decide} filter={filter} canDecide={canDecide} tasks={tasks} assign={assign} />
      ))}

      <h2 className="section-title">ผลตรวจอื่น ๆ</h2>
      {rest.map((c) => (
        <CheckCard key={c.id} check={c} registry={registry} decide={decide} filter={filter} canDecide={canDecide} tasks={tasks} assign={assign} />
      ))}

      <details className="card fold">
        <summary>รายละเอียดการนำเข้าและแหล่งข้อมูล</summary>
        <div className="fold-body">
          <section className="fold-section">
            <h3>สรุปการนำเข้า</h3>
            <dl className="detail-list two-col">
              <div><dt>ไฟล์ต้นทาง</dt><dd>{META.sourceFile}</dd></div>
              <div><dt>วันที่นำเข้า</dt><dd>{dateLabel(META.importedAt)}</dd></div>
              <div><dt>ช่วงข้อมูล</dt><dd>{META.coverageStart} – {META.coverageEnd} ({META.monthsCovered} เดือน)</dd></div>
              <div><dt>ข้อมูลย้อนหลัง</dt><dd>ตั้งแต่ {META.historyStart} (ภาพรวมโรงพยาบาล)</dd></div>
              <div><dt>ฐานปี</dt><dd>{META.yearBasisNote}</dd></div>
              <div><dt>ความเป็นส่วนตัว</dt><dd>{META.privacy}</dd></div>
            </dl>
          </section>

          <SourcesPanel primarySources={primarySources} referenceSources={referenceSources} />

          <section className="fold-section">
            <h3>บทบาทของแต่ละชีต</h3>
            <div className="table-scroll">
              <table className="data compact">
                <thead>
                  <tr><th>ชีต</th><th>บทบาท</th><th>หมายเหตุ</th></tr>
                </thead>
                <tbody>
                  {QUALITY.sheetRoles.map((s) => (
                    <tr key={s.sheet}>
                      <td className="strong">{s.sheet}</td>
                      <td>
                        <span className={`badge ${s.role}`}>
                          {s.role === 'primary' ? 'แหล่งข้อมูลหลัก' : s.role === 'reference' ? 'ตัวตรวจเทียบ' : s.role === 'ignored' ? 'ไม่ใช้' : 'บริบท'}
                        </span>
                      </td>
                      <td className="muted-cell">{s.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="fold-section">
            <h3>สถานะข้อมูลที่นำเข้า</h3>
            <div className="status-legend">
              {QUALITY.statusCounts.map((s) => (
                <span key={s.status} className={`status s-${s.status}`}>{s.label} · {nf(s.count)}</span>
              ))}
            </div>
            {QUALITY.unparsed.length ? (
              <p className="caption">อ่านค่าไม่ได้ {QUALITY.unparsed.length} ช่อง</p>
            ) : (
              <p className="caption">อ่านค่าได้ครบทุกช่อง</p>
            )}
          </section>
        </div>
      </details>
    </div>
  );
}
