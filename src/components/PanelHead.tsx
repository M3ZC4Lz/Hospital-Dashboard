import type { ReactNode } from 'react';

export function PanelHead({
  num,
  en,
  th,
  right,
}: {
  num: number;
  en: string;
  th: string;
  right?: ReactNode;
}) {
  return (
    <div className="panel-head">
      <span className="panel-num">{num}</span>
      <div className="panel-title">
        <b>{en}</b>
        <span>{th}</span>
      </div>
      {right ? <div className="panel-right">{right}</div> : null}
    </div>
  );
}
