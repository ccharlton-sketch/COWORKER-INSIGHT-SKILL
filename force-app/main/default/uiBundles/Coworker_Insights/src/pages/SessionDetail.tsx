import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  ArrowLeft, ChevronLeft, ChevronRight, Download, Database, Sparkles, Share2, Search, PenLine, Wrench, AlertTriangle, ShieldQuestion,
  User, Bot, ExternalLink, Lock, ChevronDown, CheckCircle2, XCircle, Loader2,
} from 'lucide-react';
import { useInsights, useViewWith } from '@/lib/state';
import { readSessionList, saveSessionList, sessionQuery, usePagedList } from '@/lib/paging';
import { savedPageSize } from '@/components/ui/pager';
import type { Row } from '@/api/insights';
import {
  actionCategory, actionLabel, fmtDateTime, fmtInt, fmtMs, num, objectLabel, opTone, skillLabel, statusLabel, statusTone, str, surfaceLabel, userName,
} from '@/lib/format';
import { buildTurns, detail, downloadText, isWriteStep, summarize, toMarkdown, type Part, type Turn } from '@/lib/session';
import { Empty, ErrorBox, KpiInfo, Pill, PageSkeleton } from '@/components/insights/kit';
import { Markdown } from '@/components/insights/Markdown';
import { cn } from '@/lib/utils';

const ICONS = { Read: Database, Search, Skill: Sparkles, Delegate: Share2, Write: PenLine, Utility: Wrench };

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'bad' | 'warn' | 'good' }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
      <div className="text-xs text-slate-500">{label}</div>
      <div className={cn('text-lg font-semibold tabular-nums', tone === 'bad' ? 'text-rose-700' : tone === 'warn' ? 'text-amber-700' : tone === 'good' ? 'text-emerald-700' : 'text-slate-900')}>{value}</div>
    </div>
  );
}

function PreviewTable({ rows }: { rows: Row[] }) {
  if (!rows?.length) return null;
  const cols = [...new Set(rows.flatMap(r => Object.keys(r).filter(k => k !== '_partial')))].slice(0, 6);
  return (
    <div className="mt-1.5 overflow-x-auto rounded border border-slate-200">
      <table className="min-w-full text-xs">
        <thead className="bg-slate-50"><tr>{cols.map(c => <th key={c} className="px-2 py-1 text-left font-semibold text-slate-600">{c}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i} className="border-t border-slate-100">{cols.map(c => <td key={c} className="max-w-48 truncate px-2 py-1 text-slate-700">{str(r[c])}</td>)}</tr>)}</tbody>
      </table>
      {rows.some(r => r._partial) && <div className="border-t border-slate-100 px-2 py-1 text-xs text-slate-400">First record only: the stored result was too long to show more.</div>}
    </div>
  );
}

