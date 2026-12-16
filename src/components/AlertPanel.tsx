import { PanelHead } from './PanelHead';

export interface AlertItem {
  id: string;
  tone: string;
  title: string;
  detail: string;
  action: string;
}

export function AlertPanel({
  alerts,
  onSelect,
  selectedTitle,
}: {
  alerts: AlertItem[];
  onSelect?: (alert: AlertItem, index: number) => void;
  selectedTitle?: string | null;
}) {
  return (
    <section className="panel w12">
      <PanelHead th="แจ้งเตือนและสิ่งที่ต้องดำเนินการ" right={<span className="panel-chip">{alerts.filter((a) => a.tone === 'red' || a.tone === 'amber').length} ต้องตรวจ</span>} />
      <div className="alert-list">
        {alerts.map((a, i) => {
          const selected = selectedTitle === a.id || selectedTitle === a.title;
          const open = () => onSelect?.(a, i);
          return (
            <div
              className={`alert-row tone-${a.tone}${onSelect ? ' clickable' : ''}${selected ? ' selected' : ''}`}
              key={a.id}
              role={onSelect ? 'button' : undefined}
              tabIndex={onSelect ? 0 : undefined}
              aria-pressed={onSelect ? selected : undefined}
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
              <span className="alert-dot" />
              <div>
                <b>{a.title}</b>
                <span>{a.detail}</span>
              </div>
              <em>{a.action}</em>
            </div>
          );
        })}
      </div>
    </section>
  );
}
