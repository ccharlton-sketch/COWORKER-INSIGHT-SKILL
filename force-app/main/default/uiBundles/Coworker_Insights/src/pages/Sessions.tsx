import { useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { Search as SearchIcon } from 'lucide-react';
import { toast } from 'sonner';
import { useInsights } from '@/lib/state';
import { downloadCsv, fmtDateTime, fmtInt, num, surfaceLabel } from '@/lib/format';
import {
  readSessionList, saveSessionList, sessionQuery, SESSION_COUNT_KEY, usePagedList, type SessionFilter, type SessionListState,
} from '@/lib/paging';
import { Empty, ErrorBox, PageHeader, Panel, Pill, SectionErrors, PageSkeleton } from '@/components/insights/kit';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, type SortState } from '@/components/ui/table';
import { Pager, savedPageSize } from '@/components/ui/pager';
import { cn } from '@/lib/utils';

const FILTERS: { key: SessionFilter; label: string }[] = [
  { key: 'all', label: 'All' }, { key: 'struggled', label: 'Struggled' }, { key: 'smooth', label: 'Smooth' },
  { key: 'skill', label: 'Used a skill' }, { key: 'delegated', label: 'Delegated' },
  { key: 'changed', label: 'Changed records' }, { key: 'failed', label: 'Failed actions' },
];

/** Table column index → server sort key. Columns not listed (user, surface, signals) are not sortable. */
const SORT_COLS: Record<number, string> = { 0: 'started', 3: 'turns', 4: 'actions', 5: 'skills', 6: 'delegations', 7: 'queries', 8: 'zero_q', 9: 'writes', 10: 'failed_actions' };
const COL_OF: Record<string, number> = Object.fromEntries(Object.entries(SORT_COLS).map(([c, k]) => [k, Number(c)]));

