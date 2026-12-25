import { useState } from 'react';

export interface AlertItem {
  id: string;
  tone: string;
  title: string;
  detail: string;
  action: string;
}

const TONE_LABEL: Record<string, string> = {
  red: 'ต้องแก้ไข',
  amber: 'รอตรวจสอบ',
  green: 'ปกติ',
  info: 'ข้อมูลทั่วไป',
  blue: 'ข้อมูลทั่วไป',
};

const TONE_DOT: Record<string, string> = {
  red: '#dc2626',
  amber: '#d97706',
  green: '#15803d',
  info: '#64748b',
  blue: '#0f766e',
};

export function AlertPanel({
  alerts,
  onSelect,
  selectedTitle,
}: {
  alerts: AlertItem[];
  onSelect?: (alert: AlertItem, index: number) => void;
  selectedTitle?: string | null;
}) {
  const [expanded, setExpanded] = useState(false);
  const important = alerts.filter((a) => a.tone === 'red' || a.tone === 'amber');
  const worstTone = important.length
    ? important.some((a) => a.tone === 'red')
      ? 'red'
      : 'amber'
    : 'info';

  if (!alerts.length) return null;

  return (
    <section className="panel w12 alert-panel" aria-label="สถานะข้อมูล">
      <div className="status-bar">
        <span
          className="status-dot"
          style={{ background: TONE_DOT[worstTone] }}
          aria-hidden="true"
        />
        <span className="status-title">สถานะข้อมูล</span>
        <span className="status-count">
          {important.length ? `${important.length} รายการต้องตรวจ` : 'ปกติ'}
        </span>
        <button
          type="button"
          className="btn small ghost status-toggle"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
        >
          {expanded ? 'ซ่อน' : 'ดูรายละเอียด'}
        </button>
      </div>
      {expanded ? (
        <div className="alert-list" role="list">
          {alerts.map((a, i) => {
            const selected = selectedTitle === a.id || selectedTitle === a.title;
            const open = () => onSelect?.(a, i);
            return (
              <div
                className={`alert-row tone-${a.tone}${onSelect ? ' clickable' : ''}${selected ? ' selected' : ''}`}
                key={a.id}
                role={onSelect ? 'button' : 'listitem'}
                tabIndex={onSelect ? 0 : undefined}
                aria-pressed={onSelect ? selected : undefined}
                aria-label={`${TONE_LABEL[a.tone] ?? ''}: ${a.title}`}
                onClick={onSelect ? open : undefined}
                onKeyDown={
                  onSelect
                    ? (e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          open();
                        }
                      }
                    : undefined
                }
              >
                <span className="alert-dot" aria-hidden="true" />
                <div className="alert-body">
                  <b>{a.title}</b>
                  <span>{a.detail}</span>
                </div>
                <em className="alert-action">{a.action}</em>
              </div>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}