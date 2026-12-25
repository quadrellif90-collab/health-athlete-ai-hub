import type { ReactNode } from 'react';

type Width = string | number;
type Height = string | number;

type BlockProps = { width?: Width; height?: Height; radius?: number; className?: string };

/** Blocco decorativo dello scheletro: sempre aria-hidden, lo stato è annunciato dal contenitore. */
export function SkeletonBlock({ width = '100%', height = 12, radius = 999, className = '' }: BlockProps) {
  return (
    <span
      className={`skeleton-block${className ? ` ${className}` : ''}`}
      style={{ width, height, borderRadius: radius }}
      aria-hidden="true"
    />
  );
}

/** Contenitore accessibile: annuncia lo stato con role="status" e nasconde le forme decorative. */
export function SkeletonStatus({ label, children, className = '' }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={`skeleton-region${className ? ` ${className}` : ''}`} role="status" aria-live="polite">
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}

/** Scheletro in linea per intestazioni e contatori che prima mostravano un testo di caricamento. */
export function SkeletonInline({ label, width = 140, height = 10 }: { label: string; width?: Width; height?: number }) {
  return (
    <span className="skeleton-inline" role="status" aria-live="polite">
      <span className="sr-only">{label}</span>
      <span className="skeleton-block" style={{ width, height, borderRadius: 999 }} aria-hidden="true" />
    </span>
  );
}

function LinesShape({ lines = 3 }: { lines?: number }) {
  return (
    <div className="skeleton-lines">
      {Array.from({ length: lines }, (_, index) => (
        <SkeletonBlock key={index} width={index === lines - 1 ? '62%' : index % 2 ? '88%' : '96%'} height={10} />
      ))}
    </div>
  );
}

function RowsShape({ rows = 3, variant = 'row', action = false }: { rows?: number; variant?: 'row' | 'meal' | 'compact'; action?: boolean }) {
  return (
    <>
      {Array.from({ length: rows }, (_, index) => (
        <div className="skeleton-line-item" key={index}>
          <div className="skeleton-copy">
            <SkeletonBlock width={variant === 'compact' ? (index % 2 ? '42%' : '56%') : index % 2 ? '58%' : '72%'} height={variant === 'compact' ? 11 : 13} />
            <SkeletonBlock width={index % 2 ? '78%' : '64%'} height={9} />
            {variant === 'row' && action ? <SkeletonBlock width="38%" height={8} /> : null}
          </div>
          {action ? <SkeletonBlock width={64} height={30} radius={999} /> : variant === 'meal' ? <SkeletonBlock width={32} height={32} radius={999} /> : null}
        </div>
      ))}
    </>
  );
}

export function SkeletonRows({ label, rows = 3, variant = 'row', action = false }: { label: string; rows?: number; variant?: 'row' | 'meal' | 'compact'; action?: boolean }) {
  return (
    <SkeletonStatus label={label} className={`skeleton-rows skeleton-${variant}`}>
      <RowsShape rows={rows} variant={variant} action={action} />
    </SkeletonStatus>
  );
}

function KeyValueShape({ rows = 5 }: { rows?: number }) {
  return (
    <>
      {Array.from({ length: rows }, (_, index) => (
        <div className="skeleton-kv-row" key={index}>
          <SkeletonBlock width={index % 3 === 0 ? '42%' : index % 3 === 1 ? '32%' : '48%'} height={9} />
          <SkeletonBlock width={index % 2 ? '26%' : '36%'} height={13} />
        </div>
      ))}
    </>
  );
}

export function SkeletonKeyValue({ label, rows = 5 }: { label: string; rows?: number }) {
  return (
    <SkeletonStatus label={label} className="skeleton-kv">
      <KeyValueShape rows={rows} />
    </SkeletonStatus>
  );
}

function BarsShape({ height = 92, bars = 4 }: { height?: Height; bars?: number }) {
  const heights = [42, 72, 55, 86, 48, 66, 60, 78];
  return (
    <div className="skeleton-chart" style={{ height }}>
      {Array.from({ length: bars }, (_, index) => (
        <SkeletonBlock key={index} width="100%" height={`${heights[index % heights.length]}%`} radius={6} />
      ))}
    </div>
  );
}

