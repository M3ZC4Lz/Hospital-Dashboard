import { useRef } from 'react';
import { periodLabel } from '../lib/model';
import { useModalFocus } from '../lib/useModalFocus';

export function WardMetricPicker({
  unitName,
  period,
  options,
  onPick,
  onClose,
}: {
  unitName: string;
  period: string;
  options: { id: string; label: string }[];
  onPick: (metricId: string) => void;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocus(dialogRef, onClose);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        ref={dialogRef}
        className="modal ward-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ward-pick-title"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="modal-head">
          <div>
            <p className="eyebrow">WARD DATA</p>
            <h2 id="ward-pick-title">เลือกตัวชี้วัด · {unitName}</h2>
            <p className="data-subtitle">งวด {periodLabel(period)} · เลือกข้อมูลที่ต้องการเปิดตาราง</p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="ปิด">×</button>
        </header>
        <div className="ward-options">
          {options.map((o) => (
            <button key={o.id} type="button" className="ward-option" onClick={() => onPick(o.id)}>
              <span>{o.label}</span>
              <small className="mono">{o.id}</small>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
