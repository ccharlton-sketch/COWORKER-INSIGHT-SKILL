/**
 * Lightweight SVG charts for Coworker Insights. They draw at the container's real pixel width (so labels stay 11–12px on
 * any screen), take colours from the theme (--chart-*), animate in once, and show a tooltip next to the cursor.
 */
import { useEffect, useId, useMemo, useState, type MouseEvent, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

export const PALETTE = Array.from({ length: 8 }, (_, i) => `var(--chart-${i + 1})`);
const GRID = 'var(--chart-grid)';
const AXIS = 'var(--chart-axis)';

function EmptyChart({ text }: { text: string }) {
  return <div className="rounded-lg border border-dashed border-slate-200 p-6 text-center text-sm text-slate-500">{text}</div>;
}

/** Width of an element in CSS pixels, kept current with a ResizeObserver. Uses a callback ref so it works after early returns. */
function useWidth() {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!el) return;
    setW(el.clientWidth);
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [setEl, w] as const;
}

/** Round axis ticks (0, 5, 10 … / 0, 20, 40 …) covering max. */
function niceTicks(max: number, count = 4): number[] {
  if (max <= 0) return [0, 1];
  const raw = max / count;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw) ?? raw;
  const top = Math.ceil(max / step) * step;
  const out: number[] = [];
  for (let v = 0; v <= top + 1e-9; v += step) out.push(Number(v.toFixed(6)));
  return out;
}

const compact = (v: number) =>
  Math.abs(v) >= 1e6 ? `${(v / 1e6).toFixed(1).replace(/\.0$/, '')}M` : Math.abs(v) >= 1e3 ? `${(v / 1e3).toFixed(1).replace(/\.0$/, '')}k` : `${Math.round(v * 100) / 100}`;

/** Monotone cubic path (no overshoot below zero or above peaks). */
function monotonePath(pts: [number, number][]): string {
  const n = pts.length;
  if (!n) return '';
  if (n === 1) return `M${pts[0][0]},${pts[0][1]}`;
  const dx: number[] = [], m: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx[i] = pts[i + 1][0] - pts[i][0];
    m[i] = (pts[i + 1][1] - pts[i][1]) / (dx[i] || 1);
  }
  const t: number[] = [m[0]];
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
  t[n - 1] = m[n - 2];
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) {
      t[i] = 0;
      t[i + 1] = 0;
      continue;
    }
    const a = t[i] / m[i], b = t[i + 1] / m[i], s = a * a + b * b;
    if (s > 9) {
      const k = 3 / Math.sqrt(s);
      t[i] = k * a * m[i];
      t[i + 1] = k * b * m[i];
    }
  }
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[i + 1], h = dx[i] / 3;
    d += `C${x0 + h},${y0 + t[i] * h},${x1 - h},${y1 - t[i + 1] * h},${x1},${y1}`;
  }
  return d;
}

/** Tooltip positioned at an x/y inside the chart, flipped so it never spills past the edges. */
function ChartTip({ x, y, width, children }: { x: number; y: number; width: number; children: ReactNode }) {
  const right = x > width * 0.62;
  return (
    <div className="pointer-events-none absolute z-10 animate-in fade-in-0 zoom-in-95 duration-100"
      style={{ left: x, top: y, transform: `translate(${right ? 'calc(-100% - 10px)' : '10px'}, -50%)` }}>
      <div className="whitespace-nowrap rounded-lg bg-slate-900/95 px-2.5 py-1.5 text-xs text-white shadow-lg">{children}</div>
    </div>
  );
}

const fmtDay = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
};
const shortDay = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? iso.slice(5) : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
};