export function SkeletonChart({ label, height = 92, bars = 4 }: { label: string; height?: number; bars?: number }) {
  return (
    <SkeletonStatus label={label} className="skeleton-chart-region">
      <BarsShape height={height} bars={bars} />
      <div className="skeleton-chart-axis">
        <SkeletonBlock width="18%" height={8} />
        <SkeletonBlock width="18%" height={8} />
      </div>
    </SkeletonStatus>
  );
}

function MetricsShape({ count = 3 }: { count?: number }) {
  return (
    <div className="skeleton-metrics">
      {Array.from({ length: count }, (_, index) => (
        <div className="skeleton-metric" key={index}>
          <SkeletonBlock width="70%" height={18} />
          <SkeletonBlock width="55%" height={8} />
        </div>
      ))}
    </div>
  );
}

export function SkeletonMetrics({ label, count = 3 }: { label: string; count?: number }) {
  return (
    <SkeletonStatus label={label}>
      <MetricsShape count={count} />
    </SkeletonStatus>
  );
}

function SkeletonCardHead() {
  return (
    <div className="card-head skeleton-card-head">
      <SkeletonBlock width={104} height={10} />
      <SkeletonBlock width={48} height={10} />
    </div>
  );
}

function CardSkeleton({ children, className = '' }: { children?: ReactNode; className?: string }) {
  return <article className={`card skeleton-card${className ? ` ${className}` : ''}`}>{children}</article>;
}

function ViewHeadSkeleton() {
  return (
    <div className="view-head skeleton-head">
      <SkeletonBlock width={132} height={10} />
      <SkeletonBlock width="58%" height="clamp(34px, 7vw, 48px)" radius={10} />
      <SkeletonBlock width="76%" height={13} />
    </div>
  );
}

function SubtabsSkeleton({ widths = [96, 76, 116] }: { widths?: number[] }) {
  return (
    <div className="skeleton-subtabs">
      {widths.map((width, index) => <SkeletonBlock key={index} width={width} height={44} radius={999} />)}
    </div>
  );
}

export function GenericViewSkeleton({ label = 'Caricamento della sezione' }: { label?: string }) {
  return (
    <SkeletonStatus label={label} className="skeleton-view">
      <ViewHeadSkeleton />
      <div className="grid two">
        <CardSkeleton><SkeletonCardHead /><LinesShape lines={4} /></CardSkeleton>
        <CardSkeleton><SkeletonCardHead /><LinesShape lines={3} /><BarsShape height={88} bars={6} /></CardSkeleton>
      </div>
      <CardSkeleton><SkeletonCardHead /><LinesShape lines={5} /></CardSkeleton>
    </SkeletonStatus>
  );
}

export function TrainingSkeleton({ label = 'Caricamento di Allenamento' }: { label?: string }) {
  return (
    <SkeletonStatus label={label} className="skeleton-view">
      <ViewHeadSkeleton />
      <SubtabsSkeleton widths={[92, 88, 84, 76, 78, 70, 108]} />
      <div className="grid two">
        <CardSkeleton><SkeletonCardHead /><LinesShape lines={3} /></CardSkeleton>
        <CardSkeleton><SkeletonCardHead /><RowsShape rows={3} variant="row" /></CardSkeleton>
      </div>
      <CardSkeleton><SkeletonCardHead /><RowsShape rows={4} variant="meal" /></CardSkeleton>
      <CardSkeleton><SkeletonCardHead /><BarsShape height={92} bars={4} /><LinesShape lines={2} /></CardSkeleton>
      <CardSkeleton><SkeletonCardHead /><RowsShape rows={4} variant="row" /></CardSkeleton>
    </SkeletonStatus>
  );
}

function WeekHeadSkeleton() {
  return (
    <header className="week-page-head skeleton-week-head">
      <SkeletonBlock width={44} height={44} radius={999} />
      <div className="week-page-dates skeleton-center">
        <SkeletonBlock width={132} height={12} />
        <SkeletonBlock width={176} height={8} />
      </div>
      <SkeletonBlock width={44} height={44} radius={999} />
    </header>
  );
}

function WeekPageToolbarSkeleton() {
  return <div className="week-page-toolbar"><SkeletonBlock width={92} height={44} radius={999} /></div>;
}