export default function Sessions() {
  const { knownUsers, filters } = useInsights();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const legacy = params.get('session');
  // A new period or user starts again at page 1.
  const scope = `${filters.from}|${filters.to}|${filters.user}`;
  const [list, setList] = useState<SessionListState>(() => {
    const s = readSessionList(savedPageSize());
    const fresh = s.scope !== scope ? { ...s, page: 0 } : s;
    return params.get('struggled') ? { ...fresh, filter: 'struggled', page: 0 } : fresh;
  });
  const update = (patch: Partial<SessionListState>) => setList(s => ({ ...s, page: 0, ...patch }));
  useEffect(() => saveSessionList({ ...list, scope }), [list, scope]);
  const lastScope = useRef(scope);
  useEffect(() => {
    if (lastScope.current !== scope) {
      lastScope.current = scope;
      setList(s => ({ ...s, page: 0 }));
    }
  }, [scope]);

  const query = useMemo(() => sessionQuery(list), [list.filter, list.sort, list.dir]); // eslint-disable-line react-hooks/exhaustive-deps
  const paged = usePagedList('sessions', 'sessions', query, list.page, list.pageSize, []);
  const { rows, data, info, counts, loading, error } = paged;
  const total = counts ? Number(counts[SESSION_COUNT_KEY[list.filter]] ?? 0) : null;
  // Fewer rows than before (new data or a narrower filter): stay within the last page.
  useEffect(() => {
    if (total !== null && list.page > 0 && list.page * list.pageSize >= total) {
      setList(s => ({ ...s, page: Math.max(0, Math.ceil(total / s.pageSize) - 1) }));
    }
  }, [total, list.page, list.pageSize]);
  // Always report the active server sort (the default is Started, newest first), so clicking Started can switch to oldest first.
  const sort: SortState = { col: COL_OF[list.sort] ?? 0, dir: list.dir };

  if (legacy) return <Navigate to={`/sessions/${legacy}`} replace />;
  if (error && !data) return <ErrorBox message={error} />;
  if (!data) return <PageSkeleton tiles={4} />;

  const onSort = (s: SortState) => update(s ? { sort: SORT_COLS[s.col] ?? 'started', dir: s.dir } : { sort: 'started', dir: 'desc' });
  const exportAll = async () => {
    const id = toast.loading('Preparing the CSV…');
    try {
      const all = await paged.fetchAll(5000, n => toast.loading(`Reading sessions… ${fmtInt(n)}`, { id }));
      downloadCsv('coworker-sessions.csv', ['Started (UTC)', 'User', 'Surface', 'Turns', 'Actions', 'Skills', 'Delegations', 'Reads', 'Empty reads', 'Changes', 'Failed actions', 'Struggled', 'Session'],
        all.map(r => [String(r.started ?? ''), knownUsers[String(r.uid)] || String(r.uid ?? ''), surfaceLabel(String(r.channel ?? 'NOT_SET')), num(r.turns), num(r.actions), num(r.skills),
          num(r.delegations), num(r.queries), num(r.zero_q), num(r.writes), num(r.failed_actions), num(r.struggled) === 1 ? 'Yes' : 'No', String(r.sid)]));
      toast.dismiss(id);
    } catch (e) {
      toast.error(`Export failed: ${(e as Error).message}`, { id });
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Session explorer" subtitle="Every Coworker session in the period with the signals behind every KPI, read from Data Cloud one page at a time. Click a session to read the full conversation, every action and every record change."
        right={<button onClick={() => nav('/search')} className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-sm text-slate-700 hover:bg-slate-50"><SearchIcon className="h-4 w-4" /> Search conversations</button>} />
      <SectionErrors errors={data.errors} />
      <Panel title={total !== null ? `${fmtInt(total)} ${list.filter === 'all' ? '' : `${FILTERS.find(f => f.key === list.filter)?.label.toLowerCase()} `}session${total === 1 ? '' : 's'}${list.filter === 'all' ? '' : ` of ${fmtInt(Number(counts?.n_all ?? 0))}`}` : 'Sessions'}
        kpiIds={[18, 20]} onExport={exportAll}
        right={
          <div className="flex flex-wrap gap-1">
            {FILTERS.map(f => {
              const n = counts ? Number(counts[SESSION_COUNT_KEY[f.key]] ?? 0) : undefined;
              return (
                <button key={f.key} onClick={() => update({ filter: f.key })} aria-pressed={list.filter === f.key}
                  className={cn('inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs transition-colors', list.filter === f.key ? 'bg-sky-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200')}>
                  {f.label}
                  {n !== undefined && <span className={cn('rounded-full px-1.5 text-xs tabular-nums', list.filter === f.key ? 'bg-white/20' : 'bg-white text-slate-500')}>{fmtInt(n)}</span>}
                </button>
              );
            })}
          </div>
        }>
        {rows.length ? (
          <div className={cn('transition-opacity duration-200', loading && 'opacity-60')} aria-busy={loading}>
            <Table paginate={false} maxHeight={list.pageSize <= 25 ? null : "70vh"} sort={sort} onSortChange={onSort} sortableColumns={Object.keys(SORT_COLS).map(Number)} aria-label="Sessions">
              <TableHeader>
                <TableRow>
                  <TableHead>Started</TableHead><TableHead>User</TableHead><TableHead>Surface</TableHead>
                  <TableHead className="text-right">Turns</TableHead><TableHead className="text-right">Actions</TableHead>
                  <TableHead className="text-right">Skills</TableHead><TableHead className="text-right">Delegations</TableHead>
                  <TableHead className="text-right">Reads</TableHead><TableHead className="text-right">Empty</TableHead>
                  <TableHead className="text-right">Changes</TableHead><TableHead className="text-right">Failed</TableHead>
                  <TableHead>Signals</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map(r => (
                  <TableRow key={String(r.sid)} onClick={() => nav(`/sessions/${String(r.sid)}`)} className="cursor-pointer hover:bg-sky-50/60">
                    <TableCell className="whitespace-nowrap text-xs">{fmtDateTime(r.started)}</TableCell>
                    <TableCell className="text-sm">{knownUsers[String(r.uid)] || String(r.uid ?? '—')}</TableCell>
                    <TableCell className="text-xs">{surfaceLabel(String(r.channel ?? 'NOT_SET'))}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtInt(num(r.turns))}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtInt(num(r.actions))}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtInt(num(r.skills))}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtInt(num(r.delegations))}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtInt(num(r.queries))}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtInt(num(r.zero_q))}</TableCell>
                    <TableCell className="text-right tabular-nums">{(num(r.writes) ?? 0) > 0 ? <span title={`${fmtInt(num(r.writes_ok))} completed`}>{fmtInt(num(r.writes))}<span className="text-xs text-emerald-700"> ({fmtInt(num(r.writes_ok))}✓)</span></span> : '0'}</TableCell>
                    <TableCell className={cn('text-right tabular-nums', (num(r.failed_actions) ?? 0) > 0 && 'text-rose-700')}>{fmtInt(num(r.failed_actions))}</TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        {num(r.struggled) === 0 && <Pill tone="good">Smooth</Pill>}
                        {num(r.abandoned) === 1 && <Pill tone="bad">Abandoned</Pill>}
                        {num(r.blocked) === 1 && <Pill tone="bad">Blocked</Pill>}
                        {num(r.recovery) === 1 && <Pill tone="warn">Recovery reply</Pill>}
                        {(num(r.retries) ?? 0) > 0 && <Pill tone="warn">Repeated ×{fmtInt(num(r.retries))}</Pill>}
                        {(num(r.zero_q) ?? 0) > 0 && <Pill tone="warn">Empty read</Pill>}
                        {(num(r.writes) ?? 0) > 0 && <Pill>Changes</Pill>}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : <Empty text={loading ? 'Loading sessions…' : 'No sessions match this filter.'} />}
        {(rows.length > 0 || list.page > 0) && (
          <Pager page={list.page} pageSize={list.pageSize} total={total} hasMore={info?.hasMore} loading={loading} noun="sessions"
            onPage={p => setList(s => ({ ...s, page: Math.max(0, p) }))} onPageSize={n => update({ pageSize: n })} onPrefetch={paged.prefetch} />
        )}
      </Panel>
    </div>
  );
}
