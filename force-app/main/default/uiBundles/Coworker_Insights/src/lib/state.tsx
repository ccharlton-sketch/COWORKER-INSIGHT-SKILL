import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { loadView, pageKey, type Filters, type View, type ViewResult } from '@/api/insights';
import { trackLoad } from '@/lib/loading';

export type RangeKey = '7' | '30' | '90' | '365' | 'all' | 'custom';

/** An explicit period (inclusive UTC days, yyyy-MM-dd). */
export interface DateRange { from: string; to: string }

export interface Baseline {
  minutesPerSkillRun: number | null;
  minutesPerSession: number | null;
}

interface InsightsState {
  range: RangeKey;
  setRange: (r: RangeKey) => void;
  /** The custom period, used when range is 'custom'. */
  customRange: DateRange | null;
  setCustomRange: (r: DateRange) => void;
  user: string;
  setUser: (u: string) => void;
  filters: Filters;
  refreshToken: number;
  refresh: () => void;
  baseline: Baseline;
  setBaseline: (b: Baseline) => void;
  knownUsers: Record<string, string>;
  addUsers: (u: Record<string, string>) => void;
}

const Ctx = createContext<InsightsState | null>(null);

function isoDay(d: Date) {
  return d.toISOString().slice(0, 10);
}

export function rangeToDates(range: RangeKey): { from: string; to: string } {
  const to = new Date();
  if (range === 'all') return { from: '2020-01-01', to: isoDay(to) };
  if (range === 'custom') return rangeToDates('30');
  const from = new Date(to.getTime() - (Number(range) - 1) * 86400000);
  return { from: isoDay(from), to: isoDay(to) };
}

const BASELINE_KEY = 'coworkerInsights.baseline';
const RANGE_KEY = 'coworkerInsights.range';
const CUSTOM_KEY = 'coworkerInsights.customRange';
const ISO = /^\d{4}-\d{2}-\d{2}$/;

function readCustom(): DateRange | null {
  try {
    const v = JSON.parse(localStorage.getItem(CUSTOM_KEY) || 'null') as DateRange | null;
    return v && ISO.test(v.from) && ISO.test(v.to) && v.from <= v.to ? v : null;
  } catch {
    return null;
  }
}

export function InsightsProvider({ children }: { children: ReactNode }) {
  const [customRange, setCustomState] = useState<DateRange | null>(readCustom);
  const [range, setRangeState] = useState<RangeKey>(() => {
    const r = (localStorage.getItem(RANGE_KEY) as RangeKey) || '90';
    return r === 'custom' && !readCustom() ? '90' : r;
  });
  const [user, setUser] = useState('');
  const [refreshToken, setRefreshToken] = useState(0);
  const [knownUsers, setKnownUsers] = useState<Record<string, string>>({});
  const [baseline, setBaselineState] = useState<Baseline>(() => {
    try {
      return { minutesPerSkillRun: null, minutesPerSession: null, ...JSON.parse(localStorage.getItem(BASELINE_KEY) || '{}') };
    } catch {
      return { minutesPerSkillRun: null, minutesPerSession: null };
    }
  });

  const setRange = (r: RangeKey) => {
    localStorage.setItem(RANGE_KEY, r);
    setRangeState(r);
  };
  const setCustomRange = (r: DateRange) => {
    localStorage.setItem(CUSTOM_KEY, JSON.stringify(r));
    localStorage.setItem(RANGE_KEY, 'custom');
    setCustomState(r);
    setRangeState('custom');
  };
  const setBaseline = (b: Baseline) => {
    localStorage.setItem(BASELINE_KEY, JSON.stringify(b));
    setBaselineState(b);
  };
  const addUsers = useCallback((u: Record<string, string>) => {
    setKnownUsers(prev => {
      const missing = Object.keys(u).some(k => !(k in prev));
      return missing ? { ...prev, ...u } : prev;
    });
  }, []);

  const filters = useMemo<Filters>(() => ({
    ...(range === 'custom' && customRange ? customRange : rangeToDates(range)), user,
  }), [range, customRange, user]);

  const value: InsightsState = {
    range, setRange, customRange, setCustomRange, user, setUser, filters, refreshToken,
    refresh: () => setRefreshToken(t => t + 1),
    baseline, setBaseline, knownUsers, addUsers,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useInsights() {
  const c = useContext(Ctx);
  if (!c) throw new Error('InsightsProvider missing');
  return c;
}

export interface ViewState {
  data: ViewResult | null;
  loading: boolean;
  error: string | null;
}

/** Loads one dashboard view for the current filters (cached per filter set). */
export function useView(view: View): ViewState {
  const { filters } = useInsights();
  return useViewWith(view, filters);
}

/** The period immediately before the current filter period, with the same length. Null for "All time". */
export function previousPeriod(f: Filters, range: RangeKey): Filters | null {
  if (range === 'all') return null;
  const from = new Date(`${f.from}T00:00:00Z`);
  const to = new Date(`${f.to}T00:00:00Z`);
  const days = Math.round((to.getTime() - from.getTime()) / 86400000) + 1;
  const pTo = new Date(from.getTime() - 86400000);
  const pFrom = new Date(pTo.getTime() - (days - 1) * 86400000);
  return { ...f, from: isoDay(pFrom), to: isoDay(pTo) };
}

/** Loads one view for explicit filters (period comparison, session timeline). Pass null to skip loading. */
export function useViewWith(view: View, filters: Filters | null): ViewState {
  const { refreshToken, addUsers } = useInsights();
  const enabled = filters !== null;
  const f = filters ?? { from: '', to: '', user: '' };
  const [state, setState] = useState<ViewState>({ data: null, loading: true, error: null });
  const [lastToken, setLastToken] = useState(refreshToken);

  useEffect(() => {
    let alive = true;
    if (!enabled) {
      setState({ data: null, loading: false, error: null });
      return;
    }
    const force = refreshToken !== lastToken;
    if (force) setLastToken(refreshToken);
    setState(s => ({ data: s.data, loading: true, error: null }));
    trackLoad(loadView(view, f, force))
      .then(d => {
        if (!alive) return;
        addUsers(d.userNames || {});
        setState({ data: d, loading: false, error: null });
      })
      .catch((e: Error) => alive && setState({ data: null, loading: false, error: e.message }));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, enabled, f.from, f.to, f.user, f.session, f.q, f.window, pageKey(f.page), refreshToken]);

  return state;
}
