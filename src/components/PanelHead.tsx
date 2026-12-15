import type { ReactNode } from 'react';

export function PanelHead({
  th,
  right,
}: {
  th: string;
  right?: ReactNode;
}) {
  return (
    <div className="panel-head">
      <div className="panel-title">
        <span>{th}</span>
      </div>
      {right ? <div className="panel-right">{right}</div> : null}
    </div>
  );
}
