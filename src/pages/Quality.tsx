import { useMemo, useState } from 'react';
import {
  ALL_CONFLICTS,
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
                onClick={() => {
                  decide(itemKey, null);
                  onClose();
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
        <span className="muted">{check.method}</span>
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
          ) : (
            <span className="decision-by">เฉพาะผู้รับผิดชอบข้อมูล</span>
          )}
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
    const resolved = ALL_CONFLICTS.length - unresolved.length;
    return {
      unresolved: unresolved.length,
      unresolvedHigh: unresolvedHigh.length,
      resolved,
      total: ALL_CONFLICTS.length,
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

  return (
    <div className="page">
      <div className="print-head">
        <strong>{META.hospital} · {META.department}</strong>
        <span>รายงานคุณภาพข้อมูลและการนำเข้า · {META.dataVersion} · พิมพ์เมื่อ {nowLabel()}</span>
      </div>

      <div className="page-head">
        <div>
          <div className="eyebrow">ความน่าเชื่อถือของข้อมูล</div>
          <h1>คุณภาพข้อมูลและการนำเข้า</h1>
          <p className="page-sub">
            ผลตรวจไฟล์ {META.sourceFile} ทั้ง {META.sheetCount} ชีต ·{' '}
            {QUALITY.conflictCount
              ? 'ค่าที่ขัดกันต้องได้รับการยืนยันก่อนเผยแพร่'
              : 'ไม่พบรายการขัดแย้งระหว่างแหล่งข้อมูลในชุดนี้'}
          </p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn" onClick={() => window.print()} title="เปิดหน้าต่างพิมพ์ของเบราว์เซอร์ เพื่อพิมพ์หรือบันทึกเป็น PDF">พิมพ์ / บันทึก PDF</button>
        </div>
      </div>

      <section className="kpi-grid four">
        <article className="kpi">
          <div className="kpi-label">แถวข้อมูลกลาง</div>
          <div className="kpi-value">{nf(META.rowCount)}<span className="kpi-unit">แถว</span></div>
          <div className="kpi-meta">ช่วงเวลา × หน่วยงาน × ตัวชี้วัด</div>
        </article>
        <article className="kpi">
          <div className="kpi-label">ชีตที่ใช้เป็นแหล่งหลัก</div>
          <div className="kpi-value">{sourceSheets}<span className="kpi-unit">ชีต</span></div>
          <div className="kpi-meta">จากทั้งหมด {META.sheetCount} ชีต · ชีตสรุปใช้เป็นตัวตรวจเทียบ</div>
        </article>
        <article className="kpi">
          <div className="kpi-label">รายการสำคัญที่ยังไม่ยืนยัน</div>
          <div className="kpi-value accent">{nf(stats.unresolvedHigh)}<span className="kpi-unit">รายการ</span></div>
          <div className="kpi-meta">จากทั้งหมด {nf(stats.total)} รายการ · ยืนยันแล้ว {nf(stats.resolved)}</div>
        </article>
        <article className="kpi">
          <div className="kpi-label">ช่องสถานะที่ไม่ใช่ตัวเลข</div>
          <div className="kpi-value">{tokenTotal}<span className="kpi-unit">ช่อง</span></div>
          <div className="kpi-meta">'-' / 'รอ' / 'N/A' ทั้งไฟล์ · ไม่ถูกตีความเป็นศูนย์</div>
        </article>
      </section>

      <div className={`notice ${stats.unresolvedHigh ? 'warn' : 'success'}`}>
        {stats.unresolvedHigh ? (
          <>
            <strong>ยังมี {nf(stats.unresolvedHigh)} รายการสำคัญที่รอผู้รับผิดชอบยืนยัน</strong>
            <span>รายการเหล่านี้ต้องไม่ถูกเผยแพร่เป็นข้อสรุปจนกว่าจะมีผลการพิจารณา · ระบบแสดงค่าจากแหล่งหลักพร้อมค่าเทียบจากแหล่งอื่นให้ตรวจ</span>
          </>
        ) : (
          <>
            <strong>รายการสำคัญได้รับการยืนยันครบแล้ว</strong>
            <span>ยังควรทบทวนรายการระดับข้อควรระวังและข้อมูลประกอบเป็นระยะ</span>
          </>
        )}
      </div>
      {!canDecide ? (
        <div className="notice info">
          <strong>โหมดอ่านอย่างเดียว</strong>
          <span>การยืนยันรายการทำได้เฉพาะสิทธิ์ “ผู้รับผิดชอบข้อมูล” · หน้านี้แสดงผลตรวจและสถานะให้ทุกสิทธิ์อ่าน</span>
        </div>
      ) : null}
      {stats.overdue ? (
        <div className="notice warn">
          <strong>{nf(stats.overdue)} รายการเลยกำหนดติดตาม</strong>
          <span>เปิดรายการด้านล่างเพื่อดูผู้ติดตามและบันทึกความคืบหน้า · ยังไม่มอบหมาย {nf(stats.unassigned)} รายการ</span>
        </div>
      ) : null}
      <p className="caption">
        ผลการยืนยันถูกบันทึกบนเซิร์ฟเวอร์พร้อมชื่อผู้ยืนยันและบันทึกเหตุการณ์ · เมื่อใช้ไฟล์สำรองจะเก็บชั่วคราวในเบราว์เซอร์เครื่องนี้
      </p>

      <section className="card">
        <div className="card-head">
          <div>
            <h2>ความครบถ้วนรายหน่วย–เดือน</h2>
            <p>
              ตัวเลขคือช่องที่มีค่าหรือระบุว่าไม่มีข้อมูล ÷ ตัวชี้วัดที่หน่วยนั้นรายงาน · ช่องเทาคือ “ไม่เกี่ยวข้อง”
            </p>
          </div>
          <span className="pill strong">10 งวดล่าสุด</span>
        </div>
        {notReporting.length ? (
          <div className="notice warn">
            <strong>{notReporting.length} หน่วยงานยังไม่มีข้อมูลงวด {periodShort(META.coverageEnd)}</strong>
            <span>{notReporting.map((row) => row.unit.short).join(' · ')}</span>
          </div>
        ) : (
          <div className="notice success">
            <strong>ทุกหน่วยงานส่งข้อมูลงวด {periodShort(META.coverageEnd)} แล้ว</strong>
            <span>ยังควรตรวจช่องที่ขาดรายตัวชี้วัดด้านล่าง</span>
          </div>
        )}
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
        <p className="caption">
          “ขาด” หมายถึงยังไม่มีแถวข้อมูลหรือสถานะรอส่ง ไม่ใช่ค่าศูนย์ · ตัวชี้วัดที่หน่วยระบุว่า “ไม่เกี่ยวข้อง” ไม่ถูกนับว่าขาด
        </p>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <h2>สรุปการนำเข้า</h2>
            <p>หนึ่งแถวต่อ ช่วงเวลา × หน่วยงาน × ตัวชี้วัด · ไม่นำเข้าคอลัมน์ “รวม” หรือชีตสรุปเป็นข้อมูลต้นทาง</p>
          </div>
          <span className="pill strong">{META.dataVersion}</span>
        </div>
        <dl className="detail-list two-col">
          <div><dt>ไฟล์ต้นทาง</dt><dd>{META.sourceFile}</dd></div>
          <div><dt>วันที่นำเข้า</dt><dd>{dateLabel(META.importedAt)}</dd></div>
          <div><dt>ช่วงข้อมูล</dt><dd>{META.coverageStart} – {META.coverageEnd} ({META.monthsCovered} เดือน)</dd></div>
          <div><dt>ข้อมูลย้อนหลัง</dt><dd>ตั้งแต่ {META.historyStart} (ภาพรวมโรงพยาบาล)</dd></div>
          <div><dt>ฐานปี</dt><dd>{META.yearBasisNote}</dd></div>
          <div><dt>ความเป็นส่วนตัว</dt><dd>{META.privacy}</dd></div>
        </dl>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <h2>การปกปิดค่าน้อย (small-cell suppression)</h2>
            <p>ใช้กับหมวดคุณภาพและความปลอดภัย · ค่าที่น้อยกว่า N แสดงเป็น “&lt;N” ทั้งบนหน้าจอ ตาราง PDF และ CSV</p>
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
        <p className="caption">
          การคำนวณยอดรวมและอัตราใช้ค่าจริงในระบบ แต่ค่าที่แสดงและส่งออกเป็นไปตามกติกาปกปิด · ค่า 0 จริงยังแสดงเป็น 0 ·
          หากยอดรวมมีค่าที่ถูกปกปิดอยู่ภายใน ยอดรวมนั้นจะแสดงเป็น “ปกปิด” เพื่อป้องกันการหาค่าโดยการลบกัน ·
          ICU มีค่ารายเดือนเพียง 0–2 ราย หากตั้ง N สูงจะปกปิดเกือบทั้งหมด จึงควรพิจารณาแสดงเฉพาะยอดรายไตรมาสหรือรายปี
        </p>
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
      {high.map((c) => (
        <CheckCard key={c.id} check={c} registry={registry} decide={decide} filter={filter} canDecide={canDecide} tasks={tasks} assign={assign} />
      ))}

      <h2 className="section-title">ผลตรวจอื่น ๆ</h2>
      {rest.map((c) => (
        <CheckCard key={c.id} check={c} registry={registry} decide={decide} filter={filter} canDecide={canDecide} tasks={tasks} assign={assign} />
      ))}

      <section className="card">
        <div className="card-head">
          <div>
            <h2>บทบาทของแต่ละชีต</h2>
            <p>ชีตสรุปและชีตเปรียบเทียบไม่ถูกนำเข้าเป็นข้อมูลต้นทาง เพื่อป้องกันการนับซ้ำ</p>
          </div>
        </div>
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

      <section className="card">
        <div className="card-head">
          <div>
            <h2>สถานะข้อมูลที่นำเข้า</h2>
            <p>ช่องว่างไม่ถูกเติมศูนย์ · สถานะแสดงแยกจากค่า</p>
          </div>
        </div>
        <div className="status-legend">
          {QUALITY.statusCounts.map((s) => (
            <span key={s.status} className={`status s-${s.status}`}>{s.label} · {nf(s.count)}</span>
          ))}
        </div>
        {QUALITY.unparsed.length ? (
          <p className="caption">ค่าที่อ่านไม่ได้: {QUALITY.unparsed.length} ช่อง</p>
        ) : (
          <p className="caption">ไม่พบช่องที่อ่านค่าไม่ได้ในข้อมูลที่นำเข้า</p>
        )}
      </section>
    </div>
  );
}
