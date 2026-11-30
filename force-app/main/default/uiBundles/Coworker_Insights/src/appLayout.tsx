import { Suspense, useEffect, useState } from 'react';
import { NavLink, Outlet, Link, useLocation } from 'react-router';
import {
  LayoutDashboard, Sparkles, Share2, Database, MessageSquareText, HeartPulse, ListChecks, BookOpen, RefreshCw, Clock, Bot,
  GitCompare, FilePen, Trophy, Activity, Search, Tags, Timer, CornerDownRight, Users2, FileText, Coins, Target, BadgeCheck, Settings,
  ChevronDown, PanelLeftClose, PanelLeftOpen, Moon, Sun,
} from 'lucide-react';
import { useInsights, type RangeKey } from '@/lib/state';
import { useIsLoading, whenIdle } from '@/lib/loading';
import { cn } from '@/lib/utils';
import { useTheme } from '@/lib/theme';
import { Toaster, toast } from '@/components/ui/sonner';
import { FilterChip, UserPicker } from '@/components/insights/controls';
import { DateRangePicker, rangeText } from '@/components/insights/DateRangePicker';
import { PageSkeleton } from '@/components/insights/kit';

type NavItem = { to: string; label: string; icon: typeof Bot; end?: boolean };

const NAV: { group: string; items: NavItem[] }[] = [
  {
    group: 'Overview',
    items: [
      { to: '/', label: 'Value overview', icon: LayoutDashboard, end: true },
      { to: '/executive', label: 'Executive summary', icon: FileText },
      { to: '/value', label: 'Value by skill', icon: Timer },
      { to: '/usecases', label: 'Use-case KPIs', icon: Target },
      { to: '/usage', label: 'Credits & tokens', icon: Coins },
      { to: '/followup', label: 'Follow-through', icon: CornerDownRight },
      { to: '/compare', label: 'Compare', icon: GitCompare },
      { to: '/users', label: 'User leaderboard', icon: Trophy },
      { to: '/teams', label: 'Teams & agents', icon: Users2 },
    ],
  },
  {
    group: 'Usage',
    items: [
      { to: '/themes', label: 'Request themes', icon: Tags },
      { to: '/skills', label: 'Skills', icon: Sparkles },
      { to: '/delegation', label: 'Delegation', icon: Share2 },
      { to: '/reads', label: 'Read queries', icon: Database },
      { to: '/requests', label: 'Requests & actions', icon: MessageSquareText },
      { to: '/changes', label: 'Record changes', icon: FilePen },
    ],
  },
  {
    group: 'Experience',
    items: [
      { to: '/ease', label: 'Ease & struggle', icon: HeartPulse },
      { to: '/patterns', label: 'Patterns & reliability', icon: Activity },
      { to: '/quality', label: 'Answer quality', icon: BadgeCheck },
      { to: '/sessions', label: 'Session explorer', icon: ListChecks },
      { to: '/search', label: 'Conversation search', icon: Search },
    ],
  },
  { group: 'Reference', items: [{ to: '/kpis', label: 'KPI guide', icon: BookOpen }, { to: '/settings', label: 'Settings', icon: Settings }] },
];

const RANGES: { key: RangeKey; label: string }[] = [
  { key: '7', label: 'Last 7 days' },
  { key: '30', label: 'Last 30 days' },
  { key: '90', label: 'Last 90 days' },
  { key: '365', label: 'Last 12 months' },
  { key: 'all', label: 'All time' },
];

const COLLAPSED_KEY = 'coworkerInsights.navCollapsed';
const GROUPS_KEY = 'coworkerInsights.navGroupsClosed';

function readJson<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}

/** True only once `on` has stayed true for `ms`, so instant (cached) loads don't flash the progress bar. */
function useDelayed(on: boolean, ms = 160) {
  const [v, setV] = useState(false);
  useEffect(() => {
    if (!on) {
      setV(false);
      return;
    }
    const t = setTimeout(() => setV(true), ms);
    return () => clearTimeout(t);
  }, [on, ms]);
  return v;
}

const isActivePath = (pathname: string, it: NavItem) =>
  it.end ? pathname === it.to : pathname === it.to || pathname.startsWith(`${it.to}/`);

