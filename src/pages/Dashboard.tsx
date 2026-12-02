import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { TrendSeries } from '../components/Charts';
import { DataTableModal } from '../components/DataTableModal';
import { WardMetricPicker } from '../components/WardMetricPicker';
import { copyText, readTableQuery } from '../lib/tableQuery';
import type { DataQuery } from '../lib/tableQuery';
import { Icon } from '../components/Icons';
import type { IconName } from '../components/Icons';
import { QUALITY, blockingUnresolved, relatedUnresolved, useConflictRegistry } from '../lib/conflicts';
import {
  DATA,
  META,
  METRIC_MAP,
  MONTHLY_2026,
  ROLES,
  aggregateDisplay,
  canViewMetric,
  categoryLabel,
  cell,
  dateLabel,
  display,
  metricsForUnit,
  nf,
  nowLabel,
  periodLabel,
  periodRange,
  periodShort,

  shiftPeriod,
  statusLabel,
  sumCells,
  unitsWithMetric,
  valueOf,
} from '../lib/model';
import type { RoleId, Status } from '../lib/model';
import { downloadCsv, toCsvWithMeta } from '../lib/csv';
import { ErPanel } from '../components/ErPanel';
import { TrendPanel } from '../components/TrendPanel';
import { DeptPanel } from '../components/DeptPanel';
import { WardPanel } from '../components/WardPanel';
import { QualityPanel } from '../components/QualityPanel';
import { FinancePanel } from '../components/FinancePanel';
import { AlertPanel } from '../components/AlertPanel';
import { SourcesPanel } from '../components/SourcesPanel';
import { DataTablePanel } from '../components/DataTablePanel';
import { AdmissionPanel, BedCompositionPanel, GaugePanel, HeatmapPanel } from '../components/WardCompareBedPanels';
import { OpdPanel } from '../components/OpdPanel';
import { IpdPanel } from '../components/IpdPanel';
import { YoyPanel } from '../components/YoyPanel';
import { KpiPanel } from '../components/KpiPanel';
import { DEPT_UNITS, EVENT_DEFS, deltaFor, readDashboardView } from '../lib/dashboardView';
import { BedOccupancyPanel, RateGroupPanel, SeasonalityPanel } from '../components/AnalysisPanels';
import { everyRateComputable } from '../lib/rates';

interface Props {
  role: RoleId;
  threshold: number;
  presenting: boolean;
  togglePresenting: () => void;
}

type Tone = 'blue' | 'cyan' | 'green' | 'orange' | 'violet' | 'red';

type ViewId = 'all' | 'exec' | 'ops' | 'deep' | 'risk';

const VIEWS: { id: ViewId; label: string; hint: string }[] = [
  { id: 'all', label: 'ทั้งหมด', hint: 'ทุกแผง' },
  { id: 'exec', label: 'ผู้บริหาร', hint: 'KPI แนวโน้ม และสรุปเตือน' },
  { id: 'ops', label: 'ปฏิบัติการ', hint: 'ปริมาณงานรายหน่วย และประสิทธิภาพ' },
  { id: 'deep', label: 'เจาะลึก', hint: 'หอผู้ป่วย เปรียบเทียบปี และฤดูกาล' },
  { id: 'risk', label: 'ความเสี่ยง', hint: 'คุณภาพ อัตราผลลัพธ์ และแหล่งข้อมูล' },
];

function readView(): ViewId {
  const v = new URLSearchParams(window.location.search).get('view');
  return VIEWS.some((x) => x.id === v) ? (v as ViewId) : 'all';
}

function Part({ views, view, children }: { views: ViewId[]; view: ViewId; children: ReactNode }) {
  const shown = view === 'all' || views.includes(view);
  return <div className={`dash-part${shown ? '' : ' is-hidden'}`}>{children}</div>;
}

