import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import { DataTableModal } from '../components/DataTableModal';
import { readTableQuery } from '../lib/tableQuery';
import { Icon } from '../components/Icons';
import {
  DATA,
  META,
  METRIC_MAP,
  MONTHLY_2026,
  canViewCategory,
  canViewMetric,
  categoryLabel,
  metricsForUnit,
  periodLabel,
  unitsWithMetric,
} from '../lib/model';
import type { Metric, RoleId } from '../lib/model';
import { alignBox, NO_GUIDES, snapMove, snapResize } from '../lib/snap';
import type { AlignMode, Guides } from '../lib/snap';
import {
  ACCENT_PRESETS,
  ALIGN_BUTTONS,
  ARRANGE_LABEL,
  COMPACT_H,
  DASH_STYLES,
  DEFAULT_H,
  DEFAULT_PAGE,
  DEFAULT_W,
  HANDLES,
  KIND_LABEL,
  LAYOUT_TEMPLATES,
  MARGIN_MM,
  MIN_H,
  MIN_W,
  MULTI_UNIT_KINDS,
  PAGE_SIZES,
  PRESET_H,
  PRESET_W,
  clamp,
  cloneWidget,
  defaultWidgets,
  encodeLayout,
  insertAfterWidget,
  isLegacyLandscape,
  loadPage,
  loadPages,
  newId,
  newPageId,
  nextPageName,
  periodOptions,
  persistBuilder,
  presetLayout,
  rawBox,
  readShare,
  round,
  sameLayout,
  tint,
} from './builder/presets';
import type {
  ArrangeMode,
  BuilderPage,
  HandleDir,
  Interaction,
  Kind,
  PageSettings,
  Rect,
  SourceTarget,
  Widget,
} from './builder/presets';
import { popSnapshot, pushSnapshot } from '../lib/builderHistory';
import type { BuilderSnapshot } from '../lib/builderHistory';
import { WidgetBody } from './builder/WidgetBody';

