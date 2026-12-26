import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from './api';
import { analysisDatePreset } from './analysis-date-presets.mjs';
import { workoutProvenance } from './workout-provenance.mjs';
import { addWeeks } from './week-navigation.mjs';
import { summarizeWeek, weekComparisonChanges, weekComparisonLoadChart } from './week-comparison.mjs';
import { weekLoadTrend } from './week-load-trend.mjs';
import { weekYearAgoComparison, yearAgoStart } from './week-year-ago.mjs';
import { weeklyReportCsv, weekArchiveCsv, weekArchiveNotesCsv, weekComparisonCsv } from './week-report.mjs';
import { weekNoteSummary } from './week-note-summary.mjs';
import { WEEK_TAGS, weekTag, weekTagLabel } from './week-tags.mjs';
import { filterWeekArchive, retainVisibleArchiveSelections } from './week-archive-search.mjs';
import { alignedWeekStart, weekAlignment } from './week-alignment.mjs';
import { filterWeekSessions, weekSportOptions } from './week-session-filters.mjs';
import { monthReportCsv, monthComparisonCsv } from './month-report.mjs';
import { monthTitle, shiftMonth } from './month-navigation.mjs';
import { monthComparison, monthSportComparison } from './month-comparison.mjs';
import { monthWeightTrend, monthWeightDayLabel } from './month-weight-trend.mjs';
import { searchKey, workoutTargetId } from './global-search.mjs';
import { AdherenceSkeleton, AnalysisSkeleton, FuelingSkeleton, MonthContentSkeleton, PlanMealsSkeleton, SkeletonChart, SkeletonInline, SkeletonKeyValue, SkeletonRows } from './skeletons';
import { pad, todayStr, fmt, dateIt, fullDateIt, archivePeriodLabel, clock, categoryLabel, sportTypeLabel, workoutTargetText, comparisonMeasure, comparisonPace, comparisonOptional, csvCell, comparisonCsv } from './views-format.mjs';
import { weatherConditionLabel, weatherForecast } from './weather-forecast.mjs';

type Any = Record<string, any>;
function downloadCsv(filename: string, text: string) {
  const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
  const href = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = href; link.download = filename;
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}
const REPETITION_COLUMNS: Record<string, { label: string; unit: string; digits: number; pace?: boolean }> = {
  power: { label: 'Potenza', unit: 'W', digits: 0 },
  pace: { label: 'Passo', unit: '/km', digits: 0, pace: true },
  hr: { label: 'FC', unit: 'bpm', digits: 0 }
};
const REPETITION_FIELDS: Record<string, string> = { power: 'avgPower', pace: 'avgPaceSecPerKm', hr: 'avgHr' };
const REPETITION_DELTAS: Record<string, string> = { power: 'powerW', pace: 'paceSecPerKm', hr: 'hrBpm' };

const INSTANCE_COLUMNS: Record<string, { label: string; unit: string; digits: number; pace?: boolean }> = {
  power: { label: 'Potenza', unit: 'W', digits: 0 },
  pace: { label: 'Passo', unit: '/km', digits: 0, pace: true },
  hr: { label: 'FC', unit: 'bpm', digits: 0 }
};
const INSTANCE_FIELDS: Record<string, string> = { power: 'avgPower', pace: 'avgPaceSecPerKm', hr: 'avgHr' };
const INSTANCE_CHANGES: Record<string, string> = { power: 'powerW', pace: 'paceSecPerKm', hr: 'hrBpm' };

/** Confronto in una riga con la mediana delle ultime 4 attività simili. */
function RecentMedianLine({ recent, currentPower, currentDecoupling, label }: { recent: Any; currentPower: any; currentDecoupling: any; label: string }) {
  const parts: string[] = [];
  if (recent.powerW !== null) parts.push(`potenza media ${Number(recent.powerW) > 0 ? '+' : ''}${fmt(recent.powerW, 1)} W (${fmt(recent.powerCurrent, 1)} contro mediana ${fmt(recent.powerMedian, 1)} W)`);
  if (recent.decouplingPct !== null) parts.push(`deriva ${Number(recent.decouplingPct) > 0 ? '+' : ''}${fmt(recent.decouplingPct, 1)} punti (${fmt(currentDecoupling, 1)}% contro ${fmt(recent.decouplingMedian, 1)}%)`);
  if (!parts.length) return null;
  return (
    <p className="hint recent-median">Come questa uscita rispetto alle tue recenti {label} (mediana di {recent.compared?.length || 0} attività simili, stream Intervals): {parts.join(' · ')}.</p>
  );
}
/** CSV delle sintesi di carico mensile e settimanale e della potenza misurata. */
function summaryChartsCsv(monthlyLoad: Any[], weeks: Any[], loadWeeks: Any[]) {
  const lines: string[] = ['# Fonte: analisi stream Intervals', '# Carico mensile dalle sole attività analizzate'];
  lines.push(['mese', 'carico', 'attivita'].join(','));
  for (const m of monthlyLoad) lines.push([m.month, m.load ?? '', m.activities ?? ''].map(csvCell).join(','));
  if (loadWeeks.length) {
    lines.push('');
    lines.push('# Carico registrato e attività analizzate per settimana');
    lines.push(['settimana', 'carico', 'attivita'].join(','));
    for (const w of loadWeeks) lines.push([w.week, w.load ?? '', w.activities ?? ''].map(csvCell).join(','));
  }
  if (weeks.length) {
    lines.push('');
    lines.push('# Potenza media di lavoro misurata negli stream Intervals, per settimana');
    lines.push(['settimana', 'potenza_media_W', 'attivita'].join(','));
    for (const w of weeks) lines.push([w.week, w.avgPower ?? '', w.activities ?? ''].map(csvCell).join(','));
  }
  return lines.join('\n');
}
/** Carico totale registrato e attività analizzate per settimana, fino a 12 settimane. */
function WeeklyLoadChart({ weeks }: { weeks: Any[] }) {
  if (!weeks.length) return null;
  const max = Math.max(...weeks.map((week) => Number(week.load) || 0), 1);
  return (
    <section className="weekly-load" aria-label="Carico di allenamento e attività per settimana">
      <div className="card-head"><span className="kicker">Carico settimanale</span><span className="mini">{weeks.length} settimane</span></div>
      <ol className="bars small weekly-load-bars" role="list">
        {weeks.map((week: Any) => {
          const load = Number(week.load) || 0;
          const activities = Number(week.activities) || 0;
          const label = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'numeric' }).format(new Date(`${week.week}T12:00:00`));
          return <li className="bar-day" key={week.week} role="listitem" aria-label={`Settimana del ${label}: carico ${fmt(load)}, ${activities} attività analizzate`} title={`${week.week}: carico ${fmt(load)}, ${activities} attività analizzate`}>
            <span className="bar-val" aria-hidden="true">{fmt(load)}</span>
            <div className="bar-track" aria-hidden="true"><span style={{ height: `${load ? Math.max(6, Math.min(100, (load / max) * 100)) : 0}%` }} /></div>
            <span className="bar-label" aria-hidden="true">{label}</span>
            <span className="weekly-load-count" aria-hidden="true">{activities}</span>
          </li>;
        })}
      </ol>
      <p className="hint">Carico delle attività analizzate; la selezione date limita il periodo.</p>
    </section>
  );
}
/** Andamento di 12 settimane della potenza media di lavoro misurata. */
function WeeklyPowerTrend({ weeks }: { weeks: Any[] }) {
  const values = weeks.map((w: Any) => (w.avgPower == null ? null : Number(w.avgPower)));
  const valid = values.filter((v): v is number => v !== null && Number.isFinite(v));
  if (!valid.length) return null;
  const W = 320;
  const H = 72;
  let min = Math.min(...valid);
  let max = Math.max(...valid);
  if (max - min < 1) { max += 5; min -= 5; }
  const pad = (max - min) * 0.12;
  min -= pad;
  max += pad;
  const x = (i: number) => (weeks.length > 1 ? (i / (weeks.length - 1)) * W : W / 2);
  const y = (v: number) => H - ((v - min) / (max - min)) * H;
  const byIndex = new Map<number, { x: number; y: number; value: number; week: string }>();
  values.forEach((v, i) => { if (v !== null) byIndex.set(i, { x: x(i), y: y(v), value: v, week: weeks[i].week }); });
  const segments: { x1: number; y1: number; x2: number; y2: number; key: string }[] = [];
  for (let i = 1; i < weeks.length; i++) {
    const a = byIndex.get(i - 1);
    const b = byIndex.get(i);
    if (a && b) segments.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, key: `seg-${i}` });
  }
  const dots = [...byIndex.values()];
  return (
    <div className="power-trend">
      <div className="card-head"><span className="kicker">Potenza media di lavoro · 12 settimane</span><span className="mini">stream Intervals</span></div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Potenza media di lavoro misurata nelle ultime 12 settimane" preserveAspectRatio="none">
        {segments.map((s) => <line key={s.key} className="trend-segment" x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} vectorEffect="non-scaling-stroke" />)}
        {dots.map((p) => <circle key={p.week} className="trend-dot" cx={p.x} cy={p.y} r={2.2}><title>{p.week}: {fmt(p.value, 1)} W</title></circle>)}
      </svg>
      <p className="hint">{fmt(min)}–{fmt(max)} W · {dots.length} settimane con misure · solo attività analizzate con stream.</p>
    </div>
  );
}
/** Riga: tempo di lavoro misurato contro il totale previsto dal piano. */
function WorkTimeLine({ summary, source }: { summary: Any; source?: string }) {
  if (!summary || summary.plannedWorkMin == null) return null;
  const measured = Number(summary.measuredWorkMin) || 0;
  const planned = Number(summary.plannedWorkMin) || 0;
  const diff = measured - planned;
  const text = summary.reachedPlanned
    ? `${clock(summary.workTimeSec)} di lavoro misurati sui ${planned}′ previsti: obiettivo raggiunto${diff > 0 ? ` (+${diff}′)` : ''}.`
    : `${clock(summary.workTimeSec)} di lavoro misurati sui ${planned}′ previsti: sotto il previsto di ${Math.abs(diff)}′.`;
  return <p className={`hint work-time${summary.reachedPlanned ? ' reached' : ''}`}>{text} Misure: {source || 'stream Intervals'}.</p>;
}
/** Best effort del periodo scelto contro quelli fuori dal periodo. */
function RangeComparison({ comparison }: { comparison: Any }) {
  if (!comparison) return null;
  const power: Any[] = Array.isArray(comparison.power) ? comparison.power : [];
  const pace: Any[] = Array.isArray(comparison.pace) ? comparison.pace : [];
  if (!power.length && !pace.length) return null;
  const changeText = (value: any, unit: string, digits = 1) => (value == null
    ? 'non confrontabile'
    : `${Number(value) > 0 ? '+' : ''}${fmt(value, digits)} ${unit}`);
  const pctText = (value: any) => (value == null ? '—' : `${Number(value) > 0 ? '+' : ''}${fmt(value, 1)}%`);
  const tone = (value: any, invert: boolean) => (value == null ? '' : (Number(value) > 0) !== invert ? 'up' : Number(value) === 0 ? '' : 'down');
  return (
    <section className="range-comparison" aria-label="Confronto dei best effort dentro e fuori il periodo scelto">
      <div className="card-head"><span className="kicker">Periodo contro resto dello storico</span><span className="pill">stream Intervals</span></div>
      <p className="hint">Valori misurati: miglior risultato nel periodo scelto e migliore fuori dal periodo.</p>
      {power.length ? <div className="table-scroll wide"><table className="data">
        <thead><tr><th>Potenza</th><th>Nel periodo</th><th>Fuori</th><th>Δ</th><th>Δ%</th></tr></thead>
        <tbody>
          {power.map((row: Any) => (
            <tr key={`rp-${row.seconds}`}>
              <td>{row.seconds >= 3600 ? `${row.seconds / 3600} h` : `${row.seconds / 60}′`}</td>
              <td>{row.inRange == null ? '—' : `${fmt(row.inRange)} W`}</td>
              <td>{row.outRange == null ? '—' : `${fmt(row.outRange)} W`}</td>
              <td className={tone(row.change, false)}>{changeText(row.change, 'W')}</td>
              <td className={tone(row.change, false)}>{pctText(row.changePct)}</td>
            </tr>
          ))}
        </tbody>
      </table></div> : null}
      {pace.length ? <div className="table-scroll wide"><table className="data">
        <thead><tr><th>Distanza</th><th>Nel periodo</th><th>Fuori</th><th>Δ</th><th>Δ%</th></tr></thead>
        <tbody>
          {pace.map((row: Any) => (
            <tr key={`rd-${row.distance}`}>
              <td>{row.distance >= 1000 ? `${(row.distance / 1000).toFixed(row.distance % 1000 === 0 ? 0 : 1)} km` : `${row.distance} m`}</td>
              <td>{row.inRange == null ? '—' : clock(row.inRange)}</td>
              <td>{row.outRange == null ? '—' : clock(row.outRange)}</td>
              <td className={tone(row.change, true)}>{changeText(row.change, 's', 0)}</td>
              <td className={tone(row.change, true)}>{pctText(row.changePct)}</td>
            </tr>
          ))}
        </tbody>
      </table></div> : null}
      <p className="hint">Per la potenza un Δ positivo è un miglioramento; per il passo un Δ negativo è più veloce.</p>
    </section>
  );
}
/** Riepilogo della seduta: totali dei soli intervalli di lavoro. */
function WorkSummary({ summary, units }: { summary: Any; units: Any }) {
  const cadenceUnit = units?.cadence || 'rpm';
  const rows: [string, string][] = [
    ['Tempo di lavoro misurato', clock(summary.workTimeSec)],
    ['Intervalli di lavoro con registrazione', String(summary.workCount)],
    ['Potenza media', summary.avgPower == null ? 'non disponibile' : `${fmt(summary.avgPower, 1)} W`],
    ['FC media', summary.avgHr == null ? 'non disponibile' : `${fmt(summary.avgHr, 1)} bpm`],
    ['Passo medio', summary.avgPaceSecPerKm == null ? 'non disponibile' : `${clock(summary.avgPaceSecPerKm)}/km`],
    ['Cadenza media', summary.avgCadence == null ? 'non disponibile' : `${fmt(summary.avgCadence)} ${cadenceUnit}`],
    ['Deriva aerobica', summary.decoupling ? `${fmt(summary.decoupling.pct, 1)}%` : 'non calcolabile con gli stream disponibili']
  ];
  return (
    <section className="work-summary" aria-label="Riepilogo della seduta sui soli intervalli di lavoro">
      <p className="hint">Totali dei soli intervalli di lavoro. Misure: {summary.source || 'stream Intervals'}.</p>
      <table className="data">
        <tbody>
          {rows.map(([label, value]) => <tr key={label}><th>{label}</th><td>{value}</td></tr>)}
        </tbody>
      </table>
    </section>
  );
}
/** Confronto con la precedente esecuzione dello stesso workout pianificato. */
function EarlierInstance({ instance }: { instance: Any }) {
  const metrics: string[] = Array.isArray(instance.metrics) ? instance.metrics : [];
  if (!metrics.length && !instance.decoupling) return null;
  return (
    <section className="earlier-instance" aria-label="Confronto con la precedente esecuzione dello stesso workout">
      <div className="card-head">
        <span className="kicker">Stesso workout · esecuzione precedente</span>
        <span className="pill">{dateIt(instance.date)}</span>
      </div>
      <p className="hint">{instance.name ? `${instance.name} · ` : ''}misure: {instance.source?.earlier || 'stream Intervals'}, confrontate solo dove presenti in entrambe le attività.</p>
      {!instance.aligned ? <p className="hint">Numero di intervalli diverso: confronto limitato ai primi {instance.intervals.length}.</p> : null}
      {metrics.length ? <table className="data instance-table">
        <thead><tr><th>#</th>{metrics.map((metric) => <th key={metric}>{INSTANCE_COLUMNS[metric].label}<span className="th-sub">ora · prima</span></th>)}</tr></thead>
        <tbody>
          {instance.intervals.map((row: Any) => (
            <tr key={row.index}>
              <td>{row.index}</td>
              {metrics.map((metric) => {
                const column = INSTANCE_COLUMNS[metric];
                const field = INSTANCE_FIELDS[metric];
                const current = row.current?.[field];
                const earlier = row.earlier?.[field];
                const change = row.changes?.[INSTANCE_CHANGES[metric]];
                const format = (value: any) => column.pace ? `${clock(value)}${column.unit}` : `${fmt(value, column.digits)} ${column.unit}`;
                return <td key={metric}>
                  {current == null || earlier == null
                    ? <span className="unavailable">non disponibile in entrambe</span>
                    : <>
                      <span className="mono">{format(current)}</span>
                      <span className="instance-before">{format(earlier)}</span>
                      <span className={`repetition-delta ${Number(change) === 0 ? 'flat' : (Number(change) > 0) !== !!column.pace ? 'down' : 'up'}`}>{Number(change) > 0 ? '+' : ''}{column.pace ? `${fmt(change)} s/km` : `${fmt(change, column.digits)} ${column.unit}`}</span>
                    </>}
                </td>;
              })}
            </tr>
          ))}
        </tbody>
      </table> : <p className="hint">Nessuna metrica misurata in entrambe le attività.</p>}
      <p className="hint">{instance.decoupling
        ? `Deriva aerobica: ${fmt(instance.decoupling.currentPct, 1)}% ora contro ${fmt(instance.decoupling.earlierPct, 1)}% prima (Δ ${Number(instance.decoupling.changePct) > 0 ? '+' : ''}${fmt(instance.decoupling.changePct, 1)}%).`
        : 'Deriva aerobica non confrontabile: manca la FC o la potenza/passo necessari in una delle due attività.'}</p>
    </section>
  );
}
function WorkoutCompletionConsistency({ summary }: { summary: Any }) {
  const statuses = [
    { key: 'completed', label: 'Completati' },
    { key: 'partial', label: 'Parziali' },
    { key: 'missed', label: 'Mancati' }
  ];
  return (
    <section className="completion-consistency" aria-label="Riepilogo del completamento degli intervalli di lavoro">
      <div className="card-head">
        <span className="kicker">Costanza · {summary.workoutName}</span>
        <span className="pill">n={summary.sampleSize} sedute</span>
      </div>
      <p className="hint">Esiti sui {summary.totalWorkIntervals} intervalli nelle ultime 8 sedute con confronto.</p>
      <div className="completion-consistency-counts">
        {statuses.map(({ key, label }) => (
          <div className={`completion-consistency-state ${key}`} key={key}>
            <span>{label}</span>
            <strong>{fmt(summary.counts?.[key]?.count)} <span>{fmt(summary.counts?.[key]?.percentage, 1)}%</span></strong>
          </div>
        ))}
      </div>
    </section>
  );
}
/** Confronto rapido dei soli lavori completati con i best storici dello stesso workout. */
function CompletedIntervalBests({ comparison }: { comparison: Any }) {
  const sourceLabel = (source: Any) => [
    source?.date ? dateIt(source.date) : 'data non disponibile',
    source?.name || (source?.activityId ? `attività ${source.activityId}` : 'attività'),
    source?.source || 'stream Intervals'
  ].join(' · ');
  const metricCell = (metric: Any, kind: 'power' | 'pace') => {
    if (!metric) return <span className="unavailable">nessuna coppia misurata</span>;
    const format = (value: any) => kind === 'pace' ? `${clock(value)}/km` : `${fmt(value, 1)} W`;
    const delta = kind === 'pace' ? `${fmt(metric.delta)} s/km` : `${fmt(metric.delta, 1)} W`;
    return <>
      <span className="mono">Ora {format(metric.current)}</span>
      <span className="completed-best-source">{sourceLabel(comparison.currentSource)}</span>
      <span className="mono">Best {format(metric.best)}</span>
      <span className="completed-best-source">{sourceLabel(metric.bestSource)}</span>
      <span className="completed-best-delta">Δ {Number(metric.delta) > 0 ? '+' : ''}{delta} vs best</span>
    </>;
  };
  return (
    <section className="completed-best-efforts" aria-label="Best effort misurati negli intervalli di lavoro completati">
      <div className="card-head"><span className="kicker">Best effort · lavoro completato</span><span className="pill">stream Intervals</span></div>
      <p className="hint">Solo intervalli completati. Best da altre esecuzioni dello stesso workout; misure stream.</p>
      <div className="completed-best-scroll"><table className="data completed-best-table">
        <thead><tr><th>Intervallo</th><th>Potenza</th><th>Passo</th></tr></thead>
        <tbody>{comparison.intervals.map((row: Any) => (
          <tr key={row.index}>
            <td>{row.index}. {row.label || 'Lavoro'}</td>
            <td>{metricCell(row.power, 'power')}</td>
            <td>{metricCell(row.pace, 'pace')}</td>
          </tr>
        ))}</tbody>
      </table></div>
    </section>
  );
}
function intervalTrendValue(metric: 'power' | 'pace', value: number) {
  return metric === 'pace' ? `${clock(value)}/km` : `${fmt(value, 0)} W`;
}

function IntervalTrendChart({ points, metric, label }: { points: Any[]; metric: 'power' | 'pace'; label: string }) {
  const measured = points.flatMap((point, index) => {
    const value = point?.[metric];
    return value == null || !Number.isFinite(Number(value)) || (metric === 'pace' && Number(value) <= 0)
      ? []
      : [{ point, index, value: Number(value) }];
  });
  if (!measured.length) return null;

  const min = Math.min(...measured.map((entry) => entry.value));
  const max = Math.max(...measured.map((entry) => entry.value));
  const xStart = 24;
  const xEnd = 336;
  const yTop = 20;
  const yBottom = 98;
  const chartPoints = measured.map((entry) => ({
    ...entry,
    x: points.length < 2 ? (xStart + xEnd) / 2 : xStart + (entry.index / (points.length - 1)) * (xEnd - xStart),
    y: max === min ? (yTop + yBottom) / 2 : yBottom - ((entry.value - min) / (max - min)) * (yBottom - yTop)
  }));
  const path = chartPoints.map((entry, index) => `${index ? 'L' : 'M'} ${entry.x} ${entry.y}`).join(' ');
  const range = min === max ? intervalTrendValue(metric, min) : `${intervalTrendValue(metric, min)}–${intervalTrendValue(metric, max)}`;

  return (
    <figure className="interval-trend-chart">
      <figcaption><span>{label}</span><span>{range}</span></figcaption>
      <svg viewBox="0 0 360 128" role="img" aria-label={`${label}, ${range}, su ${measured.length} misurazioni disponibili`}>
        <line className="interval-trend-axis" x1={xStart} y1="108" x2={xEnd} y2="108" />
        {chartPoints.length > 1 ? <path className={`interval-trend-line ${metric}`} d={path} /> : null}
        {chartPoints.map((entry) => <g key={`${entry.point.activityId}-${entry.index}`}>
          <circle className={`interval-trend-dot ${metric}`} cx={entry.x} cy={entry.y} r="4">
            <title>{`${entry.point.date} · ${entry.point.name || entry.point.activityId} · ${intervalTrendValue(metric, entry.value)}`}</title>
          </circle>
          <text className="interval-trend-index" x={entry.x} y="123">{entry.index + 1}</text>
        </g>)}
      </svg>
    </figure>
  );
}