function WeekContentShapes() {
  return (
    <>
      <CardSkeleton><SkeletonCardHead /><KeyValueShape rows={5} /></CardSkeleton>
      <CardSkeleton><SkeletonCardHead /><BarsShape height={92} bars={4} /><div className="skeleton-chart-axis"><SkeletonBlock width="18%" height={8} /><SkeletonBlock width="18%" height={8} /></div></CardSkeleton>
      <CardSkeleton><SkeletonCardHead /><RowsShape rows={3} variant="meal" /></CardSkeleton>
    </>
  );
}

export function WeekReviewSkeleton({ label = 'Caricamento della Revisione' }: { label?: string }) {
  return (
    <SkeletonStatus label={label} className="week-page skeleton-view">
      <WeekPageToolbarSkeleton />
      <WeekHeadSkeleton />
      <div className="week-page-summary skeleton-summary">
        <SkeletonBlock width={148} height={26} radius={999} />
        <div className="week-page-numbers">
          <div><SkeletonBlock width={44} height={22} /><SkeletonBlock width={64} height={8} /></div>
          <div><SkeletonBlock width={44} height={22} /><SkeletonBlock width={56} height={8} /></div>
        </div>
      </div>
      <CardSkeleton><SkeletonCardHead /><RowsShape rows={3} variant="compact" /></CardSkeleton>
      {WeekContentShapes()}
    </SkeletonStatus>
  );
}

function MonthContentShapes() {
  return (
    <>
      <div className="month-kpi-grid">
        {Array.from({ length: 4 }, (_, index) => (
          <article className="month-kpi skeleton-kpi" key={index}>
            <SkeletonBlock width={index % 2 ? '48%' : '38%'} height={9} />
            <SkeletonBlock width="62%" height={26} radius={8} />
            <SkeletonBlock width="78%" height={8} />
          </article>
        ))}
      </div>
      <CardSkeleton><SkeletonCardHead /><KeyValueShape rows={4} /></CardSkeleton>
      <CardSkeleton><SkeletonCardHead /><LinesShape lines={2} /><BarsShape height={72} bars={12} /></CardSkeleton>
      <CardSkeleton><SkeletonCardHead /><LinesShape lines={1} /><KeyValueShape rows={5} /></CardSkeleton>
      <CardSkeleton><SkeletonCardHead /><BarsShape height={96} bars={4} /><div className="skeleton-chart-axis"><SkeletonBlock width="18%" height={8} /><SkeletonBlock width="18%" height={8} /></div></CardSkeleton>
      <CardSkeleton><SkeletonCardHead /><RowsShape rows={3} variant="compact" /></CardSkeleton>
      <CardSkeleton><SkeletonCardHead /><RowsShape rows={3} variant="meal" /></CardSkeleton>
      <CardSkeleton><SkeletonCardHead /><LinesShape lines={3} /></CardSkeleton>
    </>
  );
}

export function MonthContentSkeleton({ label = 'Caricamento del riepilogo del mese' }: { label?: string }) {
  return (
    <SkeletonStatus label={label} className="skeleton-stack">
      {MonthContentShapes()}
    </SkeletonStatus>
  );
}

export function MonthSkeleton({ label = 'Caricamento del riepilogo del mese' }: { label?: string }) {
  return (
    <SkeletonStatus label={label} className="week-page month-page skeleton-view">
      <WeekPageToolbarSkeleton />
      <WeekHeadSkeleton />
      <div className="skeleton-stack">{MonthContentShapes()}</div>
    </SkeletonStatus>
  );
}

export function AnalysisSkeleton({ label = 'Caricamento delle analisi' }: { label?: string }) {
  return (
    <SkeletonStatus label={label} className="skeleton-view">
      <div className="grid two">
        <CardSkeleton><SkeletonCardHead /><MetricsShape count={3} /><LinesShape lines={3} /></CardSkeleton>
        <CardSkeleton><SkeletonCardHead /><RowsShape rows={2} variant="compact" /><BarsShape height={96} bars={6} /></CardSkeleton>
      </div>
      <CardSkeleton><SkeletonCardHead /><div className="skeleton-filters"><SkeletonBlock width={92} height={36} radius={999} /><SkeletonBlock width={92} height={36} radius={999} /><SkeletonBlock width={106} height={36} radius={999} /></div><RowsShape rows={5} variant="row" /></CardSkeleton>
      <CardSkeleton><SkeletonCardHead /><RowsShape rows={4} variant="row" /></CardSkeleton>
      <CardSkeleton><SkeletonCardHead /><MetricsShape count={3} /><LinesShape lines={4} /></CardSkeleton>
    </SkeletonStatus>
  );
}