/** Daily sessions as a smoothed area with an average line and a hover crosshair. */
export function TrendChart({ points, height = 200 }: { points: { day: string; sessions: number }[]; height?: number }) {
  const [ref, w] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const gid = useId().replace(/:/g, '');
  const geo = useMemo(() => {
    if (!points.length || !w) return null;
    const pad = { l: 36, r: 12, t: 22, b: 26 };
    const ticks = niceTicks(Math.max(...points.map(p => p.sessions), 1));
    const top = ticks[ticks.length - 1];
    const iw = w - pad.l - pad.r, ih = height - pad.t - pad.b;
    const step = points.length > 1 ? iw / (points.length - 1) : 0;
    const x = (i: number) => (points.length > 1 ? pad.l + i * step : pad.l + iw / 2);
    const y = (v: number) => pad.t + ih * (1 - v / top);
    const pts = points.map((p, i) => [x(i), y(p.sessions)] as [number, number]);
    const line = monotonePath(pts);
    const area = `${line}L${pts[pts.length - 1][0]},${y(0)}L${pts[0][0]},${y(0)}Z`;
    const avg = points.reduce((a, p) => a + p.sessions, 0) / points.length;
    const labelEvery = Math.max(1, Math.ceil(points.length / Math.max(2, Math.floor(iw / 64))));
    return { pad, ticks, x, y, pts, line, area, avg, labelEvery, step };
  }, [points, w, height]);

  if (!points.length) return <EmptyChart text="No sessions in this period." />;

  const onMove = (e: MouseEvent<SVGRectElement>) => {
    if (!geo) return;
    const mx = e.clientX - e.currentTarget.getBoundingClientRect().left;
    const i = geo.step ? Math.floor(mx / geo.step) : 0;
    setHover(Math.max(0, Math.min(points.length - 1, i)));
  };

  return (
    <div ref={ref} className="relative w-full" style={{ height }}>
      {geo && (
        <svg width={w} height={height} role="img" aria-label="Sessions per day" className="block overflow-visible">
          <defs>
            <linearGradient id={`area-${gid}`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" style={{ stopColor: 'var(--chart-1)', stopOpacity: 0.28 }} />
              <stop offset="100%" style={{ stopColor: 'var(--chart-1)', stopOpacity: 0.02 }} />
            </linearGradient>
          </defs>
          {geo.ticks.map(t => (
            <g key={t}>
              <line x1={geo.pad.l} x2={w - geo.pad.r} y1={geo.y(t)} y2={geo.y(t)} style={{ stroke: GRID }} strokeDasharray={t ? '3 3' : undefined} />
              <text x={geo.pad.l - 8} y={geo.y(t) + 4} textAnchor="end" fontSize="11" style={{ fill: AXIS }}>{compact(t)}</text>
            </g>
          ))}
          {points.map((p, i) => i % geo.labelEvery === 0 && (
            <text key={p.day} x={geo.x(i)} y={height - 6} textAnchor="middle" fontSize="11" style={{ fill: AXIS }}>{shortDay(p.day)}</text>
          ))}
          <path d={geo.area} fill={`url(#area-${gid})`} className="animate-paint-in" />
          <path d={geo.line} fill="none" strokeWidth={2.25} strokeLinejoin="round" strokeLinecap="round" pathLength={1}
            className="animate-draw" style={{ stroke: 'var(--chart-1)', strokeDasharray: 1 }} />
          <line x1={geo.pad.l} x2={w - geo.pad.r} y1={geo.y(geo.avg)} y2={geo.y(geo.avg)} strokeDasharray="5 4" style={{ stroke: 'var(--chart-4)' }} strokeOpacity={0.8} />
          {points.length <= 45 && geo.pts.map(([px, py], i) => (
            <circle key={i} cx={px} cy={py} r={2.5} style={{ fill: 'white', stroke: 'var(--chart-1)' }} strokeWidth={1.5} className="animate-paint-in" />
          ))}
          {hover !== null && (
            <g>
              <line x1={geo.pts[hover][0]} x2={geo.pts[hover][0]} y1={geo.pad.t} y2={geo.y(0)} style={{ stroke: AXIS }} strokeOpacity={0.35} />
              <circle cx={geo.pts[hover][0]} cy={geo.pts[hover][1]} r={5} style={{ fill: 'var(--chart-1)', stroke: 'white' }} strokeWidth={2} />
            </g>
          )}
          <rect x={geo.pad.l - (geo.step / 2 || 0)} y={0} width={w - geo.pad.l - geo.pad.r + (geo.step || 0)} height={height} fill="transparent"
            onMouseMove={onMove} onMouseLeave={() => setHover(null)} />
        </svg>
      )}
      {geo && (
        <div className="pointer-events-none absolute -top-1 right-0 flex items-center gap-3 rounded-md bg-white/85 px-1.5 text-xs text-slate-500">
          <span className="flex items-center gap-1.5"><span className="h-0.5 w-3.5 rounded-full bg-sky-600" />Sessions</span>
          <span className="flex items-center gap-1.5"><span className="w-3.5 border-t-2 border-dashed border-chart-4" />Average {Math.round(geo.avg * 10) / 10}/day</span>
        </div>
      )}
      {geo && hover !== null && (
        <ChartTip x={geo.pts[hover][0]} y={geo.pts[hover][1]} width={w}>
          <div className="font-medium">{fmtDay(points[hover].day)}</div>
          <div className="text-slate-300"><span className="font-semibold tabular-nums text-white">{points[hover].sessions.toLocaleString()}</span> session{points[hover].sessions === 1 ? '' : 's'}</div>
        </ChartTip>
      )}
    </div>
  );
}

/** Donut with an animated draw-in; hovering a slice or legend row highlights it and shows it in the centre. */
export function Donut({ items, centerLabel }: { items: { label: string; value: number }[]; centerLabel?: string }) {
  const [ready, setReady] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const r = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(r);
  }, []);
  const total = items.reduce((a, b) => a + b.value, 0);
  if (!total) return <EmptyChart text="No data in this period." />;
  const r = 52;
  const c = 2 * Math.PI * r;
  const segs = items.reduce<{ it: { label: string; value: number }; i: number; len: number; off: number }[]>((list, it, i) => {
    const prev = list[i - 1];
    return [...list, { it, i, len: (it.value / total) * c, off: prev ? prev.off + prev.len : 0 }];
  }, []);
  const focus = hover !== null ? items[hover] : null;
  return (
    <div className="flex flex-wrap items-center gap-6">
      <svg viewBox="0 0 140 140" className="h-40 w-40 shrink-0" role="img" aria-label="Distribution">
        <circle cx="70" cy="70" r={r} fill="none" style={{ stroke: 'var(--color-slate-100)' }} strokeWidth="20" />
        {segs.map(({ it, i, len, off }) => (
          <circle key={it.label} cx="70" cy="70" r={r} fill="none" strokeWidth={hover === i ? 24 : 20} transform="rotate(-90 70 70)"
            onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}
            style={{
              stroke: PALETTE[i % PALETTE.length],
              strokeDasharray: ready ? `${Math.max(0, len - 1)} ${c}` : `0 ${c}`,
              strokeDashoffset: -off,
              opacity: hover === null || hover === i ? 1 : 0.35,
              transition: `stroke-dasharray 800ms cubic-bezier(.2,.7,.2,1) ${i * 60}ms, opacity 150ms, stroke-width 150ms`,
            }} />
        ))}
        <text x="70" y="68" textAnchor="middle" fontSize="20" fontWeight="600" style={{ fill: 'var(--color-slate-900)' }}>
          {(focus ? focus.value : total).toLocaleString()}
        </text>
        <text x="70" y="84" textAnchor="middle" fontSize="9" style={{ fill: AXIS }}>
          {focus ? `${Math.round((focus.value / total) * 100)}% · ${focus.label.slice(0, 18)}` : centerLabel || 'total'}
        </text>
      </svg>
      <ul className="min-w-40 flex-1 space-y-0.5 text-sm">
        {items.map((it, i) => (
          <li key={it.label} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}
            className={cn('flex cursor-default items-center justify-between gap-3 rounded-md px-1.5 py-1 transition-colors', hover === i && 'bg-slate-50')}>
            <span className="flex items-center gap-2 text-slate-700">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ background: PALETTE[i % PALETTE.length] }} />
              {it.label}
            </span>
            <span className="tabular-nums text-slate-900">
              {it.value.toLocaleString()} <span className="text-xs text-slate-500">({Math.round((it.value / total) * 100)}%)</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Grouped columns: one group per x label, one bar per series. Hover a group for every series' value. */
