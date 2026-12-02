import { PanelHead } from './PanelHead';
import { META, nf } from '../lib/model';

export interface SourceItem {
  sheet: string;
  rows: number;
}

export function SourcesPanel({ primarySources, referenceSources }: { primarySources: SourceItem[]; referenceSources: SourceItem[] }) {
  return (
    <section className="panel w12 source-panel">
      <PanelHead
        num={16}
        en="DATA SOURCES & LINEAGE"
        th="แหล่งข้อมูลและการเชื่อมโยง"
        right={<span className="panel-chip">{META.sheetCount} ชีต · {META.dataVersion}</span>}
      />
      <div className="source-grid">
        <div className="source-block">
          <h3>แหล่งข้อมูลหลัก ({primarySources.length})</h3>
          <div className="source-chips">
            {primarySources.map((s) => (
              <span key={s.sheet} className="source-chip">
                <b>{s.sheet}</b>
                <em>{nf(s.rows)} แถว</em>
              </span>
            ))}
          </div>
        </div>
        <div className="source-block">
          <h3>ตัวตรวจเทียบ ({referenceSources.length})</h3>
          <div className="source-chips muted-chips">
            {referenceSources.slice(0, 8).map((s) => (
              <span key={s.sheet} className="source-chip"><b>{s.sheet}</b></span>
            ))}
            {referenceSources.length > 8 ? (
              <span className="source-chip"><b>+{referenceSources.length - 8}</b> ชีต</span>
            ) : null}
          </div>
        </div>
        <div className="source-flow">
          <span>Excel รายงาน</span>
          <i />
          <span>ETL ตรวจคุณภาพ</span>
          <i />
          <span>ข้อมูลกลาง {nf(META.rowCount)} แถว</span>
          <i />
          <span>แดชบอร์ด</span>
        </div>
      </div>
    </section>
  );
}
