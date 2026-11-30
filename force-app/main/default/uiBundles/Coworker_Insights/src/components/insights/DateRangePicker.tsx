import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { CalendarRange, Check, ChevronsUpDown } from 'lucide-react';
import type { DateRange as DayRange } from 'react-day-picker';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import type { DateRange, RangeKey } from '@/lib/state';

const Calendar = lazy(() => import('./RangeCalendar'));

/** Earliest day the dashboard reads ("All time" starts here too). */
const MIN_DAY = '2020-01-01';
const ISO = /^\d{4}-\d{2}-\d{2}$/;

// The dashboard works in UTC days; the calendar works in local Date objects. Convert by calendar fields only.
const pad = (n: number) => String(n).padStart(2, '0');
const toIso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromIso = (s: string) => new Date(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
const utcIso = (d: Date) => d.toISOString().slice(0, 10);
const utcToday = () => utcIso(new Date());
/** First of the two visible months: the start month, or the month before when the range sits in one month. */
const viewMonth = (r: DateRange) => {
  const f = fromIso(r.from), t = fromIso(r.to);
  const same = f.getFullYear() === t.getFullYear() && f.getMonth() === t.getMonth();
  return same ? new Date(t.getFullYear(), t.getMonth() - 1, 1) : new Date(f.getFullYear(), f.getMonth(), 1);
};
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000) + 1;

const fmt = (iso: string, withYear: boolean) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(withYear ? { year: 'numeric' } : {}), timeZone: 'UTC' });
export function rangeText(r: DateRange) {
  const sameYear = r.from.slice(0, 4) === r.to.slice(0, 4);
  if (r.from === r.to) return fmt(r.from, true);
  return `${fmt(r.from, !sameYear)} – ${fmt(r.to, true)}`;
}

const ROLLING: { key: Exclude<RangeKey, 'custom'>; label: string }[] = [
  { key: '7', label: 'Last 7 days' },
  { key: '30', label: 'Last 30 days' },
  { key: '90', label: 'Last 90 days' },
  { key: '365', label: 'Last 12 months' },
  { key: 'all', label: 'All time' },
];

/** Calendar-aligned periods (UTC), applied as a custom range. */
function calendarPresets(): { label: string; range: DateRange }[] {
  const t = utcToday();
  const y = Number(t.slice(0, 4)), m = Number(t.slice(5, 7)) - 1;
  const first = (yy: number, mm: number) => utcIso(new Date(Date.UTC(yy, mm, 1)));
  const lastOf = (yy: number, mm: number) => utcIso(new Date(Date.UTC(yy, mm + 1, 0)));
  const q = Math.floor(m / 3) * 3;
  return [
    { label: 'This month', range: { from: first(y, m), to: t } },
    { label: 'Last month', range: { from: first(y, m - 1), to: lastOf(y, m - 1) } },
    { label: 'Quarter to date', range: { from: first(y, q), to: t } },
    { label: 'Last quarter', range: { from: first(y, q - 3), to: lastOf(y, q - 1) } },
    { label: 'Year to date', range: { from: first(y, 0), to: t } },
    { label: 'Last year', range: { from: first(y - 1, 0), to: lastOf(y - 1, 11) } },
  ];
}

/**
 * Header period picker: rolling presets, calendar presets and a custom range chosen on a two-month calendar or typed.
 * Rolling presets keep moving with today; anything else is saved as a fixed custom range.
 */
