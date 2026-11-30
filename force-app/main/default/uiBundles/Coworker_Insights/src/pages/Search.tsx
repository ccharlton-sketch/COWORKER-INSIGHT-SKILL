import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Search as SearchIcon, Lock, Loader2 } from 'lucide-react';
import { useInsights, useViewWith } from '@/lib/state';
import { actionLabel, fmtDateTime, fmtInt, num, str, userName } from '@/lib/format';
import { Empty, ErrorBox, KpiInfo, PageHeader, Pill, TileGridSkeleton } from '@/components/insights/kit';
import { Pager, savedPageSize } from '@/components/ui/pager';

function highlight(text: string, q: string): ReactNode {
  if (!q) return text;
  const lower = text.toLowerCase();
  const out: ReactNode[] = [];
  let at = 0;
  let k = 0;
  for (let i = lower.indexOf(q); i >= 0; i = lower.indexOf(q, at)) {
    out.push(text.slice(at, i));
    out.push(<mark key={k++} className="rounded bg-amber-100 px-0.5 text-slate-900">{text.slice(i, i + q.length)}</mark>);
    at = i + q.length;
  }
  out.push(text.slice(at));
  return out;
}

const EXAMPLES = ['wallboard', 'escalated', 'queue', 'not enabled', 'opportunity', 'milestone'];

export default function SearchPage() {
  const { filters, knownUsers, refresh } = useInsights();
  const [params, setParams] = useSearchParams();
  const q = (params.get('q') || '').trim().toLowerCase();
  const [input, setInput] = useState(q);
  const valid = /^[\p{L}\p{N} ._:@#-]{2,60}$/u.test(q);
  const { data, error, loading } = useViewWith('search', valid ? { ...filters, user: filters.user, q } : null);
  const [ranAt, setRanAt] = useState<Date | null>(null);
  const [hint, setHint] = useState('');
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(() => Math.min(savedPageSize(), 25));
  useEffect(() => setPage(0), [data]);
  useEffect(() => { if (data) setRanAt(new Date()); }, [data]);
  useEffect(() => { setInput(q); }, [q]);

  // Searching the term already on screen re-runs it against the org (fresh results) instead of silently doing nothing.
  const run = (term: string) => {
    const t = term.trim();
    setHint('');
    if (!t) { setHint('Type at least 2 characters to search.'); return; }
    if (t.toLowerCase() === q) { refresh(); return; }
    setParams({ q: t });
  };

  const grouped = useMemo(() => {
    const m = new Map<string, { sid: string; started: unknown; uid: unknown; kinds: { kind: string; hits: number; snippet: string }[] }>();
    for (const r of data?.sections.search_hits || []) {
      const sid = String(r.sid);
      const g = m.get(sid) || { sid, started: r.started as unknown, uid: r.uid as unknown, kinds: [] as { kind: string; hits: number; snippet: string }[] };
      g.kinds.push({ kind: String(r.kind), hits: num(r.hits) ?? 0, snippet: str(r.snippet) });
      m.set(sid, g);
    }
    return [...m.values()].sort((a, b) => String(b.started).localeCompare(String(a.started)));
  }, [data]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    run(input);
  };
  const names = { ...knownUsers, ...(data?.userNames || {}) };

  return (
    <div className="space-y-6">
      <PageHeader title="Conversation search" subtitle="Find every Coworker session where a word appears in Coworker’s replies or in what it ran: queries, skills, search terms and delegation requests."
        right={<KpiInfo id={40} />} />
      <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-72 flex-1">
          <SearchIcon className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
          <input value={input} onChange={e => setInput(e.target.value)} placeholder="e.g. wallboard, escalated, queue…" aria-label="Search conversations"
            className="h-9 w-full rounded-md border border-slate-200 bg-white pl-8 pr-3 text-sm text-slate-800" />
        </div>
        <button type="submit" disabled={loading && valid} className="flex h-9 items-center gap-1.5 rounded-md bg-sky-600 px-4 text-sm font-medium text-white hover:bg-sky-700 disabled:cursor-wait disabled:bg-sky-400">
          {loading && valid ? <><Loader2 className="h-4 w-4 animate-spin" /> Searching…</> : 'Search'}
        </button>
        <div className="flex flex-wrap gap-1">
          {EXAMPLES.map(x => <button type="button" key={x} aria-pressed={q === x} title={q === x ? 'Search again' : `Search for “${x}”`} onClick={() => { setInput(x); run(x); }}
            className={q === x ? 'rounded-full bg-sky-600 px-2 py-0.5 text-xs font-medium text-white hover:bg-sky-700' : 'rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600 hover:bg-slate-200'}>{x}</button>)}
        </div>
      </form>
      {hint && <div className="text-sm text-rose-700">{hint}</div>}
      {q && !valid && <div className="text-sm text-rose-700">Use 2–60 letters, numbers, spaces or . _ - : @ #.</div>}
      {error && <ErrorBox message={error} />}
      {valid && !data && loading && <TileGridSkeleton n={3} />}
      {data && !data.contentAccess && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <Lock className="h-4 w-4" /> Matching sessions are listed, but text snippets need the Coworker Insights - Conversation Content permission set.
        </div>
      )}
      {data && (grouped.length ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
            <span>{fmtInt(grouped.length)} session{grouped.length === 1 ? '' : 's'} mention “{q}” ({filters.from} → {filters.to}).</span>
            <SearchStatus loading={loading} ranAt={ranAt} />
          </div>
          {grouped.slice(page * size, (page + 1) * size).map(g => (
            <Link key={g.sid} to={`/sessions/${g.sid}`} className="block rounded-xl border border-slate-200 bg-white p-4 shadow-sm hover:border-sky-300">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span className="font-medium text-slate-800">{fmtDateTime(g.started)}</span><span>·</span><span>{userName(names, g.uid)}</span>
                <div className="ml-auto flex flex-wrap gap-1">{g.kinds.map(k => <Pill key={k.kind}>{k.kind === 'Coworker reply' ? 'Reply' : actionLabel(k.kind)} ×{k.hits}</Pill>)}</div>
              </div>
              {g.kinds.filter(k => k.snippet).slice(0, 2).map(k => (
                <p key={k.kind} className="mt-2 text-sm text-slate-700">…{highlight(k.snippet, q)}…</p>
              ))}
            </Link>
          ))}
          {grouped.length > size && (
            <Pager page={page} pageSize={size} total={grouped.length} noun="sessions"
              onPage={p => { setPage(p); window.scrollTo({ top: 0, behavior: 'smooth' }); }} onPageSize={n => { setSize(n); setPage(0); }} />
          )}
        </div>
      ) : (
        <div className="space-y-2">
          <SearchStatus loading={loading} ranAt={ranAt} />
          <Empty text={`No Coworker session mentions “${q}” in this period.`} />
        </div>
      ))}
      {!q && <Empty text="Type a word to search Coworker conversations in the selected date range." />}
    </div>
  );
}

function SearchStatus({ loading, ranAt }: { loading: boolean; ranAt: Date | null }) {
  if (loading) return <span className="flex items-center gap-1 text-xs text-sky-700"><Loader2 className="h-3 w-3 animate-spin" /> Updating…</span>;
  if (!ranAt) return null;
  return <span className="text-xs text-slate-400">Searched at {ranAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>;
}