function StepCard({ st, content }: { st: Row; content: boolean }) {
  const d = detail(st);
  const name = String(st.name);
  const Icon = ICONS[actionCategory(name)];
  const bad = num(st.failed) === 1;
  return (
    <li className="flex gap-3 px-3 py-2.5">
      <span className={cn('mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md', bad ? 'bg-rose-50 text-rose-700' : 'bg-sky-50 text-sky-700')}>
        {bad ? <AlertTriangle className="h-3.5 w-3.5" /> : <Icon className="h-3.5 w-3.5" />}
      </span>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-1.5 text-sm">
          <span className="font-medium text-slate-900">{actionLabel(name)}</span>
          {d.skill && <Pill>{skillLabel(str(d.skill), d.label)}</Pill>}
          {d.agent && <Pill>→ {str(d.agent)}{d.sequence && Number(d.sequence) > 1 ? ` (follow-up ${d.sequence})` : ''}</Pill>}
          {d.rows != null && d.rows !== '' && <Pill tone={str(d.rows) === '0' ? 'warn' : 'default'}>{fmtInt(num(d.rows))} rows</Pill>}
          {d.results != null && d.results !== '' && name !== 'soql' && <Pill>{fmtInt(num(d.results))} results</Pill>}
          {d.op && <Pill tone={opTone(d.op)}>{str(d.op)}</Pill>}
          {d.status && <Pill tone={statusTone(d.status)}>{statusLabel(d.status)}</Pill>}
          {num(st.needs_confirmation) === 1 && !d.status && <Pill tone="warn"><ShieldQuestion className="mr-1 h-3 w-3" />Asked to confirm</Pill>}
          {bad && <Pill tone="bad">{str(st.error_code) || 'Failed'}</Pill>}
          <span className="ml-auto text-xs tabular-nums text-slate-500">{fmtMs(num(st.ms))}</span>
        </div>
        {d.query && <pre className="whitespace-pre-wrap break-words rounded bg-slate-50 px-2 py-1 font-mono text-xs text-slate-700">{str(d.query)}</pre>}
        {content && Array.isArray(d.preview) && <PreviewTable rows={d.preview} />}
        {d.request && <div className="rounded bg-violet-50 px-2 py-1 text-xs text-violet-900"><span className="font-semibold">Request sent to {str(d.agent)}:</span> {str(d.request)}</div>}
        {d.search && <div className="text-xs text-slate-600">Search terms: <span className="font-medium">“{str(d.search)}”</span>{Array.isArray(d.topResults) && d.topResults.length > 0 && <> · top results: {d.topResults.join(', ')}</>}</div>}
        {name === 'get_salesforce_core_record_content' && (
          <div className="text-xs text-slate-600">
            {objectLabel(d.object)} {str(d.recordName) && <span className="font-medium">{str(d.recordName)}</span>}{' '}
            {d.link && <a href={str(d.link)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 font-mono text-sky-700 hover:underline">{str(d.recordId)}<ExternalLink className="h-3 w-3" /></a>}
          </div>
        )}
        {d.op && (
          <div className="space-y-1 text-xs text-slate-600">
            <div>
              {objectLabel(d.object)}{d.target && <> · <span className="font-medium">{str(d.object) === 'GenAiPromptTemplate' ? skillLabel(str(d.target)) : str(d.target)}</span></>}
              {d.link && <> · <a href={str(d.link)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 font-mono text-sky-700 hover:underline">{str(d.recordId)}<ExternalLink className="h-3 w-3" /></a></>}
            </div>
            {d.details && <div className="italic text-slate-500">{str(d.details)}</div>}
            {Array.isArray(d.fields) && d.fields.length > 0 && (
              <table className="w-full text-xs">
                <tbody>
                  {d.fields.map((f: string) => (
                    <tr key={f} className="border-t border-slate-100">
                      <td className="w-40 py-0.5 pr-2 align-top font-mono text-slate-700">{f}</td>
                      <td className="py-0.5 text-slate-600">{content ? (str((d.values || {})[f]) || <span className="text-slate-400">—</span>) : <span className="text-slate-400">value hidden</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
        {Array.isArray(d.args) && d.args.length > 0 && <div className="text-xs text-slate-500">{d.args.join(' · ')}</div>}
        {d.error && <div className="rounded border border-rose-200 bg-rose-50 px-2 py-1 font-mono text-xs text-rose-800">{str(d.error)}</div>}
      </div>
    </li>
  );
}

function ReplyParts({ parts, orgUrl }: { parts: Part[]; orgUrl: string }) {
  return (
    <div className="space-y-2">
      {parts.map((p, i) => {
        if (p.kind === 'text') return p.text ? <Markdown key={i} text={p.text} orgUrl={orgUrl} /> : null;
        if (p.kind === 'tools') {
          return (
            <ul key={i} className="flex flex-wrap gap-1.5">
              {(p.tools || []).map((t, j) => (
                <li key={j} className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs', t.status === 'error' ? 'bg-rose-50 text-rose-700' : 'bg-slate-100 text-slate-600')}>
                  {t.status === 'error' ? <XCircle className="h-3 w-3" /> : t.status === 'success' ? <CheckCircle2 className="h-3 w-3 text-emerald-600" /> : <Loader2 className="h-3 w-3" />}
                  {t.description}{t.count && t.count !== '0' ? ` · ${t.count}` : ''}
                </li>
              ))}
            </ul>
          );
        }
        if (p.kind === 'output') {
          return (
            <div key={i} className="flex flex-wrap items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs text-emerald-900">
              <span className="font-semibold">Output: {str(p.name).replace(/__/g, ' · ').replace(/([a-z])([A-Z])/g, '$1 $2')}</span>
              {(p.links || []).map((l, j) => <a key={j} href={l} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-emerald-800 underline">Open<ExternalLink className="h-3 w-3" /></a>)}
            </div>
          );
        }
        return null;
      })}
    </div>
  );
}

function TurnCard({ t, orgUrl, content }: { t: Turn; orgUrl: string; content: boolean }) {
  const [open, setOpen] = useState(t.steps.length <= 6);
  const reasoning = t.ms !== null ? Math.max(0, t.ms - t.actionMs) : null;
  const actPct = t.ms ? Math.min(100, (t.actionMs / t.ms) * 100) : 0;
  return (
    <li className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-2.5">
        <span className="text-sm font-semibold text-slate-900">Turn {t.index}</span>
        <span className="text-xs text-slate-500">{fmtDateTime(t.started)}{t.ms !== null && ` · ${fmtMs(t.ms)}`}</span>
        <div className="flex flex-wrap gap-1">{t.flags.map(f => <Pill key={f.label} tone={f.tone}>{f.label}</Pill>)}</div>
        {t.ms !== null && t.ms > 0 && (
          <div className="ml-auto flex items-center gap-2 text-xs text-slate-500" title="Time inside actions vs Coworker reasoning and writing">
            <div className="flex h-2 w-32 overflow-hidden rounded-full bg-violet-200"><div className="h-2 bg-sky-600" style={{ width: `${actPct}%` }} /></div>
            actions {fmtMs(t.actionMs)} · thinking {fmtMs(reasoning)}
          </div>
        )}
      </div>
      <div className="space-y-3 p-4">
        <div className="flex gap-3">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600"><User className="h-4 w-4" /></span>
          <div className="min-w-0 flex-1 rounded-lg bg-slate-50 px-3 py-2">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-400">User request · inferred from Coworker’s actions</div>
            <ul className="mt-0.5 space-y-0.5 text-sm text-slate-800">{t.request.map((r, i) => <li key={i}>{r}</li>)}</ul>
          </div>
        </div>
        {t.steps.length > 0 && (
          <div className="ml-10 rounded-lg border border-slate-200">
            <button onClick={() => setOpen(o => !o)} className="flex w-full items-center justify-between px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50">
              <span>{t.steps.length} action{t.steps.length > 1 ? 's' : ''} · {fmtMs(t.actionMs)}</span>
              <ChevronDown className={cn('h-4 w-4 transition-transform', open && 'rotate-180')} />
            </button>
            {open && <ul className="divide-y divide-slate-100 border-t border-slate-100">{t.steps.map((st, i) => <StepCard key={i} st={st} content={content} />)}</ul>}
          </div>
        )}
        <div className="flex gap-3">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-sky-600 text-white"><Bot className="h-4 w-4" /></span>
          <div className="min-w-0 flex-1 rounded-lg border border-sky-100 bg-sky-50/40 px-3 py-2">
            <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-sky-700">Coworker replied</div>
            {content
              ? (t.parts.length ? <ReplyParts parts={t.parts} orgUrl={orgUrl} /> : <div className="text-xs text-slate-400">No reply recorded for this turn.</div>)
              : <div className="flex items-center gap-1.5 text-xs text-slate-500"><Lock className="h-3.5 w-3.5" /> Reply text needs the Coworker Insights - Conversation Content permission set.</div>}
          </div>
        </div>
      </div>
    </li>
  );
}

export default function SessionDetail() {
  const { sid = '' } = useParams();
  const nav = useNavigate();
  const { filters, knownUsers } = useInsights();
  // Newer / Older follow the Session explorer list the user came from (same filter, order and page).
  const [listState] = useState(() => readSessionList(savedPageSize()));
  const listQuery = useMemo(() => sessionQuery(listState), [listState]);
  const [listPage, setListPage] = useState(listState.page);
  const list = usePagedList('sessions', 'sessions', listQuery, listPage, listState.pageSize, []);
  const [moving, setMoving] = useState(false);
  const all = list.rows;
  const idx = all.findIndex(r => String(r.sid) === sid);
  const atEnd = idx >= 0 && idx === all.length - 1 && Boolean(list.info?.hasMore);
  const atStart = idx === 0 && listPage > 0;
  const { prefetch } = list;
  useEffect(() => {
    if (atEnd) prefetch(listPage + 1);
    if (atStart) prefetch(listPage - 1);
  }, [atEnd, atStart, listPage, prefetch]);
  const { data, error } = useViewWith('session', { ...filters, user: '', session: sid });

  const turns = useMemo(() => (data ? buildTurns(data.sections.timeline_turns || [], data.sections.timeline || [], data.sections.transcript || []) : []), [data]);

  if (error) return <ErrorBox message={error} />;
  if (!data) return <PageSkeleton tiles={5} />;
  const s = data.sections;
  const info = (s.session_info || [])[0] || {};
  const steps = s.timeline || [];
  const content = Boolean(data.contentAccess);
  const orgUrl = data.orgUrl || '';
  const names = { ...knownUsers, ...data.userNames };
  const newer = idx > 0 ? String(all[idx - 1].sid) : null;
  const older = idx >= 0 && idx < all.length - 1 ? String(all[idx + 1].sid) : null;
  const go = async (dir: -1 | 1) => {
    const near = dir < 0 ? newer : older;
    if (near) { nav(`/sessions/${near}`); return; }
    setMoving(true);
    try {
      const p = listPage + dir;
      const rows = await list.loadPage(p);
      const target = dir < 0 ? rows[rows.length - 1] : rows[0];
      if (!target) return;
      setListPage(p);
      saveSessionList({ ...listState, page: p });
      nav(`/sessions/${String(target.sid)}`);
    } finally {
      setMoving(false);
    }
  };
  const summary = summarize(info, steps, turns);
  const writes = steps.filter(isWriteStep);
  const totalMs = turns.reduce((a, t) => a + (t.ms ?? 0), 0);
  const actionMs = turns.reduce((a, t) => a + t.actionMs, 0);
  const reads = steps.filter(x => x.name === 'soql');
  const empty = reads.filter(r => str(detail(r).rows) === '0').length;
  const failed = steps.filter(x => num(x.failed) === 1).length;
  const user = userName(names, info.uid);
  const meta = { started: fmtDateTime(info.started), user, surface: surfaceLabel(String(info.channel ?? 'NOT_SET')), sid };

  if (!info.sid && !steps.length) return <Empty text="This session is outside the selected date range or has no recorded activity. Widen the date range in the header." />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <Link to="/sessions" className="inline-flex items-center gap-1 text-sm text-sky-700 hover:underline"><ArrowLeft className="h-4 w-4" /> Session explorer</Link>
        <div className="ml-auto flex gap-2">
          <button disabled={moving || !(newer || atStart)} onClick={() => go(-1)} className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-700 disabled:opacity-40"><ChevronLeft className="h-3.5 w-3.5" /> Newer</button>
          <button disabled={moving || !(older || atEnd)} onClick={() => go(1)} className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-700 disabled:opacity-40">Older <ChevronRight className="h-3.5 w-3.5" /></button>
          <button onClick={() => downloadText(`coworker-session-${sid}.md`, toMarkdown(meta, summary, turns, content))}
            className="inline-flex items-center gap-1 rounded-md bg-sky-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-sky-700"><Download className="h-3.5 w-3.5" /> Export transcript</button>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <span className="font-mono">{sid}</span><span>·</span><span>{meta.started}</span><span>·</span><span className="font-medium text-slate-800">{user}</span><span>·</span><span>{meta.surface}</span>
          <span className="ml-auto flex items-center gap-1.5"><KpiInfo id={35} /><KpiInfo id={44} /></span>
        </div>
        <p className="mt-2 text-[15px] leading-relaxed text-slate-900">{summary}</p>
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-8">
          <Stat label="Turns" value={fmtInt(turns.length)} />
          <Stat label="Actions" value={fmtInt(steps.length)} />
          <Stat label="Read queries" value={fmtInt(reads.length)} />
          <Stat label="Empty reads" value={fmtInt(empty)} tone={empty ? 'warn' : undefined} />
          <Stat label="Failed actions" value={fmtInt(failed)} tone={failed ? 'bad' : 'good'} />
          <Stat label="Changes" value={fmtInt(writes.length)} />
          <Stat label="Total wait" value={fmtMs(totalMs)} />
          <Stat label="Thinking share" value={totalMs ? `${Math.round(((totalMs - actionMs) / totalMs) * 100)}%` : '—'} />
        </div>
        <div className="mt-3 flex flex-wrap gap-1">
          {num(info.struggled) === 0 && <Pill tone="good">Smooth</Pill>}
          {num(info.abandoned) === 1 && <Pill tone="bad">Abandoned</Pill>}
          {num(info.blocked) === 1 && <Pill tone="bad">Blocked capability</Pill>}
          {num(info.recovery) === 1 && <Pill tone="warn">Recovery reply</Pill>}
          {(num(info.retries) ?? 0) > 0 && <Pill tone="warn">Repeated ×{fmtInt(num(info.retries))}</Pill>}
          {num(info.deflection) !== null && <Pill>Deflection score {str(info.deflection)}</Pill>}
        </div>
      </div>

      {!content && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <Lock className="mt-0.5 h-4 w-4 shrink-0" />
          <div>Coworker’s reply text, delegation requests, search terms, result previews and written values are hidden. Ask your admin for the <span className="font-semibold">Coworker Insights - Conversation Content</span> permission set to see them.</div>
        </div>
      )}
      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
        This org records Coworker’s replies and every action, but not the text the user typed. Each “user request” below is reconstructed from what Coworker did in that turn: the skill it ran, the request it passed to another agent, its search terms, or the data it looked up.
      </div>

      {writes.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex items-center gap-2"><h3 className="text-[15px] font-semibold text-slate-900">Records changed in this session</h3><KpiInfo id={36} /></div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-slate-200 text-left text-xs text-slate-500"><th className="py-2">When</th><th>Operation</th><th>Outcome</th><th>Object</th><th>Record</th><th>Fields &amp; values</th></tr></thead>
              <tbody>
                {writes.map((w, i) => {
                  const d = detail(w);
                  return (
                    <tr key={i} className="border-b border-slate-100 align-top">
                      <td className="whitespace-nowrap py-2 pr-3 text-xs">{fmtDateTime(w.t)}</td>
                      <td className="pr-3"><Pill tone={opTone(d.op)}>{str(d.op)}</Pill></td>
                      <td className="pr-3"><Pill tone={statusTone(d.status)}>{statusLabel(d.status)}</Pill></td>
                      <td className="pr-3 text-xs">{objectLabel(d.object)}</td>
                      <td className="pr-3 text-xs">
                        <div className="font-medium text-slate-800">{str(d.target) ? (str(d.object) === 'GenAiPromptTemplate' ? skillLabel(str(d.target)) : str(d.target)) : '—'}</div>
                        {d.link && <a href={str(d.link)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 font-mono text-xs text-sky-700 hover:underline">{str(d.recordId)}<ExternalLink className="h-3 w-3" /></a>}
                      </td>
                      <td className="min-w-72 text-xs">
                        {(d.fields || []).length ? (d.fields as string[]).map(f => (
                          <div key={f} className="flex gap-2"><span className="w-28 shrink-0 font-mono text-slate-700">{f}</span><span className="truncate text-slate-500">{content ? str((d.values || {})[f]) || '—' : 'value hidden'}</span></div>
                        )) : <span className="text-slate-400">—</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section>
        <div className="mb-3 flex items-center gap-2"><h3 className="text-[15px] font-semibold text-slate-900">Conversation</h3><KpiInfo id={42} /></div>
        {turns.length ? <ol className="space-y-4">{turns.map(t => <TurnCard key={t.iid} t={t} orgUrl={orgUrl} content={content} />)}</ol> : <Empty text="No turns recorded for this session." />}
      </section>
    </div>
  );
}