export function NutritionSkeleton({ label = 'Caricamento di Nutrizione' }: { label?: string }) {
  return (
    <SkeletonStatus label={label} className="skeleton-view">
      <ViewHeadSkeleton />
      <SubtabsSkeleton widths={[102, 78, 122]} />
      <div className="grid two">
        <CardSkeleton><SkeletonCardHead /><LinesShape lines={3} /><RowsShape rows={2} variant="compact" /></CardSkeleton>
        <CardSkeleton><SkeletonCardHead /><MetricsShape count={3} /><LinesShape lines={2} /></CardSkeleton>
      </div>
      <CardSkeleton><SkeletonCardHead /><RowsShape rows={4} variant="row" action /></CardSkeleton>
    </SkeletonStatus>
  );
}

export function IntegrationsSkeleton({ label = 'Caricamento di Integrazioni' }: { label?: string }) {
  return (
    <SkeletonStatus label={label} className="skeleton-view">
      <ViewHeadSkeleton />
      <div className="grid two">
        <CardSkeleton><SkeletonCardHead /><LinesShape lines={4} /></CardSkeleton>
        <CardSkeleton><SkeletonCardHead /><RowsShape rows={3} variant="compact" /></CardSkeleton>
      </div>
      <CardSkeleton><SkeletonCardHead /><RowsShape rows={3} variant="row" action /></CardSkeleton>
      <CardSkeleton><SkeletonCardHead /><LinesShape lines={3} /><div className="skeleton-filters"><SkeletonBlock width={144} height={44} radius={999} /><SkeletonBlock width={132} height={44} radius={999} /></div></CardSkeleton>
    </SkeletonStatus>
  );
}

export function PlanMealsSkeleton({ label = 'Caricamento del piano pasti' }: { label?: string }) {
  return (
    <SkeletonStatus label={label} className="skeleton-plan">
      <div className="skeleton-pills">
        <SkeletonBlock width={62} height={28} radius={999} />
        <SkeletonBlock width={62} height={28} radius={999} />
        <SkeletonBlock width={62} height={28} radius={999} />
      </div>
      <LinesShape lines={2} />
      {Array.from({ length: 3 }, (_, index) => (
        <div className="skeleton-plan-meal" key={index}>
          <SkeletonBlock width={index % 2 ? '30%' : '42%'} height={12} />
          <SkeletonBlock width="74%" height={9} />
          <div className="skeleton-item-chips">
            <SkeletonBlock width={84} height={12} />
            <SkeletonBlock width={104} height={12} />
            <SkeletonBlock width={72} height={12} />
          </div>
        </div>
      ))}
    </SkeletonStatus>
  );
}

export function FuelingSkeleton({ label = 'Caricamento del fueling' }: { label?: string }) {
  return (
    <SkeletonStatus label={label} className="skeleton-plan">
      <MetricsShape count={3} />
      <LinesShape lines={2} />
    </SkeletonStatus>
  );
}

export function AdherenceSkeleton({ label = 'Caricamento dell’aderenza' }: { label?: string }) {
  return (
    <SkeletonStatus label={label} className="skeleton-plan">
      <MetricsShape count={3} />
      <BarsShape height={96} bars={7} />
    </SkeletonStatus>
  );
}

export function ViewSkeleton({ tab, profileSection, trainingSection }: { tab?: string; profileSection?: string; trainingSection?: string }) {
  if (tab === 'training' && trainingSection === 'mese') return <MonthSkeleton label="Caricamento del riepilogo del mese" />;
  if (tab === 'training' && trainingSection === 'revisione') return <WeekReviewSkeleton label="Caricamento della Revisione" />;
  if (tab === 'training') return <TrainingSkeleton label="Caricamento di Allenamento" />;
  if (tab === 'nutrition') return <NutritionSkeleton label="Caricamento di Nutrizione" />;
  if (tab === 'profile' && profileSection === 'connect') return <IntegrationsSkeleton label="Caricamento di Integrazioni" />;
  if (tab === 'body') return <GenericViewSkeleton label="Caricamento di Corpo" />;
  return <GenericViewSkeleton label="Caricamento della sezione" />;
}