export function GroupedBars({ xs, series, height = 200, unit = '' }: {
  xs: string[]; series: { name: string; values: number[] }[]; height?: number; unit?: string;
}) {
  const [ref, w] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const [hidden, setHidden] = useState<string[]>([]);
  if (!xs.length || !series.length) return <EmptyChart text="No data in this period." />;
  const shown = series.filter(s => !hidden.includes(s.name));
  const pad = { l: 36, r: 8, t: 12, b: 24 };
  const ticks = niceTicks(Math.max(1, ...shown.flatMap(s => s.values)));
  const top = ticks[ticks.length - 1];
  const iw = Math.max(0, w - pad.l - pad.r), ih = height - pad.t - pad.b;
  const gw = iw / xs.length;
  const bw = Math.max(2, (gw * 0.78) / Math.max(1, shown.length));
  const y = (v: number) => pad.t + ih * (1 - v / top);
  const labelEvery = Math.max(1, Math.ceil(xs.length / Math.max(2, Math.floor(iw / 56))));
  const toggle = (n: string) => setHidden(h => (h.includes(n) ? h.filter(x => x !== n) : h.length + 1 < series.length ? [...h, n] : h));

  return (
    <div>
      <div ref={ref} className="relative w-full" style={{ height }}>
        {w > 0 && (
          <svg width={w} height={height} role="img" aria-label="Comparison chart" className="block">
            {ticks.map(t => (
              <g key={t}>
                <line x1={pad.l} x2={w - pad.r} y1={y(t)} y2={y(t)} style={{ stroke: GRID }} strokeDasharray={t ? '3 3' : undefined} />
                <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" fontSize="11" style={{ fill: AXIS }}>{compact(t)}</text>
              </g>
            ))}
            {xs.map((x, xi) => (
              <g key={`${x}-${xi}`} onMouseEnter={() => setHover(xi)} onMouseLeave={() => setHover(null)}>
                <rect x={pad.l + xi * gw} y={pad.t} width={gw} height={ih} rx={4}
                  style={{ fill: hover === xi ? 'var(--color-slate-100)' : 'transparent' }} />
                {shown.map(s => {
                  const si = series.indexOf(s);
                  const v = s.values[xi] ?? 0;
                  return (
                    <rect key={s.name} x={pad.l + xi * gw + gw * 0.11 + shown.indexOf(s) * bw} y={y(v)} width={Math.max(1, bw - 1.5)}
                      height={Math.max(0, y(0) - y(v))} rx={Math.min(3, bw / 3)} className="origin-bottom-box animate-grow-y"
                      style={{ fill: PALETTE[si % PALETTE.length], animationDelay: `${Math.min(xi * 18, 400)}ms` }} />
                  );
                })}
                {xi % labelEvery === 0 && <text x={pad.l + xi * gw + gw / 2} y={height - 6} textAnchor="middle" fontSize="11" style={{ fill: AXIS }}>{x}</text>}
              </g>
            ))}
          </svg>
        )}
        {hover !== null && w > 0 && (
          <ChartTip x={pad.l + hover * gw + gw / 2} y={pad.t + ih / 3} width={w}>
            <div className="mb-0.5 font-medium">{xs[hover]}</div>
            {shown.map(s => (
              <div key={s.name} className="flex items-center gap-1.5 text-slate-300">
                <span className="h-2 w-2 rounded-sm" style={{ background: PALETTE[series.indexOf(s) % PALETTE.length] }} />
                {s.name}
                <span className="ml-auto pl-3 font-semibold tabular-nums text-white">{(s.values[hover] ?? 0).toLocaleString()}{unit}</span>
              </div>
            ))}
          </ChartTip>
        )}
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5 text-xs text-slate-600">
        {series.map((s, i) => (
          <button key={s.name} onClick={() => toggle(s.name)} title={series.length > 1 ? 'Show or hide this series' : undefined}
            className={cn('flex items-center gap-1.5 rounded-full px-2 py-0.5 transition-colors hover:bg-slate-100', hidden.includes(s.name) && 'text-slate-400 line-through')}>
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: hidden.includes(s.name) ? 'var(--color-slate-300)' : PALETTE[i % PALETTE.length] }} />
            {s.name}
          </button>
        ))}
      </div>
    </div>
  );
}
