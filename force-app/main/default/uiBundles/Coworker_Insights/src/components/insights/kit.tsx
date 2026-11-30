import { Fragment, useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Info, Download, AlertTriangle } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Skeleton } from '@/components/ui/skeleton';
import { kpi } from '@/lib/kpis';
import { NiceSelect } from '@/components/insights/controls';
import { PALETTE } from '@/components/insights/charts';
import { cn } from '@/lib/utils';

export type Tone = 'default' | 'good' | 'warn' | 'bad';

const TONE_TEXT: Record<Tone, string> = {
  default: 'text-slate-900',
  good: 'text-emerald-700',
  warn: 'text-amber-700',
  bad: 'text-rose-700',
};

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Animates the first number inside a formatted string ("1,234", "45%", "3.2 h", "$12.50") from its previous value. */
export function CountUp({ value, duration = 700 }: { value: string; duration?: number }) {
  const m = /^([^\d-]*)(-?[\d,]*\.?\d+)(.*)$/s.exec(value);
  const target = m ? parseFloat(m[2].replace(/,/g, '')) : NaN;
  const decimals = m ? (m[2].split('.')[1]?.length ?? 0) : 0;
  const grouped = m ? m[2].includes(',') : false;
  const [shown, setShown] = useState(() => (prefersReducedMotion() ? target : 0));
  const from = useRef(prefersReducedMotion() ? target : 0);

  useEffect(() => {
    if (!Number.isFinite(target)) return;
    if (prefersReducedMotion()) {
      setShown(target);
      from.current = target;
      return;
    }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - start) / duration);
      const e = 1 - Math.pow(1 - k, 3);
      const v = a + (target - a) * e;
      setShown(v);
      from.current = v;
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);

  if (!m || !Number.isFinite(target)) return <>{value}</>;
  const txt = shown.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: grouped });
  return <>{m[1]}{txt}{m[3]}</>;
}

/** Same footprint as a Delta chip, shown while the previous period is still loading. */
export function DeltaSkeleton() {
  return <Skeleton className="inline-block h-4 w-24 rounded align-middle" />;
}

export function KpiInfo({ id, extra }: { id: number; extra?: string }) {
  const k = kpi(id);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button className="-m-1 rounded p-1 text-slate-400 transition-colors hover:bg-sky-50 hover:text-sky-700" aria-label={`About KPI ${k.id}: ${k.name}`} title={`KPI ${k.id} · what this measures`}>
          <Info className="h-3.5 w-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-80 text-sm">
        <div className="mb-1 flex items-center justify-between">
          <span className="rounded bg-sky-50 px-1.5 py-0.5 text-xs font-semibold text-sky-700">KPI {k.id}</span>
          <Link to="/kpis" className="text-xs text-sky-700 hover:underline">KPI guide</Link>
        </div>
        <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">{k.group}</div>
        <div className="mt-1 font-semibold text-slate-900">{k.name}</div>
        <div className="mt-1 text-slate-500 italic">{k.question}</div>
        <p className="mt-2 text-slate-700">{k.definition}</p>
        {extra && <p className="mt-2 text-slate-500">{extra}</p>}
      </PopoverContent>
    </Popover>
  );
}

export function KpiTile({
  id, value, sub, tone = 'default', unavailable, loading, delta,
}: {
  id: number; value: ReactNode; sub?: ReactNode; tone?: Tone; unavailable?: string; loading?: boolean; delta?: ReactNode;
}) {
  const k = kpi(id);
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md">
      <div className="flex items-center justify-between gap-2">
        <div className="text-[13px] font-medium text-slate-600">{k.name}</div>
        <KpiInfo id={id} />
      </div>
      {loading ? (
        <Skeleton className="mt-3 h-8 w-24" />
      ) : unavailable ? (
        <div className="mt-2">
          <div className="text-2xl font-semibold text-slate-400">Unavailable</div>
          <div className="mt-1 text-xs text-slate-500">{unavailable}</div>
        </div>
      ) : (
        <>
          <div className={cn('mt-2 text-[28px] font-semibold leading-tight tabular-nums', TONE_TEXT[tone])}>{typeof value === 'string' ? <CountUp value={value} /> : value}</div>
          {sub && <div className="mt-1 text-xs text-slate-500">{sub}</div>}
          {delta && <div className="mt-1.5">{delta}</div>}
        </>
      )}
    </div>
  );
}

