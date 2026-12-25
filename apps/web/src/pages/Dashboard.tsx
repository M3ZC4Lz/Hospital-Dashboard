import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { TrendSeries } from '../components/Charts';
import { DataTableModal } from '../components/DataTableModal';
import { copyText, readTableQuery } from '../lib/tableQuery';
import type { DataQuery } from '../lib/tableQuery';
import type { IconName } from '../components/Icons';
import { Icon } from '../components/Icons';
import { QUALITY, blockingUnresolved, relatedUnresolved, useConflictRegistry } from '../lib/conflicts';
import {
  ALL_PERIODS,
  DATA,
  META,
  METRIC_MAP,
  MONTHLY_2026,
  ROLES,
  aggregateDisplay,
  canViewCategory,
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
import { AlertPanel } from '../components/AlertPanel';
import { AdmissionPanel, BedCompositionPanel, HeatmapPanel } from '../components/WardCompareBedPanels';
import { OpdPanel } from '../components/OpdPanel';
import { IpdPanel } from '../components/IpdPanel';
import { YoyPanel } from '../components/YoyPanel';
import { KpiPanel } from '../components/KpiPanel';
import { DEPT_UNITS, EVENT_DEFS, deltaFor, readDashboardView } from '../lib/dashboardView';
import { calendarYearRange, fiscalYearRange, thaiFiscalYearOf } from '../lib/fiscalYear';
import { SeasonalityPanel } from '../components/AnalysisPanels';
import { SmallMultiplesPanel } from '../components/SmallMultiplesPanel';
import { everyRateComputable } from '../lib/rates';

interface Props {
  role: RoleId;
  presenting: boolean;
  togglePresenting: () => void;
  onNavigatePage?: (page: 'quality') => void;
}

type Tone = 'blue' | 'cyan' | 'green' | 'orange' | 'violet' | 'red';

type ViewId = 'exec' | 'deep' | 'risk';

const VIEWS: { id: ViewId; label: string }[] = [
  { id: 'exec', label: 'ภาพรวม' },
  { id: 'deep', label: 'เจาะลึก' },
  { id: 'risk', label: 'คุณภาพและความเสี่ยง' },
];

function readView(): ViewId {
  const v = new URLSearchParams(window.location.search).get('view');
  // ลิงก์เดิมที่ใช้ view=ops หรือ view=all ยังเปิดได้ โดยแสดงเป็นมุมมองเจาะลึก
  if (v === 'ops' || v === 'all') return 'deep';
  return VIEWS.some((x) => x.id === v) ? (v as ViewId) : 'exec';
}

function Part({ children }: { views: ViewId[]; view: ViewId; children: ReactNode }) {
  return <div className="dash-part">{children}</div>;
}

export default function Dashboard({ role, presenting, togglePresenting, onNavigatePage }: Props) {
  const initialView = useMemo(readDashboardView, []);
  const initialSelection = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.has('unit') || !initialView.unitFilter.length) return initialView.unitId;
    return initialView.unitFilter[0];
  }, [initialView]);
  const [view] = useState<ViewId>(readView);
  const [from, setFrom] = useState(initialView.from);
  const [to, setTo] = useState(initialView.to);
  const [metricId, setMetricId] = useState(() => {
    if (initialSelection === initialView.unitId) return initialView.metricId;
    const allowed = metricsForUnit(initialSelection, role);
    return allowed.some((m) => m.id === initialView.metricId)
      ? initialView.metricId
      : allowed[0]?.id ?? initialView.metricId;
  });
  const [unitId, setUnitId] = useState(initialSelection);
  const [category, setCategory] = useState(initialView.category);
  const [unitFilter, setUnitFilter] = useState<string[]>(() =>
    initialSelection === 'HOSP' ? [] : [initialSelection],
  );
  const [viewCopied, setViewCopied] = useState<boolean | null>(null);
  const [selectedPeriod, setSelectedPeriod] = useState<string | null>(null);
  const [dataQuery, setDataQuery] = useState<DataQuery | null>(readTableQuery);
  const [dashHighlight, setDashHighlight] = useState<{ panel: string; key: string } | null>(null);
  const [compare, setCompare] = useState(initialView.compare);
  const [rangeOpen, setRangeOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [draftFrom, setDraftFrom] = useState(initialView.from);
  const [draftTo, setDraftTo] = useState(initialView.to);
  const rangeRef = useRef<HTMLDivElement>(null);
  const rangeBtnRef = useRef<HTMLButtonElement>(null);
  const prevRangeOpen = useRef(rangeOpen);
  const menuRef = useRef<HTMLDivElement>(null);
  const { registry } = useConflictRegistry();

  useEffect(() => {
    if (!rangeOpen && !menuOpen) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (rangeOpen && !rangeRef.current?.contains(target)) setRangeOpen(false);
      if (menuOpen && !menuRef.current?.contains(target)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setRangeOpen(false);
        setMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [rangeOpen, menuOpen]);

  useEffect(() => {
    if (prevRangeOpen.current && !rangeOpen) rangeBtnRef.current?.focus();
    prevRangeOpen.current = rangeOpen;
  }, [rangeOpen]);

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
    url.searchParams.set('view', view);
    window.history.replaceState(null, '', url);
  }, [from, to, metricId, unitId, category, unitFilter, compare, view]);

  const periods = useMemo(() => periodRange(from, to), [from, to]);
  const last = periods[periods.length - 1];
  const openRef = useCallback((panel: string, key: string, query: DataQuery) => {
    setDashHighlight({ panel, key });
    setDataQuery(query);
  }, []);
  const metric = METRIC_MAP.get(metricId) ?? DATA.metrics[0];
  const unit = DATA.units.find((u) => u.id === unitId) ?? DATA.units[0];
  const roleLabel = ROLES.find((r) => r.id === role)?.label ?? role;
  const related = useMemo(
    () => relatedUnresolved(registry, [metric.id], unitId === 'HOSP' ? undefined : [unitId]),
    [registry, metric.id, unitId],
  );

  const unitMetricOptions = useMemo(() => metricsForUnit(unitId, role), [unitId, role]);
  const visibleUnitMetricOptions =
    category === 'all' ? unitMetricOptions : unitMetricOptions.filter((m) => m.category === category);

  useEffect(() => {
    if (!canViewMetric(role, metric)) {
      setUnitId('HOSP');
      setUnitFilter([]);
      setMetricId('hosp_visitors_visit');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role]);

  // คำนวณค่าที่แสดงผลครั้งเดียวต่อช่วงเวลา/หน่วยงาน/สิทธิ์ แล้วใช้ซ้ำทุก render
  const {
    erLast,
    erAdmitLast,
    bedDays,
    revisitRate,
    erRateLast,
    selectedUnitId,
    selectedUnit,
    kpiTiles,
    deptItems,
    opd1,
    opd2Last,
    opd1Admit,
    opdClinics,
    bedShare,
    ipdAlos,
    wardCompare,
    bedStackDefs,
    bedStackSeries,
    allBedItems,
    heatRows,
    firstMissingIcuMetric,
    wardRows,
    qualityShown,
    qualityHidden,
    errAdmissions,
    zeroDischarge,
    satLast,
    alerts,
  } = useMemo(() => {
  const sum = (units: string[], mid: string) => sumCells(units, mid, periods);
  const latest = (u: string, mid: string) => valueOf(u, mid, last);
  const latestCoverage = (u: string, mid: string) => {
    const n = periods.filter((p) => valueOf(u, mid, p) !== null).length;
    return n > 0 && n < periods.length ? `${latestNote} · มีข้อมูล ${n}/${periods.length} เดือน` : latestNote;
  };
  const coverageNote = (units: string[], mid: string) => {
    if (periods.length === 1) return latestNote;
    const n = periods.filter((p) => units.some((u) => valueOf(u, mid, p) !== null)).length;
    return n > 0 && n < periods.length ? `${rangeNote} · ${n}/${periods.length} เดือน` : rangeNote;
  };

  const visits = sum(['HOSP'], 'hosp_visitors_visit');
  const admits = sum(['W5', 'W6', 'NS'], 'new_admit');
  const erLast = latest('ER', 'service_person');
  const erAdmitLast = latest('ER', 'er_admit_specialty');
  const wardBedDays = sum(['W5', 'W6', 'NS', 'W4'], 'ward_bed_days');
  const icuBedDays = sum(['ICU'], 'icu_bed_days');
  const bedDays =
    wardBedDays.present || icuBedDays.present ? wardBedDays.total + icuBedDays.total : null;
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
  const rangeNote =
    periods.length > 1 ? `${periodShort(periods[0])}–${periodShort(last)}` : periodLabel(last);
  const latestNote = periodLabel(last);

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
      value: visits.present ? nf(visits.total) : '—',
      unit: 'ครั้ง',
      metricId: 'hosp_visitors_visit',
      unitId: 'HOSP',
      note: coverageNote(['HOSP'], 'hosp_visitors_visit'),
      delta: visitsDelta
        ? { pct: visitsDelta.pct, label: `เทียบปี ${Number(visitsDelta.baseYear.slice(0, 4)) + 543}` }
        : null,
    },
    {
      id: 'inpatients',
      icon: 'bed',
      tone: 'cyan',
      label: 'ผู้ป่วยใน',
      value: inpLast === null ? '—' : nf(inpLast),
      unit: 'คน',
      metricId: 'hosp_inpatients',
      unitId: 'HOSP',
      note: latestCoverage('HOSP', 'hosp_inpatients'),
      delta: inpDeltaMo
        ? { pct: inpDeltaMo.pct, label: `เทียบเดือน ${periodShort(inpDeltaMo.baseYear)}` }
        : null,
    },
    {
      id: 'er',
      icon: 'ambulance',
      tone: 'red',
      label: 'ผู้ป่วย ER',
      value: erLast === null ? '—' : nf(erLast),
      unit: 'คน',
      metricId: 'service_person',
      unitId: 'ER',
      note: latestCoverage('ER', 'service_person'),
    },
    {
      id: 'admit',
      icon: 'enter',
      tone: 'green',
      label: 'รับใหม่ในหอผู้ป่วย',
      value: admits.present ? nf(admits.total) : '—',
      unit: 'ครั้ง',
      metricId: 'new_admit',
      unitId: 'ALL',
      note: coverageNote(['W5', 'W6', 'NS'], 'new_admit'),
    },
    {
      id: 'beddays',
      icon: 'clock',
      tone: 'violet',
      label: 'วันนอนรวม',
      value: bedDays === null ? '—' : nf(bedDays),
      unit: 'วัน',
      metricId: 'ward_bed_days',
      unitId: 'ALL',
      note: (() => {
        const present = wardBedDays.present + icuBedDays.present;
        const expected = periods.length * 5;
        return `${rangeNote}${present < expected ? ` · มีค่า ${present}/${expected} ช่อง` : ''}`;
      })(),
    },
    {
      id: 'kt',
      icon: 'drop',
      tone: 'cyan',
      label: 'ไตเทียม',
      value: ktSessions.present ? nf(ktSessions.total) : '—',
      unit: 'ครั้ง',
      metricId: 'kt_sessions',
      unitId: 'KT',
      note: coverageNote(['KT'], 'kt_sessions'),
    },
    {
      id: 'errate',
      icon: 'percent',
      tone: 'orange',
      label: 'อัตรารับไว้รักษา ER',
      value: erRateLast === null ? '—' : nf(erRateLast, 1),
      unit: '%',
      metricId: 'er_admit_specialty',
      unitId: 'ER',
      note: latestNote,
    },
    ...(METRIC_MAP.get('revisit_24h') && canViewMetric(role, METRIC_MAP.get('revisit_24h')!)
      ? [
          {
            id: 'revisit',
            icon: 'chart' as IconName,
            tone: 'blue' as Tone,
            label: 'Revisit 24 ชม. (OPD 2)',
            value: revisitRate === null ? '—' : nf(revisitRate, 2),
            unit: '%',
            metricId: 'revisit_24h',
            unitId: 'OPD2',
            note: latestCoverage('OPD2', 'revisit_24h'),
          },
        ]
      : []),
    ];
  const selectedUnitId = unitFilter.length === 1 ? unitFilter[0] : null;
  const selectedUnit = selectedUnitId
    ? DATA.units.find((u) => u.id === selectedUnitId)
    : undefined;
  const unitTileIcons: IconName[] = ['users', 'bed', 'enter', 'clock', 'drop', 'percent', 'chart', 'ambulance'];
  const unitTileTones: Tone[] = ['blue', 'cyan', 'green', 'orange', 'violet', 'red'];
  const unitTiles: typeof tiles = selectedUnitId
    ? metricsForUnit(selectedUnitId, role).slice(0, 8).map((m, i) => {
        const periodRows = periods.map((p) => cell(selectedUnitId, m.id, p));
        const nums = periodRows
          .map((r) => (r && r[3] !== null ? r[3] : null))
          .filter((v): v is number => v !== null);
        const base = {
          id: `unit-${m.id}`,
          icon: unitTileIcons[i % unitTileIcons.length],
          tone: unitTileTones[i % unitTileTones.length],
          label: m.name,
          metricId: m.id,
          unitId: selectedUnitId,
        };
        if (m.agg === 'sum') {
          if (!nums.length) return null;
          const shown = aggregateDisplay(m, nums);
          return {
            ...base,
            value: shown.text,
            unit: m.unit,
            note: nums.length < periods.length ? `${rangeNote} · ${nums.length}/${periods.length} เดือน` : rangeNote,
          };
        }
        const latestRow = periodRows[periodRows.length - 1];
        const value = latestRow && latestRow[3] !== null ? latestRow[3] : null;
        if (value === null) return null;
        const shown = display(m, value, latestRow![4]);
        return {
          ...base,
          value: shown.text,
          unit: m.unit,
          note: latestCoverage(selectedUnitId, m.id),
        };
      }).filter((t): t is NonNullable<typeof t> => t !== null)
    : [];
  const primaryOrder = ['visits', 'admit', 'beddays', 'kt'];
  const kpiTiles = (selectedUnitId ? unitTiles : [...tiles].sort((a, b) => {
    const ai = primaryOrder.indexOf(a.id);
    const bi = primaryOrder.indexOf(b.id);
    return (ai < 0 ? primaryOrder.length : ai) - (bi < 0 ? primaryOrder.length : bi);
  })).filter((t) => t.value !== '—');

  const deptItems = DEPT_UNITS.flatMap((d) => {
    const value = cell(d.unit, d.metric, last)?.[3] ?? null;
    return value === null ? [] : [{ id: d.unit, label: d.label, value }];
  });

  const opd1 = latest('OPD1', 'service_person');
  const opd2Last = latest('OPD2', 'service_person');
  const opd1Admit = latest('OPD1', 'opd1_admit_specialty');
  const opdClinics = [
    { id: 'opd2_gi', label: 'อายุรกรรมทางเดินอาหาร', metric: 'opd2_gi' },
    { id: 'opd2_pediatric', label: 'กุมารเวชกรรม', metric: 'opd2_pediatric' },
    { id: 'opd2_surgery', label: 'ศัลยกรรม', metric: 'opd2_surgery' },
  ].flatMap((c) => {
    const value = latest('OPD2', c.metric);
    return value === null ? [] : [{ id: c.id, label: c.label, value }];
  });

  const bedShare = [
    { id: 'W5', label: 'W.5', value: sum(['W5'], 'ward_bed_days'), color: '#0f766e' },
    { id: 'W6', label: 'W.6', value: sum(['W6'], 'ward_bed_days'), color: '#5eead4' },
    { id: 'NS', label: 'NS', value: sum(['NS'], 'ward_bed_days'), color: '#16a34a' },
    { id: 'ICU', label: 'ICU', value: icuBedDays, color: '#0d9488' },
    { id: 'W4', label: 'W.4', value: sum(['W4'], 'ward_bed_days'), color: '#94a3b8' },
  ]
    .filter((b) => b.value.present > 0)
    .map((b) => ({ id: b.id, label: b.label, value: b.value.total, color: b.color }));

  const ipdDischarges = sum(['W5', 'W6', 'NS'], 'discharge');
  const w4BedDays = sum(['W4'], 'ward_bed_days');
  const ipdAlos =
    ipdDischarges.present > 0 && ipdDischarges.total > 0 && ipdDischarges.missing === 0
      && wardBedDays.present > 0 && w4BedDays.present > 0
      ? (wardBedDays.total - w4BedDays.total) / ipdDischarges.total
      : null;

  const sumOrNull = (s: { total: number; present: number }) => (s.present > 0 ? s.total : null);
  const wardCompare = [
    { id: 'W5', label: 'W.5', metric: 'new_admit', admit: sumOrNull(sum(['W5'], 'new_admit')), discharge: sumOrNull(sum(['W5'], 'discharge')) },
    { id: 'W6', label: 'W.6', metric: 'new_admit', admit: sumOrNull(sum(['W6'], 'new_admit')), discharge: sumOrNull(sum(['W6'], 'discharge')) },
    { id: 'NS', label: 'NS', metric: 'new_admit', admit: sumOrNull(sum(['NS'], 'new_admit')), discharge: sumOrNull(sum(['NS'], 'discharge')) },
    {
      id: 'ICU',
      label: 'ICU',
      metric: 'icu_patients_total',
      admit: periods.length > 1 ? null : sumOrNull(sum(['ICU'], 'icu_patients_total')),
      discharge: sumOrNull(sum(['ICU'], 'icu_discharge')),
    },
  ];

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
  const allBedItems = bedStackDefs.map((d) => ({ unitId: d.unit, metricId: d.metric }));

  const heatRows = [
    { id: 'W5', label: 'W.5', metric: 'ward_bed_days' },
    { id: 'W6', label: 'W.6', metric: 'ward_bed_days' },
    { id: 'NS', label: 'NS', metric: 'ward_bed_days' },
    { id: 'ICU', label: 'ICU', metric: 'icu_bed_days' },
    { id: 'W4', label: 'W.4', metric: 'ward_bed_days' },
  ];

  // ช่องข้อมูล ICU ที่มีค่าเดือนแรกแต่ขาดเดือนท้ายของช่วง (ใช้ของจริง = ขาด ต.ค.)
  const missingIcuMetrics = DATA.metrics.filter(
    (m) => m.id.startsWith('icu_') && valueOf('ICU', m.id, META.coverageStart) !== null
      && valueOf('ICU', m.id, META.coverageEnd) === null,
  );
  const icuMissing = missingIcuMetrics.length;
  const firstMissingIcuMetric = missingIcuMetrics[0]?.id ?? 'icu_bed_days';
  const wardTotals = (unitId: string) => {
    const a = sum([unitId], 'new_admit');
    const d = sum([unitId], 'discharge');
    const complete = a.present > 0 && d.present > 0 && a.missing === 0 && d.missing === 0;
    return {
      admissions: sumOrNull(a),
      discharges: sumOrNull(d),
      complete,
      short: complete && d.total < a.total * 0.95,
    };
  };
  const w5Totals = wardTotals('W5');
  const w6Totals = wardTotals('W6');
  const nsTotals = wardTotals('NS');
  const wardRow = (unit: string, label: string, metric: string, t: ReturnType<typeof wardTotals>) => ({
    unit: label,
    unitId: unit,
    metric,
    admissions: t.admissions,
    discharges: t.discharges,
    bedDays: sumOrNull(sum([unit], 'ward_bed_days')),
    status: !t.complete ? 'ข้อมูลไม่ครบ' : t.short ? 'จำหน่ายไม่ครบ' : 'ปกติ',
    tone: !t.complete ? 'info' : t.short ? 'amber' : 'green',
  });
  const w4Admit = sum(['W4'], 'w4_patients');
  const w4Bed = sum(['W4'], 'ward_bed_days');

  const wardRows = [
    {
      unit: 'W.4',
      unitId: 'W4',
      metric: 'w4_patients',
      admissions: periods.length > 1 ? null : sumOrNull(w4Admit),
      discharges: null as number | null,
      bedDays: sumOrNull(w4Bed),
      status: 'ไม่มีข้อมูลจำหน่าย',
      tone: 'info',
    },
    wardRow('W5', 'W.5', 'new_admit', w5Totals),
    wardRow('W6', 'W.6', 'new_admit', w6Totals),
    wardRow('NS', 'NS', 'new_admit', nsTotals),
    {
      unit: 'ICU',
      unitId: 'ICU',
      metric: 'icu_patients_total',
      admissions: periods.length > 1 ? null : sumOrNull(sum(['ICU'], 'icu_patients_total')),
      discharges: sumOrNull(sum(['ICU'], 'icu_discharge')),
      bedDays: sumOrNull(icuBedDays),
      status: icuMissing ? 'ข้อมูลไม่ครบ' : icuBedDays.present > 0 ? 'ปกติ' : 'ไม่มีข้อมูล',
      tone: icuMissing || icuBedDays.present === 0 ? 'info' : 'green',
    },
    {
      unit: 'LR',
      unitId: 'LR',
      metric: 'lr_deliveries',
      admissions: sumOrNull(sum(['LR'], 'lr_deliveries')),
      discharges: null,
      bedDays: null,
      status: 'นับมารดา',
      tone: 'info',
    },
  ];

  const qualityValues = EVENT_DEFS.flatMap((e) =>
    periods.map((p) => cell(e.unit, e.metric, p)?.[3]).filter((v): v is number => v !== null && v !== undefined),
  );
  const qualityMetric = METRIC_MAP.get('icu_ir');
  const qualityShown = qualityMetric && qualityValues.length
    ? aggregateDisplay(qualityMetric, qualityValues)
    : { text: '—' };
  const qualityHidden = !qualityMetric || !canViewMetric(role, qualityMetric);

  const errAdmissions = [
    { id: 'obgyn', label: 'สูติ-นรีเวช', metric: 'er_obgyn' },
    { id: 'surgery', label: 'ศัลยกรรม', metric: 'er_surgery' },
    { id: 'medicine', label: 'อายุรกรรม', metric: 'er_medicine' },
    { id: 'pediatric', label: 'กุมารเวชกรรม', metric: 'er_pediatric' },
    { id: 'accident', label: 'อุบัติเหตุ', metric: 'er_accident' },
  ].flatMap((d) => {
    const value = latest('ER', d.metric);
    return value === null ? [] : [{ id: d.id, label: d.label, value }];
  });

  const unresolvedHigh = blockingUnresolved(registry, 'high').length;
  const w4Check = QUALITY.checks.find((c) => c.id === 'ward4-conflict');
  const w4Item = w4Check?.items[0];
  const icuJul = valueOf('ICU', 'ward_bed_days', '2026-07');
  const zeroDischarge = (unitId2: string) =>
    periods.filter((p) => {
      const admits = valueOf(unitId2, 'new_admit', p);
      return valueOf(unitId2, 'discharge', p) === 0 && admits !== null && admits > 0;
    }).length;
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

  const dataRole = role === 'data';
  const allAlerts: { id: string; tone: string; title: string; detail: string; action: string }[] = [
    ...(related.length
      ? [{
          id: 'related-pending',
          tone: 'amber',
          title: `มีข้อมูลรอยืนยัน ${related.length} รายการ`,
          detail: `${related[0].checkTitle} · ตรวจที่หน้าคุณภาพข้อมูลก่อนเผยแพร่`,
          action: 'ดูรายละเอียดที่หน้าคุณภาพข้อมูล',
        }]
      : []),
    ...(metric.status === 'pending'
      ? [{
          id: 'metric-pending',
          tone: 'amber',
          title: `นิยามยังรอตรวจสอบ: ${metric.name}`,
          detail: 'ตัวชี้วัดนี้ยังรอฝ่ายการพยาบาลยืนยันนิยาม',
          action: 'ตรวจที่หน้าคุณภาพข้อมูล',
        }]
      : []),
    ...(unitId === 'W4'
      ? [{
          id: 'w4-open',
          tone: 'info',
          title: 'W.4 เปิดบริการ มิ.ย. 2569',
          detail: 'ข้อมูลก่อนหน้าเป็น “ไม่เกี่ยวข้อง” ไม่ใช่ศูนย์',
          action: 'ดูข้อมูล W.4',
        }]
      : []),
    {
      id: 'conflicts-block',
      tone: unresolvedHigh ? 'red' : 'green',
      title: unresolvedHigh ? 'รายการขัดแย้งที่บล็อกการเผยแพร่' : 'ไม่มีรายการขัดแย้งที่บล็อกการเผยแพร่',
      detail: unresolvedHigh ? `${nf(unresolvedHigh)} รายการสำคัญ` : 'ค่าที่เผยแพร่ผ่านการตรวจแล้ว',
      action: unresolvedHigh ? 'ยืนยันที่หน้าคุณภาพข้อมูล' : 'ดูข้อสังเกตได้ที่หน้าคุณภาพข้อมูล',
    },
    ...(dataRole && w4Item
      ? [{
          id: 'w4-definition',
          tone: 'info',
          title: 'W.4: ยอดรับใหม่กับจำนวนผู้ป่วยคนละนิยาม',
          detail: `${w4Item[2]} = ${w4Item[3]} (ยอดรวมแผนก) กับ ${w4Item[4]} (ชีตวันนอน)`,
          action: 'ไม่นำมาเปรียบเทียบกัน — ดูรายละเอียดที่หน้าคุณภาพข้อมูล',
        }]
      : []),
    ...(dataRole && icuJul !== null && Math.abs(icuJul - Math.round(icuJul)) > 0.001
      ? [{
          id: 'icu-decimal',
          tone: 'amber',
          title: 'ICU วันนอนมีค่าทศนิยม',
          detail: `ก.ค. = ${nf(icuJul, 2)} วัน (ควรเป็นจำนวนเต็ม)`,
          action: 'ตรวจการกรอกช่องวัน',
        }]
      : []),
    ...(dataRole && zeroDischarge('W5') + zeroDischarge('W6') > 0
      ? [{
          id: 'zero-discharge',
          tone: 'amber',
          title: 'ผู้ป่วยจำหน่ายเป็นศูนย์ต่อเนื่อง',
          detail: `W.5 ${zeroDischarge('W5')} เดือน · W.6 ${zeroDischarge('W6')} เดือน`,
          action: 'ไม่ตีความเป็นศูนย์จริง',
        }]
      : []),
    ...(icuMissing
      ? [{
          id: 'icu-missing',
          tone: 'amber',
          title: 'ICU ขาดข้อมูลบางรายการ',
          detail: `${icuMissing} รายการไม่มีค่าใน ${periodLabel(META.coverageEnd)}`,
          action: 'ติดตามข้อมูลเพิ่มเติม',
        }]
      : []),
    ...(dataRole && satMixed
      ? [{
          id: 'sat-mixed',
          tone: 'amber',
          title: 'ความพึงพอใจ/ผลิตภาพ หน่วยปน',
          detail: 'สัดส่วน (0–1) กับร้อยละ (0–100) ในตัวชี้วัดเดียว',
          action: 'รออนุมัติหน่วย',
        }]
      : []),
    ...(dataRole && rateMissing
      ? [{
          id: 'rate-missing',
          tone: 'amber',
          title: 'อัตราที่คำนวณไม่ได้ในช่วงนี้',
          detail: `${missingRates.map((r) => r.def.label).join(', ')} (${rateMissing} จาก ${rateValues.length} อัตรา)`,
          action: 'ตัวหารเป็น 0 หรือไม่มีข้อมูล — ไม่ใช่ค่าที่กรอกผิด',
        }]
      : []),
    ...(pendingMonths.length
      ? [{
          id: 'pending',
          tone: 'info',
          title: `${pendingLabel} ยังไม่ส่ง`,
          detail: `ข้อมูลมีถึง ${periodLabel(META.coverageEnd)}`,
          action: 'แสดงเป็น “รอส่ง” ไม่ใช่ศูนย์',
        }]
      : []),
  ];
  const toneRank: Record<string, number> = { red: 0, amber: 1, green: 2, info: 3 };
  const alerts = [...allAlerts].sort(
    (a, b) => (toneRank[a.tone] ?? 9) - (toneRank[b.tone] ?? 9),
  );

    return {
      visits,
      erLast,
      erAdmitLast,
      bedDays,
      revisitRate,
      erRateLast,
      tiles,
      selectedUnitId,
      selectedUnit,
      kpiTiles,
      deptItems,
      opd1,
      opd2Last,
      opd1Admit,
      opdClinics,
      bedShare,
      ipdAlos,
      wardCompare,
      bedStackDefs,
      bedStackSeries,
      allBedItems,
      heatRows,
      firstMissingIcuMetric,
      wardRows,
      qualityShown,
      qualityHidden,
      errAdmissions,
      zeroDischarge,
      satLast,
      alerts,
    };
    // ค่าใน memo เปลี่ยนตามช่วงเวลา หน่วยงาน สิทธิ์ และรายการที่ยืนยันแล้ว
  }, [periods, last, unitFilter, role, registry, related, metric, unitId]);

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
    // registry: ข้อมูลที่ยืนยันแล้วเปลี่ยน ต้องคำนวณใหม่
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unitId, metric.id, periods, compare, registry]);

  const yoy = useMemo(() => {
    const prev = periods.map((p) => shiftPeriod(p, -12));
    const valueFor = (period: string) => {
      const row = cell(unitId, metric.id, period);
      return row ? row[3] : null;
    };
    const current = periods.map(valueFor);
    const previous = prev.map(valueFor);
    return { prev, current, previous, available: previous.some((v) => v !== null) };
    // registry: ข้อมูลที่ยืนยันแล้วเปลี่ยน ต้องคำนวณใหม่
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unitId, metric.id, metric.category, periods, registry]);

  const selectedRow = selectedPeriod
    ? rows.find((r) => r.period === selectedPeriod && r.unitId === unitId) ?? rows.find((r) => r.period === selectedPeriod)
    : undefined;

  const effectiveUnit = (id: string) => DATA.units.find((u) => u.id === id) ?? DATA.units[0];

  const handleUnitChange = (id: string) => {
    setUnitId(id);
    setUnitFilter(id === 'HOSP' ? [] : [id]);
    setSelectedPeriod(null);
    setDashHighlight(null);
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
      `สิทธิ์การใช้งาน: ${roleLabel}`,
      'หมายเหตุ: ช่องที่ไม่มีข้อมูลแสดง — และไม่ถูกตีความเป็นศูนย์',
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
          display(metric, r.value, r.status).text,
          metric.unit,
          statusLabel(r.status),
          r.source,
        ]),
      ),
    );
  };

  return (
    <div className="page dashboard-page">
      <div className="print-head">
        <strong>{META.hospital} · {META.department}</strong>
        <span>{metric.name} · {periodLabel(from)}–{periodLabel(to)} · {unit.name}</span>
        <span>{META.dataVersion} · นำเข้า {dateLabel(META.importedAt)} · ผู้ใช้ {roleLabel} · พิมพ์เมื่อ {nowLabel()}</span>
      </div>

      <div className="dash-toolbar no-print">
        <div className="dash-toolbar-row">
          <div className="filters inline">
            <div className="toolbar-popover" ref={rangeRef}>
              <button
                ref={rangeBtnRef}
                type="button"
                className={`btn range-btn${rangeOpen ? ' is-open' : ''}`}
                aria-expanded={rangeOpen}
                aria-controls="dash-range-panel"
                onClick={() => {
                  setDraftFrom(from);
                  setDraftTo(to);
                  setRangeOpen((open) => !open);
                  setMenuOpen(false);
                }}
              >
                <Icon name="calendar" size={18} className="range-icon" />
                <span className="range-value">
                  {periodShort(from).replace(/\d{2}$/, String(Number(from.slice(0, 4)) + 543))}
                  {from !== to ? ` – ${periodShort(to).replace(/\d{2}$/, String(Number(to.slice(0, 4)) + 543))}` : ''}
                </span>
                <span className="toolbar-caret" aria-hidden="true">▾</span>
              </button>
              {rangeOpen ? (
                <div id="dash-range-panel" className="toolbar-panel range-panel" aria-label="เลือกช่วงเวลา">
                  <div className="range-title">เลือกช่วงเวลา</div>
                  <div className="range-presets" role="group" aria-label="ช่วงเวลาด่วน">
                    {(() => {
                      const available = ALL_PERIODS.filter((p) => p <= META.coverageEnd);
                      const lastN = (n: number) => {
                        const slice = available.slice(-n);
                        return slice.length ? { from: slice[0], to: slice[slice.length - 1] } : null;
                      };
                      const latestBe = Number(META.coverageEnd.slice(0, 4)) + 543;
                      const fy = thaiFiscalYearOf(META.coverageEnd);
                      const fyRange = fiscalYearRange(fy, ALL_PERIODS);
                      const calRange = calendarYearRange(latestBe, ALL_PERIODS);
                      const presets: { label: string; range: { from: string; to: string } | null }[] = [
                        { label: 'เดือนล่าสุด', range: lastN(1) },
                        { label: '3 เดือน', range: lastN(3) },
                        { label: '6 เดือน', range: lastN(6) },
                        { label: '12 เดือน', range: lastN(12) },
                        { label: `ปี ${latestBe}`, range: calRange },
                        { label: `ปีงบฯ ${fy}`, range: fyRange },
                      ];
                      return presets.map((pr) =>
                        pr.range ? (
                          <button
                            key={pr.label}
                            type="button"
                            className="chip"
                            onClick={() => {
                              setDraftFrom(pr.range!.from);
                              setDraftTo(pr.range!.to);
                            }}
                          >
                            {pr.label}
                          </button>
                        ) : null,
                      );
                    })()}
                  </div>
                  <div className="range-custom">
                    <span className="range-custom-label">กำหนดช่วงเวลาเอง</span>
                    <div className="range-fields">
                      <label className="field">
                        <span>ตั้งแต่เดือน</span>
                        <select value={draftFrom} onChange={(e) => setDraftFrom(e.target.value)}>
                          {ALL_PERIODS.map((p) => <option key={p} value={p}>{periodLabel(p)}</option>)}
                        </select>
                      </label>
                      <label className="field">
                        <span>ถึงเดือน</span>
                        <select value={draftTo} onChange={(e) => setDraftTo(e.target.value)}>
                          {ALL_PERIODS.map((p) => <option key={p} value={p}>{periodLabel(p)}</option>)}
                        </select>
                      </label>
                    </div>
                  </div>
                  <div className="range-footer">
                    <span className="range-count">
                      {draftFrom <= draftTo
                        ? `รวม ${ALL_PERIODS.filter((p) => p >= draftFrom && p <= draftTo).length} เดือน`
                        : 'เดือนสิ้นสุดต้องไม่ก่อนเดือนเริ่มต้น'}
                    </span>
                    <div className="range-actions">
                      <button
                        type="button"
                        className="btn small ghost"
                        onClick={() => {
                          setRangeOpen(false);
                          rangeBtnRef.current?.focus();
                        }}
                      >
                        ยกเลิก
                      </button>
                      <button
                        type="button"
                        className="btn small primary"
                        disabled={draftFrom > draftTo}
                        onClick={() => {
                          setFrom(draftFrom);
                          setTo(draftTo);
                          setDashHighlight(null);
                          setRangeOpen(false);
                          rangeBtnRef.current?.focus();
                        }}
                      >
                        ใช้ช่วงเวลา
                      </button>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
            <label className="field">
              <span>หมวด</span>
              <select
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value);
                  setDashHighlight(null);
                  if (e.target.value !== 'all' && metric.category !== e.target.value) {
                    const next = metricsForUnit(unitId, role).find((m) => m.category === e.target.value);
                    if (next) setMetricId(next.id);
                  }
                }}
              >
                <option value="all">ทุกหมวด</option>
                {Object.entries(DATA.categories)
                  .filter(([id]) => canViewCategory(role, id))
                  .map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>
            </label>
          </div>
          <div className="page-actions">
            <button type="button" className="btn" onClick={togglePresenting}>
              {presenting ? 'ออกจากโหมดนำเสนอ' : 'โหมดนำเสนอ'}
            </button>
            <div className="toolbar-popover" ref={menuRef}>
              <button
                type="button"
                className={`btn primary menu-btn${menuOpen ? ' is-open' : ''}`}
                aria-expanded={menuOpen}
                aria-controls="dash-actions-menu"
                onClick={() => {
                  setMenuOpen((open) => !open);
                  setRangeOpen(false);
                }}
              >
                ส่งออก / แชร์
                <span className="toolbar-caret" aria-hidden="true">▾</span>
              </button>
              {menuOpen ? (
                <div id="dash-actions-menu" className="toolbar-panel action-menu" aria-label="ส่งออกและแชร์">
                  <button
                    type="button"
                    className="action-item"
                    onClick={() => { setMenuOpen(false); copyView(); }}
                  >
                    คัดลอกลิงก์
                  </button>
                  <button
                    type="button"
                    className="action-item"
                    onClick={() => { setMenuOpen(false); window.print(); }}
                    title="เปิดหน้าต่างพิมพ์ — เลือก “บันทึกเป็น PDF” เพื่อส่งออก"
                  >
                    พิมพ์ / บันทึก PDF
                  </button>
                  <button
                    type="button"
                    className="action-item"
                    onClick={() => { setMenuOpen(false); exportCsv(); }}
                  >
                    ส่งออก CSV
                  </button>
                </div>
              ) : null}
            </div>
            {viewCopied !== null ? (
              <span className="copy-status" role="status">
                {viewCopied ? 'คัดลอกลิงก์แล้ว' : 'คัดลอกไม่สำเร็จ'}
              </span>
            ) : null}
          </div>
        </div>
        <div className="field unit-filter">
          <span>หน่วยงาน</span>
          <select
            aria-label="หน่วยงาน"
            value={selectedUnitId ?? 'HOSP'}
            onChange={(e) => handleUnitChange(e.target.value)}
          >
            <option value="HOSP">ทุกหน่วยงาน</option>
            {DATA.units
              .filter((u) => u.id !== 'HOSP')
              .map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.short})
                </option>
              ))}
          </select>
        </div>
        <button
          type="button"
          className="btn small ghost"
          onClick={() => {
            setFrom(MONTHLY_2026[0]);
            setTo(MONTHLY_2026[MONTHLY_2026.length - 1]);
            setCategory('all');
            handleUnitChange('HOSP');
            setMetricId('hosp_visitors_visit');
            setSelectedPeriod(null);
            setDashHighlight(null);
          }}
        >
          ล้างตัวกรอง
        </button>
      </div>

      <div className="dash-grid">
        <Part views={['exec']} view={view}>
        <KpiPanel
          title={selectedUnit ? `ตัวชี้วัดแผนก ${selectedUnit.short}` : 'ภาพรวมตัวชี้วัดโรงพยาบาล'}
          tiles={kpiTiles.slice(0, 6)}
          periodCount={periods.length}
          selectedId={dashHighlight?.panel === 'kpi' ? dashHighlight.key : null}
          onOpen={(t) => {
            const query: DataQuery =
              t.id === 'visits'
                ? { unitId: 'HOSP', metricId: 'hosp_visitors_visit', period: last, periods }
                : t.id === 'admit'
                  ? { unitId: 'ALL', metricId: 'new_admit', period: last, periods, unitIds: ['W5', 'W6', 'NS'] }
                  : t.id === 'beddays'
                    ? { unitId: 'ALL', metricId: 'ward_bed_days', period: last, periods, items: allBedItems }
                    : t.id === 'errate'
                      ? { unitId: 'ER', metricId: 'er_admit_specialty', period: last, periods: [last],
                          items: [{ unitId: 'ER', metricId: 'er_admit_specialty' }, { unitId: 'ER', metricId: 'service_person' }] }
                    : t.id === 'kt'
                      ? { unitId: 'KT', metricId: 'kt_sessions', period: last, periods }
                      : t.id.startsWith('unit-') && METRIC_MAP.get(t.metricId)?.agg === 'sum'
                        ? { unitId: t.unitId, metricId: t.metricId, period: last, periods }
                        : { unitId: t.unitId, metricId: t.metricId, period: last };
            if (['visits', 'admit', 'beddays', 'kt'].includes(t.id) ||
              (t.id.startsWith('unit-') && METRIC_MAP.get(t.metricId)?.agg === 'sum')) {
              query.aggregate = 'sum';
            }
            if (t.id === 'visits' && t.delta) query.comparePreviousYear = true;
            openRef('kpi', t.id, query);
          }}
        />
        </Part>

        <div className="dash-row two">
        <Part views={['exec']} view={view}>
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
          selectedPoint={
            dashHighlight?.panel === 'trend' && dashHighlight.key.includes(':')
              ? {
                  seriesIndex: Number(dashHighlight.key.split(':')[0]),
                  period: dashHighlight.key.slice(dashHighlight.key.indexOf(':') + 1),
                }
              : selectedPeriod
          }
          selectedRow={selectedRow}
          onMetricChange={(id) => { setMetricId(id); setSelectedPeriod(null); setDashHighlight(null); }}
          onUnitChange={handleUnitChange}
          onCompareChange={setCompare}
          onSelectPeriod={(p) => { setSelectedPeriod(p); openRef('trend', `0:${p}`, { unitId, metricId: metric.id, period: p }); }}
          onSelectPoint={(p, si) => {
            setSelectedPeriod(p);
            const period = si === 1 ? shiftPeriod(p, -12) : p;
            openRef('trend', `${si}:${p}`, { unitId, metricId: metric.id, period });
          }}
          effectiveUnitShort={(id) => effectiveUnit(id).short}
        />
        </Part>

        <Part views={['deep']} view={view}>
        <DeptPanel
          last={last}
          items={deptItems}
          selectedId={dashHighlight?.panel === 'dept' ? dashHighlight.key : selectedUnitId}
          onSelect={(id) => {
            handleUnitChange(id);
            const dept = DEPT_UNITS.find((d) => d.unit === id);
            if (dept) openRef('dept', id, { unitId: id, metricId: dept.metric, period: last });
          }}
        />
        </Part>
        </div>

        <Part views={['exec', 'deep']} view={view}>
        <SmallMultiplesPanel
          role={role}
          currentMetricId={metricId}
          periods={periods}
          selectedUnitId={selectedUnitId}
          inspectedUnitId={dashHighlight?.panel === 'sm' ? dashHighlight.key : null}
          onSelectUnit={handleUnitChange}
          onInspectUnit={(unit, mid) => openRef('sm', unit, { unitId: unit, metricId: mid, period: last, periods })}
        />
        </Part>

        <div className="dash-row three">
        <Part views={['deep']} view={view}>
        <OpdPanel
          last={last}
          opd1={opd1}
          opd2Last={opd2Last}
          opd1Admit={opd1Admit}
          revisitRate={revisitRate}
          clinics={opdClinics}
          selectedStat={dashHighlight?.panel === 'opd' && dashHighlight.key.startsWith('stat:') ? dashHighlight.key.slice(5) : null}
          selectedClinic={dashHighlight?.panel === 'opd' && dashHighlight.key.startsWith('clinic:') ? dashHighlight.key.slice(7) : null}
          onOpen={(unitId, metricId) => {
            const statKey =
              metricId === 'service_person'
                ? unitId === 'OPD1' ? 'opd1' : 'opd2'
                : metricId === 'opd1_admit_specialty' ? 'opd1admit' : 'revisit';
            openRef('opd', `stat:${statKey}`, { unitId, metricId, period: last });
          }}
          onClinic={(id) => {
            const clinic = opdClinics.find((c) => c.id === id);
            if (clinic) openRef('opd', `clinic:${id}`, { unitId: 'OPD2', metricId: clinic.id, period: last });
          }}
        />
        </Part>

        <Part views={['deep']} view={view}>
        <IpdPanel
          bedDays={bedDays}
          bedShare={bedShare}
          ipdAlos={ipdAlos}
          selectedUnitId={
            dashHighlight?.panel === 'ipd' && dashHighlight.key.startsWith('unit:')
              ? dashHighlight.key.slice(5)
              : null
          }
          selectedAlos={dashHighlight?.panel === 'ipd' && dashHighlight.key === 'alos'}
          onSelectUnit={(unit) =>
            openRef('ipd', `unit:${unit}`, {
              unitId: unit,
              metricId: unit === 'ICU' ? 'icu_bed_days' : 'ward_bed_days',
              period: last,
              periods,
            })
          }
          onSelectAlos={() =>
            openRef('ipd', 'alos', {
              unitId: 'ALL',
              metricId: 'ward_bed_days',
              period: last,
              periods,
              items: [
                { unitId: 'W5', metricId: 'ward_bed_days' },
                { unitId: 'W6', metricId: 'ward_bed_days' },
                { unitId: 'NS', metricId: 'ward_bed_days' },
              ],
            })
          }
        />
        </Part>

        <Part views={['deep']} view={view}>
        <ErPanel
          period={last}
          erLast={erLast}
          erAdmitLast={erAdmitLast}
          erRateLast={erRateLast}
          errAdmissions={errAdmissions}
          selectedMetric={dashHighlight?.panel === 'er' ? dashHighlight.key : null}
          onOpen={(metricId) => openRef('er', metricId, { unitId: 'ER', metricId, period: last })}
        />
        </Part>
        </div>

        <div className="dash-row two">
        <Part views={['deep']} view={view}>
        <WardPanel
          rows={wardRows}
          selected={
            dashHighlight?.panel === 'ward' && dashHighlight.key.includes('|')
              ? { unitId: dashHighlight.key.split('|')[0], cell: dashHighlight.key.split('|')[1] }
              : null
          }
          onOpenCell={(r, cellKind) => {
            let metricId: string;
            let colKey = cellKind;
            const hasUnitMetric = (id: string) =>
              METRIC_MAP.has(id) && DATA.rows.some((row) => row[1] === r.unitId && row[2] === id);
            if (cellKind === 'discharge') {
              const candidate = r.unitId === 'ICU' ? 'icu_discharge' : 'discharge';
              metricId = hasUnitMetric(candidate) ? candidate : r.metric;
            } else if (cellKind === 'beddays') {
              const candidate = r.unitId === 'ICU' ? 'icu_bed_days' : 'ward_bed_days';
              metricId = hasUnitMetric(candidate) ? candidate : r.metric;
            } else {
              metricId = r.metric;
              if (cellKind === 'row') colKey = 'row';
            }
            openRef('ward', `${r.unitId}|${colKey}`, {
              unitId: r.unitId,
              metricId,
              period: last,
              periods,
            });
          }}
        />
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
          selectedPoint={
            dashHighlight?.panel === 'yoy' && dashHighlight.key.includes(':')
              ? {
                  kind: dashHighlight.key.split(':')[0] as 'current' | 'previous',
                  id: dashHighlight.key.slice(dashHighlight.key.indexOf(':') + 1),
                }
              : selectedPeriod
          }
          onSelect={(p) => {
            setSelectedPeriod(p);
            openRef('yoy', `current:${p}`, { unitId, metricId: metric.id, period: p });
          }}
          onSelectPoint={(p, kind) => {
            setSelectedPeriod(p);
            const period = kind === 'previous' ? shiftPeriod(p, -12) : p;
            openRef('yoy', `${kind}:${p}`, { unitId, metricId: metric.id, period });
          }}
        />
        </Part>
        </div>

        <div className="dash-row two">
        <Part views={['deep']} view={view}>
        <AdmissionPanel
          wardCompare={wardCompare}
          selected={
            dashHighlight?.panel === 'admission' && dashHighlight.key.includes(':')
              ? {
                  category: dashHighlight.key.split(':')[0],
                  seriesIndex: Number(dashHighlight.key.split(':')[1]),
                }
              : null
          }
          onSelectBar={(id, si) => {
            const w = wardCompare.find((x) => x.id === id);
            if (!w) return;
            const metricId = si === 0 ? w.metric : id === 'ICU' ? 'icu_discharge' : 'discharge';
            openRef('admission', `${id}:${si}`, {
              unitId: id,
              metricId,
              period: last,
              periods,
            });
          }}
        />
        </Part>

        <Part views={['deep']} view={view}>
        <BedCompositionPanel
          periods={periods}
          series={bedStackSeries}
          selected={
            dashHighlight?.panel === 'bedcomp' && dashHighlight.key.includes(':')
              ? {
                  category: dashHighlight.key.split(':')[0],
                  seriesIndex: Number(dashHighlight.key.split(':')[1]),
                }
              : selectedPeriod
          }
          onSelectSegment={(p, si) => {
            const def = bedStackDefs[si];
            if (!def) return;
            setSelectedPeriod(p);
            openRef('bedcomp', `${p}:${si}`, { unitId: def.unit, metricId: def.metric, period: p });
          }}
          onSelect={(p) => {
            setSelectedPeriod(p);
            const def = bedStackDefs[0];
            if (def) openRef('bedcomp', `${p}:0`, { unitId: def.unit, metricId: def.metric, period: p });
          }}
        />
        </Part>
        </div>


        <div className="dash-row two">
        <Part views={['deep']} view={view}>
        <HeatmapPanel
          rows={heatRows.map((r) => ({ id: r.id, label: r.label }))}
          periods={periods}
          valueFor={(rowId, period) => {
            const row = heatRows.find((r) => r.id === rowId);
            return row ? cell(row.id, row.metric, period)?.[3] ?? null : null;
          }}
          selected={
            dashHighlight?.panel === 'heat' && dashHighlight.key.includes('|')
              ? { rowId: dashHighlight.key.split('|')[0], colId: dashHighlight.key.split('|')[1] }
              : null
          }
          onSelect={(rowId, period) => {
            const row = heatRows.find((r) => r.id === rowId);
            if (row) openRef('heat', `${rowId}|${period}`, { unitId: row.id, metricId: row.metric, period });
          }}
        />
        </Part>





        <Part views={['deep']} view={view}>
        <SeasonalityPanel
          periods={periods}
          unitId={unitId}
          unitShort={unit.short}
          metricId={metric.id}
          metricName={metric.name}
          selected={
            dashHighlight?.panel === 'season' && dashHighlight.key.includes('|')
              ? { rowId: dashHighlight.key.split('|')[0], colId: dashHighlight.key.split('|')[1] }
              : null
          }
          onSelect={(p) => {
            setSelectedPeriod(p);
            openRef('season', `${p.slice(0, 4)}|${p.slice(5)}`, { unitId, metricId: metric.id, period: p });
          }}
        />
        </Part>
        </div>


        <div className="dash-row two">
        <Part views={['risk']} view={view}>
        <QualityPanel
          periods={periods}
          qualityHidden={qualityHidden}
          qualityShown={qualityShown}
          satLast={satLast}
          selectedId={dashHighlight?.panel === 'quality' ? dashHighlight.key : null}
          onOpen={(unitId, metricId) => openRef('quality', metricId, { unitId, metricId, period: last, periods, aggregate: 'sum' })}
          onSelectTotal={() =>
            openRef('quality', 'total', {
              unitId: 'ALL',
              metricId: EVENT_DEFS[0].metric,
              period: last,
              periods,
              aggregate: 'sum',
              items: EVENT_DEFS.map((e) => ({ unitId: e.unit, metricId: e.metric, label: e.label })),
            })
          }
          onSelectSat={() => openRef('quality', 'satisfaction', { unitId: 'OPD2', metricId: 'satisfaction', period: last, periods: [last] })}
        />
        </Part>

        <Part views={['exec', 'risk']} view={view}>
        <AlertPanel
          alerts={alerts}
          selectedTitle={dashHighlight?.panel === 'alert' ? dashHighlight.key : null}
          onSelect={(alert) => {
            switch (alert.id) {
              case 'conflicts-block':
              case 'w4-definition':
              case 'rate-missing':
              case 'pending':
              case 'related-pending':
              case 'metric-pending':
                setDashHighlight({ panel: 'alert', key: alert.id });
                onNavigatePage?.('quality');
                break;
              case 'w4-open':
                openRef('alert', alert.id, { unitId: 'W4', metricId: 'w4_patients', period: last });
                break;
              case 'icu-decimal':
                openRef('alert', alert.id, { unitId: 'ICU', metricId: 'ward_bed_days', period: '2026-07' });
                break;
              case 'zero-discharge': {
                const u = zeroDischarge('W5') > 0 ? 'W5' : 'W6';
                openRef('alert', alert.id, { unitId: u, metricId: 'discharge', period: last, periods });
                break;
              }
              case 'icu-missing':
                openRef('alert', alert.id, { unitId: 'ICU', metricId: firstMissingIcuMetric, period: META.coverageEnd });
                break;
              case 'sat-mixed':
                openRef('alert', alert.id, { unitId: 'OPD2', metricId: 'satisfaction', period: last, periods });
                break;
              default:
                break;
            }
          }}
        />
        </Part>
        </div>
      </div>

      {dataQuery ? (
        <DataTableModal query={dataQuery} role={role} onClose={() => setDataQuery(null)} />
      ) : null}
    </div>
  );
}