function IntervalPerformanceTrend({ trend }: { trend: Any }) {
  const intervals: Any[] = Array.isArray(trend?.intervals) ? trend.intervals : [];
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const selected = intervals.find((interval) => Number(interval.index) === selectedIndex) || intervals[0];
  if (!selected) return null;
  const points: Any[] = Array.isArray(selected.points) ? selected.points : [];
  const label = `${selected.index}. ${selected.label || 'Lavoro'}`;

  return (
    <section className="interval-performance-trend" aria-label="Andamento misurato dell’intervallo nel tempo">
      <div className="card-head"><span className="kicker">Andamento intervallo · {trend.workoutName}</span><span className="pill">stream Intervals</span></div>
      <p className="hint">Ultime 8 esecuzioni dello stesso workout; solo medie presenti negli stream.</p>
      <label className="interval-trend-picker">
        Intervallo di lavoro
        <select aria-label="Seleziona intervallo di lavoro per andamento" value={selected.index} onChange={(event) => setSelectedIndex(Number(event.target.value))}>
          {intervals.map((interval) => <option key={interval.index} value={interval.index}>{interval.index}. {interval.label || 'Lavoro'}</option>)}
        </select>
      </label>
      <IntervalTrendChart points={points} metric="power" label="Potenza media · W" />
      <IntervalTrendChart points={points} metric="pace" label="Passo medio · min/km" />
      <ol className="interval-trend-points" aria-label={`Esecuzioni dell’intervallo ${label}`}>
        {points.map((point, index) => (
          <li className="interval-trend-point" key={point.activityId}>
            <span className="interval-trend-point-index">{index + 1}</span>
            <div>
              <strong>{point.date ? fullDateIt(point.date) : 'Data non disponibile'} · {point.name || `Attività ${point.activityId}`}</strong>
              <span>{point.power == null ? null : `Potenza ${fmt(point.power, 0)} W`}{point.power != null && point.pace != null ? ' · ' : ''}{point.pace == null ? null : `Passo ${clock(point.pace)}/km`} · {point.source || 'stream Intervals'}</span>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Ripetizioni dello stesso intervallo a confronto, con la variazione dalla prima. */
function RepetitionGroups({ groups }: { groups: Any[] }) {
  return (
    <div className="repetition-groups">
      {groups.map((group: Any, index: number) => (
        <div className="repetition-group" key={`${group.label}-${index}`}>
          <div className="repetition-head">
            <strong>{group.label}</strong>
            <span>{group.rows.length} ripetizioni · target {workoutTargetText(group.target)}</span>
          </div>
          <table className="data repetition-table">
            <thead><tr><th>#</th>{group.metrics.map((metric: string) => <th key={metric}>{REPETITION_COLUMNS[metric].label}</th>)}</tr></thead>
            <tbody>
              {group.rows.map((row: Any) => (
                <tr key={row.intervalIndex}>
                  <td>{row.repetition}</td>
                  {group.metrics.map((metric: string) => {
                    const column = REPETITION_COLUMNS[metric];
                    const value = row.actual?.[REPETITION_FIELDS[metric]];
                    const delta = row.changeFromFirst?.[REPETITION_DELTAS[metric]];
                    const worse = Number(delta) === 0 ? 'flat' : (Number(delta) > 0) !== !!column.pace ? 'down' : 'up';
                    return <td key={metric}>
                      {value == null ? <span className="unavailable">non disponibile</span> : <>
                        <span className="mono">{column.pace ? `${clock(value)}${column.unit}` : `${fmt(value, column.digits)} ${column.unit}`}</span>
                        {row.changeFromFirst === null
                          ? <span className="repetition-delta baseline">riferimento</span>
                          : delta == null
                            ? null
                            : <span className={`repetition-delta ${worse}`}>{Number(delta) > 0 ? '+' : ''}{column.pace ? `${fmt(delta)} s/km` : `${fmt(delta, column.digits)} ${column.unit}`}</span>}
                      </>}
                    </td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      <p className="hint">Variazione calcolata sulla prima ripetizione, dagli stessi stream Intervals.</p>
    </div>
  );
}
const TIMELINE_LABELS: Record<string, string> = { power: 'Potenza (W)', pace: 'Passo (s/km)', hr: 'FC (bpm)' };
const TIMELINE_VALUES: Record<string, string> = { power: 'power', pace: 'paceSecPerKm', hr: 'hr' };
const TIMELINE_CHANNELS_KEY = 'hah.timelineChannels';
function readTimelineChoice(): string[] {
  try {
    const raw = localStorage.getItem(TIMELINE_CHANNELS_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed) ? parsed.filter((key) => typeof key === 'string') : [];
  } catch { return []; }
}
function writeTimelineChoice(channels: string[]) {
  try { localStorage.setItem(TIMELINE_CHANNELS_KEY, JSON.stringify(channels)); } catch { /* storage non disponibile */ }
}

/** Grafico degli stream registrati con le fasce di target pianificato sopra. */
function WorkoutTimeline({ comparison }: { comparison: Any }) {
  const timeline = comparison?.timeline;
  const duration = Number(timeline?.durationSec) || 0;
  const available: string[] = Array.isArray(timeline?.series) ? timeline.series : [];
  const [cursor, setCursor] = useState<number | null>(null);
  const [choice, setChoice] = useState<string[]>(readTimelineChoice);
  if (!timeline?.points?.length || !available.length || duration <= 0) return null;
  const saved = choice.filter((key) => available.includes(key));
  const series = saved.length ? saved : available;
  const toggle = (key: string) => {
    const next = series.includes(key) && series.length > 1 ? series.filter((item) => item !== key) : [...new Set([...series, key])];
    const ordered = available.filter((item) => next.includes(item));
    setChoice(ordered); writeTimelineChoice(ordered);
  };
  const intervals: Any[] = comparison?.intervals || [];
  const W = 320;
  const H = 72;
  const points: Any[] = timeline.points;
  const pick = (event: Any) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width) return;
    const ratio = Math.max(0, Math.min(1, (Number(event.clientX) - rect.left) / rect.width));
    setCursor(Math.round(ratio * duration));
  };
  const nearest = cursor === null
    ? null
    : points.reduce((best: Any, point: Any) => (Math.abs(point.t - cursor) < Math.abs(best.t - cursor) ? point : best), points[0]);
  const active = cursor === null ? null : intervals.find((step: Any) => cursor >= step.startSec && cursor < step.endSec) || null;
  const readout = (key: string) => {
    const value = nearest?.[TIMELINE_VALUES[key]];
    if (value == null) return 'non disponibile';
    if (key === 'pace') return `${clock(value)}/km`;
    if (key === 'power') return `${fmt(value, 1)} W`;
    return `${fmt(value, 1)} bpm`;
  };
  return (
    <div className="workout-timeline">
      {available.length > 1 ? <div className="comparison-views">
        {available.map((key) => (
          <button
            key={key}
            className={`chip ${series.includes(key) ? 'active' : ''}`}
            aria-pressed={series.includes(key)}
            onClick={() => toggle(key)}
            disabled={series.length <= 1 && series.includes(key)}
          >{TIMELINE_LABELS[key] || key}</button>
        ))}
      </div> : null}
      {series.map((key) => {
        const value = (point: Any) => point[TIMELINE_VALUES[key]];
        const bands = intervals
          .map((step) => ({ step, band: step.chartTarget }))
          .filter((row) => row.band && row.band.series === key);
        const values = [...points.map(value).filter((v: any) => v != null), ...bands.flatMap((row) => [row.band.low, row.band.high])] as number[];
        if (!values.length) return null;
        let min = Math.min(...values);
        let max = Math.max(...values);
        if (max - min < 1) { max += 5; min -= 5; }
        const pad = (max - min) * 0.1;
        min -= pad;
        max += pad;
        const x = (sec: number) => Math.max(0, Math.min(W, (Number(sec) / duration) * W));
        const y = (v: number) => key === 'pace'
          ? ((v - min) / (max - min)) * H
          : H - ((v - min) / (max - min)) * H;
        let started = false;
        const path = points.reduce((acc: string, point: Any) => {
          const v = value(point);
          if (v == null) return acc;
          const command = started ? 'L' : 'M';
          started = true;
          return `${acc} ${command}${x(point.t).toFixed(1)},${y(Number(v)).toFixed(1)}`;
        }, '').trim();
        const activePoint = nearest && nearest[TIMELINE_VALUES[key]] != null ? nearest : null;
        return (
          <figure className="timeline-series" key={key}>
            <figcaption>
              <strong>{TIMELINE_LABELS[key] || key}</strong>
              <span>{bands.length ? `fasce target su ${bands[0].band.baseline}` : 'nessun target pianificato per questo canale'}</span>
            </figcaption>
            <svg
              viewBox={`0 0 ${W} ${H}`}
              role="img"
              tabIndex={0}
              aria-label={`${TIMELINE_LABELS[key] || key}: stream registrato con fasce di target pianificato; tocca o usa le frecce per i valori`}
              preserveAspectRatio="none"
              onPointerDown={pick}
              onPointerMove={(event) => { if (event.pointerType === 'mouse' || event.buttons) pick(event); }}
              onPointerLeave={(event) => { if (event.pointerType === 'mouse') setCursor(null); }}
              onKeyDown={(event) => {
                const step = Math.max(1, Math.round(duration / 100));
                if (event.key === 'ArrowLeft') { event.preventDefault(); setCursor((current) => Math.max(0, (current ?? duration) - step)); }
                else if (event.key === 'ArrowRight') { event.preventDefault(); setCursor((current) => Math.min(duration, (current ?? 0) + step)); }
                else if (event.key === 'Home') { event.preventDefault(); setCursor(0); }
                else if (event.key === 'End') { event.preventDefault(); setCursor(duration); }
                else if (event.key === 'Escape') setCursor(null);
              }}
            >
              {bands.map(({ step, band }) => (
                <rect
                  key={`b${step.index}`}
                  className={`timeline-band${active && active.index === step.index ? ' active' : ''}`}
                  x={x(step.startSec)}
                  y={y(Math.max(band.low, band.high))}
                  width={Math.max(0, x(step.endSec) - x(step.startSec))}
                  height={Math.max(1, Math.abs(y(band.low) - y(band.high)))}
                />
              ))}
              {intervals.map((step) => (
                <line key={`l${step.index}`} className={`timeline-boundary${active && active.index === step.index ? ' active' : ''}`} x1={x(step.startSec)} x2={x(step.startSec)} y1={0} y2={H} />
              ))}
              <path className="timeline-line" d={path} vectorEffect="non-scaling-stroke" fill="none" />
              {cursor !== null ? <line className="timeline-cursor" x1={x(cursor)} x2={x(cursor)} y1={0} y2={H} vectorEffect="non-scaling-stroke" /> : null}
              {activePoint ? <circle className="timeline-point" cx={x(activePoint.t)} cy={y(Number(activePoint[TIMELINE_VALUES[key]]))} r={3} /> : null}
            </svg>
            <p className="hint">Scala {fmt(min)}–{fmt(max)}. Tacche: confini degli intervalli pianificati.</p>
          </figure>
        );
      })}
      {cursor !== null ? (
        <div className="timeline-readout" aria-live="polite">
          <strong>{clock(cursor)}</strong>
          <span>{active ? `· ${active.index}. ${active.label}` : '· nessun intervallo'}</span>
          <span>{series.map((key) => `${(TIMELINE_LABELS[key] || key).split(' ')[0]} ${readout(key)}`).join(' · ')}</span>
        </div>
      ) : (
        <p className="hint">Tocca il grafico o usa le frecce per leggere i valori.</p>
      )}
      <p className="hint">Linea: misura stream. Fasce: target del piano.</p>
    </div>
  );
}

/* ---------------- Analisi: tempo per zona di potenza e FC ---------------- */
const ZONE_TITLES: Record<string, string> = { power: 'Tempo per zona di potenza', hr: 'Tempo per zona di frequenza cardiaca' };
function ZoneChannel({ channel, kind }: { channel: Any; kind: 'power' | 'hr' }) {
  if (!channel) return null;
  const title = ZONE_TITLES[kind] || 'Tempo per zona';
  if (!channel.available) {
    const missing = channel.reason === 'soglia'
      ? (kind === 'power' ? 'manca FTP nel profilo atleta' : 'mancano LTHR e FC massima nel profilo atleta')
      : 'nessun campione valido nello stream';
    return (
      <div className="zone-channel" role="group" aria-label={`${title}: dati non disponibili`}>
        <div className="card-head"><span className="kicker">{title}</span><span className="pill">dati non disponibili</span></div>
        <p className="hint">Dati non disponibili: {missing}.</p>
      </div>
    );
  }
  const zones: Any[] = Array.isArray(channel.zones) ? channel.zones : [];
  if (!zones.length) return null;
  return (
    <div className="zone-channel" role="group" aria-label={`${title}: ${channel.reference} ${fmt(channel.referenceValue)} ${channel.unit}`}>
      <div className="card-head"><span className="kicker">{title}</span><span className="pill">stream Intervals.icu</span></div>
      <p className="hint">Zona di riferimento: {channel.reference} {fmt(channel.referenceValue)} {channel.unit} · tempo attivo {fmt(channel.activeMin, 1)} min · fonte: stream Intervals.icu.</p>
      <ul className="zone-bars">
        {zones.map((zone: Any) => {
          const pct = Math.max(0, Math.min(100, Number(zone.pct) || 0));
          return (
            <li key={zone.index} aria-label={`Z${zone.index} ${zone.label}: ${fmt(zone.minutes, 1)} minuti, ${fmt(zone.pct, 1)}% del tempo attivo`}>
              <span className="zone-name">Z{zone.index} {zone.label}</span>
              <span className="zone-track" aria-hidden="true"><span className="zone-fill" style={{ width: `${Math.max(1, pct)}%` }} /></span>
              <span className="zone-value">{fmt(zone.minutes, 1)}′ · {fmt(zone.pct, 1)}%</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
function ZoneTimeChart({ zones }: { zones: Any }) {
  if (!zones || (!zones.power && !zones.hr)) return null;
  return (
    <section className="zone-time" aria-label="Tempo trascorso per zona dagli stream misurati">
      <ZoneChannel channel={zones.power} kind="power" />
      <ZoneChannel channel={zones.hr} kind="hr" />
      <p className="hint">Calcolato solo dai campioni reali dello stream; i canali assenti non sono stimati.</p>
    </section>
  );
}

/* ---------------- Allenamento: settimana, piano vs fatto ---------------- */

const WEEK_ALIGNMENT_KEY = 'hah.weekAlignment';
function readWeekAlignment(): string {
  try { return weekAlignment(localStorage.getItem(WEEK_ALIGNMENT_KEY) || ''); } catch { return 'start'; }
}
function writeWeekAlignment(value: string) {
  try { localStorage.setItem(WEEK_ALIGNMENT_KEY, weekAlignment(value)); } catch { /* storage non disponibile */ }
}
/** I quattro periodi dei grafici, allineati al lunedì o al giorno del periodo selezionato. */
async function fetchTrendWeeks(base: string, mode: string, current?: Any): Promise<Any[]> {
  const start = alignedWeekStart(base, mode);
  const starts = [0, 1, 2, 3].map((offset) => addWeeks(start, -offset));
  const payloads = await Promise.all(starts.map((periodStart) => (current && String(current.from || '') === periodStart
    ? Promise.resolve(current)
    : api(`/api/plan/week?days=7&from=${encodeURIComponent(periodStart)}`).catch(() => null))));
  return payloads
    .map((payload, index) => payload || { from: starts[index], comparison: null })
    .reverse();
}

/** Quattro periodi dei grafici e confronto con lo stesso periodo di un anno prima. */
async function fetchTrendData(base: string, mode: string, current?: Any): Promise<{ weeks: Any[]; yearAgo: Any }> {
  const weeks = await fetchTrendWeeks(base, mode, current);
  const selected = weekLoadTrend(weeks).periods.slice(-1)[0] || null;
  const from = yearAgoStart(String(selected?.from || ''));
  const payload = from ? await api(`/api/plan/week?days=7&from=${encodeURIComponent(from)}`).catch(() => null) : null;
  return { weeks, yearAgo: weekYearAgoComparison(selected, payload) };
}

/** Attività apribile nell'analisi: solo se ha un'analisi salvata. */
function sessionAnalysisTarget(row: Any, onOpenAnalysis?: (activityId: string) => void): string {
  if (!onOpenAnalysis) return '';
  const activityId = row?.actual?.id ?? row?.actual?.activityId ?? row?.activityId;
  if (activityId == null || !row?.analyzed) return '';
  return String(activityId);
}

/** Carico pianificato e svolto del periodo selezionato e dei tre precedenti. */
function WeekLoadTrend({ trend, loading, alignment, onAlignment, alignmentBusy, yearAgo }: { trend: Any; loading: boolean; alignment?: string; onAlignment?: (value: string) => void; alignmentBusy?: boolean; yearAgo?: Any }) {
  const periods: Any[] = Array.isArray(trend?.periods) ? trend.periods : [];
  const maxLoad = Number(trend?.maxLoad) || 0;
  const maxSessions = Number(trend?.maxSessions) || 0;
  const barHeight = (value: any, max: number) => {
    const amount = Number(value);
    if (value == null || !Number.isFinite(amount) || amount <= 0 || max <= 0) return '0%';
    return `${Math.max(6, Math.min(100, (amount / max) * 100))}%`;
  };
  const periodLabel = (from: string) => {
    if (!from) return 'Periodo';
    try { return new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short' }).format(new Date(`${from}T12:00:00`)); }
    catch { return from; }
  };
  const hasData = Boolean(trend?.hasData);
  const hasSessions = Boolean(trend?.hasSessions);
  const hasSessionData = Boolean(trend?.hasSessionData);
  const hasSessionGaps = Boolean(trend?.hasSessionGaps);
  const average = trend?.average || {};
  const selected = periods.length ? periods[periods.length - 1] : null;
  const signed = (value: any) => (value == null || !Number.isFinite(Number(value))
    ? '—'
    : `${Number(value) > 0 ? '+' : ''}${fmt(value)}`);
  const withPercent = (delta: any, percent: any) => (percent == null ? signed(delta) : `${signed(delta)}, ${signed(percent)}%`);
  const averageLabel = average.periods === 1 ? 'alla settimana precedente' : `alle ${fmt(average.periods)} settimane precedenti`;
  return (
    <section className="week-load-trend" aria-label="Carico del periodo selezionato e delle tre settimane precedenti">
      <div className="card-head"><span className="kicker">Carico · quattro settimane</span><span className="mini">Pianificato vs svolto</span></div>
      {onAlignment ? <div className="week-align" role="group" aria-label="Inizio dei periodi nei grafici">
        {[['start', 'Come il periodo'], ['monday', 'Da lunedì']].map(([value, label]) => <button
          key={value}
          type="button"
          className={`week-align-chip${weekAlignment(alignment) === value ? ' active' : ''}`}
          aria-pressed={weekAlignment(alignment) === value}
          onClick={() => onAlignment(value)}
          disabled={alignmentBusy}
        >{label}</button>)}
        {alignmentBusy ? <span className="mini" role="status">Aggiorno…</span> : null}
      </div> : null}
      {loading && !hasData ? <SkeletonChart label="Caricamento del carico delle quattro settimane" height={92} bars={4} />
        : !hasData ? <p className="empty-mini">Nessun dato di carico per il periodo selezionato e le tre settimane precedenti.</p>
          : <>
            <ol className="week-load-trend-bars">
              {periods.map((period: Any) => (
                <li
                  className={period.selected ? 'selected' : undefined}
                  key={period.key}
                  aria-label={`${periodLabel(period.from)}: pianificato ${fmt(period.plannedLoad)}, svolto ${fmt(period.actualLoad)}${period.tag ? `, settimana di ${weekTagLabel(period.tag).toLowerCase()}` : ''}${period.selected ? ', settimana selezionata' : ''}`}
                >
                  <span className="week-load-trend-values" aria-hidden="true">{fmt(period.plannedLoad)}·{fmt(period.actualLoad)}</span>
                  <span className="week-load-trend-pair" aria-hidden="true">
                    <span className="week-load-bar planned" style={{ height: barHeight(period.plannedLoad, maxLoad) }} />
                    <span className="week-load-bar actual" style={{ height: barHeight(period.actualLoad, maxLoad) }} />
                  </span>
                  <span className="week-load-trend-label">{periodLabel(period.from)}</span>
                  {period.tag ? <span className={`week-load-tag ${period.tag}`} aria-hidden="true">{weekTagLabel(period.tag)}</span> : null}
                </li>
              ))}
            </ol>
            <p className="week-load-trend-legend">
              <span className="legend-item planned">pianificato</span>
              <span className="legend-item actual">svolto</span>
              <span className="legend-item selected">periodo selezionato</span>
            </p>
            {average.available
              ? <p className="week-load-average">
                Rispetto {averageLabel}: pianificato <strong>{fmt(selected?.plannedLoad)}</strong> vs {fmt(average.plannedLoad)} ({withPercent(average.plannedDelta, average.plannedPercent)}), svolto <strong>{fmt(selected?.actualLoad)}</strong> vs {fmt(average.actualLoad)} ({withPercent(average.actualDelta, average.actualPercent)}).
              </p>
              : <p className="week-load-average unavailable">Nessun carico nelle settimane precedenti: confronto con la media non disponibile.</p>}
            {yearAgo?.available
              ? <p className="week-load-average">
                Un anno fa: pianificato <strong>{fmt(selected?.plannedLoad)}</strong> vs {fmt(yearAgo.plannedLoad)} ({withPercent(yearAgo.plannedDelta, yearAgo.plannedPercent)}), svolto <strong>{fmt(selected?.actualLoad)}</strong> vs {fmt(yearAgo.actualLoad)} ({withPercent(yearAgo.actualDelta, yearAgo.actualPercent)}).
              </p>
              : <p className="week-load-average unavailable">Nessun carico nello stesso periodo di un anno fa: confronto non disponibile.</p>}
          </>}
      <div className="week-session-trend">
        <div className="card-head"><span className="kicker">Sessioni · quattro settimane</span><span className="mini">Pianificate vs completate</span></div>
        {loading && !hasSessionData ? <SkeletonChart label="Caricamento delle sessioni delle quattro settimane" height={74} bars={4} />
          : !hasSessionData ? <p className="empty-mini">Dati delle sessioni non disponibili nei quattro periodi.</p>
            : !hasSessions && !hasSessionGaps ? <p className="empty-mini">Nessuna sessione pianificata o completata nei quattro periodi.</p>
              : <>
              <ol className="week-load-trend-bars week-session-trend-bars">
                {periods.map((period: Any) => (
                  <li
                    className={period.selected ? 'selected' : undefined}
                    key={period.key}
                    aria-label={`${periodLabel(period.from)}: ${fmt(period.plannedSessions)} sessioni pianificate, ${fmt(period.completedSessions)} completate${period.selected ? ', settimana selezionata' : ''}`}
                  >
                    <span className="week-load-trend-values" aria-hidden="true">{fmt(period.plannedSessions)}·{fmt(period.completedSessions)}</span>
                    <span className="week-load-trend-pair" aria-hidden="true">
                      <span className="week-load-bar planned" style={{ height: barHeight(period.plannedSessions, maxSessions) }} />
                      <span className="week-load-bar actual" style={{ height: barHeight(period.completedSessions, maxSessions) }} />
                    </span>
                    <span className="week-load-trend-label">{periodLabel(period.from)}</span>
                  </li>
                ))}
              </ol>
              <p className="week-load-trend-legend">
                <span className="legend-item planned">pianificate</span>
                <span className="legend-item actual">completate</span>
                <span className="legend-item selected">periodo selezionato</span>
              </p>
              {hasSessionGaps ? <p className="hint">Dati delle sessioni non disponibili per alcuni periodi.</p> : null}
            </>}
        <p className="hint">Le completate includono sedute parziali e senza piano.</p>
      </div>
      <p className="hint">Carico da piano e attività svolte; ultima colonna = periodo selezionato.</p>
    </section>
  );
}

/** Etichetta del periodo: settimana di gara o di scarico, rimovibile. */
function WeekTagControl({ periodStart, tag, onSaved, toast }: { periodStart: string; tag: string; onSaved: (tag: string) => void; toast: (message: string) => void }) {
  const [busy, setBusy] = useState(false);
  const current = weekTag(tag);

  async function choose(next: string) {
    if (busy) return;
    setBusy(true);
    try {
      if (!next || next === current) {
        await api(`/api/plan/week/tags/${encodeURIComponent(periodStart)}`, { method: 'DELETE' });
        onSaved(''); toast('Etichetta rimossa');
      } else {
        const result = await api(`/api/plan/week/tags/${encodeURIComponent(periodStart)}`, { method: 'PUT', body: JSON.stringify({ tag: next }) });
        onSaved(weekTag(result.tag)); toast(`Settimana: ${weekTagLabel(result.tag)}`);
      }
    } catch (error: any) { toast(error.message || 'Etichetta non salvata: riprova.'); } finally { setBusy(false); }
  }

  return <div className="week-tag" role="group" aria-label="Etichetta della settimana" aria-busy={busy}>
    {WEEK_TAGS.map((value) => <button
      key={value}
      type="button"
      className={`week-tag-chip${current === value ? ' active' : ''}`}
      aria-pressed={current === value}
      aria-label={current === value ? `${weekTagLabel(value)}: rimuovi etichetta` : undefined}
      onClick={() => choose(value)}
      disabled={busy}
    >{weekTagLabel(value)}</button>)}
    {busy ? <span className="mini" role="status">Salvo…</span> : null}
  </div>;
}

/** Nota personale di un periodo di sette giorni, indipendente da piano e attività. */
function WeekNoteEditor({ periodStart, note, onSaved, toast }: { periodStart: string; note: string; onSaved: (note: string) => void; toast: (message: string) => void }) {
  const [draft, setDraft] = useState(note || '');
  const [savedNote, setSavedNote] = useState(note || '');
  const [busy, setBusy] = useState('');
  useEffect(() => { setDraft(note || ''); setSavedNote(note || ''); }, [periodStart, note]);

  async function save() {
    setBusy('save');
    try {
      const result = await api(`/api/plan/week/notes/${encodeURIComponent(periodStart)}`, { method: 'PUT', body: JSON.stringify({ note: draft }) });
      setDraft(result.note); setSavedNote(result.note); onSaved(result.note); toast('Nota della settimana salvata');
    } catch (error: any) { toast(error.message || 'Nota non salvata: riprova.'); } finally { setBusy(''); }
  }
  async function remove() {
    setBusy('remove');
    try {
      await api(`/api/plan/week/notes/${encodeURIComponent(periodStart)}`, { method: 'DELETE' });
      setDraft(''); setSavedNote(''); onSaved(''); toast('Nota della settimana rimossa');
    } catch (error: any) { toast(error.message || 'Nota non rimossa: riprova.'); } finally { setBusy(''); }
  }

  const inputId = `week-note-${periodStart.replace(/[^0-9]/g, '')}`;
  return <section className="week-note" aria-label="Nota personale della settimana" aria-busy={!!busy}>
    <label htmlFor={inputId}>Nota della settimana<textarea id={inputId} value={draft} maxLength={2000} rows={3} placeholder="Come è andata questa settimana…" onChange={(event) => setDraft(event.target.value)} /></label>
    <div className="row">
      <span className="mini">{draft.length}/2000</span>
      <button className="btn small" type="button" onClick={save} disabled={!!busy || !draft.trim() || draft.trim() === savedNote}>{busy === 'save' ? 'Salvo…' : 'Salva nota'}</button>
      {savedNote ? <button className="btn small" type="button" onClick={remove} disabled={!!busy}>{busy === 'remove' ? 'Rimuovo…' : 'Rimuovi nota'}</button> : null}
    </div>
  </section>;
}

export function WeekPlanPanel({ state, toast, refresh, defaultFrom, currentPeriodStart, onFromChange, onOpenAnalysis }: { state: Any; toast: (s: string) => void; refresh: () => Promise<void>; defaultFrom?: string; currentPeriodStart?: string; onFromChange?: (from: string) => void; onOpenAnalysis?: (activityId: string) => void }) {
  const [week, setWeek] = useState<Any>(null);
  const [previousWeek, setPreviousWeek] = useState<Any>(null);
  const [trendWeeks, setTrendWeeks] = useState<Any[]>([]);
  const [yearAgo, setYearAgo] = useState<Any>(null);
  const [weekNote, setWeekNote] = useState('');
  const [weekTagValue, setWeekTagValue] = useState('');
  const [alignment, setAlignment] = useState<string>(readWeekAlignment);
  const [alignmentBusy, setAlignmentBusy] = useState(false);
  const [currentFrom, setCurrentFrom] = useState(currentPeriodStart || '');
  const [weekLoading, setWeekLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [failedFrom, setFailedFrom] = useState('');
  const [sessionFilter, setSessionFilter] = useState('all');
  const [sportFilter, setSportFilter] = useState('');
  const [proposal, setProposal] = useState<Any>(null);
  const [busy, setBusy] = useState('');
  const [ev, setEv] = useState({ date: todayStr(), name: '', category: 'WORKOUT', type: 'Ride', startTime: '18:00', movingMin: '60', description: '' });
  async function load(from?: string) {
    setWeekLoading(true);
    setLoadError('');
    setPreviousWeek(null);
    setTrendWeeks([]);
    setYearAgo(null);
    setWeekNote('');
    setWeekTagValue('');
    try {
      const start = from || todayStr();
      const d = await api(`/api/plan/week?days=7&from=${encodeURIComponent(start)}`);
      setWeek(d);
      setWeekNote(String(d.note || ''));
      setWeekTagValue(weekTag(d.tag));
      setCurrentFrom((current) => current || d.from);
      onFromChange?.(String(d.from || ''));
      const previous = await api(`/api/plan/week?days=7&from=${encodeURIComponent(addWeeks(d.from, -1))}`).catch(() => null);
      setPreviousWeek(previous);
      const trendData = await fetchTrendData(d.from, alignment, d);
      setTrendWeeks(trendData.weeks);
      setYearAgo(trendData.yearAgo);
    } catch (e: any) {
      const message = e.message || 'Settimana non disponibile.';
      setLoadError(message);
      setFailedFrom(from || todayStr());
      toast(message);
    } finally { setWeekLoading(false); }
  }
  function changeAlignment(next: string) {
    const mode = weekAlignment(next);
    setAlignment(mode); writeWeekAlignment(mode);
    if (!week?.from) return;
    setAlignmentBusy(true);
    setTrendWeeks([]);
    setYearAgo(null);
    void fetchTrendData(String(week.from), mode, week)
      .then((data) => { setTrendWeeks(data.weeks); setYearAgo(data.yearAgo); })
      .catch((e: any) => { setTrendWeeks([]); setYearAgo(null); toast(e?.message || 'Confronto settimane non disponibile: riprova.'); })
      .finally(() => setAlignmentBusy(false));
  }
  useEffect(() => { void load(defaultFrom || undefined); }, []);
  function navigateWeek(offset: number) {
    if (!week?.from) return;
    const from = addWeeks(week.from, offset);
    if (currentFrom && from > currentFrom) return;
    setProposal(null);
    setSportFilter('');
    void load(from);
  }
  function jumpToPeriod(from: string) {
    if (!from || from === week?.from) return;
    if (currentFrom && from > currentFrom) return;
    setProposal(null);
    setSportFilter('');
    void load(from);
  }
  const isHistorical = Boolean(currentFrom && week?.from && week.from < currentFrom);
  const canEdit = Boolean(week && !weekLoading && !isHistorical);
  async function propose() {
    if (!canEdit || !week?.from || !week?.to || busy) return;
    setBusy('propose');
    try { const d = await api('/api/plan/propose', { method: 'POST', body: JSON.stringify({ from: week.from, to: week.to }) }); setProposal(d); if (!d.changes?.length) toast('Nessuna violazione da correggere'); }
    catch (e: any) { toast(e.message || 'Proposta non riuscita: riprova.'); } finally { setBusy(''); }
  }
  async function pushProposal() {
    if (!canEdit || !proposal?.preview?.length || busy) return;
    setBusy('push');
    let ok = 0;
    try {
      for (const c of proposal.changes) {
        const target = proposal.preview.find((p: Any) => p.date === c.date);
        if (!target) continue;
        await api('/api/plan/event', { method: 'POST', body: JSON.stringify({ date: target.date, name: target.name, category: 'WORKOUT', type: target.type || 'Ride', movingMin: target.movingMin, description: target.description }) });
        ok += 1;
      }
      toast(`${ok} modifiche inviate al calendario`);
      setProposal(null); await refresh();
    } catch (e: any) { toast(e.message || 'Invio non riuscito: riprova.'); } finally { setBusy(''); }
  }
  async function addEvent(e: FormEvent) {
    e.preventDefault();
    if (!canEdit || busy) return;
    if (!ev.name.trim()) { toast('Scrivi il nome dell’evento'); return; }
    setBusy('event');
    try {
      await api('/api/plan/event', { method: 'POST', body: JSON.stringify({ ...ev, movingMin: Number(ev.movingMin) || 0 }) });
      toast('Evento creato nel calendario'); setEv({ ...ev, name: '', description: '' }); await refresh(); await load(week?.from);
    } catch (err: any) { toast(err.message || 'Evento non creato: riprova.'); }
    finally { setBusy(''); }
  }
  async function del(evId: string) {
    if (!canEdit || busy) return;
    if (!window.confirm('Eliminare questo evento dal calendario Intervals.icu?')) return;
    setBusy(`del:${evId}`);
    try { await api(`/api/plan/event/${encodeURIComponent(evId)}`, { method: 'DELETE' }); toast('Evento rimosso'); await refresh(); await load(week?.from); }
    catch (err: any) { toast(err.message || 'Evento non rimosso: riprova.'); }
    finally { setBusy(''); }
  }
  const rows: Any[] = Array.isArray(week?.comparison?.rows) ? week.comparison.rows : [];
  const unplanned: Any[] = Array.isArray(week?.comparison?.unplanned) ? week.comparison.unplanned : [];
  const filteredSessions = filterWeekSessions(week, sessionFilter, sportFilter);
  const weekSports = weekSportOptions(week);
  const findings = week?.check?.findings || [];
  const selectedSummary = summarizeWeek(week);
  const previousSummary = summarizeWeek(previousWeek);
  const loadTrend = weekLoadTrend(trendWeeks);
  const reviewedPeriods = (trendWeeks.length ? trendWeeks : [{ from: week?.from }]).map((period: Any) => ({
    from: String(period?.from || ''),
    note: period?.from === week?.from ? weekNote : String(period?.note || '')
  }));
  const noteSummary = weekNoteSummary(reviewedPeriods, String(week?.from || ''));
  const statusLabel: Record<string, string> = { done: 'fatto', partial: 'parziale', missed: 'mancato', longer: 'oltre' };
  const comparedWeeks = [
    { key: 'selected', title: 'Periodo selezionato', data: week, summary: selectedSummary },
    { key: 'previous', title: 'Settimana precedente', data: previousWeek, summary: previousSummary }
  ];
  return (
    <div>
      <div className="week-navigation" role="group" aria-label="Navigazione delle settimane">
        <button className="btn small" type="button" onClick={() => navigateWeek(-1)} disabled={!week || weekLoading || !!busy} aria-label="Settimana precedente">← Precedente</button>
        <div className="week-period" aria-live="polite">
          <strong>{week?.from && week?.to ? `${fullDateIt(week.from)} – ${fullDateIt(week.to)}` : weekLoading ? <SkeletonInline label="Caricamento della settimana" width={150} height={12} /> : 'Settimana non disponibile'}</strong>
          <span>{isHistorical ? 'Archivio · sola lettura' : 'Settimana corrente'}{weekTagValue ? ` · ${weekTagLabel(weekTagValue)}` : ''}</span>
          {week?.from ? <WeekTagControl periodStart={week.from} tag={weekTagValue} onSaved={setWeekTagValue} toast={toast} /> : null}
        </div>
        <button className="btn small" type="button" onClick={() => navigateWeek(1)} disabled={!week || weekLoading || !!busy || !currentFrom || week?.from >= currentFrom} aria-label="Settimana successiva">Successiva →</button>
      </div>
      {loadError ? <div className="week-archive-error" role="alert"><span>{loadError}</span><button className="btn small" type="button" onClick={() => void load(failedFrom || week?.from || defaultFrom || undefined)}>Riprova</button></div> : null}
      <article className="card">
        <div className="card-head"><span className="kicker">Piano contro fatto · {isHistorical ? 'settimana passata' : 'settimana corrente'}</span><div className="row"><span className="pill">{week?.comparison?.compliance != null ? `Compliance carico ${fmt(Number(week.comparison.compliance) * 100)}%` : 'Compliance —'}</span><button className="btn small" type="button" disabled={!week || weekLoading} onClick={() => { const period = String(week.from || 'periodo').replace(/[^0-9-]/g, '') || 'periodo'; const filename = `report-settimanale-${period}.csv`; downloadCsv(filename, weeklyReportCsv(week, loadTrend, { tag: weekTagValue, note: weekNote })); toast(`CSV esportato: ${filename}`); }}>Esporta CSV</button></div></div>
        <div className="form-row week-session-filters" role="group" aria-label="Filtri delle sessioni della settimana">
          <label>Sessioni<select aria-label="Filtra sessioni per stato" value={sessionFilter} onChange={(event) => setSessionFilter(event.target.value)} disabled={!week || weekLoading}>
            <option value="all">Tutte</option>
            <option value="planned">Pianificate</option>
            <option value="completed">Completate</option>
            <option value="missed">Mancate</option>
            <option value="unplanned">Non pianificate</option>
          </select></label>
          <label>Sport<select aria-label="Filtra sessioni per sport" value={sportFilter} onChange={(event) => setSportFilter(event.target.value)} disabled={!week || weekLoading || !weekSports.length}>
            <option value="">Tutti gli sport</option>
            {weekSports.map((sport) => <option key={sport} value={sport}>{sport}</option>)}
          </select></label>
        </div>
        {weekLoading && !week ? <SkeletonRows label="Caricamento delle sessioni della settimana" rows={3} variant="meal" /> : filteredSessions.rows.length ? filteredSessions.rows.map((r: Any) => {
          const linkId = sessionAnalysisTarget(r, onOpenAnalysis);
          const row = <div>
            <strong>{dateIt(r.date)} · {r.planned?.name}</strong>
            <span>{statusLabel[r.status] || r.status}{r.actual ? ` · ${r.actual.name || 'attività completata'} · ${fmt(r.actual.minutes)}′ vs ${fmt(r.planned?.minutes)}′ previsti` : ''}{r.actual ? ` · carico ${fmt(r.actual.load)} vs ${fmt(r.planned?.load)}` : ''}</span>
            {r.flags?.map((f: string) => <span key={f} className="flag">{f}</span>)}
          </div>;
          return <div className="meal" key={`${r.date}-${r.planned?.name}`}>
            {row}
            <div className="row">
              {r.actual ? <span className={`state ${r.status}`}>{r.status === 'done' ? '✓' : r.status === 'partial' ? '~' : '↑'}</span> : <span className="state missed">✕</span>}
              {linkId ? <button className="session-open" type="button" aria-label={`Apri l’analisi di ${r.actual?.name || 'attività'}`} onClick={() => onOpenAnalysis?.(linkId)}>›</button> : null}
            </div>
          </div>;
        }) : !rows.length && !unplanned.length ? <p className="empty-mini">Nessun evento in calendario {isHistorical ? 'nel periodo selezionato' : 'questa settimana'}: crea un evento o sincronizza Intervals.icu.</p>
          : filteredSessions.unplanned.length ? <p className="empty-mini">Nessuna sessione pianificata nel periodo.</p>
            : <p className="empty-mini">Nessuna sessione corrisponde ai filtri selezionati.</p>}
        {filteredSessions.unplanned.length ? <section aria-label="Attività completate senza piano">
          <div className="card-head"><span className="kicker">Completate senza piano</span><span className="mini">{filteredSessions.unplanned.length}</span></div>
          {filteredSessions.unplanned.map((activity: Any) => {
            const linkId = sessionAnalysisTarget({ actual: activity, analyzed: activity.analyzed }, onOpenAnalysis);
            return <div className="meal" key={`${activity.date}-${activity.id || activity.name}`}>
              <div><strong>{dateIt(activity.date)} · {activity.name || 'Attività completata'}</strong><span>Completata{activity.movingMin != null ? ` · ${fmt(activity.movingMin)}′` : ''}{activity.load != null ? ` · carico ${fmt(activity.load)}` : ''}</span></div>
              <div className="row">
                <span className="state">✓</span>
                {linkId ? <button className="session-open" type="button" aria-label={`Apri l’analisi di ${activity.name || 'attività'}`} onClick={() => onOpenAnalysis?.(linkId)}>›</button> : null}
              </div>
            </div>;
          })}
        </section> : null}
        <p className="hint">Pianificato {fmt(week?.comparison?.plannedLoad)} · svolto {fmt(week?.comparison?.actualLoad)}. Compliance sul carico; stato sedute da durata e carico.</p>
        {week?.from ? <WeekNoteEditor periodStart={week.from} note={weekNote} onSaved={setWeekNote} toast={toast} /> : null}
        {noteSummary.count ? <p className="week-note-summary">
          <span>Note salvate in {fmt(noteSummary.count)} dei {fmt(noteSummary.periods)} periodi rivisti.</span>
          {noteSummary.jumpTo ? <button className="btn small" type="button" onClick={() => jumpToPeriod(noteSummary.jumpTo)} disabled={weekLoading}>Vai al {fullDateIt(noteSummary.jumpTo)}</button> : null}
        </p> : null}
      </article>

      <article className="card">
        <div className="card-head"><span className="kicker">Confronto con la settimana precedente</span><span className="mini">Solo lettura</span></div>
        <div className="week-comparison-grid">
          {comparedWeeks.map(({ key, title, data, summary }) => (
            <section className="week-comparison-period" key={key} aria-label={title}>
              <h3>{title}</h3>
              {data?.from && data?.to ? <p className="mini">{fullDateIt(data.from)} – {fullDateIt(data.to)}</p> : null}
              {data ? <dl>
                <div><dt>Sessioni pianificate</dt><dd>{fmt(summary.plannedSessions)}</dd></div>
                <div><dt>Sessioni svolte</dt><dd>{fmt(summary.completedSessions)}</dd></div>
                <div><dt>Carico pianificato</dt><dd>{fmt(summary.plannedLoad)}</dd></div>
                <div><dt>Carico svolto</dt><dd>{fmt(summary.actualLoad)}</dd></div>
                <div><dt>Compliance carico</dt><dd>{summary.compliance == null ? '—' : `${fmt(summary.compliance * 100)}%`}</dd></div>
              </dl> : weekLoading ? <SkeletonKeyValue label={`Caricamento di ${title}`} rows={5} /> : <p className="empty-mini">Dati non disponibili.</p>}
            </section>
          ))}
        </div>
        <p className="hint">Completate anche parziali e senza piano; compliance sul carico.</p>
      </article>

      <article className="card">
        <WeekLoadTrend trend={loadTrend} loading={weekLoading} alignment={alignment} onAlignment={changeAlignment} alignmentBusy={weekLoading || alignmentBusy} yearAgo={yearAgo} />
      </article>

      <div className="grid two">
        <article className="card">
          <div className="card-head"><span className="kicker">Regole del coach</span>{canEdit ? <button className="btn small" onClick={propose} disabled={!!busy || weekLoading}>{busy === 'propose' ? 'Propongo…' : 'Proponi settimana'}</button> : null}</div>
          {findings.length ? findings.map((f: Any) => <div className="meal" key={f.rule}><div><strong>{f.rule === 'no-two-hard' ? 'Due giorni duri di fila' : f.rule === 'rest-day' ? 'Nessun giorno di riposo' : f.rule === 'ramp' ? 'Rampa di carico' : f.rule === 'sleep' ? 'Sonno basso' : f.rule === 'protein' ? 'Proteine basse' : f.rule === 'long-day' ? 'Nessun giorno lungo' : f.rule}</strong><span>{f.message}</span></div><span className={`state ${f.severity === 'high' ? 'missed' : 'partial'}`}>{f.severity === 'high' ? '!' : '·'}</span></div>) : <p className="empty-mini">Nessuna violazione rilevata sui giorni in calendario.</p>}
          {canEdit && proposal && <div style={{ marginTop: 12 }}>
            <div className="card-head"><span className="kicker">Anteprima proposta</span><span className="pill">{proposal.changes?.length || 0} modifiche</span></div>
            {proposal.changes?.length ? proposal.changes.map((c: Any) => <p className="hint" key={`${c.date}-${c.to}`}>{dateIt(c.date)}: {c.from} → <strong>{c.to}</strong> ({c.reason}).</p>) : <p className="hint">La settimana rispetta già le regole.</p>}
            {!!proposal.changes?.length && <div className="row" style={{ marginTop: 8 }}><button className="btn primary small" onClick={pushProposal} disabled={!!busy}>{busy === 'push' ? 'Invio…' : 'Approva e invia'}</button><button className="btn small" onClick={() => setProposal(null)} disabled={!!busy}>Annulla</button></div>}
            <p className="hint">Le modifiche vengono scritte nel calendario Intervals.icu solo dopo l’approvazione.</p>
          </div>}
          <ul className="rules">{week?.rules?.map((r: Any) => <li key={r.id}><strong>{r.label}</strong> <span>{r.detail}</span></li>)}</ul>
        </article>
        {canEdit ? <article className="card">
          <div className="card-head"><span className="kicker">Nuovo evento in calendario</span><span className="mini">Intervals.icu</span></div>
          <form className="form" onSubmit={addEvent}>
            <div className="form-row"><label>Data<input type="date" value={ev.date} onChange={(e) => setEv({ ...ev, date: e.target.value })} /></label><label>Ora<input type="time" value={ev.startTime} onChange={(e) => setEv({ ...ev, startTime: e.target.value })} /></label></div>
            <label>Nome<input value={ev.name} onChange={(e) => setEv({ ...ev, name: e.target.value })} placeholder="Es. Soglia 3 × 10 / Gara / Influenza" /></label>
            <div className="form-row"><label>Categoria<select value={ev.category} onChange={(e) => setEv({ ...ev, category: e.target.value })}><option value="WORKOUT">Allenamento</option><option value="RACE_A">Gara A</option><option value="RACE_B">Gara B</option><option value="RACE_C">Gara C</option><option value="SICK">Malattia</option><option value="INJURED">Infortunio</option><option value="HOLIDAY">Ferie</option><option value="NOTE">Nota</option></select></label><label>Durata min<input type="number" value={ev.movingMin} onChange={(e) => setEv({ ...ev, movingMin: e.target.value })} /></label></div>
            <label>Descrizione<input value={ev.description} onChange={(e) => setEv({ ...ev, description: e.target.value })} placeholder="Opzionale" /></label>
            <button className="btn primary" type="submit" disabled={!!busy}>{busy === 'event' ? 'Creo…' : 'Crea evento'}</button>
          </form>
          <p className="hint">Malattia, infortunio e ferie sono eventi con disponibilità: i piani li rispettano.</p>
        </article> : null}
      </div>

      <article className="card">
        <div className="card-head"><span className="kicker">Prossimi eventi</span><span className="mini">{(state?.intervals?.events || []).filter((e: Any) => e.date >= todayStr()).length}</span></div>
        {(state?.intervals?.events || []).filter((e: Any) => e.date >= todayStr()).sort((a: Any, b: Any) => String(a.date + (a.startTime || '')).localeCompare(String(b.date + (b.startTime || '')))).slice(0, 14).map((e: Any) => (
          <div className="meal" key={e.id || `${e.date}-${e.name}`}>
            <div><strong>{dateIt(e.date)} · {e.name}</strong><span>{categoryLabel(e.category)}{e.startTime ? ` · ${e.startTime}` : ''}{e.load ? ` · carico ${fmt(e.load)}` : ''}{e.movingMin ? ` · ${fmt(e.movingMin)}′` : ''}</span></div>
            {canEdit && (String(e.sourceId || '').startsWith('hah-') || e.source === 'intervals') ? <button className="x" onClick={() => del(String(e.sourceId || e.id))} disabled={!!busy} aria-busy={busy === `del:${String(e.sourceId || e.id)}`} aria-label={`Elimina ${e.name}`}>{busy === `del:${String(e.sourceId || e.id)}` ? '…' : '×'}</button> : null}
          </div>
        ))}
      </article>
    </div>
  );
}

/* ---------------- Allenamento: pagina di revisione della settimana ---------------- */


/** Etichetta leggibile della fonte di una misura di recupero. */
function recoverySourceLabel(source: any) {
  const value = String(source || '');
  if (value === 'intervals') return 'Intervals.icu';
  if (value === 'demo') return 'Demo';
  if (value.startsWith('mcp:')) return `server MCP (${value.slice(4)})`;
  return value || 'fonte non dichiarata';
}

/** Testo di una misura di recupero del periodo, con fonte e giorni registrati. */
function recoveryMeasureText(measure: Any, unit: string) {
  if (!measure || measure.average == null) return 'non disponibile';
  const sources = (Array.isArray(measure.sources) ? measure.sources : []).map(recoverySourceLabel).join(', ');
  const days = Number(measure.days) || 0;
  return `${fmt(measure.average, 1)} ${unit} · ${days} ${days === 1 ? 'giorno' : 'giorni'}${sources ? ` · ${sources}` : ''}`;
}

/** Carico settimanale pianificato/svolto per sport (roadmap 74/76). */
function WeekSportLoad({ week, loading }: { week: Any; loading: boolean }) {
  const groups: Any[] = Array.isArray(week?.sportLoad) ? week.sportLoad : [];
  const loadText = (value: any, missing: any) => value == null
    ? (Number(missing) > 0 ? 'non disponibile (carico mancante)' : 'non disponibile')
    : fmt(value);
  return (
    <article className="card">
      <div className="card-head"><span className="kicker">Carico settimanale per sport</span><span className="mini">Pianificato vs svolto</span></div>
      {loading && !week ? <SkeletonRows label="Caricamento del carico per sport" rows={3} variant="compact" />
        : !groups.length ? <p className="empty-mini">Nessuna sessione pianificata o svolta nel periodo: carico per sport non disponibile.</p>
          : <ul className="week-sport-load">
            {groups.map((group: Any) => (
              <li key={group.sport} aria-label={`${group.sport}: carico pianificato ${loadText(group.plannedLoad, group.plannedMissing)}, carico svolto ${loadText(group.actualLoad, group.actualMissing)}, ${fmt(group.plannedSessions)} sessioni pianificate, ${fmt(group.completedSessions)} completate`}>
                <span className="week-sport-load-name" aria-hidden="true">{group.sport}</span>
                <span className="week-sport-load-values" aria-hidden="true">
                  <span>Pian. <strong>{loadText(group.plannedLoad, group.plannedMissing)}</strong></span>
                  <span>Svolto <strong>{loadText(group.actualLoad, group.actualMissing)}</strong></span>
                  <span>Sessioni {fmt(group.completedSessions)}/{fmt(group.plannedSessions)}</span>
                </span>
              </li>
            ))}
          </ul>}
      <p className="hint">Solo carichi registrati; sport mancante in «Altro». Carico mancante = totale non disponibile.</p>
    </article>
  );
}

/** Obiettivo settimanale di sessioni: impostabile dall'atleta, progresso reale (roadmap 75/76). */
function WeekSessionGoal({ state, save, toast, completedSessions }: { state: Any; save: (s: Any) => Promise<void>; toast: (s: string) => void; completedSessions: any }) {
  const goal = Number.isInteger(state?.preferences?.weeklySessionGoal) ? state.preferences.weeklySessionGoal : null;
  const [draft, setDraft] = useState(goal ? String(goal) : '');
  const [busy, setBusy] = useState('');
  useEffect(() => { setDraft(goal ? String(goal) : ''); }, [goal]);
  const completed = completedSessions == null || !Number.isFinite(Number(completedSessions)) ? null : Number(completedSessions);
  const percent = goal && completed !== null ? Math.round((completed / goal) * 100) : null;

  async function persist(nextGoal: number | null, action: 'save' | 'remove' = 'save') {
    setBusy(action);
    try {
      await save({ ...state, preferences: { ...(state?.preferences || {}), weeklySessionGoal: nextGoal } });
      toast(nextGoal ? `Obiettivo settimanale: ${nextGoal} sessioni` : 'Obiettivo settimanale rimosso');
    } catch { /* save mostra già l'errore e ripristina lo stato */ } finally { setBusy(''); }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    const nextGoal = Number(draft);
    if (!Number.isInteger(nextGoal) || nextGoal < 1 || nextGoal > 21) {
      toast('Obiettivo non valido: inserisci un numero intero da 1 a 21.');
      return;
    }
    void persist(nextGoal);
  }

  return (
    <article className="card">
      <div className="card-head"><span className="kicker">Obiettivo settimanale di sessioni</span>{goal ? <span className="pill">{completed === null ? 'progresso non disponibile' : `${completed}/${goal} completate`}</span> : <span className="mini">Non impostato</span>}</div>
      {goal ? <>
        <div className="progress week-goal-progress" role="progressbar" aria-label={completed === null ? 'Progresso verso l’obiettivo settimanale non disponibile' : `Progresso verso l’obiettivo settimanale: ${completed} di ${goal} sessioni completate`} aria-valuemin={0} aria-valuemax={goal} aria-valuenow={completed === null ? undefined : Math.min(completed, goal)}>
          <span style={{ width: `${percent === null ? 0 : Math.min(100, percent)}%` }} />
        </div>
        <p className="hint">{completed === null
          ? 'Sessioni completate del periodo non disponibili.'
          : completed >= goal
            ? `Obiettivo raggiunto nel periodo (${percent}%).`
            : `Mancano ${goal - completed} ${goal - completed === 1 ? 'sessione' : 'sessioni'} all’obiettivo (${percent}%).`} Le completate includono le attività senza piano.</p>
      </> : <p className="hint">Imposta le sessioni a settimana per vedere il progresso qui e nell’archivio.</p>}
      <form className="week-goal-form" onSubmit={submit}>
        <label>Sessioni a settimana<input type="number" inputMode="numeric" min={1} max={21} step={1} value={draft} placeholder="Es. 5" aria-label="Obiettivo settimanale di sessioni completate" onChange={(event) => setDraft(event.target.value)} /></label>
        <button className="btn primary small" type="submit" disabled={!!busy || !draft.trim() || Number(draft) === goal}>{busy === 'save' ? 'Salvo…' : 'Salva obiettivo'}</button>
        {goal ? <button className="btn small" type="button" disabled={!!busy} onClick={() => void persist(null, 'remove')}>{busy === 'remove' ? 'Rimuovo…' : 'Rimuovi'}</button> : null}
      </form>
    </article>
  );
}

/** Revisione di sette giorni su una pagina propria: intestazione fissa, sintesi, grafici, sedute e nota. */
export function WeekReviewPage({ state, save, toast, defaultFrom, compareFrom, currentPeriodStart, onFromChange, onOpenAnalysis, onOpenMonth }: { state: Any; save: (s: Any) => Promise<void>; toast: (s: string) => void; defaultFrom?: string; compareFrom?: string; currentPeriodStart?: string; onFromChange?: (from: string) => void; onOpenAnalysis?: (activityId: string) => void; onOpenMonth?: () => void }) {
  const [week, setWeek] = useState<Any>(null);
  const [compareWeek, setCompareWeek] = useState<Any>(null);
  const [compareLoading, setCompareLoading] = useState(false);
  const [compareError, setCompareError] = useState('');
  const [trendWeeks, setTrendWeeks] = useState<Any[]>([]);
  const [yearAgo, setYearAgo] = useState<Any>(null);
  const [weekNote, setWeekNote] = useState('');
  const [weekTagValue, setWeekTagValue] = useState('');
  const [alignment, setAlignment] = useState<string>(readWeekAlignment);
  const [alignmentBusy, setAlignmentBusy] = useState(false);
  const [currentFrom, setCurrentFrom] = useState(currentPeriodStart || '');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [failedFrom, setFailedFrom] = useState('');
  const [sessionFilter, setSessionFilter] = useState('all');
  const [sportFilter, setSportFilter] = useState('');
  async function load(from?: string) {
    setLoading(true);
    setLoadError('');
    if (currentPeriodStart) setCurrentFrom(currentPeriodStart);
    setTrendWeeks([]);
    setYearAgo(null);
    setWeekNote('');
    setWeekTagValue('');
    try {
      const start = from || todayStr();
      const d = await api(`/api/plan/week?days=7&from=${encodeURIComponent(start)}`);
      setWeek(d);
      setWeekNote(String(d.note || ''));
      setWeekTagValue(weekTag(d.tag));
      if (!currentPeriodStart) setCurrentFrom((current) => current || d.from);
      onFromChange?.(String(d.from || ''));
      const trendData = await fetchTrendData(d.from, alignment, d);
      setTrendWeeks(trendData.weeks);
      setYearAgo(trendData.yearAgo);
    } catch (e: any) {
      const message = e.message || 'Settimana non disponibile.';
      setLoadError(message);
      setFailedFrom(from || todayStr());
      toast(message);
    } finally { setLoading(false); }
  }
  useEffect(() => { void load(defaultFrom || undefined); }, []);
  useEffect(() => {
    if (!compareFrom) {
      setCompareWeek(null);
      setCompareError('');
      setCompareLoading(false);
      return;
    }
    let active = true;
    setCompareWeek(null);
    setCompareError('');
    setCompareLoading(true);
    api(`/api/plan/week?days=7&from=${encodeURIComponent(compareFrom)}`)
      .then((data) => { if (active) setCompareWeek(data); })
      .catch((err: any) => { if (active) setCompareError(err?.message || 'Il periodo selezionato non è disponibile.'); })
      .finally(() => { if (active) setCompareLoading(false); });
    return () => { active = false; };
  }, [compareFrom]);
  function changeAlignment(next: string) {
    const mode = weekAlignment(next);
    setAlignment(mode); writeWeekAlignment(mode);
    if (!week?.from) return;
    setAlignmentBusy(true);
    setTrendWeeks([]);
    setYearAgo(null);
    void fetchTrendData(String(week.from), mode, week)
      .then((data) => { setTrendWeeks(data.weeks); setYearAgo(data.yearAgo); })
      .catch((e: any) => { setTrendWeeks([]); setYearAgo(null); toast(e?.message || 'Confronto settimane non disponibile: riprova.'); })
      .finally(() => setAlignmentBusy(false));
  }
  function go(offset: number) {
    if (!week?.from) return;
    const from = addWeeks(week.from, offset);
    if (currentFrom && from > currentFrom) return;
    setSportFilter('');
    void load(from);
  }

  const isHistorical = Boolean(currentFrom && week?.from && week.from < currentFrom);
  const filtered = filterWeekSessions(week, sessionFilter, sportFilter);
  const weekSports = weekSportOptions(week);
  const trend = weekLoadTrend(trendWeeks);
  const reviewedPeriods = (trendWeeks.length ? trendWeeks : [{ from: week?.from }]).map((period: Any) => ({
    from: String(period?.from || ''),
    note: period?.from === week?.from ? weekNote : String(period?.note || '')
  }));
  const noteSummary = weekNoteSummary(reviewedPeriods, String(week?.from || ''));
  const compliance = week?.comparison?.compliance;
  const rows: Any[] = Array.isArray(week?.comparison?.rows) ? week.comparison.rows : [];
  const unplanned: Any[] = Array.isArray(week?.comparison?.unplanned) ? week.comparison.unplanned : [];
  const statusLabel: Record<string, string> = { done: 'fatto', partial: 'parziale', missed: 'mancato', longer: 'oltre' };
  const selectedComparison = [
    { key: 'selected', title: 'Periodo selezionato', data: week, summary: summarizeWeek(week), isLoading: loading, error: '' },
    { key: 'compare', title: 'Periodo a confronto', data: compareWeek, summary: summarizeWeek(compareWeek), isLoading: compareLoading, error: compareError }
  ];
  const comparisonChanges = weekComparisonChanges(selectedComparison[0].summary, selectedComparison[1].summary);
  const comparisonLoadChart = weekComparisonLoadChart(selectedComparison);
  const comparisonChangeMetrics = [
    { key: 'plannedSessions', label: 'Sessioni pianificate' },
    { key: 'completedSessions', label: 'Sessioni svolte' },
    { key: 'plannedLoad', label: 'Carico pianificato' },
    { key: 'actualLoad', label: 'Carico svolto' },
    { key: 'compliance', label: 'Compliance carico' }
  ] as const;

  return (
    <div className="week-page">
      {onOpenMonth ? <div className="week-page-toolbar"><button className="btn small" type="button" onClick={onOpenMonth} aria-label="Apri il riepilogo mensile">Mese</button></div> : null}
      <header className="week-page-head" role="group" aria-label="Navigazione delle settimane">
        <button className="btn small" type="button" onClick={() => go(-1)} disabled={!week || loading} aria-label="Settimana precedente">←</button>
        <div className="week-page-dates" aria-live="polite">
          <strong>{week?.from && week?.to ? `${fullDateIt(week.from)} – ${fullDateIt(week.to)}` : loading ? <SkeletonInline label="Caricamento della settimana" width={150} height={12} /> : 'Settimana non disponibile'}</strong>
          <span>{isHistorical ? 'Archivio · sola lettura' : 'Settimana corrente'}{weekTagValue ? ` · ${weekTagLabel(weekTagValue)}` : ''}</span>
        </div>
        <button className="btn small" type="button" onClick={() => go(1)} disabled={!week || loading || !currentFrom || week?.from >= currentFrom} aria-label="Settimana successiva">→</button>
      </header>

      {loadError ? <div className="week-archive-error" role="alert"><span>{loadError}</span><button className="btn small" type="button" onClick={() => void load(failedFrom || week?.from || defaultFrom || undefined)}>Riprova</button></div> : null}

      {week?.from ? <WeekTagControl periodStart={week.from} tag={weekTagValue} onSaved={setWeekTagValue} toast={toast} /> : null}

      <div className="week-page-summary">
        <span className="pill">{compliance != null ? `Compliance carico ${fmt(Number(compliance) * 100)}%` : 'Compliance —'}</span>
        <div className="week-page-numbers">
          <div><strong>{fmt(week?.comparison?.plannedLoad)}</strong><span>pianificato</span></div>
          <div><strong>{fmt(week?.comparison?.actualLoad)}</strong><span>svolto</span></div>
        </div>
      </div>

      <WeekSessionGoal state={state} save={save} toast={toast} completedSessions={summarizeWeek(week).completedSessions} />

      <WeekSportLoad week={week} loading={loading} />

      {compareFrom ? <article className="card">
        <div className="card-head">
          <span className="kicker">Confronto tra periodi selezionati</span>
          <div className="row">
            <span className="mini">Solo lettura</span>
            {week && compareWeek && !loading && !compareLoading && !compareError ? <button className="btn small" type="button" onClick={() => {
              downloadCsv('confronto-due-settimane.csv', weekComparisonCsv(selectedComparison));
              toast('Confronto delle settimane esportato in CSV.');
            }}>Esporta CSV</button> : null}
          </div>
        </div>
        <div className="week-comparison-grid">
          {selectedComparison.map(({ key, title, data, summary, isLoading, error }) => (
            <section className="week-comparison-period" key={key} aria-label={title}>
              <h3>{title}</h3>
              {data?.from && data?.to ? <p className="mini">{fullDateIt(data.from)} – {fullDateIt(data.to)}</p> : null}
              {error ? <p className="empty-mini" role="alert">{error}</p> : isLoading ? <SkeletonKeyValue label={`Caricamento di ${title}`} rows={7} /> : data ? <>
                <dl>
                  <div><dt>Sessioni pianificate</dt><dd>{fmt(summary.plannedSessions)}</dd></div>
                  <div><dt>Sessioni svolte</dt><dd>{fmt(summary.completedSessions)}</dd></div>
                  <div><dt>Carico pianificato</dt><dd>{fmt(summary.plannedLoad)}</dd></div>
                  <div><dt>Carico svolto</dt><dd>{fmt(summary.actualLoad)}</dd></div>
                  <div><dt>Compliance carico</dt><dd>{summary.compliance == null ? '—' : `${fmt(summary.compliance * 100)}%`}</dd></div>
                  <div><dt>Sonno medio</dt><dd>{recoveryMeasureText(data.recovery?.sleepHours, 'h')}</dd></div>
                  <div><dt>HRV media</dt><dd>{recoveryMeasureText(data.recovery?.hrv, 'ms')}</dd></div>
                </dl>
                <div className="week-comparison-note">
                  <h4>Nota salvata</h4>
                  <p className={typeof data.note === 'string' && data.note.trim() ? '' : 'week-comparison-note-empty'}>
                    {typeof data.note === 'string' && data.note.trim() ? data.note : 'Nessuna nota salvata per questo periodo.'}
                  </p>
                </div>
              </> : <p className="empty-mini">Dati non disponibili.</p>}
            </section>
          ))}
        </div>
        {week && compareWeek && !loading && !compareLoading && !compareError ? <section className="week-comparison-load-chart" aria-labelledby="week-comparison-load-title">
          <div className="week-comparison-load-head">
            <div>
              <h3 id="week-comparison-load-title">Carico pianificato e svolto</h3>
              <p className="mini">Valori dei due periodi selezionati</p>
            </div>
            <div className="week-comparison-load-legend" aria-label="Legenda del grafico">
              <span className="planned">Pianificato</span>
              <span className="actual">Svolto</span>
            </div>
          </div>
          {!comparisonLoadChart.hasData ? <p className="empty-mini" role="status">Carico non disponibile per i periodi selezionati.</p> : null}
          <div className="week-comparison-load-periods">
            {comparisonLoadChart.periods.map(({ key, title, plannedLoad, actualLoad }) => {
              const renderLoad = (load: number | null, label: string, variant: 'planned' | 'actual') => (
                <div
                  className={`week-comparison-load-item ${variant}`}
                  role="img"
                  aria-label={`${title}, carico ${label.toLowerCase()}: ${load === null ? 'non disponibile' : fmt(load)}`}
                >
                  <span className="week-comparison-load-value" aria-hidden="true">{fmt(load)}</span>
                  <span className="week-comparison-load-track" aria-hidden="true">
                    <span className="week-comparison-load-fill" style={{ height: `${load === null || comparisonLoadChart.maxLoad === 0 ? 0 : Math.max(0, Math.min(100, (load / comparisonLoadChart.maxLoad) * 100))}%` }} />
                  </span>
                  <span className="week-comparison-load-label" aria-hidden="true">{label}</span>
                </div>
              );
              return <section className="week-comparison-load-period" key={key} aria-label={title}>
                <h4>{title}</h4>
                <div className="week-comparison-load-values">
                  {renderLoad(plannedLoad, 'Pianificato', 'planned')}
                  {renderLoad(actualLoad, 'Svolto', 'actual')}
                </div>
              </section>;
            })}
          </div>
        </section> : null}
        {week && compareWeek && !loading && !compareLoading && !compareError ? <section className="week-comparison-changes" aria-label="Variazioni tra periodi">
          <h3>Variazioni</h3>
          <p className="mini">Periodo selezionato meno periodo a confronto</p>
          <dl>
            {comparisonChangeMetrics.map(({ key, label }) => {
              const change = comparisonChanges[key];
              const delta = change.delta;
              const absoluteDelta = key === 'compliance' && delta !== null ? delta * 100 : delta;
              return <div key={key}>
                <dt>{label}</dt>
                <dd>{delta === null ? '—' : <>
                  {absoluteDelta > 0 ? '+' : ''}{fmt(absoluteDelta, key === 'compliance' ? 1 : 0)}{key === 'compliance' ? ' p.p.' : ''}
                  {change.percentChange === null ? null : <span className="week-comparison-change-percent">Relativa: {change.percentChange > 0 ? '+' : ''}{fmt(change.percentChange, 1)}%</span>}
                </>}</dd>
              </div>;
            })}
            {([['sleepHours', 'Sonno medio', 'h'], ['hrv', 'HRV media', 'ms']] as const).map(([field, label, unit]) => {
              const selected = week?.recovery?.[field]?.average;
              const compared = compareWeek?.recovery?.[field]?.average;
              const delta = selected == null || compared == null ? null : Number(selected) - Number(compared);
              return <div key={field}>
                <dt>{label}</dt>
                <dd>{delta === null ? '—' : `${delta > 0 ? '+' : ''}${fmt(delta, 1)} ${unit}`}</dd>
              </div>;
            })}
          </dl>
          <p className="hint">Sonno e HRV: medie dei soli giorni registrati, con fonte; mancanti non stimati.</p>
        </section> : null}
      </article> : null}

      <article className="card">
        <WeekLoadTrend trend={trend} loading={loading} alignment={alignment} onAlignment={changeAlignment} alignmentBusy={loading || alignmentBusy} yearAgo={yearAgo} />
      </article>

      <article className="card">
        <div className="card-head"><span className="kicker">Sessioni della settimana</span><span className="mini">{loading ? '…' : filtered.rows.length + filtered.unplanned.length}</span></div>
        <div className="form-row week-session-filters" role="group" aria-label="Filtri delle sessioni della settimana">
          <label>Sessioni<select aria-label="Filtra sessioni per stato" value={sessionFilter} onChange={(event) => setSessionFilter(event.target.value)} disabled={!week || loading}>
            <option value="all">Tutte</option>
            <option value="planned">Pianificate</option>
            <option value="completed">Completate</option>
            <option value="missed">Mancate</option>
            <option value="unplanned">Non pianificate</option>
          </select></label>
          <label>Sport<select aria-label="Filtra sessioni per sport" value={sportFilter} onChange={(event) => setSportFilter(event.target.value)} disabled={!week || loading || !weekSports.length}>
            <option value="">Tutti gli sport</option>
            {weekSports.map((sport) => <option key={sport} value={sport}>{sport}</option>)}
          </select></label>
        </div>
        {loading && !week ? <SkeletonRows label="Caricamento delle sessioni della settimana" rows={3} variant="meal" /> : filtered.rows.length ? filtered.rows.map((r: Any) => {
          const linkId = sessionAnalysisTarget(r, onOpenAnalysis);
          return <div className="meal" key={`${r.date}-${r.planned?.name}`}>
            <div>
              <strong>{dateIt(r.date)} · {r.planned?.name}</strong>
              <span>{statusLabel[r.status] || r.status}{r.actual ? ` · ${r.actual.name || 'attività completata'} · ${fmt(r.actual.minutes)}′ vs ${fmt(r.planned?.minutes)}′ previsti` : ''}{r.actual ? ` · carico ${fmt(r.actual.load)} vs ${fmt(r.planned?.load)}` : ''}</span>
              {r.flags?.map((f: string) => <span key={f} className="flag">{f}</span>)}
            </div>
            <div className="row">
              {r.actual ? <span className={`state ${r.status}`}>{r.status === 'done' ? '✓' : r.status === 'partial' ? '~' : '↑'}</span> : <span className="state missed">✕</span>}
              {linkId ? <button className="session-open" type="button" aria-label={`Apri l’analisi di ${r.actual?.name || 'attività'}`} onClick={() => onOpenAnalysis?.(linkId)}>›</button> : null}
            </div>
          </div>;
        }) : !rows.length && !unplanned.length ? <p className="empty-mini">Nessun evento in calendario {isHistorical ? 'nel periodo selezionato' : 'questa settimana'}.</p>
          : filtered.unplanned.length ? <p className="empty-mini">Nessuna sessione pianificata nel periodo.</p>
            : <p className="empty-mini">Nessuna sessione corrisponde ai filtri selezionati.</p>}
        {filtered.unplanned.length ? <section aria-label="Attività completate senza piano">
          <div className="card-head"><span className="kicker">Completate senza piano</span><span className="mini">{filtered.unplanned.length}</span></div>
          {filtered.unplanned.map((activity: Any) => {
            const linkId = sessionAnalysisTarget({ actual: activity, analyzed: activity.analyzed }, onOpenAnalysis);
            return <div className="meal" key={`${activity.date}-${activity.id || activity.name}`}>
              <div><strong>{dateIt(activity.date)} · {activity.name || 'Attività completata'}</strong><span>Completata{activity.movingMin != null ? ` · ${fmt(activity.movingMin)}′` : ''}{activity.load != null ? ` · carico ${fmt(activity.load)}` : ''}</span></div>
              <div className="row">
                <span className="state">✓</span>
                {linkId ? <button className="session-open" type="button" aria-label={`Apri l’analisi di ${activity.name || 'attività'}`} onClick={() => onOpenAnalysis?.(linkId)}>›</button> : null}
              </div>
            </div>;
          })}
        </section> : null}
      </article>

      <article className="card">
        {week?.from ? <WeekNoteEditor periodStart={week.from} note={weekNote} onSaved={setWeekNote} toast={toast} /> : null}
        {noteSummary.count ? <p className="week-note-summary">
          <span>Note salvate in {fmt(noteSummary.count)} dei {fmt(noteSummary.periods)} periodi rivisti.</span>
          {noteSummary.jumpTo ? <button className="btn small" type="button" onClick={() => { setSportFilter(''); void load(noteSummary.jumpTo); }} disabled={loading}>Vai al {fullDateIt(noteSummary.jumpTo)}</button> : null}
        </p> : null}
      </article>
    </div>
  );
}

/* ---------------- Allenamento: riepilogo mensile ---------------- */

function weekRangeShortLabel(from: string, to: string) {
  const first = Number(String(from || '').slice(8, 10));
  const last = Number(String(to || '').slice(8, 10));
  if (!Number.isFinite(first) || !Number.isFinite(last)) return '';
  return first === last ? `${first}` : `${first}–${last}`;
}

function monthNoteSavedLabel(savedAt: string) {
  try {
    const date = new Date(savedAt);
    if (Number.isNaN(date.getTime())) return '';
    return new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(date);
  } catch { return ''; }
}

/** Nota del mese legata all’account e alla chiave AAAA-MM, salvata nello stato utente. */
function MonthNoteEditor({ month, note, state, save, onSaved, toast }: { month: string; note: Any; state: Any; save: (s: Any) => Promise<void>; onSaved: (note: Any) => void; toast: (message: string) => void }) {
  const savedText = typeof note?.text === 'string' ? note.text : '';
  const savedAt = typeof note?.savedAt === 'string' ? note.savedAt : '';
  const savedLabel = savedAt ? monthNoteSavedLabel(savedAt) : '';
  const [draft, setDraft] = useState(savedText);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { setDraft(savedText); setError(''); }, [month, savedText]);

  function currentMonthNotes() {
    return state?.monthNotes && typeof state.monthNotes === 'object' && !Array.isArray(state.monthNotes) ? state.monthNotes : {};
  }

  async function saveNote() {
    const text = draft.trim();
    if (!text) { setError('La nota del mese non può essere vuota.'); return; }
    if (text.length > 2000) { setError('La nota del mese supera i 2000 caratteri.'); return; }
    setBusy('save');
    setError('');
    const savedAtNext = new Date().toISOString();
    try {
      await save({ ...(state || {}), monthNotes: { ...currentMonthNotes(), [month]: { text, savedAt: savedAtNext } } });
      const saved = { text, savedAt: savedAtNext };
      setDraft(text);
      onSaved(saved);
      toast('Nota del mese salvata');
    } catch (e: any) {
      const message = e?.message || 'Nota del mese non salvata: riprova.';
      setError(message);
      toast(message);
    } finally { setBusy(''); }
  }

  async function removeNote() {
    setBusy('remove');
    setError('');
    try {
      const monthNotes = { ...currentMonthNotes() };
      delete monthNotes[month];
      await save({ ...(state || {}), monthNotes });
      setDraft('');
      onSaved(null);
      toast('Nota del mese rimossa');
    } catch (e: any) {
      const message = e?.message || 'Nota del mese non rimossa: riprova.';
      setError(message);
      toast(message);
    } finally { setBusy(''); }
  }

  const inputId = `month-note-${month.replace(/[^0-9]/g, '')}`;
  return <section className="week-note month-note" aria-label="Nota del mese" aria-busy={!!busy}>
    <label htmlFor={inputId}>Nota del mese<textarea id={inputId} value={draft} maxLength={2000} rows={3} placeholder="Com’è andato questo mese…" onChange={(event) => { setDraft(event.target.value); if (error) setError(''); }} disabled={!!busy} /></label>
    {savedText ? <p className="mini month-note-saved">{savedLabel ? `Nota salvata il ${savedLabel}.` : 'Data di salvataggio non disponibile.'}</p> : null}
    {error ? <p className="hint month-note-error" role="alert">{error}</p> : null}
    <div className="row">
      <span className="mini">{draft.length}/2000</span>
      <button className="btn small" type="button" onClick={saveNote} disabled={!!busy || !draft.trim() || draft.trim() === savedText}>{busy === 'save' ? 'Salvo…' : 'Salva nota'}</button>
      {savedText ? <button className="btn small" type="button" onClick={removeNote} disabled={!!busy}>{busy === 'remove' ? 'Rimuovo…' : 'Rimuovi nota'}</button> : null}
    </div>
  </section>;
}

/** Riepilogo del mese: stessi dati e logica della revisione settimanale. */
export function MonthReviewPage({ month, onMonthChange, onBack, state, save, toast }: { month: string; onMonthChange: (month: string) => void; onBack: () => void; state: Any; save: (s: Any) => Promise<void>; toast: (message: string) => void }) {
  const currentMonth = todayStr().slice(0, 7);
  const [data, setData] = useState<Any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [failedMonth, setFailedMonth] = useState('');
  const [exporting, setExporting] = useState(false);
  const [compareExporting, setCompareExporting] = useState(false);

  async function load(targetMonth: string) {
    setLoading(true);
    setError('');
    setData(null);
    try {
      const d = await api(`/api/plan/month?month=${encodeURIComponent(targetMonth)}`);
      if (!d?.month) throw new Error('Riepilogo mensile non disponibile.');
      setData({ ...d.month, previous: d.previous ?? null });
    } catch (e: any) {
      const message = e?.message || 'Riepilogo mensile non disponibile.';
      setError(message);
      setFailedMonth(targetMonth);
      toast(message);
    } finally { setLoading(false); }
  }

  useEffect(() => { void load(month); }, [month]);

  function go(delta: number) {
    if (loading) return;
    const next = shiftMonth(month, delta);
    if (!next || next > currentMonth) return;
    onMonthChange(next);
  }

  function exportCsv() {
    if (!data || exporting) return;
    setExporting(true);
    try {
      downloadCsv(`riepilogo-mese-${data.month}.csv`, monthReportCsv(data));
      toast('Riepilogo mensile esportato in CSV.');
    } catch (e: any) {
      toast(e?.message || 'Export del mese non riuscito: riprova.');
    } finally { setExporting(false); }
  }
  function exportComparisonCsv() {
    if (!data || compareExporting) return;
    setCompareExporting(true);
    try {
      downloadCsv(`confronto-mesi-${data.month}.csv`, monthComparisonCsv(data, data.previous ?? null));
      toast('Confronto tra mesi esportato in CSV.');
    } catch (e: any) {
      toast(e?.message || 'Export del confronto non riuscito: riprova.');
    } finally { setCompareExporting(false); }
  }

  const summary = data?.summary || {};
  const recovery = data?.recovery || {};
  const sleep = recovery.sleepHours || {};
  const hrv = recovery.hrv || {};
  const weight = data?.weight || {};
  const weightTrend = monthWeightTrend(weight, data?.month || month);
  const nutrition = data?.nutrition || {};
  const weeks: Any[] = Array.isArray(data?.weeks) ? data.weeks : [];
  const sportLoad: Any[] = Array.isArray(data?.sportLoad) ? data.sportLoad : [];
  const sportLoadText = (value: any) => value == null ? 'non disponibile' : fmt(value);
  const maxSportLoad = Math.max(...sportLoad.flatMap((group: Any) => [
    group?.plannedLoad == null ? 0 : Number(group.plannedLoad) || 0,
    group?.actualLoad == null ? 0 : Number(group.actualLoad) || 0
  ]), 0);
  const sportBarWidth = (value: any) => {
    if (value == null) return '0%';
    const amount = Number(value);
    if (!Number.isFinite(amount) || amount <= 0 || maxSportLoad <= 0) return '0%';
    return `${Math.max(6, Math.min(100, (amount / maxSportLoad) * 100))}%`;
  };
  const hardest: Any[] = Array.isArray(data?.hardest) ? data.hardest : [];
  const notes: Any[] = Array.isArray(data?.notes) ? data.notes : [];
  const previousMonthData = data?.previous || null;
  const monthCompare = monthComparison(data, previousMonthData);
  const sportCompare = monthSportComparison(data, previousMonthData);
  const sportDeltaText = (value: any) => value == null || !Number.isFinite(Number(value))
    ? 'non disponibile'
    : `${Number(value) > 0 ? '+' : ''}${fmt(value)}`;
  const compareValueText = (row: Any, value: number | null) => {
    if (value == null) return 'non disponibile';
    const suffix = row.unit === '%' ? '%' : row.unit ? ` ${row.unit}` : '';
    return `${fmt(value, row.digits)}${suffix}`;
  };
  const compareDeltaText = (row: Any) => {
    if (row.delta == null) return 'non disponibile';
    const sign = row.delta > 0 ? '+' : '';
    const absolute = row.key === 'compliance'
      ? `${sign}${fmt(row.delta, 0)} p.p.`
      : `${sign}${fmt(row.delta, row.digits)}${row.unit === '%' ? '%' : row.unit ? ` ${row.unit}` : ''}`;
    const percent = row.percentChange == null
      ? 'percentuale non disponibile'
      : `${row.percentChange > 0 ? '+' : ''}${fmt(row.percentChange, 1)}%`;
    return `${absolute} · ${percent}`;
  };
  const compliancePct = summary.compliance == null ? null : Number(summary.compliance) * 100;
  const valueText = (value: any, digits = 0) => value == null || !Number.isFinite(Number(value)) ? 'non disponibile' : fmt(value, digits);
  const maxWeeklyLoad = Math.max(...weeks.flatMap((week: Any) => [Number(week.plannedLoad) || 0, Number(week.actualLoad) || 0]), 0);
  const barHeight = (value: any) => {
    const amount = Number(value);
    if (value == null || !Number.isFinite(amount) || amount <= 0 || maxWeeklyLoad <= 0) return '0%';
    return `${Math.max(6, Math.min(100, (amount / maxWeeklyLoad) * 100))}%`;
  };
  const hasWeeklyLoad = weeks.some((week: Any) => (Number(week.plannedLoad) || 0) > 0 || (Number(week.actualLoad) || 0) > 0);
  const sleepDaysText = sleep.average == null
    ? 'nessun dato'
    : `${fmt(sleep.days)} ${Number(sleep.days) === 1 ? 'giorno' : 'giorni'} registrati`;
  const kpis = data ? [
    {
      key: 'load',
      label: 'Carico',
      value: valueText(summary.actualLoad),
      detail: `Pianificato ${valueText(summary.plannedLoad)}`,
      aria: `Carico: svolto ${valueText(summary.actualLoad)}, pianificato ${valueText(summary.plannedLoad)}`
    },
    {
      key: 'sessions',
      label: 'Sessioni',
      value: valueText(summary.completedSessions),
      detail: `Pianificate ${valueText(summary.plannedSessions)}`,
      aria: `Sessioni completate: ${valueText(summary.completedSessions)} su ${valueText(summary.plannedSessions)} pianificate`
    },
    {
      key: 'adherence',
      label: 'Aderenza',
      value: compliancePct == null ? 'non disponibile' : `${fmt(compliancePct)}%`,
      detail: compliancePct == null ? 'carico pianificato assente' : 'carico svolto su pianificato',
      aria: `Aderenza al carico: ${compliancePct == null ? 'non disponibile' : `${fmt(compliancePct)} per cento`}`
    },
    {
      key: 'sleep',
      label: 'Sonno',
      value: sleep.average == null ? 'non disponibile' : `${fmt(sleep.average, 1)} h`,
      detail: sleepDaysText,
      aria: `Sonno medio: ${sleep.average == null ? 'non disponibile' : `${fmt(sleep.average, 1)} ore, ${sleepDaysText}`}`
    }
  ] : [];

  return (
    <div className="week-page month-page">
      <div className="week-page-toolbar">
        <button className="btn small" type="button" onClick={onBack}>← Revisione</button>
      </div>
      <header className="week-page-head" role="group" aria-label="Navigazione dei mesi">
        <button className="btn small" type="button" onClick={() => go(-1)} disabled={loading} aria-label="Mese precedente">←</button>
        <div className="week-page-dates" aria-live="polite">
          <strong>{monthTitle(month)}</strong>
          <span>Riepilogo mensile · sola lettura</span>
        </div>
        <button className="btn small" type="button" onClick={() => go(1)} disabled={loading || month >= currentMonth} aria-label="Mese successivo">→</button>
      </header>
      {error ? <div className="week-archive-error" role="alert"><span>{error}</span><button className="btn small" type="button" onClick={() => void load(failedMonth || month)}>Riprova</button></div> : null}
      {loading ? <MonthContentSkeleton label="Caricamento del riepilogo del mese" /> : data ? <>
        <div className="month-kpi-grid" aria-label="Numeri principali del mese">
          {kpis.map((item) => (
            <article className="month-kpi" role="group" key={item.key} aria-label={item.aria}>
              <span className="month-kpi-label" aria-hidden="true">{item.label}</span>
              <strong className={`month-kpi-value${item.value === 'non disponibile' ? ' missing' : ''}`} aria-hidden="true">{item.value}</strong>
              <span className="month-kpi-sub" aria-hidden="true">{item.detail}</span>
            </article>
          ))}
        </div>

        <article className="card">
          <div className="card-head"><span className="kicker">Recupero, peso e nutrizione</span><span className="mini">Dati registrati</span></div>
          <dl className="month-detail-list">
            <div><dt>Sonno medio</dt><dd>{recoveryMeasureText(sleep, 'h')}</dd></div>
            <div><dt>HRV media</dt><dd>{recoveryMeasureText(hrv, 'ms')}</dd></div>
            <div>
              <dt>Peso</dt>
              <dd>
                {weight.latest
                  ? <>
                    {fmt(weight.latest.kg, 1)} kg · {fullDateIt(weight.latest.date)} · {weight.latest.source === 'misura' ? 'misura' : 'Intervals.icu'}
                    {Number(weight.days) > 1 ? <span className="month-detail-sub">Media {fmt(weight.averageKg, 1)} kg su {fmt(weight.days)} rilevazioni</span> : null}
                  </>
                  : 'non disponibile'}
              </dd>
            </div>
            <div>
              <dt>Rispetto del piano nutrizionale</dt>
              <dd>
                {Number(nutrition.of) > 0
                  ? <>
                    Giorni di diario {fmt(nutrition.loggedDays)}/{fmt(nutrition.of)}
                    <span className="month-detail-sub">
                      {Number(nutrition.loggedDays) > 0 && nutrition.proteinTarget != null && nutrition.proteinDaysHit != null
                        ? `Proteine a target ${fmt(nutrition.proteinDaysHit)}/${fmt(nutrition.loggedDays)} (target ${fmt(nutrition.proteinTarget)} g)`
                        : 'Proteine a target non disponibile'}
                      {nutrition.avgKcal != null ? ` · Media ${fmt(nutrition.avgKcal)} kcal` : ' · Media kcal non disponibile'}
                      {nutrition.avgWaterMl != null ? ` · Acqua media ${fmt(nutrition.avgWaterMl)} ml` : ''}
                    </span>
                  </>
                  : 'non disponibile'}
              </dd>
            </div>
          </dl>
          <p className="hint">Sonno e HRV: medie sui soli giorni registrati, con fonte. Peso: misure manuali e Intervals.icu del mese. Nessuna stima dei giorni mancanti.</p>
        </article>

        <article className="card month-weight-trend-card">
          <div className="card-head"><span className="kicker">Andamento del peso nel mese</span><span className="mini">{weightTrend?.available ? `${fmt(weightTrend.days)} ${weightTrend.days === 1 ? 'giorno' : 'giorni'} con dato` : 'Nessun dato'}</span></div>
          {!weightTrend?.available
            ? <p className="empty-mini">Andamento del peso non disponibile: nessuna misura manuale o dato wellness nel mese.</p>
            : <>
              <p className="month-weight-summary">Media <strong>{fmt(weightTrend.averageKg, 1)} kg</strong> · {fmt(weightTrend.days)} {weightTrend.days === 1 ? 'giorno' : 'giorni'} con dato · min–max {fmt(weightTrend.minKg, 1)}–{fmt(weightTrend.maxKg, 1)} kg</p>
              <ol
                className="month-weight-bars"
                role="list"
                aria-label={`Andamento del peso nel mese: ${fmt(weightTrend.days)} giorni con dato, media ${fmt(weightTrend.averageKg, 1)} kg`}
                style={{ gridTemplateColumns: `repeat(${weightTrend.daysInMonth}, minmax(0, 1fr))` }}
              >
                {weightTrend.points.map((point: Any) => (
                  <li
                    key={point.date}
                    role="listitem"
                    style={{ gridColumn: point.day }}
                    aria-label={`${fullDateIt(point.date)}: ${fmt(point.kg, 1)} kg, ${point.source === 'misura' ? 'misura manuale' : 'Intervals.icu'}`}
                    title={`${point.date}: ${fmt(point.kg, 1)} kg`}
                  >
                    <span className="month-weight-bar" aria-hidden="true" style={{ height: `${point.heightPercent}%` }} />
                  </li>
                ))}
              </ol>
              <div className="month-weight-axis" aria-hidden="true">
                <span>{monthWeightDayLabel(`${data.month}-01`)}</span>
                <span>{monthWeightDayLabel(`${data.month}-${pad(weightTrend.daysInMonth)}`)}</span>
              </div>
              <p className="hint">Solo misure manuali e wellness del mese (a parità di data vince la misura); ogni barra è un giorno con dato, i giorni senza rilevazione non sono stimati.</p>
            </>}
        </article>

        <article className="card month-compare">
          <div className="card-head">
            <span className="kicker">Confronto con il mese precedente</span>
            <button className="btn small" type="button" onClick={exportComparisonCsv} disabled={compareExporting || loading} aria-label="Esporta il confronto tra mesi in CSV">{compareExporting ? 'Preparo…' : 'Esporta confronto CSV'}</button>
          </div>
          {previousMonthData?.month
            ? <p className="mini month-compare-head">{monthTitle(previousMonthData.month)} → {monthTitle(data.month)}</p>
            : <p className="mini month-compare-head">Mese precedente non disponibile</p>}
          <dl className="month-compare-list">
            {monthCompare.rows.map((row: Any) => (
              <div key={row.key}>
                <dt>{row.label}</dt>
                <dd>
                  <span className="month-compare-values">
                    <span><span className="month-compare-tag">Questo mese</span> <strong className={row.currentValue == null ? 'missing' : ''}>{compareValueText(row, row.currentValue)}</strong></span>
                    <span><span className="month-compare-tag">Precedente</span> <strong className={row.previousValue == null ? 'missing' : ''}>{compareValueText(row, row.previousValue)}</strong></span>
                  </span>
                  <span className={`month-compare-delta${row.delta == null ? ' missing' : ''}`}>Differenza {compareDeltaText(row)}</span>
                </dd>
              </div>
            ))}
          </dl>
          <p className="hint">Differenze assolute e percentuali solo quando entrambi i mesi hanno il valore; medie sui soli giorni registrati, nessuna stima.</p>
        </article>

        <article className="card">
          <div className="card-head"><span className="kicker">Carico per settimana</span><span className="mini">Pianificato vs svolto</span></div>
          {!hasWeeklyLoad ? <p className="empty-mini">Nessun carico pianificato o svolto nel mese.</p> : <>
            <ol className="week-load-trend-bars month-week-bars">
              {weeks.map((week: Any) => (
                <li key={week.from} aria-label={`Settimana ${fullDateIt(week.from)} – ${fullDateIt(week.to)}: pianificato ${fmt(week.plannedLoad)}, svolto ${fmt(week.actualLoad)}`}>
                  <span className="week-load-trend-values" aria-hidden="true">{fmt(week.plannedLoad)}·{fmt(week.actualLoad)}</span>
                  <span className="week-load-trend-pair" aria-hidden="true">
                    <span className="week-load-bar planned" style={{ height: barHeight(week.plannedLoad) }} />
                    <span className="week-load-bar actual" style={{ height: barHeight(week.actualLoad) }} />
                  </span>
                  <span className="week-load-trend-label" aria-hidden="true">{weekRangeShortLabel(week.from, week.to)}</span>
                </li>
              ))}
            </ol>
            <p className="week-load-trend-legend"><span className="legend-item planned">pianificato</span><span className="legend-item actual">svolto</span></p>
          </>}
          <p className="hint">Periodi di sette giorni dall’inizio del mese, ultimo tagliato a fine mese. Solo carichi registrati.</p>
        </article>

        <article className="card month-sport-card">
          <div className="card-head"><span className="kicker">Carico del mese per sport</span><span className="mini">Pianificato vs svolto</span></div>
          {!sportLoad.length ? <p className="empty-mini">Nessuna sessione pianificata o svolta nel mese: carico per sport non disponibile.</p> : <>
            <ul className="month-sport-list" aria-label="Carico del mese per sport">
              {sportLoad.map((group: Any) => {
                const plannedText = sportLoadText(group.plannedLoad);
                const actualText = sportLoadText(group.actualLoad);
                return <li key={group.sport} aria-label={`${group.sport}: carico pianificato ${plannedText}, carico svolto ${actualText}`}>
                  <span className="month-sport-head" aria-hidden="true">
                    <strong className="month-sport-name">{group.sport}</strong>
                    <span className="month-sport-values">
                      <span>Pian. <strong className={group.plannedLoad == null ? 'missing' : ''}>{plannedText}</strong></span>
                      <span>Svolto <strong className={group.actualLoad == null ? 'missing' : ''}>{actualText}</strong></span>
                    </span>
                  </span>
                  <span className="month-sport-tracks" aria-hidden="true">
                    <span className="month-sport-track"><span className="month-sport-fill planned" style={{ width: sportBarWidth(group.plannedLoad) }} /></span>
                    <span className="month-sport-track"><span className="month-sport-fill actual" style={{ width: sportBarWidth(group.actualLoad) }} /></span>
                  </span>
                </li>;
              })}
            </ul>
            <p className="week-load-trend-legend"><span className="legend-item planned">pianificato</span><span className="legend-item actual">svolto</span></p>
          </>}
          <p className="hint">Solo carichi registrati; sport mancante in «Altro». Carico mancante = non disponibile.</p>
        </article>

        <article className="card month-sport-card month-sport-compare">
          <div className="card-head"><span className="kicker">Confronto per sport con il mese precedente</span><span className="mini">Solo lettura</span></div>
          {previousMonthData?.month
            ? <p className="mini month-compare-head">{monthTitle(previousMonthData.month)} → {monthTitle(data.month)}</p>
            : <p className="mini month-compare-head">Mese precedente non disponibile</p>}
          {!sportCompare.rows.length
            ? <p className="empty-mini">Nessuna sessione pianificata o svolta nei due mesi: confronto per sport non disponibile.</p>
            : <ul className="month-sport-list month-sport-compare-list" aria-label="Confronto del carico per sport con il mese precedente">
              {sportCompare.rows.map((row: Any) => {
                const curPlanned = sportLoadText(row.current.plannedLoad);
                const curActual = sportLoadText(row.current.actualLoad);
                const prevPlanned = sportLoadText(row.previous.plannedLoad);
                const prevActual = sportLoadText(row.previous.actualLoad);
                const plannedDelta = sportDeltaText(row.plannedDelta);
                const actualDelta = sportDeltaText(row.actualDelta);
                return <li key={row.sport} aria-label={`${row.sport}: questo mese carico pianificato ${curPlanned}, svolto ${curActual}; mese precedente pianificato ${prevPlanned}, svolto ${prevActual}; differenza pianificato ${plannedDelta}, differenza svolto ${actualDelta}`}>
                  <span className="month-sport-head" aria-hidden="true"><strong className="month-sport-name">{row.sport}</strong></span>
                  <span className="month-sport-compare-metrics" aria-hidden="true">
                    <span className="month-sport-compare-row">
                      <span className="month-sport-compare-kind">Svolto</span>
                      <span className="month-compare-values">
                        <span><span className="month-compare-tag">Questo mese</span> <strong className={row.current.actualLoad == null ? 'missing' : ''}>{curActual}</strong></span>
                        <span><span className="month-compare-tag">Precedente</span> <strong className={row.previous.actualLoad == null ? 'missing' : ''}>{prevActual}</strong></span>
                      </span>
                      <span className={`month-compare-delta${row.actualDelta == null ? ' missing' : ''}`}>Differenza {actualDelta}</span>
                    </span>
                    <span className="month-sport-compare-row">
                      <span className="month-sport-compare-kind">Pianificato</span>
                      <span className="month-compare-values">
                        <span><span className="month-compare-tag">Questo mese</span> <strong className={row.current.plannedLoad == null ? 'missing' : ''}>{curPlanned}</strong></span>
                        <span><span className="month-compare-tag">Precedente</span> <strong className={row.previous.plannedLoad == null ? 'missing' : ''}>{prevPlanned}</strong></span>
                      </span>
                      <span className={`month-compare-delta${row.plannedDelta == null ? ' missing' : ''}`}>Differenza {plannedDelta}</span>
                    </span>
                  </span>
                </li>;
              })}
            </ul>}
          <p className="hint">Solo carichi registrati; sport mancante in «Altro». Differenza calcolata solo quando il carico esiste in entrambi i mesi; altrimenti non disponibile.</p>
        </article>

        <article className="card">
          <div className="card-head"><span className="kicker">Sedute più dure</span><span className="mini">{hardest.length ? `${hardest.length} per carico` : '—'}</span></div>
          {hardest.length ? hardest.map((session: Any, index: number) => (
            <div className="meal" key={`${session.date}-${index}`}>
              <div>
                <strong>{dateIt(session.date)} · {session.name}</strong>
                <span>{session.sport} · carico {fmt(session.load)}{session.movingMin != null ? ` · ${fmt(session.movingMin)}′` : ''}</span>
              </div>
            </div>
          )) : <p className="empty-mini">Nessuna seduta con carico registrato nel mese.</p>}
          {hardest.length ? <p className="hint">Le {hardest.length === 1 ? 'unica seduta' : `${hardest.length} sedute`} con carico più alto tra quelle registrate nel mese.</p> : null}
        </article>

        <article className="card month-notes">
          <div className="card-head"><span className="kicker">Note del mese</span><span className="mini">{notes.length + (data?.monthNote?.text ? 1 : 0)}</span></div>
          {notes.length ? notes.map((note: Any, index: number) => (
            <div className="meal" key={`${note.kind}-${note.date}-${index}`}>
              <div>
                <strong>{note.kind === 'week' ? `Settimana del ${fullDateIt(note.date)}` : `${note.name || 'Attività'} · ${dateIt(note.date)}`}</strong>
                <span>{note.text}</span>
              </div>
            </div>
          )) : <p className="empty-mini">Nessuna nota settimanale o di analisi nel mese.</p>}
          <p className="hint">Note settimanali e note delle analisi già salvate, in sola lettura. La nota del mese è salvata sul tuo account.</p>
          <MonthNoteEditor
            key={data.month}
            month={data.month}
            note={data.monthNote || null}
            state={state}
            save={save}
            toast={toast}
            onSaved={(monthNote: Any) => setData((current: Any) => (current ? { ...current, monthNote } : current))}
          />
          <div className="row month-export-row">
            <button className="btn primary" type="button" onClick={exportCsv} disabled={exporting || loading}>{exporting ? 'Preparo il CSV…' : 'Esporta CSV'}</button>
            <span className="mini">Riepilogo, settimane, sedute e note</span>
          </div>
        </article>
      </> : <article className="card"><p className="empty-mini">Riepilogo mensile non disponibile.</p></article>}
    </div>
  );
}

/** Elenco compatto delle settimane archiviate, apribile nella revisione settimanale. */
export function WeekArchivePanel({ onOpenPeriod, onComparePeriods, toast }: { onOpenPeriod: (from: string, currentFrom: string) => void; onComparePeriods: (from: string, compareFrom: string, currentFrom: string) => void; toast: (message: string) => void }) {
  const [weeks, setWeeks] = useState<Any[]>([]);
  const [currentFrom, setCurrentFrom] = useState('');
  const [weekFilter, setWeekFilter] = useState<'all' | 'race' | 'recovery'>('all');
  const [noteFilter, setNoteFilter] = useState<'all' | 'withNotes'>('all');
  const [noteSearch, setNoteSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [selectedPeriods, setSelectedPeriods] = useState<string[]>([]);
  const [expandedNotes, setExpandedNotes] = useState<string[]>([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [moreError, setMoreError] = useState('');
  const [copying, setCopying] = useState('');

  async function load() {
    setLoading(true);
    setError('');
    try {
      const data = await api('/api/plan/weeks');
      const rows = Array.isArray(data.weeks) ? data.weeks : [];
      setWeeks(rows);
      setPage(Number.isInteger(data.page) ? data.page : 0);
      setHasMore(Boolean(data.hasMore));
      setCurrentFrom(String(data.currentFrom || rows.find((week: Any) => week.current)?.from || rows[rows.length - 1]?.from || ''));
    } catch (err: any) {
      setError(err.message || 'Archivio delle settimane non disponibile.');
    } finally {
      setLoading(false);
    }
  }

  async function loadOlder() {
    if (!hasMore || loadingMore) return;
    const nextPage = page + 1;
    setLoadingMore(true);
    setMoreError('');
    try {
      const data = await api(`/api/plan/weeks?page=${nextPage}`);
      const rows = Array.isArray(data.weeks) ? data.weeks : [];
      setWeeks((existing) => {
        const knownPeriods = new Set(existing.map((week: Any) => String(week.from || '')));
        return [...rows.filter((week: Any) => !knownPeriods.has(String(week.from || ''))), ...existing];
      });
      setPage(Number.isInteger(data.page) && data.page === nextPage ? data.page : nextPage);
      setHasMore(Boolean(data.hasMore));
    } catch (err: any) {
      setMoreError(err.message || 'Le settimane precedenti non sono disponibili.');
    } finally {
      setLoadingMore(false);
    }
  }

  useEffect(() => { void load(); }, []);

  const filterOptions: { value: 'all' | 'race' | 'recovery'; label: string }[] = [
    { value: 'all', label: 'Tutte' },
    { value: 'race', label: 'Gara' },
    { value: 'recovery', label: 'Scarico' }
  ];
  const filteredWeeks = filterWeekArchive(weeks, weekFilter, noteFilter, noteSearch, dateFrom, dateTo);
  const visibleSelection = retainVisibleArchiveSelections(selectedPeriods, filteredWeeks);
  const hasDateFilter = Boolean(dateFrom || dateTo);
  const invalidDateRange = Boolean(dateFrom && dateTo && dateFrom > dateTo);
  useEffect(() => {
    if (visibleSelection !== selectedPeriods) setSelectedPeriods(visibleSelection);
  }, [selectedPeriods, visibleSelection]);
  function togglePeriod(from: string) {
    setSelectedPeriods((selected) => {
      const visible = retainVisibleArchiveSelections(selected, filteredWeeks);
      return visible.includes(from)
        ? visible.filter((period) => period !== from)
        : visible.length < 2 ? [...visible, from] : visible;
    });
  }
  function compareSelectedPeriods() {
    const [from, compareFrom] = visibleSelection;
    if (from && compareFrom) onComparePeriods(from, compareFrom, currentFrom || from);
  }
  async function copyNote(note: string, periodKey: string) {
    setCopying(periodKey);
    try {
      await navigator.clipboard.writeText(note);
      toast('Nota copiata negli appunti');
    } catch {
      toast('Copia non riuscita: riprova');
    } finally { setCopying(''); }
  }
  return (
    <section className="week-archive" aria-labelledby="week-archive-title">
      <header className="week-archive-heading">
        <h2 id="week-archive-title">Archivio</h2>
        <span className="week-archive-count" aria-live="polite">{error ? 'Conteggio non disponibile' : loading ? <SkeletonInline label="Caricamento delle settimane" width={72} height={10} /> : `${filteredWeeks.length} ${filteredWeeks.length === 1 ? 'settimana' : 'settimane'}`}</span>
        <div className="row week-archive-export-actions">
          <button
            className="btn small"
            type="button"
            disabled={loading || Boolean(error) || !weeks.length}
            onClick={() => downloadCsv('archivio-settimane.csv', weekArchiveCsv(weeks))}
          >Esporta CSV</button>
          <button
            className="btn small"
            type="button"
            aria-label="Esporta date, etichette e note salvate in CSV"
            disabled={loading || Boolean(error) || !weeks.length}
            onClick={() => downloadCsv('archivio-note-settimane.csv', weekArchiveNotesCsv(weeks))}
          >Esporta note</button>
        </div>
      </header>
      {error ? <div className="week-archive-error" role="alert"><span>{error}</span><button className="btn small" type="button" onClick={() => void load()}>Riprova</button></div> : null}
      {loading ? <div className="card week-archive-card" role="status" aria-busy="true" aria-label="Caricamento delle ultime dodici settimane">
        <ol className="week-archive-list" aria-hidden="true">
          {Array.from({ length: 12 }, (_, index) => <li className="week-archive-skeleton" key={index}><span /><span /></li>)}
        </ol>
      </div> : error ? null : weeks.length ? <div className="card week-archive-card">
        <div className="week-archive-filters">
          <div className="week-archive-filter-group" role="group" aria-label="Filtra settimane per etichetta">
            {filterOptions.map(({ value, label }) => <button
              className="week-archive-filter"
              type="button"
              key={value}
              aria-pressed={weekFilter === value}
              onClick={() => setWeekFilter(value)}
            >{label}</button>)}
          </div>
          <div className="week-archive-filter-group" role="group" aria-label="Filtra settimane con note salvate">
            <span className="week-archive-filter-label">Note salvate</span>
            <button className="week-archive-filter" type="button" aria-pressed={noteFilter === 'all'} onClick={() => setNoteFilter('all')}>Tutte</button>
            <button className="week-archive-filter" type="button" aria-pressed={noteFilter === 'withNotes'} onClick={() => setNoteFilter('withNotes')}>Con note</button>
          </div>
          <div className="week-archive-date-filters" role="group" aria-label="Filtra settimane per periodo">
            <label>Dal<input type="date" aria-label="Data iniziale" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} /></label>
            <label>Al<input type="date" aria-label="Data finale" value={dateTo} onChange={(event) => setDateTo(event.target.value)} /></label>
            {hasDateFilter ? <button className="btn small" type="button" aria-label="Cancella intervallo di date" onClick={() => { setDateFrom(''); setDateTo(''); }}>Cancella date</button> : null}
            {invalidDateRange ? <span className="week-archive-more-error" role="status">La data iniziale è dopo la data finale.</span> : null}
          </div>
          <div className="week-archive-search">
            <label htmlFor="week-archive-note-search">Cerca nelle note</label>
            <input
              id="week-archive-note-search"
              type="search"
              value={noteSearch}
              placeholder="Testo della nota"
              onChange={(event) => setNoteSearch(event.target.value)}
            />
            {noteSearch ? <button
              className="btn small"
              type="button"
              aria-label="Cancella ricerca nelle note"
              onClick={() => setNoteSearch('')}
            >Cancella</button> : null}
          </div>
          <p className="mini week-archive-hint">Ricerca, date ed etichette coprono le settimane caricate.</p>
        </div>
        <div className="week-archive-compare" role="group" aria-label="Confronta settimane archiviate">
          <p aria-live="polite">{visibleSelection.length} di 2 settimane selezionate</p>
          <button className="btn primary small" type="button" onClick={compareSelectedPeriods} disabled={visibleSelection.length !== 2}>Confronta settimane</button>
        </div>
        {filteredWeeks.length ? <ol className="week-archive-list" aria-label="Settimane archiviate filtrate">
          {filteredWeeks.map((week: Any) => {
            const comparison = week.comparison || {};
            const summary = summarizeWeek(week);
            const isCurrent = Boolean(week.current || (currentFrom && week.from === currentFrom));
            const tag = weekTagLabel(week.tag);
            const hasNote = typeof week.note === 'string' && Boolean(week.note.trim());
            const compliance = comparison.compliance == null || !Number.isFinite(Number(comparison.compliance))
              ? '—'
              : `${fmt(Number(comparison.compliance) * 100)}%`;
            const from = String(week.from || '');
            const selected = visibleSelection.includes(from);
            const period = archivePeriodLabel(from, String(week.to || ''));
            const planned = fmt(summary.plannedLoad);
            const actual = fmt(summary.actualLoad);
            const plannedSessions = fmt(summary.plannedSessions);
            const completedSessions = fmt(summary.completedSessions);
            const goalProgress = week.sessionGoal && week.sessionGoal.completed != null ? `${week.sessionGoal.completed}/${week.sessionGoal.goal}` : null;
            const accessibleLabel = `${period}. Sessioni pianificate ${plannedSessions}, sessioni completate ${completedSessions}, carico pianificato ${planned}, carico svolto ${actual}, compliance ${compliance}${goalProgress ? `, obiettivo sessioni ${goalProgress}` : ''}${tag ? `, ${tag}` : ''}, ${hasNote ? 'nota salvata' : 'nessuna nota salvata'}${isCurrent ? ', settimana corrente' : ''}.`;
            const noteExpanded = expandedNotes.includes(from);
            const notePreviewId = `week-archive-note-${String(from).replace(/[^a-zA-Z0-9_-]/g, '-')}`;
            return <li key={week.from}>
              <div className="week-archive-row-wrap">
                <label className="week-archive-select">
                  <input
                    type="checkbox"
                    checked={selected}
                    disabled={!selected && visibleSelection.length >= 2}
                    aria-label={`Seleziona ${period} per il confronto`}
                    onChange={() => togglePeriod(from)}
                  />
                </label>
                <button
                  className={`week-archive-row${isCurrent ? ' current' : ''}${selected ? ' selected' : ''}`}
                  type="button"
                  aria-label={accessibleLabel}
                  onClick={() => onOpenPeriod(from, currentFrom || from)}
                >
                  <span className="week-archive-meta">
                    <span className="week-archive-period">{period}</span>
                    <span className="week-archive-compliance">{compliance}</span>
                  </span>
                  <span className="week-archive-details" aria-hidden="true">
                    <span className="week-archive-loads"><span>Pian. {planned}</span><span>Svolto {actual}</span><span className="week-archive-session-counts">Sessioni {plannedSessions} pian. · {completedSessions} comp.{goalProgress ? ` · Obiettivo ${goalProgress}` : ''}</span></span>
                    <span className="week-archive-badges">
                      {tag ? <span className={`week-archive-tag ${week.tag}`}>{tag}</span> : null}
                    </span>
                  </span>
                </button>
                {hasNote ? <div className="week-archive-note-control">
                  <span className="week-archive-note-dot" aria-hidden="true" />
                  <button
                    className="week-archive-note-toggle"
                    type="button"
                    aria-label={`${noteExpanded ? 'Nascondi' : 'Mostra'} la nota salvata per ${period}`}
                    aria-expanded={noteExpanded}
                    aria-controls={notePreviewId}
                    onClick={() => setExpandedNotes((expanded) => expanded.includes(from)
                      ? expanded.filter((periodFrom) => periodFrom !== from)
                      : [...expanded, from])}
                  >{noteExpanded ? 'Nascondi' : 'Mostra'}</button>
                </div> : null}
              </div>
              {hasNote ? <div id={notePreviewId} className="week-archive-note-preview" hidden={!noteExpanded}>
                <p>{week.note}</p>
                <button className="btn small" type="button" disabled={!!copying} aria-busy={copying === from} aria-label={`Copia nota salvata per ${period}`} onClick={() => void copyNote(week.note, from)}>{copying === from ? 'Copio…' : 'Copia'}</button>
              </div> : null}
            </li>;
          })}
        </ol> : <p className="week-archive-empty" role="status">{invalidDateRange ? 'La data iniziale è successiva alla data finale.' : noteSearch.trim() ? 'Nessuna settimana corrisponde alla ricerca e ai filtri selezionati.' : hasDateFilter ? 'Nessuna settimana corrisponde al periodo e agli altri filtri selezionati.' : weekFilter === 'all' && noteFilter === 'all' ? 'Nessuna settimana disponibile.' : 'Nessuna settimana corrisponde ai filtri selezionati.'}</p>}
        {hasMore ? <div className="week-archive-more" aria-live="polite">
          {moreError ? <p className="week-archive-more-error" role="alert">{moreError}</p> : null}
          <button className="btn small" type="button" disabled={loadingMore} aria-busy={loadingMore} onClick={() => void loadOlder()}>
            {loadingMore ? 'Aggiungo…' : moreError ? 'Riprova' : 'Carica 12 settimane precedenti'}
          </button>
        </div> : null}
      </div> : <p className="empty-mini" role="status">Nessuna settimana disponibile.</p>}
    </section>
  );
}

/* ---------------- Allenamento: builder ---------------- */

type Step = { kind: string; label: string; durationMin: number; repeat: number; target: { kind: string; from: number | null; to: number | null }; note: string };

export function WorkoutBuilder({ state, toast, refresh, searchFocusKey }: { state: Any; toast: (s: string) => void; refresh: () => Promise<void>; searchFocusKey?: string }) {
  const [library, setLibrary] = useState<Any[]>([]);
  const [saved, setSaved] = useState<Any[]>([]);
  const [savedSearch, setSavedSearch] = useState('');
  const [savedSport, setSavedSport] = useState('');
  useEffect(() => {
    if (!searchFocusKey?.startsWith('workout:')) return;
    setSavedSearch('');
    setSavedSport('');
  }, [searchFocusKey]);
  const [name, setName] = useState('');
  const [type, setType] = useState('Ride');
  const [steps, setSteps] = useState<Step[]>([
    { kind: 'warmup', label: 'Riscaldamento', durationMin: 15, repeat: 1, target: { kind: 'power', from: 55, to: 75 }, note: '' },
    { kind: 'work', label: 'Lavoro', durationMin: 10, repeat: 3, target: { kind: 'power', from: 95, to: 100 }, note: '' },
    { kind: 'recovery', label: 'Recupero', durationMin: 5, repeat: 2, target: { kind: 'power', from: 50, to: 60 }, note: '' },
    { kind: 'cooldown', label: 'Defaticamento', durationMin: 10, repeat: 1, target: { kind: 'power', from: 50, to: 60 }, note: '' }
  ]);
  const [date, setDate] = useState(todayStr());
  const [startTime, setStartTime] = useState('18:00');
  const [preview, setPreview] = useState<Any>(null);
  const [estimate, setEstimate] = useState<Any>(null);
  const [busy, setBusy] = useState('');
  async function load() {
    try { const d = await api('/api/workouts'); setLibrary(d.library || []); setSaved(d.saved || []); } catch (e: any) { toast(e.message || 'Libreria non caricata: riprova.'); }
  }
  useEffect(() => { load(); }, []);
  async function estimateNow() {
    if (busy) return;
    setBusy('estimate');
    try { const d = await api('/api/workouts', { method: 'POST', body: JSON.stringify({ name: name || 'Bozza', type, steps, preview: true }) }); setEstimate(d.workout); toast(d.workout.load == null ? `Carico non stimabile: mancano target · ${d.workout.minutes}′` : `Carico stimato ${d.workout.load} · ${d.workout.minutes}′`); }
    catch (e: any) { toast(e.message || 'Stima non riuscita: riprova.'); } finally { setBusy(''); }
  }
  async function saveWorkout() {
    if (!name.trim()) { toast('Dai un nome alla seduta'); return; }
    if (busy) return;
    setBusy('save');
    try { const d = await api('/api/workouts', { method: 'POST', body: JSON.stringify({ name, type, steps }) }); toast('Seduta salvata in libreria'); setEstimate(d.workout); await load(); }
    catch (e: any) { toast(e.message || 'Seduta non salvata: riprova.'); } finally { setBusy(''); }
  }
  async function push(workoutId?: string) {
    if (!workoutId && !name.trim()) { toast('Dai un nome alla seduta'); return; }
    if (busy) return;
    setBusy(workoutId ? `push:${workoutId}` : 'push'); setPreview(null);
    try {
      const request = workoutId ? { workoutId, date, startTime } : { workout: { name, type, steps }, date, startTime };
      const d = await api('/api/plan/push', { method: 'POST', body: JSON.stringify(request) });
      setPreview({ ...d, request });
      toast('Anteprima pronta: approva per scrivere in calendario');
    } catch (e: any) { toast(e.message || 'Anteprima non riuscita: riprova.'); } finally { setBusy(''); }
  }
  async function approve() {
    if (!preview?.request || busy) return;
    setBusy('approve');
    try {
      await api('/api/plan/push', { method: 'POST', body: JSON.stringify({ ...preview.request, approved: true }) });
      toast('Seduta scritta nel calendario Intervals.icu'); setPreview(null); await refresh();
    } catch (e: any) { toast(e.message || 'Invio non riuscito: riprova.'); } finally { setBusy(''); }
  }
  function loadTemplate(w: Any) {
    setName(w.name); setType(w.type || 'Ride');
    setSteps((w.steps || []).map((s: Any) => ({ kind: s.kind, label: s.label || s.kind, durationMin: s.durationMin, repeat: s.repeat || 1, target: { kind: s.target?.kind || 'power', from: s.target?.from ?? null, to: s.target?.to ?? null }, note: s.note || '' })));
    setEstimate(w); setPreview(null);
  }
  async function duplicate(w: Any) {
    if (busy) return;
    setBusy(`dup:${w.id}`);
    try {
      const copy = {
        name: `${String(w.name || 'Seduta').slice(0, 100)} copia`,
        type: w.type || 'Ride',
        sportGroup: w.sportGroup || undefined,
        steps: (w.steps || []).map((s: Any) => ({ kind: s.kind, label: s.label, durationMin: s.durationMin, repeat: s.repeat || 1, target: { kind: s.target?.kind || 'power', from: s.target?.from ?? null, to: s.target?.to ?? null }, note: s.note || '' }))
      };
      await api('/api/workouts', { method: 'POST', body: JSON.stringify(copy) });
      toast(`Duplicata: ${copy.name}`); await load();
    } catch (e: any) { toast(e.message || 'Duplicazione non riuscita: riprova.'); } finally { setBusy(''); }
  }
  function update(i: number, patch: Partial<Step>) { setEstimate(null); setPreview(null); setSteps(steps.map((s, idx) => idx === i ? { ...s, ...patch } : s)); }
  function updateTarget(i: number, patch: Partial<Step['target']>) { setEstimate(null); setPreview(null); setSteps(steps.map((s, idx) => idx === i ? { ...s, target: { ...s.target, ...patch } } : s)); }
  const previewText = (() => {
    const lines: string[] = [];
    steps.forEach((s) => lines.push(`${s.kind === 'work' ? (s.repeat > 1 ? `${s.repeat}× ` : '') : ''}${s.durationMin}′ ${s.label}${s.target.from != null ? ` · ${s.target.kind === 'power' ? `${s.target.from}${s.target.to && s.target.to !== s.target.from ? `-${s.target.to}` : ''}% FTP` : s.target.kind === 'hr' ? `${s.target.from}${s.target.to && s.target.to !== s.target.from ? `-${s.target.to}` : ''}% LTHR` : s.target.kind === 'rpe' ? `RPE ${s.target.from}` : `passo ${s.target.from}s`}` : ''}`));
    return lines.join('\n');
  })();
  const savedSportName = (workout: Any) => {
    const sport = String(workout?.sportGroup || workout?.type || '').trim();
    const normalized = sport.toLowerCase();
    if (/swim|nuoto/.test(normalized)) return 'Nuoto';
    if (/run|jog|corsa/.test(normalized)) return 'Corsa';
    if (/ride|cycl|bike|gravel|mountain|bici/.test(normalized)) return 'Bici';
    if (/weight|strength|workout|fitness|forza/.test(normalized)) return 'Forza';
    if (/walk|hike|cammino/.test(normalized)) return 'Cammino';
    return sport || 'Altro';
  };
  const savedSports = [...new Set(saved.map(savedSportName))].sort((a, b) => a.localeCompare(b, 'it'));
  const normalizedSavedSearch = savedSearch.trim().toLocaleLowerCase();
  const filteredSaved = saved.filter((workout) =>
    (!normalizedSavedSearch || String(workout.name || '').toLocaleLowerCase().includes(normalizedSavedSearch))
    && (!savedSport || savedSportName(workout) === savedSport)
  );
  const hasSavedFilters = Boolean(normalizedSavedSearch || savedSport);
  return (
    <div>
      <div className="grid two">
        <article className="card" data-search-key={searchKey('action', 'new-workout')}>
          <div className="card-head"><span className="kicker">Builder seduta</span><span className="pill">{estimate ? `carico ${estimate.load ?? 'n/d'} · ${estimate.minutes}′` : 'stima al salvataggio'}</span></div>
          <div className="form">
            <div className="form-row"><label>Nome<input value={name} onChange={(e) => { setName(e.target.value); setEstimate(null); setPreview(null); }} placeholder="Es. Soglia 4 × 8" /></label><label>Sport<select value={type} onChange={(e) => { setType(e.target.value); setEstimate(null); setPreview(null); }}><option value="Ride">Bici</option><option value="Run">Corsa</option><option value="Swim">Nuoto</option><option value="WeightTraining">Forza</option></select></label></div>
            {steps.map((s, i) => (
              <div className="step" key={i}>
                <div className="step-head"><strong>Passo {i + 1}</strong><button className="x" onClick={() => { setSteps(steps.filter((_, idx) => idx !== i)); setEstimate(null); setPreview(null); }} aria-label="Rimuovi passo">×</button></div>
                <div className="form-row">
                  <label>Tipo<select value={s.kind} onChange={(e) => update(i, { kind: e.target.value })}><option value="warmup">Riscaldamento</option><option value="work">Lavoro</option><option value="recovery">Recupero</option><option value="cooldown">Defaticamento</option><option value="rest">Pausa</option></select></label>
                  <label>Durata min<input type="number" min="0.5" step="0.5" value={s.durationMin} onChange={(e) => update(i, { durationMin: Number(e.target.value) || 1 })} /></label>
                </div>
                <div className="form-row three">
                  <label>Ripetizioni<input type="number" min="1" value={s.repeat} onChange={(e) => update(i, { repeat: Math.max(1, Number(e.target.value) || 1) })} /></label>
                  <label>Target<select value={s.target.kind} onChange={(e) => updateTarget(i, { kind: e.target.value })}><option value="power">% FTP</option><option value="hr">% LTHR</option><option value="pace">Passo s/km</option><option value="rpe">RPE</option></select></label>
                  <label>Da<input type="number" value={s.target.from ?? ''} onChange={(e) => updateTarget(i, { from: e.target.value === '' ? null : Number(e.target.value) })} /></label>
                  <label>A<input type="number" value={s.target.to ?? ''} onChange={(e) => updateTarget(i, { to: e.target.value === '' ? null : Number(e.target.value) })} /></label>
                </div>
                <input className="note" value={s.note} onChange={(e) => update(i, { note: e.target.value })} placeholder="Nota (es. cadenza 85)" />
              </div>
            ))}
            <div className="row"><button className="btn small" onClick={() => { setSteps([...steps, { kind: 'work', label: 'Lavoro', durationMin: 10, repeat: 1, target: { kind: 'power', from: 90, to: 95 }, note: '' }]); setEstimate(null); setPreview(null); }} disabled={!!busy}>+ Passo</button><button className="btn small" onClick={estimateNow} disabled={!!busy}>{busy === 'estimate' ? 'Stimo…' : 'Stima carico'}</button><button className="btn primary small" onClick={saveWorkout} disabled={!!busy}>{busy === 'save' ? 'Salvo…' : 'Salva in libreria'}</button></div>
          </div>
          <pre className="workout-text" aria-label="Anteprima seduta">{previewText}</pre>
        </article>
        <article className="card">
          <div className="card-head"><span className="kicker">Invia al calendario</span><span className="mini">Intervals.icu → Garmin, Wahoo, Zwift…</span></div>
          <div className="form">
            <div className="form-row"><label>Data<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label><label>Ora<input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} /></label></div>
            <div className="row"><button className="btn primary" onClick={() => push()} disabled={!!busy}>{busy === 'push' ? 'Preparo…' : 'Anteprima invio'}</button></div>
            {preview?.preview && <div className="code-box"><span style={{ fontSize: 14, letterSpacing: 0 }}>{preview.preview.name} · {dateIt(preview.preview.start_date_local?.slice(0, 10) || date)}</span><small>{preview.preview.type} · carico {preview.preview.icu_training_load} · {Math.round((preview.preview.moving_time || 0) / 60)}′</small><pre className="workout-text">{preview.description}</pre><div className="row"><button className="btn primary small" onClick={approve} disabled={!!busy}>{busy === 'approve' ? 'Scrivo…' : 'Approva e scrivi'}</button><button className="btn small" onClick={() => setPreview(null)} disabled={!!busy}>Annulla</button></div></div>}
            <p className="hint">Nulla viene scritto finché non approvi. Intervals.icu distribuisce l’evento ai dispositivi.</p>
          </div>
          <div className="card-head" style={{ marginTop: 16 }}><span className="kicker">Libreria sedute</span><span className="mini">{saved.length} personali · {library.length} pronte</span></div>
          {saved.length ? <>
            <div className="form-row workout-library-filters">
              <label>Cerca per nome<input type="search" value={savedSearch} onChange={(event) => setSavedSearch(event.target.value)} placeholder="Es. Soglia" /></label>
              <label>Sport<select value={savedSport} onChange={(event) => setSavedSport(event.target.value)}><option value="">Tutti gli sport</option>{savedSports.map((sport) => <option key={sport} value={sport}>{sport}</option>)}</select></label>
            </div>
            <div className="workout-library-filter-meta">
              <span className="mini" aria-live="polite">{filteredSaved.length} di {saved.length} sedute personali</span>
              <button className="btn small" type="button" onClick={() => { setSavedSearch(''); setSavedSport(''); }} disabled={!hasSavedFilters}>Azzera filtri</button>
            </div>
            {filteredSaved.length ? filteredSaved.map((w: Any) => {
              const provenance = workoutProvenance(w);
              const fromMeasuredSession = provenance.kind === 'measured';
              const originLabel = fromMeasuredSession
                ? `Da sessione misurata${provenance.date ? ` · ${fullDateIt(provenance.date)}` : ''}`
                : 'Origine non registrata';
              return <div className="link-row" key={w.id} data-search-key={searchKey('workout', workoutTargetId(w))}>
                <div>
                  <strong>{w.name}</strong>
                  <span>{w.type} · {w.minutes}′ · carico {w.load ?? 'n/d'} · IF {fmt(w.intensity, 2)}{w.requires?.length ? ` · richiede ${w.requires.join('/')}` : ''}</span>
                  <span className={`pill workout-origin ${fromMeasuredSession ? 'measured' : 'unknown'}`} title={fromMeasuredSession ? `Sessione ${provenance.date || w.sourceActivityId}` : 'Nessun riferimento a una sessione misurata salvato.'}>{originLabel}</span>
                </div>
                <div className="row"><button className="btn small" onClick={() => loadTemplate(w)} disabled={!!busy}>Modifica</button><button className="btn small" onClick={() => duplicate(w)} disabled={!!busy}>{busy === `dup:${w.id}` ? 'Duplico…' : 'Duplica'}</button><button className="btn small" onClick={() => push(w.id)} disabled={!!busy}>{busy === `push:${w.id}` ? 'Preparo…' : 'Invia'}</button></div>
              </div>;
            }) : <p className="empty-mini" role="status">Nessuna seduta corrisponde ai filtri.</p>}
          </> : <p className="empty-mini">Nessuna seduta personale salvata.</p>}
          {library.map((w: Any) => <div className="link-row" key={w.id} data-search-key={searchKey('workout', workoutTargetId(w))}><div><strong>{w.name}</strong><span>{w.type} · {w.minutes}′ · carico {w.load ?? 'n/d'} · IF {fmt(w.intensity, 2)}{w.requires?.length ? ` · richiede ${w.requires.join('/')}` : ''}</span></div><button className="btn small" onClick={() => loadTemplate(w)} disabled={!!busy}>Usa</button></div>)}
        </article>
      </div>
    </div>
  );
}

/* ---------------- Allenamento: analisi ---------------- */

const ANALYSIS_PRESET_KEY = 'hah.analysisViewPresets';
const ANALYSIS_RANGE_KEY = 'hah.analysisDateRange';
const VIEW_LABELS: Record<string, string> = { 'per-interval': 'Per intervallo', 'work-total': 'Riepilogo seduta' };
function readAnalysisRange(): { from: string; to: string } {
  try {
    const range = JSON.parse(localStorage.getItem(ANALYSIS_RANGE_KEY) || '{}');
    return { from: typeof range?.from === 'string' ? range.from : '', to: typeof range?.to === 'string' ? range.to : '' };
  } catch { return { from: '', to: '' }; }
}
function writeAnalysisRange(range: { from: string; to: string }) {
  try { localStorage.setItem(ANALYSIS_RANGE_KEY, JSON.stringify(range)); } catch { /* storage non disponibile */ }
}
function readPresets(): Record<string, string> {
  try {
    const raw = localStorage.getItem(ANALYSIS_PRESET_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
}
function writePresets(next: Record<string, string>) {
  try { localStorage.setItem(ANALYSIS_PRESET_KEY, JSON.stringify(next)); } catch { /* storage non disponibile */ }
}

function AnalysisNoteEditor({ activityId, note, onSaved, toast }: { activityId: string; note: string; onSaved: (activityId: string, note: string) => void; toast: (message: string) => void }) {
  const [draft, setDraft] = useState(note || '');
  const [savedNote, setSavedNote] = useState(note || '');
  const [busy, setBusy] = useState('');
  useEffect(() => { setDraft(note || ''); setSavedNote(note || ''); }, [activityId, note]);

  async function save() {
    setBusy('save');
    try {
      const result = await api(`/api/analysis/notes/${encodeURIComponent(activityId)}`, { method: 'PUT', body: JSON.stringify({ note: draft }) });
      setDraft(result.note); setSavedNote(result.note); onSaved(activityId, result.note); toast('Nota personale salvata');
    } catch (error: any) { toast(error.message || 'Nota non salvata: riprova.'); } finally { setBusy(''); }
  }
  async function remove() {
    setBusy('remove');
    try {
      await api(`/api/analysis/notes/${encodeURIComponent(activityId)}`, { method: 'DELETE' });
      setDraft(''); setSavedNote(''); onSaved(activityId, ''); toast('Nota personale rimossa');
    } catch (error: any) { toast(error.message || 'Nota non rimossa: riprova.'); } finally { setBusy(''); }
  }

  const inputId = `analysis-note-${activityId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  return <section className="analysis-note" aria-label="Nota personale dell’attività" aria-busy={!!busy}>
    <label htmlFor={inputId}>Nota personale<textarea id={inputId} value={draft} maxLength={2000} rows={3} placeholder="Aggiungi una nota su questa seduta…" onChange={(event) => setDraft(event.target.value)} /></label>
    <div className="row">
      <span className="mini">{draft.length}/2000</span>
      <button className="btn small" type="button" onClick={save} disabled={!!busy || !draft.trim() || draft.trim() === savedNote}>{busy === 'save' ? 'Salvo…' : 'Salva nota'}</button>
      {savedNote ? <button className="btn small" type="button" onClick={remove} disabled={!!busy}>{busy === 'remove' ? 'Rimuovo…' : 'Rimuovi nota'}</button> : null}
    </div>
  </section>;
}

/** Identificativo della scheda di analisi di un'attività, per l'apertura diretta. */
function analysisCardId(activityId: string) {
  return `analysis-session-${String(activityId).replace(/[^a-zA-Z0-9_-]/g, '')}`;
}

export function AnalysisPanel({ state, toast, refresh, focus, onFocusHandled }: { state: Any; toast: (s: string) => void; refresh: () => Promise<void>; focus?: string | null; onFocusHandled?: () => void }) {
  const [summary, setSummary] = useState<Any>(null);
  const [sessions, setSessions] = useState<Any[]>([]);
  const [records, setRecords] = useState<Any[]>([]);
  const [busy, setBusy] = useState('');
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(true);
  const loadingRef = useRef(false);
  const [open, setOpen] = useState<string | null>(null);
  const [completedBestsOpen, setCompletedBestsOpen] = useState<string | null>(null);
  const [view, setView] = useState<Record<string, string>>({});
  const [presets, setPresets] = useState<Record<string, string>>(readPresets);
  function viewFor(activityId: string) {
    return view[activityId] || presets[activityId] || 'per-interval';
  }
  function savePreset(activityId: string) {
    const mode = viewFor(activityId);
    const next = { ...presets, [activityId]: mode };
    setPresets(next); writePresets(next);
    toast(`Preset salvato: ${VIEW_LABELS[mode] || mode}`);
  }
  const [templateBusy, setTemplateBusy] = useState<string | null>(null);
  const [templatePrompt, setTemplatePrompt] = useState<string | null>(null);
  function openExport(session: Any) {
    const base = `confronto-${String(session.activityId || 'attivita').replace(/[^a-zA-Z0-9_-]/g, '')}-${session.date || 'seduta'}`;
    setExportName(base);
    setExportIntervals(true);
    setExportPrompt(session.activityId);
  }
  function confirmExport(session: Any) {
    const raw = exportName.trim() || 'confronto';
    const safe = raw.replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, '-').replace(/\.csv$/i, '') || 'confronto';
    downloadCsv(`${safe}.csv`, comparisonCsv(session, { includeIntervals: exportIntervals }));
    setExportPrompt(null);
    toast(`CSV esportato: ${safe}.csv`);
  }
  const [recordBusy, setRecordBusy] = useState<string>('');
  const [dateRange, setDateRange] = useState(readAnalysisRange);
  const rangeFrom = dateRange.from;
  const rangeTo = dateRange.to;
  const [exportPrompt, setExportPrompt] = useState<string | null>(null);
  const [exportName, setExportName] = useState('');
  const [exportIntervals, setExportIntervals] = useState(true);
  async function saveTemplate(activityId: string, adoptMeasured: boolean) {
    if (templateBusy) return;
    setTemplateBusy(activityId);
    try {
      const d = await api('/api/workouts/from-analysis', { method: 'POST', body: JSON.stringify({ activityId, adoptMeasured }) });
      toast(adoptMeasured ? `Template salvato con i target misurati: ${d.workout?.name || 'seduta'}` : `Template salvato in libreria: ${d.workout?.name || 'seduta'}`); setTemplatePrompt(null); await refresh();
    } catch (e: any) { toast(e.message || 'Template non salvato: riprova.'); } finally { setTemplateBusy(null); }
  }
  function recordState(row: Any) { return row?.pr?.isRecord ? 'record' : row?.pr?.beaten ? 'beaten' : ''; }
  async function markRecord(row: Any) {
    const key = `${row?.metric}-${row?.key}`;
    if (recordBusy) return;
    setRecordBusy(key);
    try {
      const d = await api('/api/analysis/records', { method: 'POST', body: JSON.stringify({ metric: row.metric, key: row.key, value: row.value, activityId: row.activityId, name: row.name, date: row.date }) });
      setRecords(d.records || []); toast('Record personale salvato'); await load();
    } catch (e: any) { toast(e.message || 'Record non salvato: riprova.'); } finally { setRecordBusy(''); }
  }
  async function removeRecord(row: Any) {
    const key = `${row?.metric}-${row?.key}`;
    if (recordBusy) return;
    setRecordBusy(key);
    try {
      const d = await api(`/api/analysis/records/${row?.metric}/${row?.key}`, { method: 'DELETE' });
      setRecords(d.records || []); toast('Record personale rimosso'); await load();
    } catch (e: any) { toast(e.message || 'Record non rimosso: riprova.'); } finally { setRecordBusy(''); }
  }
  async function load(from = rangeFrom, to = rangeTo) {
    if (loadingRef.current) return;
    loadingRef.current = true;
    const query = from || to ? `?${from ? `from=${encodeURIComponent(from)}` : ''}${from && to ? '&' : ''}${to ? `to=${encodeURIComponent(to)}` : ''}` : '';
    setLoadError('');
    setLoading(true);
    try { const d = await api(`/api/analysis${query}`); setSummary(d.summary); setSessions(d.sessions || []); setRecords(d.records || []); }
    catch (e: any) { const message = e.message || 'Analisi non disponibili.'; setLoadError(message); toast(message); }
    finally { loadingRef.current = false; setLoading(false); }
  }
  function applyDatePreset(preset: 30 | 90 | 'year') {
    const range = analysisDatePreset(preset);
    setDateRange(range);
    void load(range.from, range.to);
  }
  useEffect(() => { writeAnalysisRange(dateRange); }, [dateRange]);
  useEffect(() => { load(); }, []);
  useEffect(() => {
    if (!focus) return;
    setOpen(focus);
    const element = document.getElementById(analysisCardId(focus));
    if (!element) {
      if (sessions.length) onFocusHandled?.();
      return;
    }
    const reduceMotion = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    element.scrollIntoView({ block: 'start', behavior: reduceMotion ? 'auto' : 'smooth' });
    onFocusHandled?.();
  }, [focus, sessions]);
  async function analyze(activityId: string) {
    if (busy) return;
    setBusy(activityId);
    try { const d = await api('/api/analyze', { method: 'POST', body: JSON.stringify({ activityId }) }); setSummary(d.summary); setSessions((prev) => [d.analysis, ...prev.filter((x) => x.activityId !== d.analysis.activityId)]); setOpen(d.analysis.activityId); toast('Attività analizzata dagli stream'); await refresh(); await load(); }
    catch (e: any) { toast(e.message || 'Analisi non riuscita: riprova.'); } finally { setBusy(''); }
  }
  const acts = (state?.intervals?.activities || []).slice(0, 12);
  const analyzed = new Set(sessions.map((s) => s.activityId));
  const bests = summary?.criticalPower;
  const comparisonStatus: Record<string, string> = { completed: 'Completato', partial: 'Parziale', missed: 'Mancato' };
  if (loading && !summary && !loadError) return <AnalysisSkeleton label="Caricamento delle analisi" />;
  return (
    <div>
      {loadError ? <div className="week-archive-error" role="alert"><span>{loadError}</span><button className="btn small" type="button" onClick={() => void load()}>Riprova</button></div> : null}
      <div className="grid two">
        <article className="card">
          <div className="card-head"><span className="kicker">Potenza e soglia</span><span className="pill">stima da stream</span></div>
          {bests ? <div className="metrics"><div><strong>{fmt(bests.cp)} W</strong><span>Potenza critica</span></div><div><strong>{fmt(bests.wPrime / 1000, 1)} kJ</strong><span>W′</span></div><div><strong>{fmt(summary?.vo2max?.value, 1)}</strong><span>VO2max ml/kg/min</span></div></div> : <p className="empty-mini">Analizza almeno un’attività con potenza per stimare CP, W′ e VO2max.</p>}
          {summary?.powerCurve?.length ? <table className="data"><thead><tr><th>Durata</th><th>Potenza</th><th>W/kg</th></tr></thead><tbody>{summary.powerCurve.map((p: Any) => <tr key={p.seconds}><td>{p.seconds >= 3600 ? `${p.seconds / 3600} h` : `${p.seconds / 60}′`}</td><td>{fmt(p.value)} W</td><td>{Number(state?.profile?.weightKg) > 0 ? fmt(Number(p.value) / Number(state.profile.weightKg), 2) : '—'}</td></tr>)}</tbody></table> : null}
          <p className="hint">Curva potenza: miglior valore su tutte le sedute. CP/W′ su 2-5′ e 10-20′. VO2max ±10%.</p>
        </article>
        <article className="card">
          <div className="card-head"><span className="kicker">Previsioni gara</span><span className="pill">stima Riegel</span></div>
          {summary?.racePredictions?.length ? summary.racePredictions.map((p: Any) => <div className="link-row" key={p.distance}><div><strong>{p.distance >= 1000 ? `${(p.distance / 1000).toFixed(p.distance % 1000 === 0 ? 0 : 1)} km` : `${p.distance} m`}</strong><span>{p.source}</span></div><span className="mono">{clock(p.seconds)}</span></div>) : <p className="empty-mini">Le previsioni compaiono dopo aver analizzato una corsa con distanza.</p>}
          <p className="hint">Riegel (esponente 1,06) da una prestazione di riferimento. Stima, non promessa.</p>
          {summary?.monthlyLoad?.length ? <div className="monthly-load">
            <div className="card-head"><span className="kicker">Carico mensile</span><span className="row"><span className="mini">{summary.monthlyLoad.length} mesi</span><button className="btn small" onClick={() => downloadCsv('sintesi-analisi.csv', summaryChartsCsv(summary.monthlyLoad || [], summary.weeklyPowerTrend || [], summary.weeklyLoad || []))}>Esporta CSV</button></span></div>
            <div className="bars small monthly-bars" role="list" aria-label="Carico mensile dalle attività analizzate">
              {summary.monthlyLoad.map((m: Any) => {
                const max = Math.max(...summary.monthlyLoad.map((x: Any) => Number(x.load) || 0), 1);
                const label = new Intl.DateTimeFormat('it-IT', { month: 'short' }).format(new Date(`${m.month}-01T12:00:00`));
                return <div className="bar-day" key={m.month} role="listitem" aria-label={`${label}: carico ${m.load ? fmt(m.load) : 'nessuno'}`} title={`${m.month}: carico ${fmt(m.load)}`}>
                  <span className="bar-val" aria-hidden="true">{m.load ? fmt(m.load) : ''}</span>
                  <div className="bar-track" aria-hidden="true"><span style={{ height: `${m.load ? Math.max(6, Math.min(100, (m.load / max) * 100)) : 0}%` }} /></div>
                  <span className="bar-label" aria-hidden="true">{label}</span>
                </div>;
              })}
            </div>
            <p className="hint">Carico totale per mese dalle sole attività analizzate.</p>
          </div> : null}
          {summary?.weeklyLoad?.length ? <WeeklyLoadChart weeks={summary.weeklyLoad} /> : null}
          {summary?.weeklyPowerTrend?.length ? <WeeklyPowerTrend weeks={summary.weeklyPowerTrend} /> : null}
        </article>
      </div>
      <article className="card">
        <div className="card-head"><span className="kicker">Best efforts su tutte le sedute</span><span className="pill">misure degli stream</span></div>
        <div className="comparison-views range-presets" role="group" aria-label="Intervalli rapidi">
          <button className="chip" type="button" onClick={() => applyDatePreset(30)} disabled={recordBusy !== '' || loading}>Ultimi 30 giorni</button>
          <button className="chip" type="button" onClick={() => applyDatePreset(90)} disabled={recordBusy !== '' || loading}>Ultimi 90 giorni</button>
          <button className="chip" type="button" onClick={() => applyDatePreset('year')} disabled={recordBusy !== '' || loading}>Da inizio anno</button>
        </div>
        <div className="form-row three range-row">
          <label>Dal<input type="date" value={rangeFrom} onChange={(e) => setDateRange((current) => ({ ...current, from: e.target.value }))} /></label>
          <label>Al<input type="date" value={rangeTo} onChange={(e) => setDateRange((current) => ({ ...current, to: e.target.value }))} /></label>
          <div className="row"><button className="btn small" onClick={() => load()} disabled={recordBusy !== '' || loading}>{loading ? 'Aggiorno…' : 'Applica'}</button><button className="btn small" onClick={() => { setDateRange({ from: '', to: '' }); load('', ''); }} disabled={recordBusy !== '' || loading}>Azzera date</button></div>
        </div>
        {rangeFrom || rangeTo ? <p className="hint">Intervallo: {rangeFrom ? dateIt(rangeFrom) : 'inizio'} → {rangeTo ? dateIt(rangeTo) : 'oggi'}. Record e confronti solo qui.</p> : null}
        {loading ? <SkeletonInline label="Aggiornamento delle analisi" width={150} height={10} /> : null}
        {recordBusy ? <p className="hint" role="status">Aggiorno il record personale…</p> : null}
        {summary?.powerBests?.length ? <div className="table-scroll wide"><table className="data"><thead><tr><th>Durata</th><th>Potenza</th><th>Attività</th><th>Data</th><th /></tr></thead><tbody>{summary.powerBests.map((b: Any) => <tr key={`p-${b.seconds}`} className={recordState(b)}><td>{b.seconds >= 3600 ? `${b.seconds / 3600} h` : `${b.seconds / 60}′`}</td><td>{fmt(b.value)} W{b.pr?.isRecord ? <span className="pr-badge">PR</span> : b.pr?.beaten ? <span className="pr-badge new">PR!</span> : null}</td><td>{b.name || '—'}</td><td>{b.date ? dateIt(b.date) : '—'}</td><td>{b.pr?.isRecord ? <button className="btn small" onClick={() => removeRecord({ ...b, metric: 'power', key: b.seconds })} disabled={recordBusy === `power-${b.seconds}`}>{recordBusy === `power-${b.seconds}` ? 'Elimino…' : 'Rimuovi'}</button> : <button className="btn small" onClick={() => markRecord({ ...b, metric: 'power', key: b.seconds })} disabled={recordBusy === `power-${b.seconds}`}>{recordBusy === `power-${b.seconds}` ? 'Salvo…' : 'Segna PR'}</button>}</td></tr>)}</tbody></table></div> : <p className="empty-mini">Nessun best effort di potenza: analizza un’attività con lo stream potenza.</p>}
        {summary?.paceBests?.length ? <div className="table-scroll wide"><table className="data"><thead><tr><th>Distanza</th><th>Tempo</th><th>Passo</th><th>Attività</th><th>Data</th><th /></tr></thead><tbody>{summary.paceBests.map((b: Any) => <tr key={`d-${b.distance}`} className={recordState(b)}><td>{b.distance >= 1000 ? `${(b.distance / 1000).toFixed(b.distance % 1000 === 0 ? 0 : 1)} km` : `${b.distance} m`}</td><td>{clock(b.seconds)}</td><td>{clock(Math.round(b.seconds / (b.distance / 1000)))} /km{b.pr?.isRecord ? <span className="pr-badge">PR</span> : b.pr?.beaten ? <span className="pr-badge new">PR!</span> : null}</td><td>{b.name || '—'}</td><td>{b.date ? dateIt(b.date) : '—'}</td><td>{b.pr?.isRecord ? <button className="btn small" onClick={() => removeRecord({ ...b, metric: 'pace', key: b.distance })} disabled={recordBusy === `pace-${b.distance}`}>{recordBusy === `pace-${b.distance}` ? 'Elimino…' : 'Rimuovi'}</button> : <button className="btn small" onClick={() => markRecord({ ...b, metric: 'pace', key: b.distance })} disabled={recordBusy === `pace-${b.distance}`}>{recordBusy === `pace-${b.distance}` ? 'Salvo…' : 'Segna PR'}</button>}</td></tr>)}</tbody></table></div> : null}
        <p className="hint">Best per durata e distanza nelle sedute analizzate, con data. Solo stream.</p>
        <RangeComparison comparison={summary?.rangeComparison} />
      </article>
      <article className="card">
        <div className="card-head"><span className="kicker">Attività da analizzare</span><span className="mini">{sessions.length} analizzate</span></div>
        {acts.length ? acts.map((a: Any) => <div className="meal" key={a.id}><div><strong>{dateIt(a.date)} · {a.name}</strong><span>{fmt(a.movingMin)}′ · {fmt(a.distanceKm, 1)} km · {fmt(a.avgHr)} bpm · {fmt(a.avgPower)} W{a.load ? ` · carico ${fmt(a.load)}` : ''}</span></div><button className="btn small" onClick={() => analyze(a.id)} disabled={busy === a.id}>{busy === a.id ? 'Analizzo…' : analyzed.has(a.id) ? 'Rianalizza' : 'Analizza'}</button></div>) : <p className="empty-mini">Nessuna attività recente: sincronizza Intervals.icu.</p>}
      </article>
      {summary?.lowPowerCount?.total ? <p className="hint low-power-summary">{summary.lowPowerCount.flagged
        ? `${summary.lowPowerCount.flagged} ${summary.lowPowerCount.flagged === 1 ? 'seduta' : 'sedute'} su ${summary.lowPowerCount.total} ${summary.lowPowerCount.total === 1 ? 'analizzata' : 'analizzate'} con stream ${summary.lowPowerCount.flagged === 1 ? 'è' : 'sono'} sotto la mediana stagionale di potenza (oltre −8%).`
        : `Nessuna delle ${summary.lowPowerCount.total} ${summary.lowPowerCount.total === 1 ? 'seduta analizzata' : 'sedute analizzate'} con stream è sotto la mediana stagionale di potenza.`}</p> : null}
      {sessions.map((s: Any) => {
        const workPower = s?.stepComparison?.workSummary?.avgPower ?? null;
        const workMax = Math.max(...sessions.map((x: Any) => Number(x?.stepComparison?.workSummary?.avgPower) || 0), 1);
        return (
        <article className="card" key={s.activityId} id={analysisCardId(String(s.activityId))} style={{ marginTop: 12 }}>
          <div className="card-head"><span className="kicker">{dateIt(s.date)} · {s.name}{s.lowPower?.lowPower ? <span className="pr-badge low-power" title={`Potenza di lavoro ${fmt(s.lowPower.pctBelow, 1)}% sotto la mediana stagionale`}>−{fmt(s.lowPower.pctBelow, 1)}%</span> : null}{workPower == null ? null : <span className="work-power-bar" title={`Potenza media di lavoro ${fmt(workPower, 1)} W (stream Intervals)`}><span className="work-power-track"><span className="work-power-fill" style={{ width: `${Math.max(4, Math.min(100, (Number(workPower) / workMax) * 100))}%` }} /></span><span className="work-power-value">{fmt(workPower, 0)} W</span></span>}</span><button className="btn small" onClick={() => setOpen(open === s.activityId ? null : s.activityId)}>{open === s.activityId ? 'Chiudi' : 'Dettaglio'}</button></div>
          <div className="metrics"><div><strong>{fmt(s.avgPower)} W</strong><span>Potenza media{s.wattsPerKg ? ` · ${fmt(s.wattsPerKg, 2)} W/kg` : ''}</span></div><div><strong>{fmt(s.avgHr)}</strong><span>FC media</span></div><div><strong>{s.decoupling ? `${s.decoupling.pct > 0 ? '+' : ''}${fmt(s.decoupling.pct, 1)}%` : '—'}</strong><span>Deriva</span></div></div>
          {open === s.activityId && <div>
            <AnalysisNoteEditor
              activityId={String(s.activityId)}
              note={String(s.personalNote || '')}
              toast={toast}
              onSaved={(activityId, personalNote) => setSessions((current) => current.map((session) => session.activityId === activityId ? { ...session, personalNote } : session))}
            />
            {s.stepComparison && <section className="step-comparison" aria-label="Confronto degli intervalli pianificati con l’attività">
              <div className="card-head"><span className="kicker">Piano contro fatto · {s.stepComparison.workoutName}</span><span className="pill">Intervalli</span>{s.stepComparison.intervals?.length ? <div className="row"><button className="btn small" onClick={() => (exportPrompt === s.activityId ? setExportPrompt(null) : openExport(s))}>Esporta CSV</button>{s.stepComparison.intervals.every((step: Any) => step.status !== 'missed') ? <button className="btn small" onClick={() => setTemplatePrompt(templatePrompt === s.activityId ? null : s.activityId)} disabled={templateBusy === s.activityId}>{templateBusy === s.activityId ? 'Salvo…' : 'Salva come template'}</button> : null}</div> : null}</div>
              {exportPrompt === s.activityId ? <div className="template-dialog" role="dialog" aria-label="Esporta CSV del confronto">
                <p className="hint">Scegli nome del file e contenuto. I valori restano quelli mostrati nel dettaglio.</p>
                <label>Nome file<input value={exportName} onChange={(e) => setExportName(e.target.value)} placeholder="confronto-seduta" /></label>
                <div className="row">
                  <button className={`chip ${exportIntervals ? 'active' : ''}`} onClick={() => setExportIntervals(true)}>Righe per intervallo</button>
                  <button className={`chip ${!exportIntervals ? 'active' : ''}`} onClick={() => setExportIntervals(false)}>Solo riepilogo seduta</button>
                </div>
                <div className="row">
                  <button className="btn small" onClick={() => confirmExport(s)}>Scarica CSV</button>
                  <button className="btn small" onClick={() => setExportPrompt(null)}>Annulla</button>
                </div>
              </div> : null}
              {templatePrompt === s.activityId ? <div className="template-dialog" role="dialog" aria-label="Salva come template">
                <p className="hint">Scegli i target del nuovo template; durate e note restano.</p>
                <div className="row">
                  <button className="btn small" onClick={() => saveTemplate(s.activityId, false)} disabled={!!templateBusy}>{templateBusy === s.activityId ? 'Salvo…' : 'Mantieni i target pianificati'}</button>
                  <button className="btn small" onClick={() => saveTemplate(s.activityId, true)} disabled={!!templateBusy}>{templateBusy === s.activityId ? 'Salvo…' : 'Usa i valori misurati come target'}</button>
                  <button className="btn small" onClick={() => setTemplatePrompt(null)} disabled={!!templateBusy}>Annulla</button>
                </div>
              </div> : null}
              <p className="hint">Piano: {s.stepComparison.source?.planned || 'workout pianificato'} · Misure: {s.stepComparison.source?.actual || 'stream Intervals'}.</p>
              <WorkoutTimeline comparison={s.stepComparison} />
              {s.stepComparison.earlierInstance ? <EarlierInstance instance={s.stepComparison.earlierInstance} /> : null}
              {s.stepComparison.completionConsistency ? <WorkoutCompletionConsistency summary={s.stepComparison.completionConsistency} /> : null}
              {s.stepComparison.completedIntervalBests?.intervals?.length ? <>
                <div className="comparison-views">
                  <button
                    className="chip"
                    aria-expanded={completedBestsOpen === s.activityId}
                    aria-controls={`completed-best-${String(s.activityId).replace(/[^a-zA-Z0-9_-]/g, '')}`}
                    onClick={() => setCompletedBestsOpen(completedBestsOpen === s.activityId ? null : s.activityId)}
                  >{completedBestsOpen === s.activityId ? 'Nascondi confronto' : 'Confronta best effort completati'}</button>
                </div>
                <div id={`completed-best-${String(s.activityId).replace(/[^a-zA-Z0-9_-]/g, '')}`} hidden={completedBestsOpen !== s.activityId}>
                  <CompletedIntervalBests comparison={s.stepComparison.completedIntervalBests} />
                </div>
              </> : null}
              {s.stepComparison.intervalPerformanceTrend?.intervals?.length ? <IntervalPerformanceTrend trend={s.stepComparison.intervalPerformanceTrend} /> : null}
              {s.stepComparison.workSummary ? <div className="comparison-views">
                <button className={`chip ${viewFor(s.activityId) === 'per-interval' ? 'active' : ''}`} onClick={() => setView({ ...view, [s.activityId]: 'per-interval' })}>Per intervallo</button>
                <button className={`chip ${viewFor(s.activityId) === 'work-total' ? 'active' : ''}`} onClick={() => setView({ ...view, [s.activityId]: 'work-total' })}>Riepilogo seduta</button>
                <button className="chip preset" onClick={() => savePreset(s.activityId)}>{presets[s.activityId] === viewFor(s.activityId) ? 'Preset salvato' : 'Salva preset'}</button>
              </div> : null}
              {viewFor(s.activityId) === 'work-total' && s.stepComparison.workSummary
                ? <WorkSummary summary={s.stepComparison.workSummary} units={s.stepComparison.units} />
                : <>{s.stepComparison.repetitions?.length ? <RepetitionGroups groups={s.stepComparison.repetitions} /> : null}
                  {s.stepComparison.workSummary ? <WorkTimeLine summary={s.stepComparison.workSummary} source={s.stepComparison.source?.actual} /> : null}
                  {s.stepComparison.intervals?.map((step: Any) => {
                    const status = step.status;
                    const actual = step.actual || {};
                    const differences = step.differences || {};
                    return <div className="comparison-interval" key={`${s.activityId}-${step.index}`}>
                      <div className="comparison-interval-head">
                        <div><strong>{step.index}. {step.label}</strong><span>{clock(step.durationSec)} previsti · copertura {fmt(step.coveragePct)}%</span></div>
                        <span className={`step-status ${status}`}>{comparisonStatus[status] || status}</span>
                      </div>
                      <p className="comparison-target">Target: {workoutTargetText(step.target)}</p>
                      <div className="comparison-metrics">
                        <span>{comparisonMeasure('Potenza', actual.avgPower, 'W', differences.powerW, 1)}</span>
                        <span>{comparisonPace(actual.avgPaceSecPerKm, differences.paceSecPerKm)}</span>
                        <span>{comparisonMeasure('FC', actual.avgHr, 'bpm', differences.hrBpm, 1)}</span>
                        <span>{comparisonOptional('Cadenza', actual.avgCadence, s.stepComparison.units?.cadence || 'rpm', 0)}</span>
                        <span>{comparisonOptional('Velocità media', actual.avgSpeedKmh, s.stepComparison.units?.speed || 'km/h', 1)}</span>
                      </div>
                    </div>;
                  })}</>}
              <p className="hint">{s.stepComparison.decoupling
                ? `Deriva aerobica ${fmt(s.stepComparison.decoupling.pct, 1)}% · calcolata dagli stream Intervals.`
                : 'Deriva aerobica non calcolabile con gli stream disponibili.'}</p>
              {s.stepComparison.recentMedian ? <RecentMedianLine
                recent={s.stepComparison.recentMedian}
                currentPower={s.stepComparison.workSummary?.avgPower}
                currentDecoupling={s.stepComparison.decoupling?.pct}
                label={s.type && /run/i.test(String(s.type)) ? 'corse' : 'uscite'}
              /> : null}
              {s.stepComparison.recentMedian?.fatigue?.lowPower ? <p className="hint fatigue">Potenza di lavoro più bassa del solito (−{fmt(s.stepComparison.recentMedian.fatigue.pctBelow, 1)}% / {fmt(s.stepComparison.recentMedian.fatigue.deltaW, 1)} W rispetto alla mediana delle ultime {s.stepComparison.recentMedian.compared?.length || 4} uscite simili).</p> : null}
            </section>}
            <ZoneTimeChart zones={s.zones} />
            {s.powerBests?.length ? <table className="data"><thead><tr><th>Durata</th><th>Best effort</th></tr></thead><tbody>{s.powerBests.map((b: Any) => <tr key={b.seconds} className={recordState({ ...b, metric: 'power', key: b.seconds })}><td>{b.seconds >= 3600 ? `${b.seconds / 3600} h` : `${b.seconds / 60}′`}</td><td>{fmt(b.value)} W{b.pr?.isRecord ? <span className="pr-badge">PR</span> : b.pr?.beaten ? <span className="pr-badge new">PR!</span> : null}</td></tr>)}</tbody></table> : null}
            {s.paceBests?.length ? <table className="data"><thead><tr><th>Distanza</th><th>Tempo</th><th>Passo</th></tr></thead><tbody>{s.paceBests.map((b: Any) => <tr key={b.distance} className={recordState({ ...b, metric: 'pace', key: b.distance })}><td>{b.distance >= 1000 ? `${b.distance / 1000} km` : `${b.distance} m`}</td><td>{clock(b.seconds)}</td><td>{clock(Math.round(b.seconds / (b.distance / 1000)))} /km{b.pr?.isRecord ? <span className="pr-badge">PR</span> : b.pr?.beaten ? <span className="pr-badge new">PR!</span> : null}</td></tr>)}</tbody></table> : null}
            {s.criticalPower && <p className="hint">CP {fmt(s.criticalPower.cp)} W · W′ {fmt(s.criticalPower.wPrime / 1000, 1)} kJ · stimati da {s.criticalPower.from.short / 60}′ e {s.criticalPower.from.long / 60}′.</p>}
            {s.vo2max && <p className="hint">VO2max {fmt(s.vo2max.value, 1)} ml/kg/min — {s.vo2max.source}.</p>}
            {s.decoupling && <p className="hint">Deriva aerobica {fmt(s.decoupling.pct, 1)}% tra prima e seconda metà: oltre +5% la seconda parte è in calo; sotto −5% hai chiuso più forte.</p>}
            <p className="hint">Fonte: {s.source} · analizzata il {String(s.analyzedAt).slice(0, 10)}.</p>
          </div>}
        </article>
        );
      })}
    </div>
  );
}

/* ---------------- Forza ---------------- */

export function StrengthPanel({ state, toast, refresh }: { state: Any; toast: (s: string) => void; refresh: () => Promise<void> }) {
  const [sessions, setSessions] = useState<Any[]>([]);
  const [prog, setProg] = useState<Any>(null);
  const [exercises, setExercises] = useState<Any[]>([]);
  const [date, setDate] = useState(todayStr());
  const [name, setName] = useState('Forza gambe');
  const [rows, setRows] = useState<Any[]>([{ exercise: 'Squat', sets: 4, reps: 6, loadKg: 60, rpe: 7 }]);
  const [busy, setBusy] = useState('');
  async function load() {
    try { const d = await api('/api/strength'); setSessions(d.sessions || []); setProg(d.progression); setExercises(d.exercises || []); } catch (e: any) { toast(e.message || 'Forza non caricata: riprova.'); }
  }
  useEffect(() => { load(); }, []);
  async function save() {
    if (busy) return;
    setBusy('save');
    try {
      await api('/api/strength', { method: 'POST', body: JSON.stringify({ date, name, sets: rows.filter((r) => Number(r.reps) > 0 || Number(r.seconds) > 0) }) });
      toast('Sessione di forza salvata'); await load(); await refresh();
    } catch (e: any) { toast(e.message || 'Sessione non salvata: riprova.'); } finally { setBusy(''); }
  }
  async function del(id: string) {
    if (busy) return;
    if (!window.confirm('Eliminare questa sessione di forza?')) return;
    setBusy(`del:${id}`);
    try { await api(`/api/strength/${encodeURIComponent(id)}`, { method: 'DELETE' }); toast('Sessione eliminata'); await load(); }
    catch (e: any) { toast(e.message || 'Sessione non eliminata: riprova.'); }
    finally { setBusy(''); }
  }
  function update(i: number, patch: Any) { setRows(rows.map((r, idx) => idx === i ? { ...r, ...patch } : r)); }
  return (
    <div className="grid two">
      <article className="card">
        <div className="card-head"><span className="kicker">Registra sessione</span><span className="mini">serie, ripetizioni, carico</span></div>
        <div className="form">
          <div className="form-row"><label>Data<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label><label>Nome<input value={name} onChange={(e) => setName(e.target.value)} /></label></div>
          {rows.map((r, i) => (
            <div className="step" key={i}>
              <div className="step-head"><strong>Esercizio {i + 1}</strong><button className="x" onClick={() => setRows(rows.filter((_, idx) => idx !== i))} aria-label="Rimuovi esercizio">×</button></div>
              <input className="note" value={r.exercise} list="exercise-list" onChange={(e) => update(i, { exercise: e.target.value })} placeholder="Es. Squat" />
              <div className="form-row four">
                <label>Serie<input type="number" min="1" value={r.sets} onChange={(e) => update(i, { sets: Number(e.target.value) || 1 })} /></label>
                <label>Rip<input type="number" min="0" value={r.reps ?? ''} onChange={(e) => update(i, { reps: e.target.value === '' ? null : Number(e.target.value) })} /></label>
                <label>Kg<input type="number" step="0.5" value={r.loadKg ?? ''} onChange={(e) => update(i, { loadKg: e.target.value === '' ? null : Number(e.target.value) })} /></label>
                <label>RPE<input type="number" min="1" max="10" step="0.5" value={r.rpe ?? ''} onChange={(e) => update(i, { rpe: e.target.value === '' ? null : Number(e.target.value) })} /></label>
              </div>
            </div>
          ))}
          <datalist id="exercise-list">{exercises.map((x: Any) => <option key={x.id} value={x.name} />)}</datalist>
          <div className="row"><button className="btn small" onClick={() => setRows([...rows, { exercise: '', sets: 3, reps: 8, loadKg: null, rpe: null }])} disabled={!!busy}>+ Esercizio</button><button className="btn primary small" onClick={save} disabled={!!busy}>{busy === 'save' ? 'Salvo…' : 'Salva sessione'}</button></div>
          <p className="hint">Il log resta manuale; le serie salvate qui alimentano volume, progressione e e1RM.</p>
        </div>
      </article>
      <article className="card">
        <div className="card-head"><span className="kicker">Progressione</span><span className="pill">{prog?.trend != null ? `${prog.trend > 0 ? '+' : ''}${fmt(prog.trend, 1)}% volume` : '—'}</span></div>
        {prog?.records?.length ? prog.records.slice(0, 6).map((r: Any) => <div className="link-row" key={r.exercise}><div><strong>{r.exercise}</strong><span>e1RM {fmt(r.e1rm)} kg ({r.loadKg} kg × {r.reps}) · {dateIt(r.date)}</span></div></div>) : <p className="empty-mini">Nessun carico registrato: il massimo stimato (Epley) compare dopo la prima sessione con carico e ripetizioni.</p>}
        {prog?.weeks?.length ? <table className="data"><thead><tr><th>Settimana</th><th>Sessioni</th><th>Volume kg</th></tr></thead><tbody>{prog.weeks.slice(-6).map((w: Any) => <tr key={w.week}><td>{dateIt(w.week)}</td><td>{w.sessions}</td><td>{fmt(w.volume)}</td></tr>)}</tbody></table> : null}
        {sessions.slice(0, 6).map((s: Any) => <div className="meal" key={s.id}><div><strong>{dateIt(s.date)} · {s.name}</strong><span>{s.sets?.length || 0} esercizi · {fmt(s.volume)} kg·rip · {s.source}</span></div><button className="x" onClick={() => del(s.id)} disabled={!!busy} aria-busy={busy === `del:${s.id}`} aria-label="Elimina sessione">{busy === `del:${s.id}` ? '…' : '×'}</button></div>)}
      </article>
    </div>
  );
}

/* ---------------- Nutrizione: piano, gara, aderenza, focus ---------------- */

export function NutritionPlanPanel({ state, save, toast }: { state: Any; save: (s: Any) => Promise<void>; toast: (s: string) => void }) {
  const [plan, setPlan] = useState<Any>(null);
  const [insights, setInsights] = useState<string[]>([]);
  const [planTargets, setPlanTargets] = useState<Any>(null);
  const [adherence, setAdherence] = useState<Any>(null);
  const [focus, setFocus] = useState<Any[]>([]);
  const [loadError, setLoadError] = useState('');
  const [race, setRace] = useState<any>({ raceDate: todayStr(), distanceKm: '100', durationMin: '', startTime: '08:00' });
  const [strategy, setStrategy] = useState<Any>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  async function load() {
    setLoadError('');
    setLoading(true);
    try {
      const [p, a, f] = await Promise.all([api('/api/nutrition/plan'), api('/api/nutrition/adherence'), api('/api/focus')]);
      setPlan(p.plan); setPlanTargets(p.targets || null); setInsights(p.insights || []); setAdherence(a.adherence); setFocus(f.plans || []);
    } catch (e: any) { const message = e.message || 'Piano nutrizionale non disponibile.'; setLoadError(message); toast(message); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);
  async function computeRace(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy('race');
    try { const d = await api('/api/nutrition/race', { method: 'POST', body: JSON.stringify(race) }); if (!d.strategy) { toast('Strategia non disponibile: inserisci il peso nel profilo in Corpo'); return; } setStrategy(d.strategy); }
    catch (err: any) { toast(err.message || 'Strategia non calcolata: riprova.'); } finally { setBusy(''); }
  }
  async function toggleStep(planId: string, stepId: string) {
    if (busy) return;
    setBusy(`step:${stepId}`);
    try { const d = await api('/api/focus', { method: 'POST', body: JSON.stringify({ planId, stepId }) }); setFocus(d.plans || []); await load(); }
    catch (e: any) { toast(e.message || 'Passo non aggiornato: riprova.'); }
    finally { setBusy(''); }
  }
  async function setPhase(phase: string) {
    if (busy) return;
    setBusy('phase');
    try {
      const next = { ...state, diet: { ...(state.diet || {}), phase } };
      await save(next); toast(phase === 'load' ? 'Fase carico carboidrati' : phase === 'race' ? 'Fase gara' : 'Fase normale'); await load();
    } catch (e: any) { toast(e.message || 'Fase non salvata: riprova.'); }
    finally { setBusy(''); }
  }
  async function saveDietStyle(id: string, label: string) {
    if (busy) return;
    setBusy('diet');
    try { await save({ ...state, diet: { ...(state.diet || {}), dietStyle: id } }); toast(`Filtro: ${label}`); }
    catch (e: any) { toast(e.message || 'Filtro non salvato: riprova.'); }
    finally { setBusy(''); }
  }
  return (
    <div>
      {loadError ? <div className="week-archive-error" role="alert"><span>{loadError}</span><button className="btn small" type="button" onClick={() => void load()}>Riprova</button></div> : null}
      <div className="grid two">
        <article className="card">
          <div className="card-head"><span className="kicker">Piano pasti di oggi</span><span className="pill">{plan?.daily ? `${fmt(plan.daily.kcal)} kcal` : '—'}</span></div>
          {plan ? <div>
            <div className="row"><span className="mini">Fase:</span>{[['normal', 'Normale'], ['load', 'Carico'], ['race', 'Gara']].map(([id, label]) => <button key={id} className={`chip${plan.phase === id ? ' active' : ''}`} onClick={() => setPhase(id)} disabled={!!busy}>{label}</button>)}{busy === 'phase' ? <span className="mini" role="status">Salvo la fase…</span> : null}</div>
            <p className="hint">P {fmt(plan.daily.protein)} g · C {fmt(plan.daily.carbs)} g · G {fmt(plan.daily.fat)} g · consumato {fmt(plan.consumed?.kcal)} kcal, restano {fmt(plan.remaining?.kcal)} kcal, {fmt(plan.remaining?.protein)} g proteine.</p>
            {plan.notes?.map((n: string) => <p className="hint" key={n}>• {n}</p>)}
            {plan.meals?.map((m: Any) => <div className="plan-meal" key={m.meal}><strong>{m.meal}{m.adjusted ? ' · ricalcolato' : ''}</strong><span>{fmt(m.kcal)} kcal · P {fmt(m.protein)} · C {fmt(m.carbs)} · G {fmt(m.fat)}</span>{m.items?.map((it: Any) => <span className="plan-item" key={it.id}>{it.name} {it.grams} g</span>)}</div>)}
          </div> : planTargets && planTargets.available === false ? <p className="empty-mini">Piano non disponibile: completa il profilo atleta in Corpo ({(planTargets.missing || []).join(', ')}).</p> : loading ? <PlanMealsSkeleton /> : <p className="empty-mini">Piano non disponibile.</p>}
          <p className="hint">Il piano ricalcola i pasti non registrati sui macro rimasti. Stima.</p>
        </article>
        <article className="card">
          <div className="card-head"><span className="kicker">Cosa mangiare attorno all’allenamento</span><span className="pill">fueling</span></div>
          {plan?.training ? <div>
            <div className="metrics"><div><strong>{plan.training.pre.carbs} g</strong><span>Prima · {plan.training.pre.when}</span></div><div><strong>{plan.training.during.carbsPerHour} g/h</strong><span>Durante · {plan.training.during.fluidMlPerHour} ml/h</span></div><div><strong>{plan.training.post.carbs} g</strong><span>Dopo · {plan.training.post.when}</span></div></div>
            <p className="hint">Durante: {plan.training.during.totalCarbs} g di carboidrati ({plan.training.during.sodiumMgPerHour} mg/h di sodio){plan.training.gels ? ` ≈ ${plan.training.gels} gel` : ''}. Proteine dopo: {plan.training.post.protein} g.</p>
          </div> : loading && !plan ? <FuelingSkeleton /> : <p className="empty-mini">Nessuna seduta in calendario oggi: il piano usa i macro standard.</p>}
          {insights.length > 0 && <div className="card-head" style={{ marginTop: 14 }}><span className="kicker">Consigli dai tuoi dati</span></div>}
          {insights.map((i) => <p className="hint" key={i}>• {i}</p>)}
        </article>
      </div>

      <div className="grid two">
        <article className="card">
          <div className="card-head"><span className="kicker">Strategia gara</span><span className="mini">carb loading + gara</span></div>
          <form className="form" onSubmit={computeRace}>
            <div className="form-row"><label>Data gara<input type="date" value={race.raceDate} onChange={(e) => setRace({ ...race, raceDate: e.target.value })} /></label><label>Partenza<input type="time" value={race.startTime} onChange={(e) => setRace({ ...race, startTime: e.target.value })} /></label></div>
            <div className="form-row"><label>Distanza km<input type="number" value={race.distanceKm} onChange={(e) => setRace({ ...race, distanceKm: e.target.value })} /></label><label>Durata stimata min<input type="number" value={race.durationMin} onChange={(e) => setRace({ ...race, durationMin: e.target.value })} placeholder="calcolata" /></label></div>
            <button className="btn primary" type="submit" disabled={!!busy}>{busy === 'race' ? 'Calcolo…' : 'Calcola strategia'}</button>
          </form>
          {strategy && <div style={{ marginTop: 12 }}>
            {strategy.loadDays?.map((d: Any) => <p className="hint" key={d.date}>{dateIt(d.date)}: <strong>{d.carbs} g</strong> di carboidrati ({d.carbsPerKg} g/kg) — {d.note}</p>)}
            <p className="hint">Colazione {strategy.pre.when}: {strategy.pre.carbs} g carboidrati, {strategy.pre.protein} g proteine.</p>
            <p className="hint">Durante ({fmt(strategy.durationMin)}′): {strategy.during.carbsPerHour} g/h = {strategy.during.totalCarbs} g totali, {strategy.during.fluidMlPerHour} ml/h, {strategy.during.sodiumMgPerHour} mg/h di sodio, ≈ {strategy.during.gels} gel.</p>
            <p className="hint">Dopo ({strategy.post.when}): {strategy.post.carbs} g carboidrati, {strategy.post.protein} g proteine, {strategy.post.fluidMl} ml di liquidi.</p>
            <p className="hint">{strategy.source}</p>
          </div>}
        </article>
        <article className="card">
          <div className="card-head"><span className="kicker">Aderenza · ultimi 7 giorni</span><span className="pill">{adherence ? `${adherence.loggedDays}/${adherence.of} giorni` : '—'}</span></div>
          {adherence ? <div>
            <div className="metrics"><div><strong>{fmt(adherence.avgKcal)}</strong><span>Media kcal</span></div><div><strong>{adherence.proteinDaysHit != null ? `${adherence.proteinDaysHit}/${adherence.loggedDays}` : '—'}</strong><span>Proteine a target</span></div><div><strong>{fmt(adherence.avgWaterMl)}</strong><span>Acqua media ml</span></div></div>
            <div className="bars small">{adherence.days.map((d: Any) => <div className={`bar-day${d.date === todayStr() ? ' today' : ''}`} key={d.date} title={`${dateIt(d.date)}: ${d.kcal} kcal`}><span className="bar-val">{d.kcal ? fmt(d.kcal) : ''}</span><div className="bar-track"><span style={{ height: `${d.logged ? Math.max(8, Math.min(100, (d.kcal / Math.max(1, adherence.avgKcal || 1)) * 100)) : 0}%` }} /></div><span className="bar-label">{d.date.slice(8)}</span></div>)}</div>
          </div> : loading && !plan ? <AdherenceSkeleton /> : <p className="empty-mini">Il diario registra i giorni: l’aderenza compare con almeno un pasto.</p>}
          <div className="card-head" style={{ marginTop: 14 }}><span className="kicker">Filtri dieta</span>{busy === 'diet' ? <span className="mini" role="status">Salvo il filtro…</span> : null}</div>
          <div className="row">{[['onnivoro', 'Onnivoro'], ['vegetariano', 'Vegetariano'], ['vegano', 'Vegano'], ['senza_glutine', 'Senza glutine']].map(([id, l]) => <button key={id} className={`chip${(state?.diet?.dietStyle || 'onnivoro') === id ? ' active' : ''}`} onClick={() => void saveDietStyle(id, l)} disabled={!!busy}>{l}</button>)}</div>
          <p className="hint">Il filtro limita i suggerimenti di cibo; il diario accetta qualsiasi alimento.</p>
        </article>
      </div>

      <article className="card">
        <div className="card-head"><span className="kicker">Focus e piani</span><span className="mini">{busy.startsWith('step:') ? 'Aggiorno…' : 'passi da spuntare'}</span></div>
        <div className="grid two">
          {focus.map((p: Any) => <div className="plan-meal" key={p.id}>
            <strong>{p.name} · {p.completed}/{p.total}</strong>
            {p.steps?.map((s: Any) => <button key={s.id} className={`step-check${s.done ? ' done' : ''}`} onClick={() => toggleStep(p.id, s.id)} disabled={!!busy} aria-busy={busy === `step:${s.id}`}><span aria-hidden="true">{s.done ? '✓' : '○'}</span><span><strong>{s.title}</strong> — {s.detail}</span></button>)}
          </div>)}
        </div>
      </article>
    </div>
  );
}

/* ---------------- Appunti coach: meteo, gear, gare, regole ---------------- */

export function CoachBoard({ state, save, toast, refresh }: { state: Any; save: (s: Any) => Promise<void>; toast: (s: string) => void; refresh: () => Promise<void> }) {
  const [gear, setGear] = useState<any>(null);
  const [races, setRaces] = useState<Any[]>(state?.races || []);
  const [availability, setAvailability] = useState<Any>(state?.availability || {});
  const [g, setG] = useState<any>({ name: '', kind: 'bike', match: '', serviceEveryKm: '3000', offsetKm: '0', sinceServiceKm: '0' });
  const [r, setR] = useState<any>({ name: '', date: todayStr(), priority: 'B', distanceKm: '', type: 'Ride' });
  const [busy, setBusy] = useState('');
  useEffect(() => { loadGear(); }, []);
  async function loadGear() { try { const d = await api('/api/gear'); setGear(d); } catch (e: any) { toast(e.message || 'Gear non caricato: riprova.'); } }
  async function addGear(e: FormEvent) {
    e.preventDefault();
    if (!g.name.trim()) { toast('Dai un nome al componente'); return; }
    if (busy) return;
    setBusy('gear');
    try { const d = await api('/api/gear', { method: 'POST', body: JSON.stringify({ ...g, serviceEveryKm: g.serviceEveryKm === '' ? null : Number(g.serviceEveryKm), offsetKm: Number(g.offsetKm) || 0, sinceServiceKm: Number(g.sinceServiceKm) || 0 }) }); setGear(d); setG({ ...g, name: '', match: '' }); toast('Componente aggiunto'); }
    catch (err: any) { toast(err.message || 'Componente non aggiunto: riprova.'); }
    finally { setBusy(''); }
  }
  async function delGear(id: string) {
    if (!window.confirm('Eliminare questo componente?')) return;
    if (busy) return;
    setBusy(`delGear:${id}`);
    try { const d = await api(`/api/gear/${encodeURIComponent(id)}`, { method: 'DELETE' }); setGear(d); toast('Componente eliminato'); }
    catch (e: any) { toast(e.message || 'Componente non eliminato: riprova.'); }
    finally { setBusy(''); }
  }
  async function addRace(e: FormEvent) {
    e.preventDefault();
    if (!r.name.trim()) { toast('Dai un nome alla gara'); return; }
    if (busy) return;
    setBusy('race');
    try { const d = await api('/api/races', { method: 'POST', body: JSON.stringify({ ...r, distanceKm: r.distanceKm === '' ? null : Number(r.distanceKm) }) }); setRaces(d.races || []); setR({ ...r, name: '', distanceKm: '' }); toast('Gara aggiunta'); await refresh(); }
    catch (err: any) { toast(err.message || 'Gara non aggiunta: riprova.'); }
    finally { setBusy(''); }
  }
  async function delRace(id: string) {
    if (!window.confirm('Eliminare questa gara?')) return;
    if (busy) return;
    setBusy(`delRace:${id}`);
    try { const d = await api(`/api/races/${encodeURIComponent(id)}`, { method: 'DELETE' }); setRaces(d.races || []); toast('Gara eliminata'); await refresh(); }
    catch (e: any) { toast(e.message || 'Gara non eliminata: riprova.'); }
    finally { setBusy(''); }
  }
  async function saveAvailability() {
    if (busy) return;
    setBusy('availability');
    const next = { ...availability };
    for (const d of ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']) next[d] = next[d] || { available: true, minutes: 0 };
    try { await api('/api/availability', { method: 'PUT', body: JSON.stringify({ availability: next }) }); await save({ ...state, availability: next }); toast('Disponibilità salvata'); }
    catch (e: any) { toast(e.message || 'Disponibilità non salvata: riprova.'); }
    finally { setBusy(''); }
  }
  const dayNames: [string, string][] = [['mon', 'Lun'], ['tue', 'Mar'], ['wed', 'Mer'], ['thu', 'Gio'], ['fri', 'Ven'], ['sat', 'Sab'], ['sun', 'Dom']];
  return (
    <div>
      <div className="grid two">
        <article className="card">
          <div className="card-head"><span className="kicker">Gear e manutenzione</span><span className="pill">{gear?.due?.length ? `${gear.due.length} in scadenza` : 'ok'}</span></div>
          {gear?.items?.length ? gear.items.map((x: Any) => <div className="meal" key={x.id}><div><strong>{x.name}</strong><span>{fmt(x.km, 1)} km{x.serviceEveryKm ? ` · tagliando ogni ${fmt(x.serviceEveryKm)} km` : ''}{x.dueInKm != null ? ` · ${x.due ? `${fmt(Math.abs(x.dueInKm))} km oltre` : `${fmt(x.dueInKm)} km`}` : ''}</span><div className="progress"><span style={{ width: `${Math.min(100, x.wearPct || 0)}%`, background: x.due ? 'var(--danger)' : 'var(--accent)' }} /></div></div><button className="x" onClick={() => delGear(x.id)} disabled={!!busy} aria-busy={busy === `delGear:${x.id}`} aria-label={`Elimina ${x.name}`}>{busy === `delGear:${x.id}` ? '…' : '×'}</button></div>) : <p className="empty-mini">Nessun componente: aggiungi bici o scarpe; i km si calcolano dalle attività con il nome corrispondente.</p>}
          <form className="form" onSubmit={addGear}>
            <div className="form-row"><label>Nome<input value={g.name} onChange={(e) => setG({ ...g, name: e.target.value })} placeholder="Es. Bici da strada" /></label><label>Tipo<select value={g.kind} onChange={(e) => setG({ ...g, kind: e.target.value })}><option value="bike">Bici</option><option value="shoes">Scarpe</option><option value="chain">Catena</option><option value="tires">Gomme</option><option value="brakes">Pastiglie</option><option value="other">Altro</option></select></label></div>
            <div className="form-row"><label>Corrispondenza nel nome attività<input value={g.match} onChange={(e) => setG({ ...g, match: e.target.value })} placeholder="Es. Canyon" /></label><label>Tagliando ogni km<input type="number" value={g.serviceEveryKm} onChange={(e) => setG({ ...g, serviceEveryKm: e.target.value })} /></label></div>
            <div className="form-row"><label>Km già percorsi (offset)<input type="number" value={g.offsetKm} onChange={(e) => setG({ ...g, offsetKm: e.target.value })} /></label><label>Km dall’ultimo tagliando<input type="number" value={g.sinceServiceKm} onChange={(e) => setG({ ...g, sinceServiceKm: e.target.value })} /></label></div>
            <button className="btn primary" type="submit" disabled={!!busy}>{busy === 'gear' ? 'Aggiungo…' : 'Aggiungi componente'}</button>
          </form>
          <p className="hint">Km dalle attività sincronizzate; l’offset copre i km prima di Intervals.icu.</p>
        </article>
        <article className="card">
          <div className="card-head"><span className="kicker">Gare A/B/C</span><span className="pill">{races.length}</span></div>
          {races.length ? races.map((x: Any) => <div className="meal" key={x.id}><div><strong>{dateIt(x.date)} · {x.name}</strong><span>Priorità {x.priority}{x.distanceKm ? ` · ${fmt(x.distanceKm)} km` : ''}{x.type ? ` · ${sportTypeLabel(x.type)}` : ''}</span></div><button className="x" onClick={() => delRace(x.id)} disabled={!!busy} aria-busy={busy === `delRace:${x.id}`} aria-label={`Elimina ${x.name}`}>{busy === `delRace:${x.id}` ? '…' : '×'}</button></div>) : <p className="empty-mini">Nessuna gara in programma: A è l’obiettivo, B una prova, C un test.</p>}
          <form className="form" onSubmit={addRace}>
            <div className="form-row"><label>Nome<input value={r.name} onChange={(e) => setR({ ...r, name: e.target.value })} placeholder="Es. Gran Fondo" /></label><label>Data<input type="date" value={r.date} onChange={(e) => setR({ ...r, date: e.target.value })} /></label></div>
            <div className="form-row three"><label>Priorità<select value={r.priority} onChange={(e) => setR({ ...r, priority: e.target.value })}><option value="A">A</option><option value="B">B</option><option value="C">C</option></select></label><label>Km<input type="number" value={r.distanceKm} onChange={(e) => setR({ ...r, distanceKm: e.target.value })} /></label><label>Sport<select value={r.type} onChange={(e) => setR({ ...r, type: e.target.value })}><option value="Ride">Bici</option><option value="Run">Corsa</option><option value="Swim">Nuoto</option></select></label></div>
            <button className="btn primary" type="submit" disabled={!!busy}>{busy === 'race' ? 'Aggiungo…' : 'Aggiungi gara'}</button>
          </form>
          <div className="card-head" style={{ marginTop: 14 }}><span className="kicker">Disponibilità settimanale</span><button className="btn small" onClick={saveAvailability} disabled={!!busy}>{busy === 'availability' ? 'Salvo…' : 'Salva'}</button></div>
          {dayNames.map(([id, label]) => {
            const d = availability[id] || { available: true, minutes: 0 };
            return <div className="avail-row" key={id}><label><input type="checkbox" checked={d.available} onChange={(e) => setAvailability({ ...availability, [id]: { ...d, available: e.target.checked } })} />{label}</label><input type="number" value={d.minutes || ''} placeholder="min" onChange={(e) => setAvailability({ ...availability, [id]: { ...d, minutes: Number(e.target.value) || 0 } })} /></div>;
          })}
          <p className="hint">I giorni non disponibili sono esclusi dalle proposte del coach.</p>
        </article>
      </div>
    </div>
  );
}

/* ---------------- Meteo in Oggi ---------------- */

export function WeatherCard({ state, save, toast }: { state: Any; save: (s: Any) => Promise<void>; toast: (s: string) => void }) {
  const w = state?.weather;
  const [busy, setBusy] = useState(false);
  const current = w?.current;
  const forecast = weatherForecast(w?.daily, todayStr());
  async function fetchWeather() {
    if (busy) return;
    if (!navigator.geolocation) { toast('Posizione non disponibile'); return; }
    setBusy(true);
    navigator.geolocation.getCurrentPosition(async (pos) => {
      try {
        const d = await api(`/api/weather?lat=${pos.coords.latitude.toFixed(3)}&lon=${pos.coords.longitude.toFixed(3)}`);
        await save({ ...state, weather: d });
        toast('Meteo aggiornato');
      } catch (e: any) { toast(e.message || 'Meteo non aggiornato: riprova.'); }
      finally { setBusy(false); }
    }, (err) => { toast(err && err.code === 1 ? 'Permesso posizione negato: riabilitalo e riprova.' : 'Posizione non disponibile: riprova.'); setBusy(false); }, { timeout: 10000 });
  }
  const label = weatherConditionLabel(current?.weather_code) || 'non disponibile';
  const fetchedRaw = typeof w?.fetchedAt === 'string' ? w.fetchedAt : '';
  const fetchedDate = /^\d{4}-\d{2}-\d{2}/.test(fetchedRaw) ? fetchedRaw.slice(0, 10) : '';
  return (
    <article className="card">
      <div className="card-head"><span className="kicker">Meteo per uscire</span><button className="btn small" onClick={fetchWeather} disabled={busy}>{busy ? 'Aggiorno…' : w ? 'Aggiorna' : 'Usa posizione'}</button></div>
      {w ? <div>
        {current ? <>
          <div className="display sm">{fmt(current.temperature_2m)}°<span className="unit">{label} · percepita {fmt(current.apparent_temperature)}°</span></div>
          <div className="metrics"><div><strong>{fmt(current.precipitation, 1)} mm</strong><span>Pioggia</span></div><div><strong>{fmt(current.wind_speed_10m)} km/h</strong><span>Vento</span></div><div><strong>{w.daily?.temperature_2m_max?.[0] != null ? `${fmt(w.daily.temperature_2m_min?.[0])}–${fmt(w.daily.temperature_2m_max?.[0])}°` : '—'}</strong><span>Oggi</span></div></div>
          {w.daily?.precipitation_probability_max?.[0] != null && <p className="hint">Pioggia {fmt(w.daily.precipitation_probability_max[0])}% · vento max {fmt(w.daily.wind_speed_10m_max?.[0])} km/h. Se piove o c’è vento, meglio indoor.</p>}
        </> : <p className="empty-mini">Meteo attuale non disponibile.</p>}
        <p className="weather-forecast-title">Prossimi tre giorni</p>
        <div className="weather-forecast" role="list" aria-label="Previsioni dei prossimi tre giorni">
          {forecast.map((day) => (
            <div className="weather-day" role="listitem" key={day.date || day.label} aria-label={`${day.label}: ${day.available ? `${day.condition}, ${day.tempLabel}` : 'non disponibile'}`}>
              <span className="weather-day-label">{day.label}</span>
              {day.available ? <><strong>{day.condition}</strong><span className="weather-day-temp">{day.tempLabel}</span></> : <span className="weather-day-missing">non disponibile</span>}
            </div>
          ))}
        </div>
        <p className="hint">Fonte Open-Meteo (senza chiave), {fetchedDate ? `aperto il ${fetchedDate}.` : 'data non disponibile.'}</p>
      </div> : <p className="empty-mini">Tocca «Usa posizione» per meteo, pioggia e vento di oggi.</p>}
    </article>
  );
}