export function DateRangePicker({ range, current, onPreset, onCustom }: {
  range: RangeKey; current: DateRange; onPreset: (r: Exclude<RangeKey, 'custom'>) => void; onCustom: (r: DateRange) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<DateRange>(current);
  const [typed, setTyped] = useState<DateRange>(current);
  const [picking, setPicking] = useState<DayRange | undefined>();
  const [month, setMonth] = useState<Date>(() => viewMonth(current));
  /** First day of a range being picked on the calendar (null = the next click starts a new range). */
  const [anchor, setAnchor] = useState<string | null>(null);
  // Recomputed each time the picker opens, so "This month" stays right across midnight.
  const cal = useMemo(() => calendarPresets(), [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const today = utcToday();

  useEffect(() => {
    if (open) {
      setDraft(current);
      setTyped(current);
      setPicking({ from: fromIso(current.from), to: fromIso(current.to) });
      setMonth(viewMonth(current));
      setAnchor(null);
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const matched = range === 'custom' ? cal.find(p => p.range.from === current.from && p.range.to === current.to) : undefined;
  const label = range === 'custom' ? (matched?.label ?? rangeText(current)) : ROLLING.find(r => r.key === range)?.label ?? '';

  const problem = !ISO.test(draft.from) || !ISO.test(draft.to) ? 'Pick a start and an end day.'
    : draft.from > draft.to ? 'The start day is after the end day.'
      : draft.to > today ? 'The end day is in the future.'
        : draft.from < MIN_DAY ? 'Choose a start day on or after 1 Jan 2020.' : '';
  const days = problem ? 0 : daysBetween(draft.from, draft.to);

  const pickPreset = (k: Exclude<RangeKey, 'custom'>) => { onPreset(k); setOpen(false); };
  const pickCal = (r: DateRange) => { onCustom(r); setOpen(false); };
  const apply = () => { if (!problem) { onCustom(draft); setOpen(false); } };
  const setTypedField = (k: keyof DateRange, v: string) => {
    const next = { ...typed, [k]: v };
    setTyped(next);
    setAnchor(null);
    if (ISO.test(v)) {
      setDraft(d => ({ ...d, [k]: v }));
      const r = { ...draft, [k]: v };
      if (ISO.test(r.from) && ISO.test(r.to) && r.from <= r.to) {
        setPicking({ from: fromIso(r.from), to: fromIso(r.to) });
        setMonth(viewMonth(r));
      }
    }
  };
  // First click starts a new range on that day; the second click ends it (either order).
  const onCalendar = (_r: DayRange | undefined, day: Date) => {
    const d = toIso(day);
    const next = anchor === null ? { from: d, to: d } : d < anchor ? { from: d, to: anchor } : { from: anchor, to: d };
    setAnchor(anchor === null ? d : null);
    setPicking({ from: fromIso(next.from), to: fromIso(next.to) });
    setDraft(next);
    setTyped(next);
  };

  const item = 'flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-sm transition-colors';
  const inputCls = 'mt-1 h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-sm tabular-nums text-slate-800 shadow-xs focus-visible:border-sky-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/30';

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button aria-label={`Date range: ${label}`} title={`${current.from} → ${current.to} (UTC)`}
          className={cn('flex h-8 max-w-64 items-center gap-1.5 rounded-md border px-2.5 text-sm shadow-xs transition-colors',
            range === 'custom' ? 'border-sky-300 bg-sky-50 font-medium text-sky-900 hover:border-sky-400' : 'border-slate-200 bg-white text-slate-800 hover:border-slate-300')}>
          <CalendarRange className="h-4 w-4 shrink-0 text-slate-500" />
          <span className="truncate">{label}</span>
          <ChevronsUpDown className="ml-auto h-3.5 w-3.5 shrink-0 text-slate-400" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-auto max-w-[calc(100vw-1rem)] p-0">
        <div className="flex flex-col sm:flex-row">
          <div className="border-b border-slate-100 p-2 sm:w-44 sm:border-r sm:border-b-0">
            <div className="px-2.5 pb-1 pt-1 text-xs font-semibold uppercase tracking-wider text-slate-400">Rolling</div>
            {ROLLING.map(r => (
              <button key={r.key} type="button" onClick={() => pickPreset(r.key)}
                className={cn(item, range === r.key ? 'bg-sky-50 font-medium text-sky-900' : 'text-slate-700 hover:bg-slate-100')}>
                {r.label}{range === r.key && <Check className="h-4 w-4 text-sky-700" />}
              </button>
            ))}
            <div className="mt-2 px-2.5 pb-1 text-xs font-semibold uppercase tracking-wider text-slate-400">Calendar</div>
            {cal.map(p => {
              const on = matched?.label === p.label;
              return (
                <button key={p.label} type="button" onClick={() => pickCal(p.range)} title={rangeText(p.range)}
                  className={cn(item, on ? 'bg-sky-50 font-medium text-sky-900' : 'text-slate-700 hover:bg-slate-100')}>
                  {p.label}{on && <Check className="h-4 w-4 text-sky-700" />}
                </button>
              );
            })}
          </div>
          <div className="p-3">
            <div className="text-sm font-medium text-slate-900">Custom range</div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <label className="text-xs text-slate-500">From
                <input type="date" className={inputCls} value={typed.from} min={MIN_DAY} max={today} onChange={e => setTypedField('from', e.target.value)} aria-label="From" />
              </label>
              <label className="text-xs text-slate-500">To
                <input type="date" className={inputCls} value={typed.to} min={MIN_DAY} max={today} onChange={e => setTypedField('to', e.target.value)} aria-label="To" />
              </label>
            </div>
            <Suspense fallback={<div className="mt-2 h-72 w-[34rem] max-w-full animate-shimmer rounded-md bg-linear-to-r from-slate-100 via-slate-200/70 to-slate-100 bg-size-[200%_100%]" />}>
              <Calendar mode="range" numberOfMonths={2} selected={picking} onSelect={onCalendar}
                month={month} onMonthChange={setMonth}
                disabled={[{ after: fromIso(today) }, { before: fromIso(MIN_DAY) }]}
                startMonth={fromIso(MIN_DAY)} endMonth={fromIso(today)} captionLayout="dropdown"
                className="mt-2 p-0 [--cell-size:--spacing(8)] **:data-[range-middle=true]:bg-sky-50 **:data-[range-middle=true]:text-sky-900" />
            </Suspense>
            <div className="mt-3 flex items-center justify-between gap-3 border-t border-slate-100 pt-3">
              <span className={cn('text-xs', problem ? 'text-rose-700' : 'text-slate-500')} aria-live="polite">
                {problem || <><span className="font-medium tabular-nums text-slate-800">{days.toLocaleString()}</span> day{days === 1 ? '' : 's'} · {rangeText(draft)} (UTC)</>}
              </span>
              <div className="flex shrink-0 gap-2">
                <button type="button" onClick={() => setOpen(false)}
                  className="h-8 rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-700 transition-colors hover:bg-slate-50">Cancel</button>
                <button type="button" onClick={apply} disabled={Boolean(problem)}
                  className="h-8 rounded-md bg-sky-600 px-3 text-sm font-medium text-white shadow-sm transition-colors hover:bg-sky-700 disabled:opacity-50">Apply</button>
              </div>
            </div>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
