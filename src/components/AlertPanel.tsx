import { PanelHead } from './PanelHead';

export interface AlertItem {
  tone: string;
  title: string;
  detail: string;
  action: string;
}

export function AlertPanel({ alerts }: { alerts: AlertItem[] }) {
  return (
    <section className="panel w8">
      <PanelHead num={15} en="HOSPITAL ALERT & ACTION" th="แจ้งเตือนและสิ่งที่ต้องดำเนินการ" right={<span className="panel-chip">{alerts.filter((a) => a.tone === 'red').length} เร่งด่วน</span>} />
      <div className="alert-list">
        {alerts.map((a) => (
          <div className={`alert-row tone-${a.tone}`} key={a.title}>
            <span className="alert-dot" />
            <div>
              <b>{a.title}</b>
              <span>{a.detail}</span>
            </div>
            <em>{a.action}</em>
          </div>
        ))}
      </div>
    </section>
  );
}
