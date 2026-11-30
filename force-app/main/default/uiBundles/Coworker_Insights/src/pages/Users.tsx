import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { ArrowDown, GitCompare, Filter, FilterX } from 'lucide-react';
import { useInsights, useView } from '@/lib/state';
import type { Row } from '@/api/insights';
import { easeTone } from '@/lib/metrics';
import { downloadCsv, fmtDate, fmtDec, fmtInt, fmtMs, fmtPct, num, rate, userName } from '@/lib/format';
import { Empty, ErrorBox, KpiTile, PageHeader, Panel, Pill, SectionErrors, PageSkeleton } from '@/components/insights/kit';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';

type SortKey = 'sessions' | 'active_days' | 'skill_runs' | 'queries' | 'writes' | 'ease' | 'p50_turn_ms';

const ease = (r: Row) => { const s = num(r.sessions); return s ? (s - (num(r.struggled) ?? 0)) / s : null; };

function SortHead({ k, sort, onSort, children, right = true }: {
  k: SortKey; sort: SortKey; onSort: (k: SortKey) => void; children: React.ReactNode; right?: boolean;
}) {
  return (
    <TableHead className={cn(right && 'text-right')} aria-sort={sort === k ? (k === 'p50_turn_ms' ? 'ascending' : 'descending') : undefined}>
      <button type="button" onClick={() => onSort(k)} title={`Rank by ${typeof children === 'string' ? children : 'this column'}`}
        className={cn('inline-flex items-center gap-0.5', sort === k ? 'font-semibold text-sky-800' : 'hover:text-slate-900')}>
        {children}{sort === k && <ArrowDown className="h-3 w-3" />}
      </button>
    </TableHead>
  );
}