export function Panel({
  title, kpiIds, children, onExport, right, className,
}: {
  title: string; kpiIds?: number[]; children: ReactNode; onExport?: () => void; right?: ReactNode; className?: string;
}) {
  return (
    <section className={cn('rounded-xl border border-slate-200 bg-white p-5 shadow-sm', className)}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3 className="text-[15px] font-semibold text-slate-900">{title}</h3>
          {kpiIds?.map(id => <KpiInfo key={id} id={id} />)}
        </div>
        <div className="flex items-center gap-2">
          {right}
          {onExport && (
            <button onClick={onExport} className="flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-xs text-slate-600 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900" title="Export aggregate rows as CSV">
              <Download className="h-3.5 w-3.5" /> CSV
            </button>
          )}
        </div>
      </div>
      {children}
    </section>
  );
}

export function BarList({
  items, format = (v: number) => v.toLocaleString(), color = 'bg-sky-600', emptyText = 'No data in this period.',
}: {
  items: { label: ReactNode; value: number; hint?: ReactNode; muted?: boolean }[];
  format?: (v: number) => string; color?: string; emptyText?: string;
}) {
  if (!items.length) return <Empty text={emptyText} />;
  const max = Math.max(...items.map(i => i.value), 1);
  return (
    <ul className="space-y-2.5">
      {items.map((it, i) => (
        <li key={i} className="group/bar">
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className={cn('truncate', it.muted ? 'text-slate-400 italic' : 'text-slate-800')}>{it.label}</span>
            <span className="shrink-0 tabular-nums font-medium text-slate-900">
              {format(it.value)} {it.hint && <span className="ml-1 text-xs font-normal text-slate-500">{it.hint}</span>}
            </span>
          </div>
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100">
            <div className={cn('h-2 origin-left animate-grow-x rounded-full transition-[width] duration-500 ease-out', it.muted ? 'bg-slate-300' : color)}
              style={{ width: `${Math.max(2, (it.value / max) * 100)}%`, animationDelay: `${i * 40}ms` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export { TrendChart, Donut, GroupedBars } from '@/components/insights/charts';

export function Empty({ text }: { text: string }) {
  return <div className="rounded-lg border border-dashed border-slate-200 p-6 text-center text-sm text-slate-500">{text}</div>;
}

export function ErrorBox({ message }: { message: string }) {
  return (
    <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
      <div>
        <div className="font-semibold">Could not load Coworker data</div>
        <div className="mt-0.5">{message}</div>
      </div>
    </div>
  );
}

export function SectionErrors({ errors }: { errors?: Record<string, string> }) {
  if (!errors || !Object.keys(errors).length) return null;
  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
      Some figures are unavailable: {Object.entries(errors).map(([k, v]) => `${k} (${v})`).join('; ')}
    </div>
  );
}

export function PageHeader({ title, subtitle, right }: { title: string; subtitle: string; right?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-slate-900">{title}</h2>
        <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>
      </div>
      {right}
    </div>
  );
}

export function Pill({ tone = 'default', children }: { tone?: Tone; children: ReactNode }) {
  const cls = {
    default: 'bg-slate-100 text-slate-700',
    good: 'bg-emerald-50 text-emerald-700',
    warn: 'bg-amber-50 text-amber-800',
    bad: 'bg-rose-50 text-rose-700',
  }[tone];
  return <span className={cn('inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium', cls)}>{children}</span>;
}

function TileSkeleton() {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <Skeleton className="h-3.5 w-28" />
      <Skeleton className="mt-3 h-7 w-20" />
      <Skeleton className="mt-2 h-3 w-36" />
    </div>
  );
}

export function TileGridSkeleton({ n = 4 }: { n?: number }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-busy="true" aria-label="Loading">
      {Array.from({ length: n }).map((_, i) => <TileSkeleton key={i} />)}
    </div>
  );
}

/** Page-shaped placeholder: header, a row of KPI tiles, then a wide chart panel and a side list panel. Matches the real
 *  layout closely so nothing jumps when the data arrives. */
export function PageSkeleton({ tiles = 4 }: { tiles?: number }) {
  const cols = tiles >= 5 ? 'xl:grid-cols-5' : tiles === 3 ? 'xl:grid-cols-3' : 'xl:grid-cols-4';
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading page">
      <div>
        <Skeleton className="h-6 w-56" />
        <Skeleton className="mt-2 h-4 w-96 max-w-full" />
      </div>
      <div className={cn('grid gap-4 sm:grid-cols-2', cols)}>
        {Array.from({ length: tiles }).map((_, i) => <TileSkeleton key={i} />)}
      </div>
      <div className="grid gap-6 xl:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm xl:col-span-2">
          <Skeleton className="h-4 w-48" />
          <div className="mt-5 flex h-44 items-end gap-1.5">
            {[38, 52, 44, 70, 62, 80, 56, 66, 48, 74, 60, 84, 58, 68].map((h, i) => (
              <Skeleton key={i} className="flex-1 rounded-sm" style={{ height: `${h}%` }} />
            ))}
          </div>
        </div>
        <div className="space-y-3.5 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <Skeleton className="h-4 w-36" />
          {[90, 72, 60, 44, 30].map((w, i) => (
            <div key={i}>
              <Skeleton className="h-3 w-24" />
              <Skeleton className="mt-1.5 h-2 rounded-full" style={{ width: `${w}%` }} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// v2 building blocks: deltas, heatmap, weekly multi-series, side-by-side comparison
// ---------------------------------------------------------------------------------------------

/** Change vs a previous value. higherIsBetter controls the colour; null when not comparable. */
export function Delta({ now, prev, higherIsBetter = true, pct = false, label = 'vs prev.' }: {
  now: number | null | undefined; prev: number | null | undefined; higherIsBetter?: boolean; pct?: boolean; label?: string;
}) {
  if (now === null || now === undefined || prev === null || prev === undefined) {
    return <span className="text-xs text-slate-400">no prior data</span>;
  }
  const diff = now - prev;
  if (Math.abs(diff) < 1e-9) return <span className="text-xs text-slate-500">no change {label}</span>;
  const good = higherIsBetter ? diff > 0 : diff < 0;
  const text = pct
    ? `${diff > 0 ? '+' : ''}${(diff * 100).toFixed(0)} pts`
    : prev === 0 ? `${diff > 0 ? '+' : ''}${Math.round(diff).toLocaleString()}` : `${diff > 0 ? '+' : ''}${((diff / Math.abs(prev)) * 100).toFixed(0)}%`;
  return (
    <span className={cn('inline-flex items-center gap-0.5 rounded px-1 text-xs font-medium', good ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700')}>
      {diff > 0 ? '▲' : '▼'} {text} <span className="font-normal text-slate-500">{label}</span>
    </span>
  );
}

const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** Weekday × hour grid. cells use ISO weekday (1 = Monday) and hour 0–23. */
export function Heatmap({ cells }: { cells: { dow: number; hr: number; value: number }[] }) {
  const [hover, setHover] = useState<string | null>(null);
  if (!cells.length) return <Empty text="No sessions in this period." />;
  const max = Math.max(...cells.map(c => c.value), 1);
  const get = (d: number, h: number) => cells.find(c => c.dow === d && c.hr === h)?.value ?? 0;
  const shade = (v: number) => {
    if (!v) return 'bg-slate-100';
    const r = v / max;
    return r > 0.75 ? 'bg-sky-800' : r > 0.5 ? 'bg-sky-600' : r > 0.25 ? 'bg-sky-400' : 'bg-sky-200';
  };
  return (
    <div className="overflow-x-auto">
      <div className="inline-grid min-w-full gap-[3px]" style={{ gridTemplateColumns: '36px repeat(24, minmax(14px, 1fr))' }}>
        <div />
        {Array.from({ length: 24 }).map((_, h) => (
          <div key={h} className="text-center text-xs text-slate-400">{h % 3 === 0 ? h : ''}</div>
        ))}
        {DOW.map((d, i) => (
          <Fragment key={d}>
            <div className="pr-1 text-right text-xs leading-[18px] text-slate-500">{d}</div>
            {Array.from({ length: 24 }).map((_, h) => {
              const v = get(i + 1, h);
              const k = `${d} ${String(h).padStart(2, '0')}:00`;
              return (
                <div key={`${d}${h}`} onMouseEnter={() => setHover(`${k} UTC · ${v} session${v === 1 ? '' : 's'}`)} onMouseLeave={() => setHover(null)}
                  className={cn('h-[18px] rounded-[3px] transition-[box-shadow,transform] duration-150 hover:scale-110 hover:ring-2 hover:ring-sky-300', shade(v))} />
              );
            })}
          </Fragment>
        ))}
      </div>
      <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
        <span>{hover || 'Hover a cell for detail. Hours are UTC.'}</span>
        <span className="flex items-center gap-1">Less <span className="h-3 w-3 rounded-sm bg-slate-100" /><span className="h-3 w-3 rounded-sm bg-sky-200" /><span className="h-3 w-3 rounded-sm bg-sky-400" /><span className="h-3 w-3 rounded-sm bg-sky-600" /><span className="h-3 w-3 rounded-sm bg-sky-800" /> More</span>
      </div>
    </div>
  );
}

/** Chart series colours come from the theme (--chart-1 … --chart-8 in global.css). */
export const SERIES_COLORS = PALETTE;

export interface CompareMetric {
  label: string;
  a: number | null;
  b: number | null;
  format: (v: number | null) => string;
  /** true = higher is better, false = lower is better, undefined = neutral */
  better?: boolean;
  hint?: string;
}

/** Side-by-side metric table with mirrored bars and a winner marker. */
export function CompareTable({ aName, bName, metrics }: { aName: string; bName: string; metrics: CompareMetric[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-xs text-slate-500">
            <th className="py-2 text-left font-medium">Metric</th>
            <th className="py-2 text-right font-medium"><span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: SERIES_COLORS[0] }} />{aName}</span></th>
            <th className="w-[34%] px-3 py-2 font-medium" />
            <th className="py-2 text-left font-medium"><span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: SERIES_COLORS[1] }} />{bName}</span></th>
          </tr>
        </thead>
        <tbody>
          {metrics.map(m => {
            const max = Math.max(Math.abs(m.a ?? 0), Math.abs(m.b ?? 0), 1e-9);
            const win = m.better === undefined || m.a === null || m.b === null || m.a === m.b ? 0 : (m.better ? m.a > m.b : m.a < m.b) ? -1 : 1;
            return (
              <tr key={m.label} className="border-b border-slate-100">
                <td className="py-2 pr-3 text-slate-700">{m.label}{m.hint && <div className="text-xs text-slate-400">{m.hint}</div>}</td>
                <td className={cn('py-2 text-right tabular-nums', win === -1 ? 'font-semibold text-emerald-700' : 'text-slate-900')}>{m.format(m.a)}</td>
                <td className="px-3 py-2">
                  <div className="flex items-center gap-1">
                    <div className="flex h-2 flex-1 justify-end rounded-l-full bg-slate-100">
                      <div className="h-2 rounded-l-full" style={{ width: `${((Math.abs(m.a ?? 0)) / max) * 100}%`, background: SERIES_COLORS[0] }} />
                    </div>
                    <div className="flex h-2 flex-1 rounded-r-full bg-slate-100">
                      <div className="h-2 rounded-r-full" style={{ width: `${((Math.abs(m.b ?? 0)) / max) * 100}%`, background: SERIES_COLORS[1] }} />
                    </div>
                  </div>
                </td>
                <td className={cn('py-2 tabular-nums', win === 1 ? 'font-semibold text-emerald-700' : 'text-slate-900')}>{m.format(m.b)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="mt-2 text-xs text-slate-400">Green marks the better value where “better” is clear. Rates on small samples are directional.</div>
    </div>
  );
}

export function SelectBox({ label, value, onChange, options }: {
  label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[];
}) {
  return (
    <div className="flex flex-col gap-1 text-xs text-slate-500">
      <span>{label}</span>
      <NiceSelect ariaLabel={label} value={value} onChange={onChange} options={options} size="lg" className="min-w-56" />
    </div>
  );
}

/** Compact volume tile for the Overview key-numbers strip. Clicking opens the detail page. */
export function KeyNumber({ icon: Icon, label, value, sub, detail, delta, to, tone = 'default' }: {
  icon: ComponentType<{ className?: string }>; label: string; value: string; sub?: ReactNode; detail?: { label: string; value: number }[];
  delta?: ReactNode; to?: string; tone?: Tone;
}) {
  const body = (
    <div className={cn('flex h-full flex-col rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm transition-[transform,box-shadow,border-color] duration-200', to ? 'hover:-translate-y-0.5 hover:border-sky-300 hover:shadow-md' : 'hover:border-slate-300')}>
      <div className="flex items-center gap-2 text-xs font-medium text-slate-600">
        <span className="flex h-6 w-6 items-center justify-center rounded-md bg-sky-50 text-sky-700"><Icon className="h-3.5 w-3.5" /></span>
        {label}
      </div>
      <div className={cn('mt-1.5 text-[24px] font-semibold leading-tight tabular-nums', TONE_TEXT[tone])}><CountUp value={value} /></div>
      {sub && <div className="mt-0.5 text-xs leading-snug text-slate-500">{sub}</div>}
      {detail && detail.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {detail.map(d => (
            <span key={d.label} className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-700">
              <span className="max-w-28 truncate">{d.label}</span><span className="font-semibold tabular-nums">{d.value.toLocaleString()}</span>
            </span>
          ))}
        </div>
      )}
      {delta && <div className="mt-auto pt-1.5">{delta}</div>}
    </div>
  );
  return to ? <Link to={to} className="block h-full rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600">{body}</Link> : body;
}

/** Per-object tile for the Overview "By business object" row. */
export function ObjectTile({ name, total, reads, rows, opened, created, updated, deleted, sessions, delta, to, muted, extra }: {
  name: string; total: number; reads: number; rows: number; opened: number; created: number; updated: number; deleted: number;
  sessions: number | null; delta?: ReactNode; to?: string; muted?: boolean; extra?: ReactNode;
}) {
  const body = (
    <div className={cn('flex h-full flex-col rounded-xl border bg-white p-3.5 shadow-sm transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-0.5 hover:border-sky-300 hover:shadow-md', muted ? 'border-dashed border-slate-200' : 'border-slate-200')}>
      <div className="truncate text-[13px] font-semibold text-slate-800" title={name}>{name}</div>
      <div className={cn('mt-1 text-[24px] font-semibold leading-tight tabular-nums', total ? 'text-slate-900' : 'text-slate-300')}><CountUp value={total.toLocaleString()} /></div>
      <div className="text-xs text-slate-400">times used{sessions !== null ? ` · ${sessions.toLocaleString()} conversation${sessions === 1 ? '' : 's'}` : ''}</div>
      <dl className="mt-2 grid grid-cols-3 gap-x-2 text-xs">
        <div><dt className="text-slate-400">Reads</dt><dd className="font-semibold tabular-nums text-slate-800">{reads.toLocaleString()}</dd></div>
        <div><dt className="text-slate-400">Rows</dt><dd className="font-semibold tabular-nums text-slate-800">{rows.toLocaleString()}</dd></div>
        <div><dt className="text-slate-400">Opened</dt><dd className="font-semibold tabular-nums text-slate-800">{opened.toLocaleString()}</dd></div>
      </dl>
      <div className="mt-1.5 flex flex-wrap gap-x-2.5 gap-y-0.5 text-xs text-slate-500">
        <span><span className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-emerald-500" />Created <b className="tabular-nums text-slate-800">{created.toLocaleString()}</b></span>
        <span><span className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-amber-500" />Updated <b className="tabular-nums text-slate-800">{updated.toLocaleString()}</b></span>
        <span><span className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-rose-500" />Deleted <b className="tabular-nums text-slate-800">{deleted.toLocaleString()}</b></span>
      </div>
      {extra && <div className="mt-1.5 text-xs leading-snug text-slate-500">{extra}</div>}
      {delta && <div className="mt-auto pt-1.5">{delta}</div>}
    </div>
  );
  return to ? <Link to={to} className="block h-full">{body}</Link> : body;
}