export default function AppLayout() {
  const { range, setRange, setCustomRange, user, setUser, knownUsers, refresh, filters } = useInsights();
  const users = Object.entries(knownUsers).sort((a, b) => a[1].localeCompare(b[1]));
  const location = useLocation();
  const busy = useDelayed(useIsLoading());
  const [theme, toggleTheme] = useTheme();
  const themeLabel = theme === 'dark' ? 'Switch back to the light theme' : 'Switch to the dark theme';
  const [collapsed, setCollapsed] = useState<boolean>(() => readJson(COLLAPSED_KEY, false));
  const [closedGroups, setClosedGroups] = useState<string[]>(() => readJson(GROUPS_KEY, []));

  const toggleCollapsed = () => setCollapsed(c => {
    localStorage.setItem(COLLAPSED_KEY, JSON.stringify(!c));
    return !c;
  });
  const toggleGroup = (g: string) => setClosedGroups(list => {
    const next = list.includes(g) ? list.filter(x => x !== g) : [...list, g];
    localStorage.setItem(GROUPS_KEY, JSON.stringify(next));
    return next;
  });

  // Arriving on a page (link, tile, back button) opens its sidebar group; the header can still close it afterwards.
  useEffect(() => {
    const g = NAV.find(gr => gr.items.some(it => isActivePath(location.pathname, it)))?.group;
    if (!g) return;
    setClosedGroups(list => {
      if (!list.includes(g)) return list;
      const next = list.filter(x => x !== g);
      localStorage.setItem(GROUPS_KEY, JSON.stringify(next));
      return next;
    });
  }, [location.pathname]);

  // New page: start at the top (unless the link targets an anchor such as #baselines).
  useEffect(() => {
    if (!location.hash) window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [location.pathname, location.hash]);

  // Already on Value by skill: scroll now (the page also scrolls itself when it opens with #baselines).
  const goToBaselines = () => {
    if (location.pathname !== '/value') return;
    document.getElementById('baselines')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const doRefresh = () => {
    const id = toast.loading('Refreshing figures from Data Cloud…');
    refresh();
    whenIdle().then(() => toast.success('Figures are up to date', { id, duration: 2500 }));
  };

  const userName = user ? knownUsers[user] || 'Selected user' : '';
  const rangeLabel = range === 'custom' ? rangeText(filters) : RANGES.find(r => r.key === range)?.label ?? '';

  return (
    <div className="flex min-h-screen bg-slate-50">
      <Toaster theme={theme} />
      <aside className={cn('sticky top-0 hidden h-screen shrink-0 flex-col border-r border-slate-200 bg-white transition-[width] duration-200 ease-out md:flex print:hidden',
        collapsed ? 'w-16' : 'w-60')}>
        <div className={cn('flex items-center gap-2 border-b border-slate-200 py-4', collapsed ? 'justify-center px-2' : 'px-5')}>
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-sky-700 to-sky-500 text-white shadow-sm"><Bot className="h-4.5 w-4.5" /></div>
          {!collapsed && (
            <div className="min-w-0 animate-in fade-in-0">
              <div className="truncate text-sm font-semibold text-slate-900">Coworker Insights</div>
              <div className="truncate text-xs text-slate-500">Adoption & business value</div>
            </div>
          )}
        </div>
        <nav className={cn('flex-1 space-y-3 overflow-y-auto py-3', collapsed ? 'px-2' : 'px-3')} aria-label="Dashboard pages">
          {NAV.map(g => {
            const open = collapsed || !closedGroups.includes(g.group);
            return (
              <div key={g.group}>
                {collapsed ? (
                  <div className="mx-2 mb-1.5 border-t border-slate-100 first:hidden" />
                ) : (
                  <button onClick={() => toggleGroup(g.group)} aria-expanded={open}
                    className="group flex w-full items-center justify-between rounded px-2 pb-1 text-xs font-semibold uppercase tracking-wider text-slate-400 transition-colors hover:text-slate-600">
                    {g.group}
                    <ChevronDown className={cn('h-3.5 w-3.5 transition-transform duration-200', !open && '-rotate-90')} />
                  </button>
                )}
                <div className={cn('grid transition-[grid-template-rows] duration-200 ease-out', open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]')}>
                  <ul className="space-y-0.5 overflow-hidden" inert={!open}>
                    {g.items.map(it => (
                      <li key={it.to}>
                        <NavLink to={it.to} end={Boolean(it.end)} title={collapsed ? it.label : undefined}
                          className={({ isActive }) => cn('relative flex items-center gap-2.5 rounded-md py-1.5 text-sm transition-colors',
                            collapsed ? 'justify-center px-0' : 'px-2',
                            isActive ? 'bg-sky-50 font-medium text-sky-800 before:absolute before:inset-y-1 before:left-0 before:w-0.5 before:rounded-full before:bg-sky-600'
                              : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900')}>
                          <it.icon className="h-4 w-4 shrink-0" />
                          {!collapsed && <span className="truncate">{it.label}</span>}
                        </NavLink>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            );
          })}
        </nav>
        <button onClick={toggleCollapsed} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className={cn('flex items-center gap-2 border-t border-slate-200 py-3 text-xs text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-800',
            collapsed ? 'justify-center' : 'px-5')}>
          {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <><PanelLeftClose className="h-4 w-4" /> Collapse</>}
        </button>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/90 backdrop-blur-md print:hidden">
          <div className="flex flex-wrap items-center gap-3 px-6 py-3">
            <nav className="flex gap-1 overflow-x-auto md:hidden">
              {NAV.flatMap(g => g.items).map(it => (
                <NavLink key={it.to} to={it.to} end={Boolean(it.end)}
                  className={({ isActive }) => cn('whitespace-nowrap rounded-md px-2 py-1 text-xs transition-colors', isActive ? 'bg-sky-50 text-sky-800' : 'text-slate-600')}>
                  {it.label}
                </NavLink>
              ))}
            </nav>
            <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden whitespace-nowrap text-xs text-slate-500" title="Agent: Coworker (Search Agent)">
              <span className="hidden 2xl:inline">Agent <span className="font-medium text-slate-800">Coworker (Search Agent)</span></span>
              <span className="hidden text-slate-300 2xl:inline">·</span>
              <span className="truncate tabular-nums">{filters.from} → {filters.to} (UTC)</span>
              {user && <FilterChip label={<span className="max-w-40 truncate">User: {userName}</span>} onClear={() => setUser('')} />}
            </div>
            <div className="ml-auto flex shrink-0 flex-wrap items-center gap-2">
              <DateRangePicker range={range} current={{ from: filters.from, to: filters.to }} onPreset={setRange} onCustom={setCustomRange} />
              <UserPicker value={user} onChange={setUser} users={users} />
              <Link to="/value#baselines" onClick={goToBaselines} title="Edit the org-wide, owner-approved time baselines"
                className="flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-sm text-slate-700 shadow-xs transition-colors hover:border-slate-300 hover:bg-slate-50">
                <Clock className="h-4 w-4" /> Baselines
              </Link>
              <button type="button" onClick={toggleTheme} aria-label={themeLabel} title={themeLabel} aria-pressed={theme === 'dark'}
                className="flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 shadow-xs transition-colors hover:border-slate-300 hover:bg-slate-50">
                {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>
              <button onClick={doRefresh} disabled={busy}
                className="flex h-8 items-center gap-1.5 rounded-md bg-sky-600 px-3 text-sm font-medium text-white shadow-sm transition-colors hover:bg-sky-700 active:bg-sky-800 disabled:opacity-80">
                <RefreshCw className={cn('h-4 w-4', busy && 'animate-spin')} /> {busy ? 'Loading…' : 'Refresh'}
              </button>
            </div>
          </div>
          <div aria-hidden className={cn('pointer-events-none absolute inset-x-0 bottom-0 h-0.5 overflow-hidden transition-opacity duration-300', busy ? 'opacity-100' : 'opacity-0')}>
            <div className="h-full w-1/3 animate-progress rounded-full bg-gradient-to-r from-sky-400 via-sky-600 to-sky-400" />
          </div>
          <span className="sr-only" role="status" aria-live="polite">{busy ? `Loading figures for ${rangeLabel}` : ''}</span>
        </header>
        <main className={cn('mx-auto max-w-[1440px] px-6 py-6 transition-opacity duration-300 print:max-w-none print:p-0', busy && 'opacity-70')} aria-busy={busy}>
          <Suspense fallback={<PageSkeleton />}>
            <div key={location.pathname} className="animate-page-in">
              <Outlet />
            </div>
          </Suspense>
        </main>
        <footer className="px-6 pb-6 text-xs text-slate-400 print:hidden">
          Live from Data Cloud Agentforce session traces. Exact aggregates only; no record-level data is exported.
        </footer>
      </div>
    </div>
  );
}