export default function Users() {
  const { knownUsers, setUser, user: filterUser } = useInsights();
  const { data, error } = useView('compare');
  const [sort, setSort] = useState<SortKey>('sessions');
  const names = { ...knownUsers, ...(data?.userNames || {}) };
  const rows = useMemo(() => {
    const all = [...(data?.sections.user_scorecard || [])];
    const val = (r: Row) => (sort === 'ease' ? ease(r) : num(r[sort])) ?? -1;
    return all.sort((a, b) => (sort === 'p50_turn_ms' ? val(a) - val(b) : val(b) - val(a)));
  }, [data, sort]);

  if (error) return <ErrorBox message={error} />;
  if (!data) return <PageSkeleton tiles={4} />;
  const s = data.sections;
  const skillsBy = (u: string) => (s.user_skills || []).filter(r => String(r.uid) === u);
  const totalSessions = rows.reduce((a, r) => a + (num(r.sessions) ?? 0), 0);
  const top = rows[0];
  const power = rows.filter(r => (num(r.active_days) ?? 0) >= 5).length;
  const atRisk = rows.filter(r => { const e = ease(r); return e !== null && e < 0.5; }).length;

  return (
    <div className="space-y-6">
      <PageHeader title="User leaderboard" subtitle="Everyone who used Coworker in the period, with how much they get from it and where they struggle." />
      <SectionErrors errors={data.errors} />
      {filterUser && (
        <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-sky-200 bg-sky-50 px-4 py-2.5 text-sm text-sky-900">
          <Filter className="h-4 w-4 shrink-0" />
          <span>
            The whole dashboard is now filtered to <b>{userName(names, filterUser)}</b>. This leaderboard still lists everyone so you can compare;
            the other pages show only this user's activity.
          </span>
          <span className="ml-auto flex gap-3">
            <Link to="/" className="font-medium text-sky-700 hover:underline">Open their overview</Link>
            <button onClick={() => setUser('')} className="font-medium text-sky-700 hover:underline">Clear filter</button>
          </span>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile id={28} value={fmtInt(rows.length)} sub={`${fmtInt(totalSessions)} sessions in range`} />
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-[13px] font-medium text-slate-600">Most active user</div>
          <div className="mt-2 truncate text-lg font-semibold text-slate-900">{top ? userName(names, top.uid) : '—'}</div>
          <div className="mt-1 text-xs text-slate-500">{top ? `${fmtInt(num(top.sessions))} sessions · ${fmtInt(num(top.active_days))} active days` : ''}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-[13px] font-medium text-slate-600">Power users</div>
          <div className="mt-2 text-[28px] font-semibold tabular-nums text-slate-900">{fmtInt(power)}</div>
          <div className="mt-1 text-xs text-slate-500">Active on 5 or more days</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-[13px] font-medium text-slate-600">Users who may need help</div>
          <div className={cn('mt-2 text-[28px] font-semibold tabular-nums', atRisk ? 'text-rose-700' : 'text-slate-900')}>{fmtInt(atRisk)}</div>
          <div className="mt-1 text-xs text-slate-500">Ease Score under 50%</div>
        </div>
      </div>

      <Panel title="Leaderboard" kpiIds={[28]} right={<span className="text-xs text-slate-500">Click a column to rank by it</span>}
        onExport={() => downloadCsv('coworker-user-leaderboard.csv',
          ['User', 'Sessions', 'Active days', 'First seen', 'Last seen', 'Skill runs', 'Distinct skills', 'Read queries', 'Empty reads', 'Delegations', 'Write actions', 'Ease Score', 'Abandoned', 'Wait p50 (ms)'],
          rows.map(r => [userName(names, r.uid), num(r.sessions), num(r.active_days), String(r.first_seen ?? ''), String(r.last_seen ?? ''), num(r.skill_runs), skillsBy(String(r.uid)).length,
            num(r.queries), num(r.zero_q), num(r.delegations), num(r.writes), ease(r), num(r.abandoned), num(r.p50_turn_ms)]))}>
        {rows.length ? (
          <div className="overflow-x-auto">
            {/* The leaderboard ranks with its own header buttons, so the table's built-in sort is off (it would nest a second button). */}
            <Table sortable={false}>
              <TableHeader>
                <TableRow>
                  <TableHead>#</TableHead><TableHead>User</TableHead>
                  <SortHead k="sessions" sort={sort} onSort={setSort}>Sessions</SortHead><SortHead k="active_days" sort={sort} onSort={setSort}>Active days</SortHead><TableHead>Last seen</TableHead>
                  <SortHead k="skill_runs" sort={sort} onSort={setSort}>Skill runs</SortHead><TableHead>Top skill</TableHead><SortHead k="queries" sort={sort} onSort={setSort}>Reads</SortHead>
                  <TableHead className="text-right">Empty reads</TableHead><SortHead k="writes" sort={sort} onSort={setSort}>Writes</SortHead><SortHead k="ease" sort={sort} onSort={setSort}>Ease Score</SortHead><SortHead k="p50_turn_ms" sort={sort} onSort={setSort}>Wait p50</SortHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r, i) => {
                  const u = String(r.uid);
                  const e = ease(r);
                  const sk = skillsBy(u);
                  return (
                    <TableRow key={u} className={filterUser === u ? 'bg-sky-50/70' : undefined}>
                      <TableCell className="text-slate-400 tabular-nums">{i + 1}</TableCell>
                      <TableCell className="font-medium">{userName(names, u)}{filterUser === u && <span className="ml-2"><Pill tone="good">Filtered</Pill></span>}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtInt(num(r.sessions))}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtInt(num(r.active_days))}</TableCell>
                      <TableCell className="text-xs">{fmtDate(r.last_seen)}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtInt(num(r.skill_runs))} <span className="text-xs text-slate-400">({fmtPct(rate(num(r.skill_sessions), num(r.sessions)))})</span></TableCell>
                      <TableCell className="max-w-44 truncate text-xs">{sk[0] ? String(sk[0].skill).replace(/_/g, ' ') : '—'}{sk.length > 1 && <span className="text-slate-400"> +{sk.length - 1}</span>}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtInt(num(r.queries))}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtInt(num(r.zero_q))} <span className="text-xs text-slate-400">({fmtPct(rate(num(r.zero_q), num(r.queries)))})</span></TableCell>
                      <TableCell className="text-right tabular-nums">{fmtInt(num(r.writes))}</TableCell>
                      <TableCell className="text-right"><Pill tone={easeTone(e)}>{fmtPct(e)}</Pill></TableCell>
                      <TableCell className="text-right tabular-nums">{fmtMs(num(r.p50_turn_ms))}</TableCell>
                      <TableCell>
                        <div className="flex justify-end gap-1">
                          <Link to={`/compare?mode=users&a=${u}`} title="Compare this user" className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-sky-700"><GitCompare className="h-4 w-4" /></Link>
                          {filterUser === u ? (
                            <button onClick={() => setUser('')} title="Clear the dashboard user filter" aria-pressed="true"
                              className="rounded bg-sky-600 p-1 text-white hover:bg-sky-700"><FilterX className="h-4 w-4" /></button>
                          ) : (
                            <button onClick={() => setUser(u)} title="Filter the whole dashboard to this user" aria-pressed="false"
                              className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-sky-700"><Filter className="h-4 w-4" /></button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        ) : <Empty text="No Coworker users in this period." />}
        <div className="mt-2 text-xs text-slate-400">Turns per session across all users: {fmtDec(rate(rows.reduce((a, r) => a + (num(r.turns) ?? 0), 0), totalSessions))}.</div>
      </Panel>
    </div>
  );
}