export default function Builder({ role, threshold }: { role: RoleId; threshold: number }) {
  const shared = useMemo(readShare, []);
  const initial = useMemo(() => {
    const initialPage = shared?.page ?? loadPage();
    const local = shared ? null : loadPages();
    let pages = shared ? shared.pages : local!.pages;
    if (local) {
      pages = pages.map((p) => {
        let widgets = p.widgets;
        if (isLegacyLandscape(widgets)) widgets = presetLayout(widgets, 'portrait');
        if (
          initialPage.paper === 'A5' &&
          sameLayout(widgets, presetLayout(widgets, initialPage.orientation))
        ) {
          widgets = presetLayout(widgets, initialPage.orientation, true);
        }
        return { ...p, widgets };
      });
    }
    return {
      pages,
      page: initialPage,
      activeId: shared ? shared.activeId : local!.activeId,
    };
  }, [shared]);
  const [pages, setPages] = useState<BuilderPage[]>(initial.pages);
  const [activePageId, setActivePageId] = useState(initial.activeId);
  const [page, setPage] = useState<PageSettings>(initial.page);
  const [sharedMode, setSharedMode] = useState(Boolean(shared));
  const activePage = pages.find((p) => p.id === activePageId) ?? pages[0];
  const widgets = activePage.widgets;
  const setWidgets = (updater: Widget[] | ((prev: Widget[]) => Widget[])) => {
    setPages((prev) =>
      prev.map((p) =>
        p.id === activePageId
          ? {
              ...p,
              widgets:
                typeof updater === 'function'
                  ? (updater as (prev: Widget[]) => Widget[])(p.widgets)
                  : updater,
            }
          : p,
      ),
    );
  };
  const [editingId, setEditingId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedWidget = widgets.find((w) => w.id === selectedId) ?? null;
  const [interaction, setInteraction] = useState<Interaction | null>(null);
  const [snapOn, setSnapOn] = useState(true);
  const [guides, setGuides] = useState<Guides>(NO_GUIDES);
  const widgetsRef = useRef<Widget[]>(widgets);
  const pagesRef = useRef<BuilderPage[]>(pages);
  const activePageIdRef = useRef(activePageId);
  const pageRef = useRef<PageSettings>(page);
  const clipboardRef = useRef<Widget | null>(null);
  const pendingHistoryRef = useRef<BuilderSnapshot | null>(null);
  const [past, setPast] = useState<BuilderSnapshot[]>([]);
  const [future, setFuture] = useState<BuilderSnapshot[]>([]);

  useEffect(() => {
    widgetsRef.current = widgets;
  }, [widgets]);
  useEffect(() => {
    pagesRef.current = pages;
  }, [pages]);
  useEffect(() => {
    activePageIdRef.current = activePageId;
  }, [activePageId]);
  useEffect(() => {
    pageRef.current = page;
  }, [page]);
  const [source, setSource] = useState<SourceTarget | null>(readTableQuery);
  const [activeFocus, setActiveFocus] = useState<{ widgetId: string; key: string } | null>(null);

  useEffect(() => {
    setActiveFocus(null);
  }, [activePageId]);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [toast, setToast] = useState('');
  const [arrangeMode, setArrangeMode] = useState<ArrangeMode>('grid');
  const [zoom, setZoom] = useState(1);
  const shellRef = useRef<HTMLDivElement>(null);

  function printNow() {
    const run = () => window.print();
    if (document.fonts?.ready) {
      void document.fonts.ready.then(() => requestAnimationFrame(run));
    } else {
      requestAnimationFrame(run);
    }
  }

  const [kind, setKind] = useState<Kind>('kpi');
  const [unitId, setUnitId] = useState('HOSP');
  const [metricId, setMetricId] = useState('hosp_visitors_visit');
  const [unitIds, setUnitIds] = useState<string[]>(['W5', 'W6', 'NS', 'ICU', 'W4']);
  const [metricIds, setMetricIds] = useState<string[]>(['hosp_visitors_visit']);
  const [denomId, setDenomId] = useState('service_person');
  const [from, setFrom] = useState(MONTHLY_2026[0]);
  const [to, setTo] = useState(MONTHLY_2026[MONTHLY_2026.length - 1]);
  const [rect, setRect] = useState<Rect>({ x: 2, y: 2, w: DEFAULT_W.kpi, h: DEFAULT_H.kpi });
  const [rectTouched, setRectTouched] = useState(false);
  const [title, setTitle] = useState('');
  const [compare, setCompare] = useState(true);
  const [text, setText] = useState('');
  const [widgetAccent, setWidgetAccent] = useState('');
  const [formError, setFormError] = useState('');

  useEffect(() => {
    if (sharedMode) return;
    try {
      persistBuilder(pages, activePageId, page);
      setSaveError(false);
      setSaved(true);
      const t = window.setTimeout(() => setSaved(false), 1400);
      return () => window.clearTimeout(t);
    } catch {
      setSaved(false);
      setSaveError(true);
    }
  }, [pages, activePageId, page, sharedMode]);

  useEffect(() => {
    document.body.classList.add('is-builder');
    return () => document.body.classList.remove('is-builder');
  }, []);

  useEffect(() => {
    if (!shared?.print) return;
    const t = window.setTimeout(() => printNow(), 500);
    return () => window.clearTimeout(t);
  }, [shared]);

  useEffect(() => {
    if (!interaction) return;
    const onMove = (e: PointerEvent) => {
      if (pendingHistoryRef.current) {
        const snapshot = pendingHistoryRef.current;
        pendingHistoryRef.current = null;
        setPast((p) => pushSnapshot(p, snapshot));
        setFuture([]);
      }
      const dx = ((e.clientX - interaction.startX) / interaction.cw) * 100;
      const dy = ((e.clientY - interaction.startY) / interaction.ch) * 100;
      const useSnap = snapOn && !e.altKey;
      const others = widgetsRef.current.filter((w) => w.id !== interaction.id).map((w) => w.layout);
      let box = rawBox(interaction.start, interaction.mode, interaction.dir, dx, dy);
      let next: Guides = NO_GUIDES;
      if (useSnap) {
        const result =
          interaction.mode === 'move'
            ? snapMove(box, others)
            : snapResize(box, interaction.dir, others, MIN_W, MIN_H);
        box = result.box;
        next = result.guides;
      }
      setGuides(next);
      setWidgets((prev) =>
        prev.map((w) =>
          w.id === interaction.id
            ? { ...w, layout: { x: round(box.x), y: round(box.y), w: round(box.w), h: round(box.h) } }
            : w,
        ),
      );
    };
    const onUp = () => {
      pendingHistoryRef.current = null;
      setInteraction(null);
      setGuides(NO_GUIDES);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [interaction]);

  const allowedMetrics = useMemo(() => metricsForUnit(unitId, role), [unitId, role]);

  const barMetrics = useMemo(
    () =>
      DATA.metrics.filter(
        (m) => canViewMetric(role, m) && unitsWithMetric(m.id).length >= 2 && m.category !== 'quality',
      ),
    [role],
  );

  const everyMetric = useMemo(() => DATA.metrics.filter((m) => canViewMetric(role, m)), [role]);

  const metricOptions =
    kind === 'bar' ? barMetrics : MULTI_UNIT_KINDS.includes(kind) ? everyMetric : allowedMetrics;

  const [shortSide, longSide] = PAGE_SIZES[page.paper];
  const paperW = page.orientation === 'landscape' ? longSide : shortSide;
  const paperH = page.orientation === 'landscape' ? shortSide : longSide;
  const paperStyle = {
    '--paper-w': `${paperW}mm`,
    '--paper-h': `${paperH}mm`,
    '--paper-pad': `${MARGIN_MM[page.margin]}mm`,
    ...(page.accent
      ? {
          '--paper-rule': page.accent,
          '--paper-title': page.accent,
          '--paper-soft': tint(page.accent, 0.92),
          '--w-accent': page.accent,
          '--w-tool': page.accent,
          '--w-head-fg': page.accent,
          '--w-head-bg': tint(page.accent, 0.92),
        }
      : {}),
  } as CSSProperties;

  useEffect(() => {
    const el = shellRef.current;
    if (!el) return;
    const available = el.clientWidth - 32;
    const px = (paperW / 25.4) * 96;
    if (px > available) setZoom(clamp(available / px, 0.35, 2));
  }, [paperW]);

  const fitWidth = () => {
    const el = shellRef.current;
    if (!el) return;
    const available = el.clientWidth - 32;
    const px = (paperW / 25.4) * 96;
    setZoom(clamp(available / px, 0.35, 2));
  };

  const showToast = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(''), 3200);
  };

  const currentSnapshot = (): BuilderSnapshot => ({
    pages: pagesRef.current,
    activePageId: activePageIdRef.current,
    page: pageRef.current,
  });

  const clearPageSelection = () => {
    pendingHistoryRef.current = null;
    setSelectedId(null);
    setEditingId(null);
    setInteraction(null);
    setActiveFocus(null);
  };

  const recordHistory = () => {
    const snapshot = currentSnapshot();
    setPast((p) => pushSnapshot(p, snapshot));
    setFuture([]);
  };

  const restoreSnapshot = (snapshot: BuilderSnapshot) => {
    setPages(snapshot.pages);
    setActivePageId(snapshot.activePageId);
    if (snapshot.page) setPage(snapshot.page);
    clearPageSelection();
  };

  const undo = () => {
    const { snapshot, rest } = popSnapshot(past);
    if (!snapshot) return;
    setFuture((f) => pushSnapshot(f, currentSnapshot()));
    setPast(rest);
    restoreSnapshot(snapshot);
    showToast('ย้อนกลับแล้ว');
  };

  const redo = () => {
    const { snapshot, rest } = popSnapshot(future);
    if (!snapshot) return;
    setPast((p) => pushSnapshot(p, currentSnapshot()));
    setFuture(rest);
    restoreSnapshot(snapshot);
    showToast('ทำซ้ำแล้ว');
  };

  const arrangePage = () => {
    recordHistory();
    setWidgets((prev) => presetLayout(prev, page.orientation, page.paper === 'A5', arrangeMode));
    showToast(`จัดหน้ากระดาษแบบ “${ARRANGE_LABEL[arrangeMode]}” แนว${page.orientation === 'portrait' ? 'ตั้ง' : 'นอน'}แล้ว`);
  };

  const changeOrientation = (next: PageSettings['orientation']) => {
    const compact = page.paper === 'A5';
    const wasPreset = sameLayout(widgets, presetLayout(widgets, page.orientation, compact));
    if (wasPreset) recordHistory();
    setPage((p) => ({ ...p, orientation: next }));
    if (wasPreset) {
      setWidgets((prev) => presetLayout(prev, next, compact));
      showToast(`สลับเป็นแนว${next === 'portrait' ? 'ตั้ง' : 'นอน'} และจัดหน้ากระดาษให้แล้ว`);
    } else {
      showToast('คงตำแหน่งเดิมไว้ — กด “จัดหน้าให้พอดี” เพื่อจัดวางใหม่');
    }
  };

  const changePaper = (next: PageSettings['paper']) => {
    const wasPreset = sameLayout(
      widgets,
      presetLayout(widgets, page.orientation, page.paper === 'A5'),
    );
    if (wasPreset) recordHistory();
    setPage((p) => ({ ...p, paper: next }));
    if (wasPreset) {
      setWidgets((prev) => presetLayout(prev, page.orientation, next === 'A5'));
      showToast(`เปลี่ยนเป็นกระดาษ ${next} และจัดหน้ากระดาษให้แล้ว`);
    } else {
      showToast('คงตำแหน่งเดิมไว้ — กด “จัดหน้าให้พอดี” เพื่อจัดวางใหม่');
    }
  };

  const resetForm = (nextKind: Kind) => {
    setEditingId(null);
    setKind(nextKind);
    setTitle('');
    setText('');
    setWidgetAccent('');
    setFormError('');
    const heights = page.paper === 'A5' ? COMPACT_H : PRESET_H;
    setRect({ x: 2, y: 2, w: PRESET_W[page.orientation][nextKind], h: heights[page.orientation][nextKind] });
    setRectTouched(false);
    setCompare(true);
    const firstMetric = nextKind === 'bar' ? barMetrics[0] : allowedMetrics[0];
    if (firstMetric) setMetricId(firstMetric.id);
  };

  const startEdit = (w: Widget) => {
    setEditingId(w.id);
    setSelectedId(w.id);
    setActiveFocus(null);
    setKind(w.kind);
    setUnitId(w.unitId);
    setMetricId(w.metricId);
    setUnitIds(w.unitIds ?? [w.unitId]);
    setMetricIds(w.metricIds ?? [w.metricId]);
    setDenomId(w.denomId ?? 'service_person');
    setFrom(w.from);
    setTo(w.to);
    setRect(w.layout);
    setRectTouched(true);
    setTitle(w.title);
    setCompare(w.compare);
    setText(w.text);
    setWidgetAccent(w.accent ?? '');
    setFormError('');
  };

  const updateRect = (patch: Partial<Rect>) => {
    setRect((prev) => ({ ...prev, ...patch }));
    setRectTouched(true);
  };

  const submit = () => {
    if (kind !== 'text' && kind !== 'multiline' && !METRIC_MAP.has(metricId)) {
      setFormError('เลือกตัวชี้วัดก่อนเพิ่มองค์ประกอบ');
      return;
    }
    if (kind === 'text' && !title.trim() && !text.trim()) {
      setFormError('กรอกหัวข้อหรือเนื้อหาของกล่องข้อความ');
      return;
    }
    if (MULTI_UNIT_KINDS.includes(kind) && kind !== 'multiline' && unitIds.length === 0) {
      setFormError('เลือกหน่วยงานอย่างน้อย 1 รายการ');
      return;
    }
    if (kind === 'rate' && !METRIC_MAP.has(denomId)) {
      setFormError('เลือกตัวหารของอัตราก่อนเพิ่มองค์ประกอบ');
      return;
    }
    const metric = METRIC_MAP.get(metricId);
    const finalTitle = title.trim() || (kind === 'text' ? 'ข้อความ' : metric ? metric.name : 'องค์ประกอบ');
    let layout = rect;
    if (!editingId && !rectTouched) {
      const bottom = widgets.reduce((max, w) => Math.max(max, w.layout.y + w.layout.h), 0);
      layout = {
        ...rect,
        x: 2,
        y: clamp(bottom + 2, 0, 100 - rect.h),
      };
    }
    layout = {
      x: clamp(layout.x, 0, 100 - MIN_W),
      y: clamp(layout.y, 0, 100 - MIN_H),
      w: clamp(layout.w, MIN_W, 100 - clamp(layout.x, 0, 100 - MIN_W)),
      h: clamp(layout.h, MIN_H, 100 - clamp(layout.y, 0, 100 - MIN_H)),
    };
    const draft: Widget = {
      id: editingId ?? newId(),
      kind,
      layout,
      title: finalTitle,
      metricId,
      unitId,
      from,
      to,
      compare,
      text,
      unitIds: MULTI_UNIT_KINDS.includes(kind) ? unitIds : undefined,
      metricIds: kind === 'multiline' ? metricIds : undefined,
      denomId: kind === 'rate' ? denomId : undefined,
      accent: widgetAccent || undefined,
    };
    recordHistory();
    setWidgets((prev) => (editingId ? prev.map((w) => (w.id === editingId ? draft : w)) : [...prev, draft]));
    setSelectedId(draft.id);
    setFormError('');
    if (!editingId) {
      setTitle('');
      setText('');
      setWidgetAccent('');
    }
    setEditingId(null);
  };

  const beginInteraction = (
    e: ReactPointerEvent<HTMLElement>,
    w: Widget,
    mode: Interaction['mode'],
    dir: HandleDir | '' = '',
  ) => {
    if (mode === 'move' && (e.target as HTMLElement).closest('button')) return;
    const canvas = (e.currentTarget as HTMLElement).closest('.paper-canvas') as HTMLElement | null;
    if (!canvas) return;
    e.preventDefault();
    e.stopPropagation();
    const r = canvas.getBoundingClientRect();
    pendingHistoryRef.current = currentSnapshot();
    setSelectedId(w.id);
    setInteraction({
      id: w.id,
      mode,
      dir,
      startX: e.clientX,
      startY: e.clientY,
      start: { ...w.layout },
      cw: r.width || 1,
      ch: r.height || 1,
    });
  };

  const remove = (id: string) => {
    recordHistory();
    setWidgets((prev) => prev.filter((w) => w.id !== id));
    if (editingId === id) setEditingId(null);
    if (selectedId === id) setSelectedId(null);
    setActiveFocus((prev) => (prev?.widgetId === id ? null : prev));
  };

  const moveLayer = (id: string, dir: -1 | 1) => {
    const i = widgetsRef.current.findIndex((w) => w.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= widgetsRef.current.length) return;
    recordHistory();
    setWidgets((prev) => {
      const from = prev.findIndex((w) => w.id === id);
      const to = from + dir;
      if (from < 0 || to < 0 || to >= prev.length) return prev;
      const next = [...prev];
      [next[from], next[to]] = [next[to], next[from]];
      return next;
    });
  };

  const alignSelected = (mode: AlignMode) => {
    if (!selectedId) {
      showToast('เลือกองค์ประกอบก่อนจัดแนว');
      return;
    }
    recordHistory();
    setWidgets((prev) =>
      prev.map((w) => {
        if (w.id !== selectedId) return w;
        const b = alignBox(w.layout, mode);
        return { ...w, layout: { x: b.x, y: b.y, w: b.w, h: b.h } };
      }),
    );
  };

  const duplicate = (w: Widget) => {
    const clone = cloneWidget(w, widgetsRef.current);
    recordHistory();
    setWidgets((prev) => insertAfterWidget(prev, w.id, clone));
    setSelectedId(clone.id);
    setActiveFocus(null);
  };

  const copySelected = () => {
    if (!selectedWidget) return;
    clipboardRef.current = structuredClone(selectedWidget);
    showToast('คัดลอกองค์ประกอบแล้ว');
  };

  const cutSelected = () => {
    if (!selectedWidget) return;
    clipboardRef.current = structuredClone(selectedWidget);
    remove(selectedWidget.id);
    showToast('ตัดองค์ประกอบแล้ว');
  };

  const pasteClipboard = () => {
    const clip = clipboardRef.current;
    if (!clip) return;
    const clone = cloneWidget(clip, widgetsRef.current);
    recordHistory();
    setWidgets((prev) => insertAfterWidget(prev, selectedId, clone));
    setSelectedId(clone.id);
    setEditingId(null);
    setActiveFocus(null);
    showToast('วางองค์ประกอบแล้ว');
  };

  const paintSelected = (value: string) => {
    if (!selectedId) return;
    recordHistory();
    setWidgets((prev) =>
      prev.map((w) => (w.id === selectedId ? { ...w, accent: value || undefined } : w)),
    );
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (interaction) return;
      if (source) {
        if (e.key === 'Escape') setSource(null);
        return;
      }
      if (e.key === 'Escape') {
        if (editingId) {
          setEditingId(null);
          setFormError('');
          return;
        }
        if (selectedId) {
          setSelectedId(null);
          setActiveFocus(null);
        }
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod) {
        if (key === 'c' || key === 'x' || key === 'd') {
          if (!selectedWidget) return;
          e.preventDefault();
          if (key === 'c') copySelected();
          else if (key === 'x') cutSelected();
          else duplicate(selectedWidget);
          return;
        }
        if (key === 'v') {
          if (!clipboardRef.current) return;
          e.preventDefault();
          pasteClipboard();
          return;
        }
        if (key === 'z') {
          const canUndo = e.shiftKey ? future.length > 0 : past.length > 0;
          if (!canUndo) return;
          e.preventDefault();
          if (e.shiftKey) redo();
          else undo();
          return;
        }
        if (key === 'y') {
          if (future.length === 0) return;
          e.preventDefault();
          redo();
          return;
        }
        return;
      }
      if (!selectedId) return;
      const step = e.shiftKey ? 2 : 0.5;
      const moves: Record<string, [number, number]> = {
        ArrowLeft: [-step, 0],
        ArrowRight: [step, 0],
        ArrowUp: [0, -step],
        ArrowDown: [0, step],
      };
      const move = moves[e.key];
      if (move) {
        e.preventDefault();
        recordHistory();
        const [dx, dy] = move;
        setWidgets((prev) =>
          prev.map((w) => {
            if (w.id !== selectedId) return w;
            return {
              ...w,
              layout: {
                ...w.layout,
                x: clamp(round(w.layout.x + dx), 0, 100 - w.layout.w),
                y: clamp(round(w.layout.y + dy), 0, 100 - w.layout.h),
              },
            };
          }),
        );
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        remove(selectedId);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, selectedWidget, editingId, source, past, future, activePageId, interaction]);

  useEffect(() => {
    if (!selectedId || source) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.closest('.builder-widget')) return;
      if (
        target.closest(
          'button, a, input, textarea, select, label, [role="toolbar"], [role="button"], .modal, .modal-backdrop, .toast, .quick-color',
        )
      ) {
        return;
      }
      setSelectedId(null);
      setEditingId(null);
      setInteraction(null);
      setActiveFocus(null);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [selectedId, source]);

  const switchPage = (id: string) => {
    if (id === activePageId) return;
    setActivePageId(id);
    clearPageSelection();
  };

  const addPage = () => {
    recordHistory();
    const id = newPageId();
    const name = nextPageName(pages);
    setPages((prev) => [...prev, { id, name, widgets: [] }]);
    setActivePageId(id);
    clearPageSelection();
    showToast('เพิ่มหน้ากระดาษใหม่แล้ว — เพิ่มองค์ประกอบได้เลย');
  };

  const addTemplatePage = (templateId: string) => {
    const tpl = LAYOUT_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) return;
    recordHistory();
    const id = newPageId();
    const widgets = presetLayout(tpl.build(), page.orientation, page.paper === 'A5', arrangeMode);
    setPages((prev) => [...prev, { id, name: tpl.name, widgets }]);
    setActivePageId(id);
    clearPageSelection();
    showToast(`เพิ่มหน้า “${tpl.name}” แล้ว — ${tpl.hint}`);
  };

  const removePage = () => {
    if (pages.length <= 1) return;
    if (!window.confirm(`ลบ “${activePage.name}” และองค์ประกอบทั้งหมดในหน้านี้?`)) return;
    recordHistory();
    const index = pages.findIndex((p) => p.id === activePageId);
    const next = pages.filter((p) => p.id !== activePageId);
    setPages(next);
    setActivePageId(next[Math.min(index, next.length - 1)].id);
    clearPageSelection();
    showToast('ลบหน้ากระดาษแล้ว');
  };

  const resetAll = () => {
    recordHistory();
    const firstPage: BuilderPage = { id: 'page-1', name: 'หน้า 1', widgets: defaultWidgets() };
    setPages([firstPage]);
    setActivePageId(firstPage.id);
    setPage(DEFAULT_PAGE);
    clearPageSelection();
    setFormError('');
    window.setTimeout(fitWidth, 0);
  };

  const adoptSharedLayout = () => {
    if (!sharedMode) return;
    if (!window.confirm('บันทึกแดชบอร์ดที่แชร์มาทับข้อมูลในเครื่องนี้หรือไม่?')) return;
    try {
      persistBuilder(pages, activePageId, page);
      setSaveError(false);
    } catch {
      setSaveError(true);
      showToast('บันทึกไม่สำเร็จ — ยังไม่ทับข้อมูลเดิมในเครื่อง');
      return;
    }
    const url = new URL(window.location.href);
    url.searchParams.delete('layout');
    url.searchParams.delete('print');
    window.history.replaceState(null, '', url);
    setSharedMode(false);
    setSaved(true);
    showToast('บันทึกแดชบอร์ดจากลิงก์ลงเครื่องนี้แล้ว');
  };

  const discardSharedLayout = () => {
    const url = new URL(window.location.href);
    url.searchParams.delete('layout');
    url.searchParams.delete('print');
    window.location.replace(url.toString());
  };

  const buildShareUrl = (withPrint: boolean) => {
    const url = new URL(window.location.href);
    url.search = '';
    url.searchParams.set('page', 'builder');
    url.searchParams.set('layout', encodeLayout(pages, page, activePageId));
    if (withPrint) url.searchParams.set('print', '1');
    return url.toString();
  };

  const copyLink = async (withPrint: boolean) => {
    const url = buildShareUrl(withPrint);
    try {
      await navigator.clipboard.writeText(url);
      setToast(
        withPrint
          ? 'คัดลอกลิงก์สั่งพิมพ์แล้ว — เปิดลิงก์จะเข้าสู่หน้าพิมพ์ทันที'
          : 'คัดลอกลิงก์แชร์แล้ว — ผู้อื่นเปิดแล้วเห็นเลย์เอาต์เดียวกัน',
      );
    } catch {
      window.prompt('คัดลอกลิงก์นี้เพื่อส่งต่อ', url);
      return;
    }
    window.setTimeout(() => setToast(''), 3200);
  };

  return (
    <div className="page builder-page">
      <div className="page-head">
        <div>
          <h1>จัดเรียงแดชบอร์ด</h1>
          <p className="page-sub">ลากการ์ดวางและปรับขนาด แล้วพิมพ์หรือบันทึก PDF</p>
        </div>
        <div className="page-actions">
          <span className={`save-pill${saved ? ' on' : ''}${saveError ? ' error' : ''}`}>
            <Icon name={saveError ? 'alert' : saved ? 'check' : 'file'} size={14} />
            {sharedMode
              ? 'ลิงก์แชร์ · ยังไม่บันทึกทับ'
              : saveError
                ? 'บันทึกไม่สำเร็จ — พื้นที่เก็บข้อมูลอาจเต็ม'
                : saved
                  ? 'บันทึกอัตโนมัติแล้ว'
                  : 'บันทึกในเบราว์เซอร์นี้'}
          </span>
          <button type="button" className="btn" onClick={resetAll}>คืนค่าเริ่มต้น</button>
        </div>
      </div>

      {sharedMode ? (
        <div className="share-banner" role="status">
          <div className="share-banner-copy">
            <Icon name="alert" size={18} />
            <div>
              <strong>กำลังเปิดแดชบอร์ดจากลิงก์แชร์</strong>
              <span>แก้ไขและพิมพ์ได้ตามปกติ · ยังไม่บันทึกทับข้อมูลในเครื่องจนกว่าจะกด “บันทึกทับข้อมูลในเครื่อง”</span>
            </div>
          </div>
          <div className="share-banner-actions">
            <button type="button" className="btn small" onClick={discardSharedLayout}>
              กลับไปแดชบอร์ดของฉัน
            </button>
            <button type="button" className="btn small primary" onClick={adoptSharedLayout}>
              บันทึกทับข้อมูลในเครื่อง
            </button>
          </div>
        </div>
      ) : null}

      <div className="builder-layout">
        <aside className="builder-side">
          {selectedWidget && editingId !== selectedWidget.id ? (
            <div className="quick-color">
              <div className="quick-color-head">
                <span>สีขององค์ประกอบที่เลือก</span>
                <div className="quick-color-title">
                  <b title={selectedWidget.title}>{selectedWidget.title}</b>
                  <button
                    type="button"
                    className="icon-btn"
                    title="ปิดตัวเลือกสี"
                    aria-label="ปิดตัวเลือกสี"
                    onClick={() => setSelectedId(null)}
                  >
                    ×
                  </button>
                </div>
              </div>
              <div className="accent-row">
                <div className="accent-presets" role="radiogroup" aria-label="สีขององค์ประกอบที่เลือก">
                  <button
                  type="button"
                  role="radio"
                  aria-checked={!selectedWidget.accent}
                  aria-label="ใช้สีตามสไตล์"
                  title="ใช้สีตามสไตล์"
                  className={`accent-chip auto${!selectedWidget.accent ? ' active' : ''}`}
                  onClick={() => paintSelected('')}
                >
                  ตามสไตล์
                </button>
                {ACCENT_PRESETS.map((a) => (
                  <button
                    key={a.value}
                    type="button"
                    role="radio"
                    aria-checked={selectedWidget.accent === a.value}
                    aria-label={a.label}
                    title={a.label}
                    className={`accent-chip${selectedWidget.accent === a.value ? ' active' : ''}`}
                    onClick={() => paintSelected(a.value)}
                  >
                    <i style={{ background: a.value }} />
                  </button>
                  ))}
                </div>
                <label className="accent-custom" title="เลือกสีเอง">
                  <input
                    type="color"
                    value={selectedWidget.accent || '#374151'}
                    onChange={(e) => paintSelected(e.target.value)}
                    aria-label="เลือกสีขององค์ประกอบเอง"
                  />
                  <span>สีเอง</span>
                </label>
              </div>
            </div>
          ) : null}

          <div className="builder-side-head">
            <h2>{editingId ? 'แก้ไของค์ประกอบ' : 'เพิ่มองค์ประกอบ'}</h2>
          </div>

          <label className="field">
            <span>ประเภทองค์ประกอบ</span>
            <select
              value={kind}
              onChange={(e) => {
                const next = e.target.value as Kind;
                resetForm(next);
              }}
            >
              {(Object.keys(KIND_LABEL) as Kind[]).map((k) => (
                <option key={k} value={k}>{KIND_LABEL[k]}</option>
              ))}
            </select>
          </label>

          {kind === 'text' ? (
            <>
              <label className="field">
                <span>หัวข้อ</span>
                <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="เช่น ข้อสังเกตประจำเดือน" />
              </label>
              <label className="field">
                <span>เนื้อหา (ขึ้นบรรทัดใหม่ได้)</span>
                <textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} />
              </label>
            </>
          ) : (
            <>
              {kind !== 'bar' && kind !== 'stacked' && kind !== 'heatmap' && kind !== 'gauge' && kind !== 'donut' && kind !== 'rate' && kind !== 'rates' ? (
                <label className="field">
                  <span>หน่วยงาน</span>
                  <select
                    value={unitId}
                    onChange={(e) => {
                      const nextUnit = e.target.value;
                      setUnitId(nextUnit);
                      const opts = metricsForUnit(nextUnit, role);
                      if (!opts.some((m: Metric) => m.id === metricId)) {
                        setMetricId((opts[0] ?? DATA.metrics[0]).id);
                      }
                    }}
                  >
                    {DATA.units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                  </select>
                </label>
              ) : null}

              {kind === 'multiline' ? (
                <label className="field">
                  <span>ตัวชี้วัด (เลือกหลายรายการ)</span>
                  <select
                    multiple
                    size={6}
                    value={metricIds}
                    onChange={(e) => {
                      const next = Array.from(e.target.selectedOptions, (o) => o.value);
                      setMetricIds(next.length ? next : [metricId]);
                      if (next[0]) setMetricId(next[0]);
                    }}
                  >
                    {Object.keys(DATA.categories)
                      .filter((id) => canViewCategory(role, id))
                      .map((cat) => {
                        const opts = everyMetric.filter((m) => m.category === cat);
                        if (!opts.length) return null;
                        return (
                          <optgroup key={cat} label={categoryLabel(cat)}>
                            {opts.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                          </optgroup>
                        );
                      })}
                  </select>
                </label>
              ) : null}

              {kind !== 'stacked' && kind !== 'heatmap' && kind !== 'gauge' && kind !== 'multiline' && kind !== 'rates' ? (
              <label className="field">
                <span>ตัวชี้วัด</span>
                <select value={metricId} onChange={(e) => setMetricId(e.target.value)}>
                  {metricOptions.length === 0 ? (
                    <option value="">— ไม่มีตัวชี้วัดที่ใช้ได้ —</option>
                  ) : (
                    Object.keys(DATA.categories)
                      .filter((id) => id !== 'quality' || role === 'data')
                      .map((cat) => {
                        const opts = metricOptions.filter((m) => m.category === cat);
                        if (!opts.length) return null;
                        return (
                          <optgroup key={cat} label={categoryLabel(cat)}>
                            {opts.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                          </optgroup>
                        );
                      }                    )
                  )}
                </select>
              </label>
              ) : null}

              {kind === 'donut' || kind === 'rate' || kind === 'multiline' ? (
                <div className="field">
                  <span>หน่วยงาน (เลือกได้หลายรายการ)</span>
                  <div className="chips">
                    {DATA.units.map((u) => (
                      <button
                        type="button"
                        key={u.id}
                        className={`chip${unitIds.includes(u.id) ? ' active' : ''}`}
                        aria-pressed={unitIds.includes(u.id)}
                        onClick={() =>
                          setUnitIds((prev) => (prev.includes(u.id) ? prev.filter((x) => x !== u.id) : [...prev, u.id]))
                        }
                      >
                        {u.short}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              {kind === 'rate' ? (
                <label className="field">
                  <span>ตัวหาร (ตัวชี้วัดของแต่ละหน่วยงาน)</span>
                  <select value={denomId} onChange={(e) => setDenomId(e.target.value)}>
                    {everyMetric.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </select>
                </label>
              ) : null}

              {kind === 'donut' || kind === 'rate' || kind === 'kpi' || kind === 'bar' || kind === 'gauge' ? (
                <label className="field">
                  <span>เดือนที่แสดง</span>
                  <select value={to} onChange={(e) => setTo(e.target.value)}>
                    {periodOptions()}
                  </select>
                </label>
              ) : (
                <div className="field-row">
                  <label className="field">
                    <span>ตั้งแต่</span>
                    <select value={from} onChange={(e) => { setFrom(e.target.value); if (e.target.value > to) setTo(e.target.value); }}>
                      {periodOptions()}
                    </select>
                  </label>
                  <label className="field">
                    <span>ถึง</span>
                    <select value={to} onChange={(e) => { setTo(e.target.value); if (e.target.value < from) setFrom(e.target.value); }}>
                      {periodOptions()}
                    </select>
                  </label>
                </div>
              )}

              <label className="field">
                <span>ชื่อที่แสดง (ไม่บังคับ)</span>
                <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={kind === 'stacked' || kind === 'heatmap' ? 'วันนอนรายหอผู้ป่วย' : kind === 'gauge' ? 'อัตราสำคัญ' : METRIC_MAP.get(metricId)?.name ?? ''} />
              </label>

              {kind === 'trend' || kind === 'grouped' ? (
                <label className="check-inline builder-check">
                  <input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} />
                  {kind === 'grouped' ? 'แสดงแท่งเทียบปีก่อน' : 'แสดงเส้นเทียบปีก่อน'}
                </label>
              ) : null}
            </>
          )}

          <div className="field">
            <span>สีเน้นขององค์ประกอบ</span>
            <div className="accent-row">
              <div className="accent-presets" role="radiogroup" aria-label="เลือกสีเน้นขององค์ประกอบ">
                <button
                type="button"
                role="radio"
                aria-checked={!widgetAccent}
                aria-label="ใช้สีตามสไตล์"
                title="ใช้สีตามสไตล์ของหน้า"
                className={`accent-chip auto${!widgetAccent ? ' active' : ''}`}
                onClick={() => setWidgetAccent('')}
              >
                ตามสไตล์
              </button>
              {ACCENT_PRESETS.map((a) => (
                <button
                  key={a.value}
                  type="button"
                  role="radio"
                  aria-checked={widgetAccent === a.value}
                  aria-label={a.label}
                  title={a.label}
                  className={`accent-chip${widgetAccent === a.value ? ' active' : ''}`}
                  onClick={() => setWidgetAccent(a.value)}
                >
                  <i style={{ background: a.value }} />
                </button>
                ))}
              </div>
              <label className="accent-custom" title="เลือกสีเอง">
                <input
                  type="color"
                  value={widgetAccent || '#374151'}
                  onChange={(e) => setWidgetAccent(e.target.value)}
                  aria-label="เลือกสีเน้นขององค์ประกอบเอง"
                />
                <span>สีเอง</span>
              </label>
            </div>
            <small className="field-hint">เฉพาะองค์ประกอบนี้</small>
          </div>

          <div className="builder-divider" />
          <div className="builder-side-head">
            <h2>ตำแหน่งและขนาด</h2>
          </div>
          <div className="field-row">
            <label className="field">
              <span>X (%)</span>
              <input type="number" min={0} max={100} step={1} value={rect.x} onChange={(e) => updateRect({ x: Number(e.target.value) })} />
            </label>
            <label className="field">
              <span>Y (%)</span>
              <input type="number" min={0} max={100} step={1} value={rect.y} onChange={(e) => updateRect({ y: Number(e.target.value) })} />
            </label>
          </div>
          <div className="field-row">
            <label className="field">
              <span>กว้าง (%)</span>
              <input type="number" min={MIN_W} max={100} step={1} value={rect.w} onChange={(e) => updateRect({ w: Number(e.target.value) })} />
            </label>
            <label className="field">
              <span>สูง (%)</span>
              <input type="number" min={MIN_H} max={100} step={1} value={rect.h} onChange={(e) => updateRect({ h: Number(e.target.value) })} />
            </label>
          </div>

          {formError ? <p className="form-error">{formError}</p> : null}

          <div className="builder-form-actions">
            <button type="button" className="btn primary" onClick={submit}>
              {editingId ? 'บันทึกการแก้ไข' : 'เพิ่มลงแดชบอร์ด'}
            </button>
            {editingId ? (
              <button type="button" className="btn" onClick={() => { setEditingId(null); setFormError(''); }}>ยกเลิก</button>
            ) : null}
          </div>

          <div className="builder-divider" />
          <div className="builder-side-head">
            <h2>หน้ากระดาษ</h2>
          </div>

          <div className="field-row">
            <label className="field">
              <span>ขนาดกระดาษ</span>
              <select value={page.paper} onChange={(e) => changePaper(e.target.value as PageSettings['paper'])}>
                <option value="A4">A4</option>
                <option value="A3">A3</option>
                <option value="A5">A5</option>
                <option value="Letter">Letter</option>
              </select>
            </label>
            <label className="field">
              <span>แนวกระดาษ</span>
              <select value={page.orientation} onChange={(e) => changeOrientation(e.target.value as PageSettings['orientation'])}>
                <option value="landscape">แนวนอน</option>
                <option value="portrait">แนวตั้ง</option>
              </select>
            </label>
          </div>

          <label className="field">
            <span>ระยะขอบ</span>
            <select value={page.margin} onChange={(e) => setPage((p) => ({ ...p, margin: e.target.value as PageSettings['margin'] }))}>
              <option value="narrow">แคบ 8 มม.</option>
              <option value="normal">ปกติ 14 มม.</option>
              <option value="wide">กว้าง 22 มม.</option>
            </select>
          </label>

          <div className="field">
            <span>สไตล์แดชบอร์ด</span>
            <div className="style-swatches" role="radiogroup" aria-label="เลือกสไตล์แดชบอร์ด">
              {DASH_STYLES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  role="radio"
                  aria-checked={page.style === s.id}
                  title={`${s.label} — ${s.hint}`}
                  data-id={s.id}
                  className={`style-swatch${page.style === s.id ? ' active' : ''}`}
                  onClick={() => setPage((p) => ({ ...p, style: s.id }))}
                >
                  <span className="swatch-paper" style={{ background: s.swatch[0] }}>
                    <span className="swatch-bar" style={{ background: s.swatch[1] }} />
                  </span>
                  <small>{s.label}</small>
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <span>สีเน้น</span>
            <div className="accent-row">
              <div className="accent-presets" role="radiogroup" aria-label="เลือกสีเน้นของแดชบอร์ด">
                <button
                type="button"
                role="radio"
                aria-checked={!page.accent}
                aria-label="ใช้สีตามสไตล์"
                title="ใช้สีตามสไตล์"
                className={`accent-chip auto${!page.accent ? ' active' : ''}`}
                onClick={() => setPage((p) => ({ ...p, accent: '' }))}
              >
                ตามสไตล์
              </button>
              {ACCENT_PRESETS.map((a) => (
                <button
                  key={a.value}
                  type="button"
                  role="radio"
                  aria-checked={page.accent === a.value}
                  aria-label={a.label}
                  title={a.label}
                  className={`accent-chip${page.accent === a.value ? ' active' : ''}`}
                  onClick={() => setPage((p) => ({ ...p, accent: a.value }))}
                >
                  <i style={{ background: a.value }} />
                </button>
                ))}
              </div>
              <label className="accent-custom" title="เลือกสีเอง">
                <input
                  type="color"
                  value={page.accent || '#374151'}
                  onChange={(e) => setPage((p) => ({ ...p, accent: e.target.value }))}
                  aria-label="เลือกสีเน้นเอง"
                />
                <span>สีเอง</span>
              </label>
            </div>
            <small className="field-hint">สีที่เลือกจะทับสีสไตล์</small>
          </div>

          <div className="builder-checks">
            <div className="settings-group">
              <label className="switch-row">
                <span className="switch-copy">
                  <b>แสดงหัวกระดาษ</b>
                </span>
                <input
                  type="checkbox"
                  checked={page.header}
                  onChange={(e) => setPage((p) => ({ ...p, header: e.target.checked }))}
                />
                <span className="switch-track" aria-hidden="true" />
              </label>
              {page.header ? (
                <div className="editor-block">
                  <label className="field">
                    <span>ชื่อหัวกระดาษ</span>
                    <input value={page.title} onChange={(e) => setPage((p) => ({ ...p, title: e.target.value }))} />
                  </label>
                  <label className="field">
                    <span>บรรทัดรอง</span>
                    <textarea
                      rows={2}
                      value={page.subtitle}
                      placeholder={'ขึ้นบรรทัดใหม่ได้ เช่น\nฝ่ายการพยาบาล · โรงพยาบาล…'}
                      onChange={(e) => setPage((p) => ({ ...p, subtitle: e.target.value }))}
                    />
                  </label>
                  <div className="field inline-field">
                    <span>จัดวาง</span>
                    <div className="chips">
                      {([
                        ['left', 'ซ้าย'],
                        ['center', 'กลาง'],
                        ['right', 'ขวา'],
                      ] as const).map(([id, label]) => (
                        <button
                          key={id}
                          type="button"
                          className={`chip${page.headerAlign === id ? ' active' : ''}`}
                          aria-pressed={page.headerAlign === id}
                          onClick={() => setPage((p) => ({ ...p, headerAlign: id }))}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <label className="field">
                    <span>ข้อมูลมุมขวา</span>
                    <textarea
                      rows={2}
                      value={page.meta}
                      placeholder={'เว้นว่าง = อัตโนมัติ\nช่วงข้อมูล · รุ่นข้อมูล · เลขหน้า'}
                      onChange={(e) => setPage((p) => ({ ...p, meta: e.target.value }))}
                    />
                  </label>
                </div>
              ) : null}
            </div>

            <div className="settings-group">
              <label className="switch-row">
                <span className="switch-copy">
                  <b>แสดงท้ายกระดาษ</b>
                </span>
                <input
                  type="checkbox"
                  checked={page.footer}
                  onChange={(e) => setPage((p) => ({ ...p, footer: e.target.checked }))}
                />
                <span className="switch-track" aria-hidden="true" />
              </label>
              {page.footer ? (
                <div className="editor-block">
                  <label className="field">
                    <span>ข้อความซ้าย</span>
                    <textarea
                      rows={2}
                      value={page.footerLeft}
                      placeholder={`เว้นว่าง = อัตโนมัติ\nที่มา: ${META.sourceFile}`}
                      onChange={(e) => setPage((p) => ({ ...p, footerLeft: e.target.value }))}
                    />
                  </label>
                  <label className="field">
                    <span>ข้อความขวา</span>
                    <textarea
                      rows={2}
                      value={page.footerRight}
                      placeholder={`เว้นว่าง = อัตโนมัติ\n${META.department} · ${META.dataVersion} · ข้อมูลรวมระดับเดือน/หน่วยงาน`}
                      onChange={(e) => setPage((p) => ({ ...p, footerRight: e.target.value }))}
                    />
                  </label>
                </div>
              ) : null}
            </div>
          </div>
        </aside>

        <section className="builder-canvas">
          <div className="builder-canvas-head">
            <div>
              <h2>แดชบอร์ดของฉัน</h2>
              <span>
                {pages.length} หน้า · {widgets.length} องค์ประกอบ · {page.paper}{' '}
                {page.orientation === 'landscape' ? 'แนวนอน' : 'แนวตั้ง'}
              </span>
            </div>
            <div className="builder-actions">
              <button type="button" className="btn small" onClick={() => copyLink(false)}>คัดลอกลิงก์แชร์</button>
              <button type="button" className="btn small" onClick={() => copyLink(true)}>ลิงก์สั่งพิมพ์</button>
              <button type="button" className="btn small primary" onClick={printNow}>พิมพ์ / บันทึก PDF</button>
            </div>
          </div>

          <div className="page-tabs">
            <div className="page-tab-list" role="tablist" aria-label="หน้ากระดาษ">
              {pages.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  role="tab"
                  aria-selected={p.id === activePageId}
                  className={`page-tab${p.id === activePageId ? ' active' : ''}`}
                  onClick={() => switchPage(p.id)}
                >
                  <span>{p.name}</span>
                  <small>{p.widgets.length} การ์ด</small>
                </button>
              ))}
            </div>
            <button type="button" className="btn small page-add" onClick={addPage}>+ เพิ่มหน้า</button>
            <label className="template-picker">
              <span>+ หน้าจากเทมเพลต</span>
              <select
                value=""
                onChange={(e) => {
                  if (e.target.value) addTemplatePage(e.target.value);
                }}
                aria-label="เลือกเทมเพลตหน้า"
              >
                <option value="">เลือกเทมเพลต…</option>
                {LAYOUT_TEMPLATES.map((t) => (
                  <option key={t.id} value={t.id} title={t.hint}>{t.name}</option>
                ))}
              </select>
            </label>
            {pages.length > 1 ? (
              <button type="button" className="btn small" onClick={removePage}>ลบหน้านี้</button>
            ) : null}
          </div>

          <div className="paper-tools">
            <div className="zoom-group">
              <button type="button" className="icon-btn" onClick={() => setZoom((z) => clamp(round(z - 0.1), 0.35, 2))} aria-label="ย่อ">−</button>
              <span>{Math.round(zoom * 100)}%</span>
              <button type="button" className="icon-btn" onClick={() => setZoom((z) => clamp(round(z + 0.1), 0.35, 2))} aria-label="ขยาย">+</button>
            </div>
            <button type="button" className="btn small" onClick={fitWidth}>พอดีความกว้าง</button>
            <button type="button" className="btn small" onClick={() => setZoom(1)}>100%</button>
            <label className="template-picker">
              <span>รูปแบบจัดวาง</span>
              <select value={arrangeMode} onChange={(e) => setArrangeMode(e.target.value as ArrangeMode)} aria-label="รูปแบบการจัดวาง">
                {(Object.keys(ARRANGE_LABEL) as ArrangeMode[]).map((m) => (
                  <option key={m} value={m}>{ARRANGE_LABEL[m]}</option>
                ))}
              </select>
            </label>
            <button type="button" className="btn small" onClick={arrangePage}>จัดหน้าให้พอดี</button>
            <span className="paper-tools-hint">ลากย้าย/ปรับขนาด · ลูกศรขยับ · Alt ปิดจัดแนว · Ctrl+C/V · คลิกพื้นที่ว่างเพื่อยกเลิกเลือก</span>
          </div>

          <div className="align-bar" role="toolbar" aria-label="จัดแนวองค์ประกอบที่เลือก">
            <span className="align-label">จัดแนว</span>
            {ALIGN_BUTTONS.map((b) => (
              <button
                key={b.mode}
                type="button"
                className={`btn small align-btn${b.mode === 'center' ? ' strong' : ''}`}
                disabled={!selectedId}
                onClick={() => alignSelected(b.mode)}
              >
                {b.label}
              </button>
            ))}
            <label className="check-inline align-snap">
              <input type="checkbox" checked={snapOn} onChange={(e) => setSnapOn(e.target.checked)} />
              ช่วยจัดแนวอัตโนมัติ
            </label>
          </div>

          <style>{`@page { size: ${page.paper} ${page.orientation}; margin: 0; }`}</style>

          <div className="paper-shell" ref={shellRef}>
            <div className="paper-zoom" style={{ zoom } as CSSProperties}>
              {pages.map((p, pageIndex) => (
              <div
                key={p.id}
                className={`paper${p.id === activePageId ? ' is-active' : ''}`}
                data-paper={page.paper}
                data-style={page.style}
                style={paperStyle}
              >
                {page.header ? (
                  <header className="paper-head" data-align={page.headerAlign}>
                    <div className="paper-head-main">
                      <div
                        className="paper-title paper-edit"
                        contentEditable
                        suppressContentEditableWarning
                        spellCheck={false}
                        role="textbox"
                        aria-label="ชื่อหัวกระดาษ"
                        title="คลิกเพื่อแก้ไขหัวกระดาษ"
                        onBlur={(e) => {
                          const v = e.currentTarget.innerText.trim();
                          setPage((s) => ({ ...s, title: v }));
                        }}
                      >
                        {page.title || DEFAULT_PAGE.title}
                      </div>
                      <div
                        className="paper-sub paper-edit"
                        contentEditable
                        suppressContentEditableWarning
                        spellCheck={false}
                        role="textbox"
                        aria-label="บรรทัดรองหัวกระดาษ"
                        aria-multiline="true"
                        title="คลิกเพื่อแก้ไขบรรทัดรอง"
                        onBlur={(e) => {
                          const v = e.currentTarget.innerText.replace(/\n{3,}/g, '\n\n').trim();
                          setPage((s) => ({ ...s, subtitle: v }));
                        }}
                      >
                        {page.subtitle}
                      </div>
                    </div>
                    <div
                      className="paper-meta paper-edit"
                      contentEditable
                      suppressContentEditableWarning
                      spellCheck={false}
                      role="textbox"
                      aria-label="ข้อมูลมุมขวาของหัวกระดาษ"
                      aria-multiline="true"
                      title="คลิกเพื่อแก้ไขข้อมูลหัวกระดาษ"
                      onBlur={(e) => {
                        const v = e.currentTarget.innerText.replace(/\n{3,}/g, '\n\n').trim();
                        const auto = `${periodLabel(MONTHLY_2026[0])} – ${periodLabel(MONTHLY_2026[MONTHLY_2026.length - 1])}\n${META.dataVersion} · ${page.paper} ${page.orientation === 'landscape' ? 'แนวนอน' : 'แนวตั้ง'}\nหน้า ${pageIndex + 1}/${pages.length}`;
                        setPage((s) => ({ ...s, meta: v === auto ? '' : v }));
                      }}
                    >
                      {page.meta.trim()
                        ? page.meta
                        : `${periodLabel(MONTHLY_2026[0])} – ${periodLabel(MONTHLY_2026[MONTHLY_2026.length - 1])}\n${META.dataVersion} · ${page.paper} ${page.orientation === 'landscape' ? 'แนวนอน' : 'แนวตั้ง'}\nหน้า ${pageIndex + 1}/${pages.length}`}
                    </div>
                  </header>
                ) : null}

                <div className="paper-canvas">
                  <div className="paper-axis axis-v" aria-hidden="true" />
                  <div className="paper-axis axis-h" aria-hidden="true" />
                  {p.id === activePageId
                    ? [...guides.x.map((x) => (
                        <div key={`gx-${x}`} className="snap-guide v" style={{ left: `${x}%` }} aria-hidden="true" />
                      )), ...guides.y.map((y) => (
                        <div key={`gy-${y}`} className="snap-guide h" style={{ top: `${y}%` }} aria-hidden="true" />
                      ))]
                    : null}

                  {p.widgets.length === 0 ? (
                    <div className="empty-canvas">
                      <Icon name="chart" size={28} />
                      <strong>หน้านี้ยังไม่มีองค์ประกอบ</strong>
                      <span>เพิ่มองค์ประกอบจากด้านซ้าย</span>
                    </div>
                  ) : null}

                  {p.widgets.map((w) => {
                    const meta = METRIC_MAP.get(w.metricId);
                    const wUnit = DATA.units.find((u) => u.id === w.unitId);
                    const locked = meta ? !canViewMetric(role, meta) : false;
                    const selected = selectedId === w.id;
                    return (
                      <article
                        key={w.id}
                        className={`panel builder-widget free${selected ? ' selected' : ''}${interaction?.id === w.id ? ' interacting' : ''}`}
                        style={{
                          left: `${w.layout.x}%`,
                          top: `${w.layout.y}%`,
                          width: `${w.layout.w}%`,
                          height: `${w.layout.h}%`,
                          ...(w.accent
                            ? {
                                '--w-accent': w.accent,
                                '--w-tool': w.accent,
                                '--w-head-fg': w.accent,
                                '--w-head-bg': tint(w.accent, 0.92),
                                '--w-border': tint(w.accent, 0.72),
                              }
                            : {}),
                        }}
                        onPointerDown={() => setSelectedId(w.id)}
                      >
                        <header
                          className="widget-head"
                          onPointerDown={(e) => beginInteraction(e, w, 'move')}
                          title="ลากเพื่อย้าย"
                        >
                          <span className="widget-grip" aria-hidden="true">⋮⋮</span>
                          <div className="widget-title">
                            <b>{w.title}</b>
                            <span>
                              {w.kind === 'text'
                                ? 'ข้อความอิสระ'
                                : w.kind === 'stacked' || w.kind === 'heatmap'
                                  ? 'วันนอนหลายหอผู้ป่วย'
                                  : w.kind === 'rates'
                                    ? 'อัตราจากตัวตั้ง ÷ ตัวหาร'
                                  : w.kind === 'gauge'
                                    ? 'อัตราสำคัญ 3 ตัว'
                                    : `${meta?.name ?? 'ตัวชี้วัด'} · ${w.kind === 'bar' ? 'หลายหน่วยงาน' : wUnit?.short ?? ''}`}
                            </span>
                          </div>
                          <div className="widget-tools">
                            {w.kind === 'kpi' || w.kind === 'trend' || w.kind === 'table' || w.kind === 'grouped' ? (
                              <button type="button" className="icon-btn" title="เปิดตารางข้อมูล" onClick={() => { setActiveFocus(null); setSource({ unitId: w.unitId, metricId: w.metricId, period: w.to }); }} aria-label="เปิดตารางข้อมูล">
                                <Icon name="file" size={15} />
                              </button>
                            ) : null}
                            <button type="button" className="icon-btn" title="แก้ไข" onClick={() => startEdit(w)} aria-label="แก้ไของค์ประกอบ">
                              <Icon name="edit" size={15} />
                            </button>
                            <button type="button" className="icon-btn" title="ทำสำเนา" onClick={() => duplicate(w)} aria-label="ทำสำเนาองค์ประกอบ">⧉</button>
                            <button type="button" className="icon-btn" title="เลื่อนชั้นขึ้น" onClick={() => moveLayer(w.id, 1)} aria-label="เลื่อนชั้นขึ้น">↑</button>
                            <button type="button" className="icon-btn" title="เลื่อนชั้นลง" onClick={() => moveLayer(w.id, -1)} aria-label="เลื่อนชั้นลง">↓</button>
                            <button type="button" className="icon-btn danger" title="ลบ" onClick={() => remove(w.id)} aria-label="ลบองค์ประกอบ">×</button>
                          </div>
                        </header>

                        <div className="widget-body">
                          {w.kind === 'text' ? (
                            <div className="widget-text">
                              {w.text.split('\n').map((line, i) => (line.trim() ? <p key={i}>{line}</p> : null))}
                            </div>
                          ) : locked ? (
                            <div className="lock-inline"><Icon name="shield" size={16} /> ต้องมีสิทธิ์ผู้รับผิดชอบข้อมูลเพื่อดูตัวชี้วัดนี้</div>
                          ) : meta ? (
                            <WidgetBody
                              widget={w}
                              metric={meta}
                              threshold={threshold}
                              role={role}
                              selectedKey={activeFocus?.widgetId === w.id ? activeFocus.key : null}
                              onOpen={(target, key) => {
                                setSource(target);
                                setActiveFocus(key ? { widgetId: w.id, key } : null);
                              }}
                            />
                          ) : (
                            <div className="lock-inline">ไม่พบตัวชี้วัดนี้ในชุดข้อมูลปัจจุบัน</div>
                          )}
                        </div>

                        {selected
                          ? HANDLES.map((dir) => (
                              <span
                                key={dir}
                                className={`resize-handle h-${dir}`}
                                onPointerDown={(e) => beginInteraction(e, w, 'resize', dir)}
                                aria-hidden="true"
                              />
                            ))
                          : null}
                      </article>
                    );
                  })}
                </div>

                {page.footer ? (
                  <footer className="paper-foot">
                    <span
                      className="paper-edit"
                      contentEditable
                      suppressContentEditableWarning
                      spellCheck={false}
                      role="textbox"
                      aria-label="ข้อความท้ายกระดาษด้านซ้าย"
                      aria-multiline="true"
                      title="คลิกเพื่อแก้ไขท้ายกระดาษ"
                      onBlur={(e) => {
                        const v = e.currentTarget.innerText.replace(/\n{3,}/g, '\n\n').trim();
                        const auto = `ที่มา: ${META.sourceFile}`;
                        setPage((s) => ({ ...s, footerLeft: v === auto ? '' : v }));
                      }}
                    >
                      {page.footerLeft.trim() ? page.footerLeft : `ที่มา: ${META.sourceFile}`}
                    </span>
                    <span
                      className="paper-edit"
                      contentEditable
                      suppressContentEditableWarning
                      spellCheck={false}
                      role="textbox"
                      aria-label="ข้อความท้ายกระดาษด้านขวา"
                      aria-multiline="true"
                      title="คลิกเพื่อแก้ไขท้ายกระดาษ"
                      onBlur={(e) => {
                        const v = e.currentTarget.innerText.replace(/\n{3,}/g, '\n\n').trim();
                        const auto = `${META.department} · ${META.dataVersion} · ข้อมูลรวมระดับเดือน/หน่วยงาน`;
                        setPage((s) => ({ ...s, footerRight: v === auto ? '' : v }));
                      }}
                    >
                      {page.footerRight.trim()
                        ? page.footerRight
                        : `${META.department} · ${META.dataVersion} · ข้อมูลรวมระดับเดือน/หน่วยงาน`}
                    </span>
                  </footer>
                ) : null}
              </div>
              ))}
            </div>
          </div>
        </section>
      </div>

      {toast ? (
        <div className="toast" role="status">
          <Icon name="check" size={16} /> {toast}
        </div>
      ) : null}

      {source ? <DataTableModal query={source} role={role} threshold={threshold} onClose={() => setSource(null)} /> : null}
    </div>
  );
}