export default function Dashboard({ role, threshold, presenting, togglePresenting }: Props) {
  const initialView = useMemo(readDashboardView, []);
  const [view, setView] = useState<ViewId>(readView);
  const [from, setFrom] = useState(initialView.from);
  const [to, setTo] = useState(initialView.to);
  const [metricId, setMetricId] = useState(initialView.metricId);
  const [unitId, setUnitId] = useState(initialView.unitId);
  const [category, setCategory] = useState(initialView.category);
  const [unitFilter, setUnitFilter] = useState<string[]>(initialView.unitFilter);
  const [viewCopied, setViewCopied] = useState<boolean | null>(null);
  const [selectedPeriod, setSelectedPeriod] = useState<string | null>(null);
  const [dataQuery, setDataQuery] = useState<DataQuery | null>(readTableQuery);
  const [wardPicker, setWardPicker] = useState<{
    unitId: string;
    unitName: string;
    options: { id: string; label: string }[];
  } | null>(null);
  const [compare, setCompare] = useState(initialView.compare);
  const { registry } = useConflictRegistry();

  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.set('from', from);
    url.searchParams.set('to', to);
    url.searchParams.set('metric', metricId);
    url.searchParams.set('unit', unitId);
    url.searchParams.set('category', category);
    url.searchParams.set('compare', compare ? '1' : '0');
    if (unitFilter.length) url.searchParams.set('units', unitFilter.join(','));
    else url.searchParams.delete('units');
    if (view !== 'all') url.searchParams.set('view', view);
    else url.searchParams.delete('view');
    window.history.replaceState(null, '', url);
  }, [from, to, metricId, unitId, category, unitFilter, compare, view]);

  const periods = useMemo(() => periodRange(from, to), [from, to]);
  const last = periods[periods.length - 1];
  const openTable = (unitId: string, metricId: string, period = last) => () =>
    setDataQuery({ unitId, metricId, period });
  const pickWard = (unitId: string, unitName: string, primary: string) => {
    const ids = [primary, 'discharge', 'icu_discharge', 'ward_bed_days'];
    const options = ids
      .filter((id, i) => ids.indexOf(id) === i && METRIC_MAP.has(id))
      .filter((id) => {
        const row = cell(unitId, id, last);
        return Boolean(row && row[3] !== null);
      })
      .map((id) => ({ id, label: METRIC_MAP.get(id)!.name }));
    if (options.length > 1) setWardPicker({ unitId, unitName, options });
    else setDataQuery({ unitId, metricId: primary, period: last });
  };
  const metric = METRIC_MAP.get(metricId) ?? DATA.metrics[0];
  const unit = DATA.units.find((u) => u.id === unitId) ?? DATA.units[0];
  const roleLabel = ROLES.find((r) => r.id === role)?.label ?? role;
  const related = relatedUnresolved(registry, [metric.id], unitId === 'HOSP' ? undefined : [unitId]);

  const unitMetricOptions = useMemo(() => metricsForUnit(unitId, role), [unitId, role]);
  const visibleUnitMetricOptions =
    category === 'all' ? unitMetricOptions : unitMetricOptions.filter((m) => m.category === category);

  useEffect(() => {
    if (!canViewMetric(role, metric)) {
      setUnitId('HOSP');
      setMetricId('hosp_visitors_visit');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role]);

  const sum = (units: string[], mid: string) => sumCells(units, mid, periods);
  const latest = (u: string, mid: string) => valueOf(u, mid, last);

  const visits = sum(['HOSP'], 'hosp_visitors_visit');
  const admits = sum(['W5', 'W6', 'NS'], 'new_admit');
  const erLast = latest('ER', 'service_person');
  const erAdmitLast = latest('ER', 'er_admit_specialty');
  const wardBedDays = sum(['W5', 'W6', 'NS', 'W4'], 'ward_bed_days');
  const icuBedDays = sum(['ICU'], 'icu_bed_days');
  const bedDays = wardBedDays.total + icuBedDays.total;
  const ktSessions = sum(['KT'], 'kt_sessions');
  const revisitLast = latest('OPD2', 'revisit_24h');
  const opd2LastValue = latest('OPD2', 'service_person');
  const revisitRate =
    revisitLast !== null && opd2LastValue ? (revisitLast / opd2LastValue) * 100 : null;
  const erRateLast =
    erAdmitLast !== null && erLast ? (erAdmitLast / erLast) * 100 : null;
  const inpLast = latest('HOSP', 'hosp_inpatients');
  const inpDeltaMo = deltaFor('hosp_inpatients', ['HOSP'], [last], 'sum');

  const visitsDelta = deltaFor('hosp_visitors_visit', ['HOSP'], periods, 'sum');

  const tiles: {
    id: string;
    icon: IconName;
    tone: Tone;
    label: string;
    value: string;
    unit: string;
    metricId: string;
    unitId: string;
    note?: string;
    delta?: { pct: number; label: string } | null;
  }[] = [
    {
      id: 'visits',
      icon: 'users',
      tone: 'blue',
      label: 'ผู้รับบริการทั้งหมด',
      value: nf(visits.total),
      unit: 'ครั้ง',
      metricId: 'hosp_visitors_visit',
      unitId: 'HOSP',
      note: `จาก ${periods.length} เดือน · ภาพรวมโรงพยาบาล`,
      delta: visitsDelta
        ? { pct: visitsDelta.pct, label: `เทียบปี ${Number(visitsDelta.baseYear.slice(0, 4)) + 543}` }
        : null,
    },
    {
      id: 'inpatients',
      icon: 'bed',
      tone: 'cyan',
      label: 'ผู้ป่วยใน',
      value: nf(inpLast),
      unit: 'คน',
      metricId: 'hosp_inpatients',
      unitId: 'HOSP',
      note: `${periodLabel(last)} · ไม่รวมข้ามเดือน`,
      delta: inpDeltaMo
        ? { pct: inpDeltaMo.pct, label: `เทียบเดือน ${periodLabel(inpDeltaMo.baseYear)}` }
        : null,
    },
    {
      id: 'er',
      icon: 'ambulance',
      tone: 'red',
      label: 'ผู้ป่วยฉุกเฉิน ER',
      value: nf(erLast),
      unit: 'คน',
      metricId: 'service_person',
      unitId: 'ER',
      note: `${periodLabel(last)} · รับไว้รักษา ${nf(erAdmitLast)} คน`,
    },
    {
      id: 'admit',
      icon: 'enter',
      tone: 'green',
      label: 'รับใหม่ในหอผู้ป่วย',
      value: nf(admits.total),
      unit: 'ครั้ง',
      metricId: 'new_admit',
      unitId: 'ALL',
      note: 'NS, W.5, W.6',
    },
    {
      id: 'beddays',
      icon: 'clock',
      tone: 'violet',
      label: 'วันนอนรวม',
      value: nf(bedDays),
      unit: 'วัน',
      metricId: 'ward_bed_days',
      unitId: 'ALL',
      note: 'NS, W.4, W.5, W.6, ICU',
    },
    {
      id: 'kt',
      icon: 'drop',
      tone: 'cyan',
      label: 'ไตเทียม',
      value: nf(ktSessions.total),
      unit: 'ครั้ง',
      metricId: 'kt_sessions',
      unitId: 'KT',
      note: 'ฟอกเลือด / รับบริการ',
    },
    {
      id: 'errate',
      icon: 'percent',
      tone: 'orange',
      label: 'อัตรารับ ER เข้ารักษา',
      value: erRateLast === null ? '—' : nf(erRateLast, 1),
      unit: '%',
      metricId: 'er_admit_specialty',
      unitId: 'ER',
      note: `${periodLabel(last)} · Admit ÷ ผู้ป่วย ER`,
    },
    {
      id: 'revisit',
      icon: 'chart',
      tone: 'blue',
      label: 'Revisit 24 ชม. (OPD 2)',
      value: revisitRate === null ? '—' : nf(revisitRate, 2),
      unit: '%',
      metricId: 'revisit_24h',
      unitId: 'OPD2',
      note: `${nf(revisitLast)} ครั้ง ÷ ${nf(opd2LastValue)} คน · ต.ค.`,
    },
  ];

  const deptItems = DEPT_UNITS.map((d) => ({
    id: d.unit,
    label: d.label,
    value: cell(d.unit, d.metric, last)?.[3] ?? 0,
  })).filter((d) => d.value > 0);

  const opd1 = latest('OPD1', 'service_person');
  const opd2Last = latest('OPD2', 'service_person');
  const opd1Admit = latest('OPD1', 'opd1_admit_specialty');
  const opdClinics = [
    { id: 'opd2_gi', label: 'อายุรกรรมทางเดินอาหาร', value: latest('OPD2', 'opd2_gi') ?? 0 },
    { id: 'opd2_pediatric', label: 'กุมารเวชกรรม', value: latest('OPD2', 'opd2_pediatric') ?? 0 },
    { id: 'opd2_surgery', label: 'ศัลยกรรม', value: latest('OPD2', 'opd2_surgery') ?? 0 },
  ];

  const bedShare = [
    { label: 'W.5', value: sum(['W5'], 'ward_bed_days').total, color: '#0f766e' },
    { label: 'W.6', value: sum(['W6'], 'ward_bed_days').total, color: '#5eead4' },
    { label: 'NS', value: sum(['NS'], 'ward_bed_days').total, color: '#16a34a' },
    { label: 'ICU', value: icuBedDays.total, color: '#0d9488' },
    { label: 'W.4', value: sum(['W4'], 'ward_bed_days').total, color: '#94a3b8' },
  ].filter((b) => b.value > 0);
  const bedTotal = bedShare.reduce((a, b) => a + b.value, 0) || 1;
  let acc = 0;
  const donutStops = bedShare
    .map((b) => {
      const fromPct = (acc / bedTotal) * 100;
      acc += b.value;
      const toPct = (acc / bedTotal) * 100;
      return `${b.color} ${fromPct}% ${toPct}%`;
    })
    .join(', ');

  const ipdDischarges = sum(['W5', 'W6', 'NS'], 'discharge').total;
  const ipdAlos = ipdDischarges ? (wardBedDays.total - sum(['W4'], 'ward_bed_days').total) / ipdDischarges : null;

  const wardCompare = [
    { id: 'W5', label: 'W.5', metric: 'new_admit', admit: sum(['W5'], 'new_admit').total, discharge: sum(['W5'], 'discharge') },
    { id: 'W6', label: 'W.6', metric: 'new_admit', admit: sum(['W6'], 'new_admit').total, discharge: sum(['W6'], 'discharge') },
    { id: 'NS', label: 'NS', metric: 'new_admit', admit: sum(['NS'], 'new_admit').total, discharge: sum(['NS'], 'discharge') },
    { id: 'ICU', label: 'ICU', metric: 'icu_patients_total', admit: sum(['ICU'], 'icu_patients_total').total, discharge: sum(['ICU'], 'icu_discharge') },
  ].map((w) => ({ ...w, discharge: w.discharge.present ? w.discharge.total : null }));

  const bedStackDefs = [
    { label: 'W.5', color: '#0f766e', unit: 'W5', metric: 'ward_bed_days' },
    { label: 'W.6', color: '#5eead4', unit: 'W6', metric: 'ward_bed_days' },
    { label: 'NS', color: '#16a34a', unit: 'NS', metric: 'ward_bed_days' },
    { label: 'ICU', color: '#0d9488', unit: 'ICU', metric: 'icu_bed_days' },
    { label: 'W.4', color: '#94a3b8', unit: 'W4', metric: 'ward_bed_days' },
  ];
  const bedStackSeries = bedStackDefs.map((s) => ({
    label: s.label,
    color: s.color,
    points: periods.map((p) => cell(s.unit, s.metric, p)?.[3] ?? null),
  }));

  const heatRows = [
    { id: 'W5', label: 'W.5', metric: 'ward_bed_days' },
    { id: 'W6', label: 'W.6', metric: 'ward_bed_days' },
    { id: 'NS', label: 'NS', metric: 'ward_bed_days' },
    { id: 'ICU', label: 'ICU', metric: 'icu_bed_days' },
    { id: 'W4', label: 'W.4', metric: 'ward_bed_days' },
  ];

  const opd1AdmitRate = opd1Admit !== null && opd1 ? (opd1Admit / opd1) * 100 : null;
  const icuShare = bedDays ? (icuBedDays.total / bedDays) * 100 : null;
  const gaugeItems = [
    { id: 'er', label: 'ER admit rate', value: erRateLast, note: 'รับไว้รักษา ÷ ผู้ป่วย ER', color: '#115e59', onClick: openTable('ER', 'er_admit_specialty') },
    { id: 'opd1', label: 'OPD 1 admit rate', value: opd1AdmitRate, note: 'Admit ÷ ผู้ป่วย OPD 1', color: '#0f766e', onClick: openTable('OPD1', 'opd1_admit_specialty') },
    { id: 'icu', label: 'สัดส่วนวันนอน ICU', value: icuShare, note: 'ICU ÷ วันนอนรวม', color: '#5eead4', onClick: openTable('ICU', 'icu_bed_days') },
  ];

  // ช่องข้อมูล ICU ที่มีค่าเดือนแรกแต่ขาดเดือนท้ายของช่วง (ใช้ของจริง = ขาด ต.ค.)
  const icuMissing = DATA.metrics.filter(
    (m) => m.id.startsWith('icu_') && valueOf('ICU', m.id, META.coverageStart) !== null
      && valueOf('ICU', m.id, META.coverageEnd) === null,
  ).length;
  const wardTotals = (unitId: string) => {
    const admissions = sum([unitId], 'new_admit').total;
    const discharges = sum([unitId], 'discharge').total;
    return { admissions, discharges, short: discharges < admissions * 0.95 };
  };
  const w5Totals = wardTotals('W5');
  const w6Totals = wardTotals('W6');

  const wardRows = [
    {
      unit: 'W.4',
      unitId: 'W4',
      metric: 'w4_patients',
      admissions: sum(['W4'], 'w4_patients').total,
      discharges: null as number | null,
      bedDays: sum(['W4'], 'ward_bed_days').total,
      status: 'ไม่มีข้อมูลจำหน่าย',
      tone: 'info',
    },
    {
      unit: 'W.5',
      unitId: 'W5',
      metric: 'new_admit',
      admissions: w5Totals.admissions,
      discharges: w5Totals.discharges,
      bedDays: sum(['W5'], 'ward_bed_days').total,
      status: w5Totals.short ? 'จำหน่ายไม่ครบ' : 'ปกติ',
      tone: w5Totals.short ? 'amber' : 'green',
    },
    {
      unit: 'W.6',
      unitId: 'W6',
      metric: 'new_admit',
      admissions: w6Totals.admissions,
      discharges: w6Totals.discharges,
      bedDays: sum(['W6'], 'ward_bed_days').total,
      status: w6Totals.short ? 'จำหน่ายไม่ครบ' : 'ปกติ',
      tone: w6Totals.short ? 'amber' : 'green',
    },
    {
      unit: 'NS',
      unitId: 'NS',
      metric: 'new_admit',
      admissions: sum(['NS'], 'new_admit').total,
      discharges: sum(['NS'], 'discharge').total,
      bedDays: sum(['NS'], 'ward_bed_days').total,
      status: 'ปกติ',
      tone: 'green',
    },
    {
      unit: 'ICU',
      unitId: 'ICU',
      metric: 'icu_patients_total',
      admissions: sum(['ICU'], 'icu_patients_total').total,
      discharges: sum(['ICU'], 'icu_discharge').total,
      bedDays: icuBedDays.total,
      status: icuMissing ? 'ข้อมูลไม่ครบ' : 'ปกติ',
      tone: icuMissing ? 'amber' : 'green',
    },
    {
      unit: 'LR',
      unitId: 'LR',
      metric: 'lr_deliveries',
      admissions: sum(['LR'], 'lr_deliveries').total,
      discharges: null,
      bedDays: null,
      status: 'นับมารดา',
      tone: 'info',
    },
  ];

  const qualityValues = EVENT_DEFS.flatMap((e) =>
    periods.map((p) => cell(e.unit, e.metric, p)?.[3]).filter((v): v is number => v !== null && v !== undefined),
  );
  const qualityMetric = METRIC_MAP.get('icu_ir')!;
  const qualityShown = aggregateDisplay(qualityMetric, qualityValues, threshold);
  const qualityHidden = !canViewMetric(role, qualityMetric);

  const errAdmissions = [
    { id: 'obgyn', label: 'สูติ-นรีเวช', value: latest('ER', 'er_obgyn') ?? 0 },
    { id: 'surgery', label: 'ศัลยกรรม', value: latest('ER', 'er_surgery') ?? 0 },
    { id: 'medicine', label: 'อายุรกรรม', value: latest('ER', 'er_medicine') ?? 0 },
    { id: 'pediatric', label: 'กุมารเวชกรรม', value: latest('ER', 'er_pediatric') ?? 0 },
    { id: 'accident', label: 'อุบัติเหตุ', value: latest('ER', 'er_accident') ?? 0 },
  ].filter((d) => d.value > 0);
  const erSubTotal = errAdmissions.reduce((a, d) => a + d.value, 0);

  const unresolvedHigh = blockingUnresolved(registry, 'high').length;
  const w4Check = QUALITY.checks.find((c) => c.id === 'ward4-conflict');
  const w4Item = w4Check?.items[0];
  const icuJul = valueOf('ICU', 'ward_bed_days', '2026-07');
  const zeroDischarge = (unitId2: string) =>
    periods.filter((p) => valueOf(unitId2, 'discharge', p) === 0 && (valueOf(unitId2, 'new_admit', p) ?? 0) > 0).length;
  const satValues = periods.map((p) => valueOf('OPD2', 'satisfaction', p)).filter((v): v is number => v !== null);
  const satMixed = satValues.some((v) => v <= 1) && satValues.some((v) => v > 1);
  const satLast = valueOf('OPD2', 'satisfaction', last);
  const pendingMonths = MONTHLY_2026.filter((p) => p > META.coverageEnd);
  const pendingLabel = pendingMonths.length
    ? `${periodShort(pendingMonths[0])}–${periodShort(pendingMonths[pendingMonths.length - 1])}`
    : '';
  const rateValues = everyRateComputable(periods);
  const missingRates = rateValues.filter((r) => r.value === null);
  const rateMissing = missingRates.length;

  const alerts: { tone: string; title: string; detail: string; action: string }[] = [
    {
      tone: unresolvedHigh ? 'red' : 'green',
      title: unresolvedHigh ? 'รายการขัดแย้งที่บล็อกการเผยแพร่' : 'ไม่มีรายการขัดแย้งที่บล็อกการเผยแพร่',
      detail: unresolvedHigh ? `${nf(unresolvedHigh)} รายการสำคัญ` : 'ค่าที่เผยแพร่ผ่านการตรวจแล้ว',
      action: unresolvedHigh ? 'ยืนยันที่หน้าคุณภาพข้อมูล' : 'ดูข้อสังเกตได้ที่หน้าคุณภาพข้อมูล',
    },
    ...(w4Item
      ? [{
          tone: 'info',
          title: 'W.4: ยอดรับใหม่กับจำนวนผู้ป่วยคนละนิยาม',
          detail: `${w4Item[2]} = ${w4Item[3]} (ยอดรวมแผนก) กับ ${w4Item[4]} (ชีตวันนอน)`,
          action: 'ไม่นำมาเปรียบเทียบกัน — ดูรายละเอียดที่หน้าคุณภาพข้อมูล',
        }]
      : []),
    ...(icuJul !== null && Math.abs(icuJul - Math.round(icuJul)) > 0.001
      ? [{
          tone: 'amber',
          title: 'ICU วันนอนมีค่าทศนิยม',
          detail: `ก.ค. = ${nf(icuJul, 2)} วัน (ควรเป็นจำนวนเต็ม)`,
          action: 'ตรวจการกรอกช่องวัน',
        }]
      : []),
    ...(zeroDischarge('W5') + zeroDischarge('W6') > 0
      ? [{
          tone: 'amber',
          title: 'ผู้ป่วยจำหน่ายเป็นศูนย์ต่อเนื่อง',
          detail: `W.5 ${zeroDischarge('W5')} เดือน · W.6 ${zeroDischarge('W6')} เดือน`,
          action: 'ไม่ตีความเป็นศูนย์จริง',
        }]
      : []),
    ...(icuMissing
      ? [{
          tone: 'amber',
          title: 'ICU ขาดข้อมูลบางรายการ',
          detail: `${icuMissing} รายการไม่มีค่าใน ${periodLabel(META.coverageEnd)}`,
          action: 'ติดตามข้อมูลเพิ่มเติม',
        }]
      : []),
    ...(satMixed
      ? [{
          tone: 'amber',
          title: 'ความพึงพอใจ/ผลิตภาพ หน่วยปน',
          detail: 'สัดส่วน (0–1) กับร้อยละ (0–100) ในตัวชี้วัดเดียว',
          action: 'รออนุมัติหน่วย',
        }]
      : []),
    ...(rateMissing
      ? [{
          tone: 'amber',
          title: 'อัตราที่คำนวณไม่ได้ในช่วงนี้',
          detail: `${missingRates.map((r) => r.def.label).join(', ')} (${rateMissing} จาก ${rateValues.length} อัตรา)`,
          action: 'ตัวหารเป็น 0 หรือไม่มีข้อมูล — ไม่ใช่ค่าที่กรอกผิด',
        }]
      : []),
    ...(pendingMonths.length
      ? [{
          tone: 'info',
          title: `${pendingLabel} ยังไม่ส่ง`,
          detail: `ข้อมูลมีถึง ${periodLabel(META.coverageEnd)}`,
          action: 'แสดงเป็น “รอส่ง” ไม่ใช่ศูนย์',
        }]
      : []),
    {
      tone: 'info',
      title: 'ยังไม่มีข้อมูลเวลารอ / บุคลากร / การเงิน',
      detail: 'ต้องเพิ่มแหล่งข้อมูลหรือแบบฟอร์มบันทึก',
      action: 'อยู่ในแผนระยะถัดไป',
    },
  ];

  const sourceRows = DATA.sources.map((s, i) => ({
    ...s,
    rows: DATA.rows.filter((r) => r[5] === i).length,
  }));
  const primarySources = sourceRows.filter((s) => s.role === 'primary');
  const referenceSources = sourceRows.filter((s) => s.role === 'reference');

  const rows = useMemo(() => {
    const units = unitFilter.length ? unitFilter : unitsWithMetric(metric.id);
    const out: {
      key: string;
      period: string;
      unitId: string;
      value: number | null;
      status: Status;
      source: string;
    }[] = [];
    for (const u of units) {
      for (const p of periods) {
        const row = cell(u, metric.id, p);
        out.push({
          key: `${u}|${p}`,
          period: p,
          unitId: u,
          value: row ? row[3] : null,
          status: row ? row[4] : 'awaiting',
          source: row ? DATA.sources[row[5]].sheet : '—',
        });
      }
    }
    return out.sort((a, b) => (a.period === b.period ? a.unitId.localeCompare(b.unitId) : a.period.localeCompare(b.period)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [metric.id, periods, unitFilter, registry]);

  const trend = useMemo(() => {
    const primary = periods.map((p) => {
      const row = cell(unitId, metric.id, p);
      return { period: p, value: row ? row[3] : null, status: (row ? row[4] : 'awaiting') as Status };
    });
    const series: TrendSeries[] = [{ label: `พ.ศ. ${Number(periods[0].slice(0, 4)) + 543}`, points: primary }];
    if (compare) {
      const prevPeriods = periods.map((p) => shiftPeriod(p, -12));
      if (prevPeriods.some((p) => cell(unitId, metric.id, p))) {
        series.push({
          label: `พ.ศ. ${Number(prevPeriods[0].slice(0, 4)) + 543}`,
          points: primary.map((pt, i) => {
            const row = cell(unitId, metric.id, prevPeriods[i]);
            return { period: pt.period, value: row ? row[3] : null, status: (row ? row[4] : 'awaiting') as Status };
          }),
          dashed: true,
        });
      }
    }
    return series;
    // registry: ค่าปกปิดของข้อมูลกลางเปลี่ยนตามการยืนยัน ต้องคำนวณใหม่
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unitId, metric.id, periods, compare, registry]);

  const yoy = useMemo(() => {
    const prev = periods.map((p) => shiftPeriod(p, -12));
    const current = periods.map((p) => cell(unitId, metric.id, p)?.[3] ?? null);
    const previous = prev.map((p) => cell(unitId, metric.id, p)?.[3] ?? null);
    return { prev, current, previous, available: previous.some((v) => v !== null) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unitId, metric.id, periods, registry]);

  const selectedRow = selectedPeriod
    ? rows.find((r) => r.period === selectedPeriod && r.unitId === unitId) ?? rows.find((r) => r.period === selectedPeriod)
    : undefined;

  const effectiveUnit = (id: string) => DATA.units.find((u) => u.id === id) ?? DATA.units[0];

  const handleUnitChange = (id: string) => {
    setUnitId(id);
    setSelectedPeriod(null);
    const allowed = metricsForUnit(id, role);
    const filtered = category === 'all' ? allowed : allowed.filter((m) => m.category === category);
    if (!filtered.some((m) => m.id === metricId)) {
      setMetricId((filtered[0] ?? allowed[0] ?? DATA.metrics[0]).id);
    }
  };

  const copyView = async () => {
    const ok = await copyText(window.location.href);
    setViewCopied(ok);
    window.setTimeout(() => setViewCopied(null), 1800);
  };

  const exportCsv = () => {
    const metaLines = [
      `รายงาน: ${metric.name}`,
      `โรงพยาบาล: ${META.hospital} · ${META.department}`,
      `ช่วงเวลา: ${periodLabel(from)} – ${periodLabel(to)}`,
      `หน่วยงาน: ${unitFilter.length ? unitFilter.map((u) => effectiveUnit(u).short).join(', ') : 'ทุกหน่วยงานที่มีข้อมูล'}`,
      `ตัวกรอง: หมวด ${category === 'all' ? 'ทั้งหมด' : categoryLabel(category)}`,
      `รุ่นข้อมูล: ${META.dataVersion} · นำเข้า ${META.importedAt} · ไฟล์ ${META.sourceFile}`,
      `ผู้ส่งออก: ${roleLabel} · ${nowLabel()}`,
      `สิทธิ์การใช้งาน: ${roleLabel} · เกณฑ์ปกปิดค่าน้อย N = ${threshold}`,
      'หมายเหตุ: ค่าที่น้อยกว่าเกณฑ์ปกปิดแสดงเป็น <N และค่าที่ไม่มีข้อมูลไม่ถูกตีความเป็นศูนย์',
    ];
    downloadCsv(
      `nursing-${metric.id}-${from}_${to}.csv`,
      toCsvWithMeta(
        metaLines,
        ['ช่วงเวลา', 'หน่วยงาน', 'ตัวชี้วัด', 'ค่า', 'หน่วย', 'สถานะ', 'แหล่งข้อมูล'],
        rows.map((r) => [
          periodLabel(r.period),
          effectiveUnit(r.unitId).short,
          metric.name,
          display(metric, r.value, r.status, threshold).text,
          metric.unit,
          statusLabel(r.status),
          r.source,
        ]),
      ),
    );
  };

  return (
    <div className="page">
      <div className="print-head">
        <strong>{META.hospital} · {META.department}</strong>
        <span>{metric.name} · {periodLabel(from)}–{periodLabel(to)} · {unit.name}</span>
        <span>{META.dataVersion} · นำเข้า {dateLabel(META.importedAt)} · ผู้ใช้ {roleLabel} · พิมพ์เมื่อ {nowLabel()}</span>
      </div>

      <header className="hero">
        <div className="hero-top">
          <div className="hero-brand">
            <div className="hero-logo">
              <Icon name="building" size={26} />
            </div>
            <div>
              <div className="hero-en">
                HOSPITAL <span>MANAGEMENT DASHBOARD</span>
              </div>
              <div className="hero-th">แดชบอร์ดบริหารจัดการโรงพยาบาล</div>
            </div>
          </div>
          <div className="hero-side">
            <div className="hero-meta">
              <Icon name="calendar" size={14} /> {periodLabel(from)} – {periodLabel(to)}
            </div>
            <div className="hero-meta">
              <Icon name="building" size={14} /> {META.department} · ข้อมูลรวม ไม่มีข้อมูลรายบุคคล
            </div>
            <div className="hero-version">
              {META.dataVersion} · อัปเดต {dateLabel(META.importedAt)}
            </div>
          </div>
        </div>
      </header>

      <div className="dash-toolbar no-print">
        <div className="filters inline">
          <label className="field">
            <span>ตั้งแต่</span>
            <select value={from} onChange={(e) => { setFrom(e.target.value); if (e.target.value > to) setTo(e.target.value); }}>
              {MONTHLY_2026.map((p) => <option key={p} value={p}>{periodLabel(p)}</option>)}
            </select>
          </label>
          <label className="field">
            <span>ถึง</span>
            <select value={to} onChange={(e) => { setTo(e.target.value); if (e.target.value < from) setFrom(e.target.value); }}>
              {MONTHLY_2026.map((p) => <option key={p} value={p}>{periodLabel(p)}</option>)}
            </select>
          </label>
          <label className="field">
            <span>หมวด</span>
            <select
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                if (e.target.value !== 'all' && metric.category !== e.target.value) {
                  const next = metricsForUnit(unitId, role).find((m) => m.category === e.target.value);
                  if (next) setMetricId(next.id);
                }
              }}
            >
              <option value="all">ทุกหมวด</option>
              {Object.entries(DATA.categories)
                .filter(([id]) => id !== 'quality' || role === 'data')
                .map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
          <div className="field grow">
            <span>หน่วยงาน (กรองตาราง)</span>
            <div className="chips">
              <button type="button" className={`chip${unitFilter.length === 0 ? ' active' : ''}`} onClick={() => setUnitFilter([])}>
                ทุกหน่วยงาน
              </button>
              {DATA.units.filter((u) => u.id !== 'HOSP').map((u) => (
                <button
                  key={u.id}
                  type="button"
                  className={`chip${unitFilter.includes(u.id) ? ' active' : ''}`}
                  onClick={() => setUnitFilter((prev) => (prev.includes(u.id) ? prev.filter((x) => x !== u.id) : [...prev, u.id]))}
                  aria-pressed={unitFilter.includes(u.id)}
                >
                  {u.short}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="page-actions">
          <button type="button" className="btn" onClick={togglePresenting}>
            {presenting ? 'ออกจากโหมดนำเสนอ' : 'โหมดนำเสนอ'}
          </button>
          <button type="button" className="btn" onClick={copyView}>
            {viewCopied === null ? 'คัดลอกลิงก์มุมมอง' : viewCopied ? 'คัดลอกลิงก์แล้ว' : 'คัดลอกไม่สำเร็จ'}
          </button>
          <button type="button" className="btn" onClick={() => window.print()} title="เปิดหน้าต่างพิมพ์ — เลือก “บันทึกเป็น PDF” เพื่อส่งออก">พิมพ์ / บันทึก PDF</button>
          <button type="button" className="btn primary" onClick={exportCsv}>ส่งออก CSV</button>
        </div>
      </div>

      {related.length ? (
        <div className="notice warn">
          <strong>มีข้อมูลที่ยังรอการยืนยัน {related.length} รายการในตัวชี้วัด/หน่วยงานนี้</strong>
          <span>ค่าที่ขัดแย้งระหว่างชีตต้องได้รับการยืนยันที่หน้า “คุณภาพข้อมูล” ก่อนนำไปเผยแพร่ · ตัวอย่าง: {related[0].checkTitle}</span>
        </div>
      ) : null}
      {metric.status === 'pending' ? (
        <div className="notice warn">
          <strong>นิยามยังรอตรวจสอบ:</strong> {metric.name} — {metric.definition}
        </div>
      ) : null}
      {unitId === 'W4' ? (
        <div className="notice warn">
          <strong>การเปลี่ยนแปลงหน่วยงาน:</strong> W.4 เปิดบริการ มิ.ย. 2569 ข้อมูลก่อนหน้าเป็น “ไม่เกี่ยวข้อง” ไม่ใช่ศูนย์
        </div>
      ) : null}

      <div className="view-bar no-print" role="tablist" aria-label="มุมมองแดชบอร์ด">
        {VIEWS.map((v) => (
          <button
            key={v.id}
            type="button"
            role="tab"
            aria-selected={view === v.id}
            className={`view-tab${view === v.id ? ' active' : ''}`}
            title={v.hint}
            onClick={() => setView(v.id)}
          >
            {v.label}
          </button>
        ))}
        <span className="view-attention">
          {alerts.filter((a) => a.tone === 'red' || a.tone === 'amber').length} รายการต้องตรวจ
        </span>
        <span className="view-hint">{VIEWS.find((v) => v.id === view)?.hint}</span>
      </div>

      <div className="dash-grid">
        <Part views={['exec', 'ops']} view={view}>
        <KpiPanel
          tiles={tiles}
          periodCount={periods.length}
          roleLabel={roleLabel}
          onOpen={(unitId, metricId) => setDataQuery({ unitId, metricId, period: last })}
        />
        </Part>

        <Part views={['exec', 'ops']} view={view}>
        <TrendPanel
          role={role}
          metric={metric}
          unit={unit}
          metricOptions={visibleUnitMetricOptions}
          metricId={metricId}
          unitId={unitId}
          compare={compare}
          trend={trend}
          periods={periods}
          selectedPeriod={selectedPeriod}
          selectedRow={selectedRow}
          threshold={threshold}
          onMetricChange={(id) => { setMetricId(id); setSelectedPeriod(null); }}
          onUnitChange={handleUnitChange}
          onCompareChange={setCompare}
          onSelectPeriod={(p) => { setSelectedPeriod(p); setDataQuery({ unitId, metricId: metric.id, period: p }); }}
          effectiveUnitShort={(id) => effectiveUnit(id).short}
        />
        </Part>

        <Part views={['ops']} view={view}>
        <DeptPanel
          last={last}
          items={deptItems}
          selectedId={unitFilter.length === 1 ? unitFilter[0] : null}
          onSelect={(id) => {
            setUnitFilter([id]);
            const dept = DEPT_UNITS.find((d) => d.unit === id);
            if (dept) setDataQuery({ unitId: id, metricId: dept.metric, period: last });
          }}
        />
        </Part>

        <Part views={['ops']} view={view}>
        <OpdPanel
          last={last}
          opd1={opd1}
          opd2Last={opd2Last}
          opd1Admit={opd1Admit}
          revisitRate={revisitRate}
          clinics={opdClinics}
          onOpen={(unitId, metricId) => setDataQuery({ unitId, metricId, period: last })}
          onClinic={(id) => {
            const clinic = opdClinics.find((c) => c.id === id);
            if (clinic) setDataQuery({ unitId: 'OPD2', metricId: clinic.id, period: last });
          }}
        />
        </Part>

        <Part views={['deep']} view={view}>
        <IpdPanel
          bedDays={bedDays}
          bedShare={bedShare}
          bedTotal={bedTotal}
          donutStops={donutStops}
          ipdAlos={ipdAlos}
        />
        </Part>

        <Part views={['ops']} view={view}>
        <ErPanel
          period={last}
          erLast={erLast}
          erAdmitLast={erAdmitLast}
          erRateLast={erRateLast}
          errAdmissions={errAdmissions}
          erSubTotal={erSubTotal}
          onOpen={(metricId) => setDataQuery({ unitId: 'ER', metricId, period: last })}
        />
        </Part>

        <Part views={['ops', 'deep']} view={view}>
        <WardPanel rows={wardRows} onOpen={(r) => pickWard(r.unitId, r.unit, r.metric)} />
        </Part>

        <Part views={['deep']} view={view}>
        <YoyPanel
          periods={periods}
          current={yoy.current}
          previous={yoy.previous}
          prevFirst={yoy.prev[0]}
          available={yoy.available}
          metricShort={metric.short}
          unitShort={unit.short}
          metricName={metric.name}
          selectedPeriod={selectedPeriod}
          onSelect={(p) => {
            setSelectedPeriod(p);
            setDataQuery({ unitId, metricId: metric.id, period: p });
          }}
        />
        </Part>

        <Part views={['deep']} view={view}>
        <AdmissionPanel
          wardCompare={wardCompare}
          onSelect={(id) => {
            const w = wardCompare.find((x) => x.id === id);
            if (w) pickWard(w.id, w.label, w.metric);
          }}
        />
        </Part>

        <Part views={['deep']} view={view}>
        <BedCompositionPanel
          periods={periods}
          series={bedStackSeries}
          selectedPeriod={selectedPeriod}
          onSelect={(p) => {
            setSelectedPeriod(p);
            setDataQuery({ unitId: 'W5', metricId: 'ward_bed_days', period: p });
          }}
        />
        </Part>

        <Part views={['deep']} view={view}>
        <HeatmapPanel
          rows={heatRows.map((r) => ({ id: r.id, label: r.label }))}
          periods={periods}
          valueFor={(rowId, period) => {
            const row = heatRows.find((r) => r.id === rowId);
            return row ? cell(row.id, row.metric, period)?.[3] ?? null : null;
          }}
          onSelect={(rowId, period) => {
            const row = heatRows.find((r) => r.id === rowId);
            if (row) setDataQuery({ unitId: row.id, metricId: row.metric, period });
          }}
        />
        </Part>

        <Part views={['exec']} view={view}>
        <GaugePanel last={last} items={gaugeItems} />
        </Part>

        <Part views={['risk']} view={view}>
        <RateGroupPanel
          num={18}
          en="DEVICE-ASSOCIATED INFECTION RATES"
          group="icu"
          periods={periods}
          role={role}
          chip="ICU · ต่อวันอุปกรณ์"
          onOpen={(metricId, unitId) => setDataQuery({ unitId, metricId, period: last })}
        />
        </Part>

        <Part views={['deep', 'risk']} view={view}>
        <RateGroupPanel
          num={19}
          en="IPD OUTCOME RATES"
          group="ipd"
          periods={periods}
          role={role}
          width="w5"
          chip="ต่อผู้ป่วยจำหน่าย"
          onOpen={(metricId, unitId) => setDataQuery({ unitId, metricId, period: last })}
        />
        </Part>

        <Part views={['deep']} view={view}>
        <RateGroupPanel
          num={20}
          en="OBSTETRIC & NEWBORN RATES"
          group="ob"
          periods={periods}
          role={role}
          width="w6"
          chip="ห้องคลอด LR"
          onOpen={(metricId, unitId) => setDataQuery({ unitId, metricId, period: last })}
        />
        </Part>

        <Part views={['deep']} view={view}>
        <SeasonalityPanel
          num={21}
          periods={periods}
          unitId={unitId}
          unitShort={unit.short}
          metricId={metric.id}
          metricName={metric.name}
          onSelect={(p) => {
            setSelectedPeriod(p);
            setDataQuery({ unitId, metricId: metric.id, period: p });
          }}
        />
        </Part>

        <Part views={['ops']} view={view}>
        <BedOccupancyPanel num={22} periods={periods} width="w7" />
        </Part>

        <Part views={['risk']} view={view}>
        <QualityPanel
          periods={periods}
          threshold={threshold}
          qualityHidden={qualityHidden}
          qualityShown={qualityShown}
          satLast={satLast}
          onOpen={(unitId, metricId) => setDataQuery({ unitId, metricId, period: last })}
        />
        </Part>

        <Part views={['ops']} view={view}>
        <FinancePanel
          prescriptions={sum(['HOSP'], 'hosp_opd_prescriptions').total}
          cssdPieces={sum(['CSSD'], 'cssd_wash_pieces').total}
          onOpen={(unitId, metricId) => setDataQuery({ unitId, metricId, period: last })}
        />
        </Part>

        <Part views={['exec', 'risk']} view={view}>
        <AlertPanel alerts={alerts} />
        </Part>

        <Part views={['risk']} view={view}>
        <SourcesPanel primarySources={primarySources} referenceSources={referenceSources} />
        </Part>

        <Part views={['deep']} view={view}>
        <DataTablePanel
          metric={metric}
          rows={rows}
          from={from}
          to={to}
          scopeLabel={unitFilter.length ? `กรอง ${unitFilter.map((u) => effectiveUnit(u).short).join(', ')}` : 'ทุกหน่วยงานที่มีข้อมูล'}
          selectedPeriod={selectedPeriod}
          threshold={threshold}
          effectiveUnitShort={(id) => effectiveUnit(id).short}
          onSelectRow={(unitId, period) => { setSelectedPeriod(period); setDataQuery({ unitId, metricId: metric.id, period }); }}
        />
        </Part>
      </div>

      {wardPicker ? (
        <WardMetricPicker
          unitName={wardPicker.unitName}
          period={last}
          options={wardPicker.options}
          onClose={() => setWardPicker(null)}
          onPick={(metricId) => {
            const pick = wardPicker;
            setWardPicker(null);
            setDataQuery({ unitId: pick.unitId, metricId, period: last });
          }}
        />
      ) : null}

      {dataQuery ? (
        <DataTableModal query={dataQuery} role={role} threshold={threshold} onClose={() => setDataQuery(null)} />
      ) : null}
    </div>
  );
}

