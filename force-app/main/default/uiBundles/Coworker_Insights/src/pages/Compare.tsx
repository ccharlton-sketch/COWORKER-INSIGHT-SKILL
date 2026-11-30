import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Users, Sparkles, CalendarRange } from 'lucide-react';
import { previousPeriod, useInsights, useView, useViewWith } from '@/lib/state';
import type { Row } from '@/api/insights';
import { overviewMetrics } from '@/lib/metrics';
import { downloadCsv, fmtDate, fmtDec, fmtInt, fmtMs, fmtPct, num, rate, skillLabel, str, userName } from '@/lib/format';
import {
  BarList, CompareTable, Empty, ErrorBox, GroupedBars, PageHeader, Panel, SectionErrors, SelectBox, PageSkeleton, TileGridSkeleton, type CompareMetric,
} from '@/components/insights/kit';
import { cn } from '@/lib/utils';

type Mode = 'users' | 'skills' | 'periods';

const I = (v: number | null) => fmtInt(v);
const P = (v: number | null) => fmtPct(v);
const D = (v: number | null) => fmtDec(v);
const M = (v: number | null) => fmtMs(v);

function exportMetrics(file: string, a: string, b: string, metrics: CompareMetric[]) {
  downloadCsv(file, ['Metric', a, b], metrics.map(m => [m.label, m.a, m.b]));
}

// ---------------------------------------------------------------------------------------------
// Users
// ---------------------------------------------------------------------------------------------

function userMetrics(r: Row | undefined, changes: number | null, distinctSkills: number | null): (number | null)[] {
  if (!r) return Array(15).fill(null);
  const n = (k: string) => num(r[k]);
  const sessions = n('sessions');
  return [
    sessions, n('active_days'), rate(n('turns'), sessions), n('skill_runs'), rate(n('skill_sessions'), sessions), distinctSkills,
    n('queries'), rate(n('zero_q'), n('queries')), n('delegations'), changes,
    sessions && n('struggled') !== null ? (sessions - (n('struggled') ?? 0)) / sessions : null,
    rate(n('abandoned'), n('ab_scored')), n('recovery'), n('p50_turn_ms'), n('p90_turn_ms'),
  ];
}

const USER_ROWS: { label: string; format: (v: number | null) => string; better?: boolean; hint?: string }[] = [
  { label: 'Sessions', format: I, better: true },
  { label: 'Active days', format: I, better: true },
  { label: 'Turns per session', format: D, better: false, hint: 'Fewer turns usually means faster answers' },
  { label: 'Skill runs', format: I, better: true },
  { label: 'Skill-assisted session rate', format: P, better: true },
  { label: 'Distinct skills used', format: I, better: true },
  { label: 'Read queries', format: I },
  { label: 'Empty read rate', format: P, better: false },
  { label: 'Delegations', format: I },
  { label: 'Write actions (records & skills)', format: I },
  { label: 'Ease Score', format: P, better: true },
  { label: 'Abandonment rate', format: P, better: false },
  { label: 'Sessions with recovery reply', format: I, better: false },
  { label: 'Wait per answer p50', format: M, better: false },
  { label: 'Wait per answer p90', format: M, better: false },
];

function UserCompare() {
  const { knownUsers, filters, range } = useInsights();
  const [params, setParams] = useSearchParams();
  const cmp = useView('compare');
  const ch = useView('changes');
  const rows = cmp.data?.sections.user_scorecard || [];
  const names = { ...knownUsers, ...(cmp.data?.userNames || {}) };
  const ids = rows.map(r => String(r.uid));
  // With a single Coworker user there is nobody to compare against, so side B becomes the same user in the previous period.
  const single = !!cmp.data && ids.length === 1;
  const prevF = useMemo(() => previousPeriod({ ...filters, user: '' }, range), [filters, range]);
  const prevCmp = useViewWith('compare', single && prevF ? prevF : null);
  const prevCh = useViewWith('changes', single && prevF ? prevF : null);
  const [a, setA] = useState(params.get('a') || '');
  const [b, setB] = useState(params.get('b') || '');
  useEffect(() => {
    if (!ids.length) return;
    if (!a || !ids.includes(a)) setA(ids[0]);
    if (!b || !ids.includes(b)) setB(ids[1] || ids[0]);
  }, [ids.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

  if (cmp.error) return <ErrorBox message={cmp.error} />;
  if (!cmp.data) return <PageSkeleton tiles={4} />;
  if (!rows.length) return <Empty text="No Coworker users in this period." />;

  const s = cmp.data.sections;
  const writesBy = (u: string) => (ch.data?.sections.write_summary || []).filter(r => String(r.uid) === u).reduce((x, r) => x + (num(r.changes) ?? 0), 0);
  const skillsOf = (u: string) => (s.user_skills || []).filter(r => String(r.uid) === u);
  const objectsOf = (u: string) => (s.user_objects || []).filter(r => String(r.uid) === u);
  const ra = rows.find(r => String(r.uid) === a);
  const rb = rows.find(r => String(r.uid) === b);
  const va = userMetrics(ra, ch.data ? writesBy(a) : null, skillsOf(a).length);
  const vb = userMetrics(rb, ch.data ? writesBy(b) : null, skillsOf(b).length);
  const metrics: CompareMetric[] = USER_ROWS.map((m, i) => ({ ...m, a: va[i], b: vb[i] }));
  const an = userName(names, a);
  const bn = userName(names, b);
  const goPeriods = () => setParams(p => { const n = new URLSearchParams(p); n.set('mode', 'periods'); return n; });

  if (single) {
    const u = ids[0];
    const pr = prevCmp.data?.sections.user_scorecard?.find(r => String(r.uid) === u);
    const prevWrites = prevCh.data ? (prevCh.data.sections.write_summary || []).filter(r => String(r.uid) === u).reduce((x, r) => x + (num(r.changes) ?? 0), 0) : null;
    const prevSkills = (prevCmp.data?.sections.user_skills || []).filter(r => String(r.uid) === u).length;
    const vp = prevF && prevCmp.data ? userMetrics(pr, prevWrites, pr ? prevSkills : null) : Array(15).fill(null);
    const selfMetrics: CompareMetric[] = USER_ROWS.map((m, i) => ({ ...m, a: va[i], b: vp[i] }));
    const curName = `${an} · this period`;
    const prevName = prevF ? `${an} · ${prevF.from} → ${prevF.to}` : 'Previous period';
    return (
      <div className="space-y-6">
        <div className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900">
          Only <b>{an}</b> has used Coworker in {filters.from} → {filters.to}, so there is no second person to compare yet.
          {prevF ? ' Below, they are compared with their own activity in the previous period of the same length.' : ' Pick a bounded date range (not All time) to compare them with their previous period.'}
          {' '}User vs user fills in automatically once a second person uses Coworker.
          <button onClick={goPeriods} className="ml-2 font-medium text-sky-700 hover:underline">Open Period vs period</button>
        </div>
        {prevF && (
          <Panel title={`${an}: this period vs previous period`} kpiIds={[25, 27]} onExport={() => exportMetrics('coworker-user-self-comparison.csv', curName, prevName, selfMetrics)}>
            {prevCmp.error ? <ErrorBox message={prevCmp.error} /> : !prevCmp.data ? <TileGridSkeleton n={2} /> : (
              <>
                <CompareTable aName={curName} bName={prevName} metrics={selfMetrics} />
                {!pr && <div className="mt-2 text-xs text-slate-500">{an} did not use Coworker in the previous period, so every metric is new this period.</div>}
              </>
            )}
          </Panel>
        )}
        <Panel title={`${an} · top skills and objects`} kpiIds={[25]}>
          <div className="grid gap-6 md:grid-cols-2">
            <div>
              <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Skills</div>
              <BarList items={skillsOf(u).slice(0, 6).map(r => ({ label: skillLabel(String(r.skill)), value: num(r.runs) ?? 0 }))} emptyText="No skill runs." />
            </div>
            <div>
              <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Objects read</div>
              <BarList items={objectsOf(u).slice(0, 6).map(r => ({ label: String(r.object), value: num(r.queries) ?? 0 }))} emptyText="No read queries." />
            </div>
          </div>
        </Panel>
      </div>
    );
  }

  const daily = s.user_daily || [];
  const days = [...new Set(daily.filter(r => [a, b].includes(String(r.uid))).map(r => String(r.day).slice(0, 10)))].sort();
  const series = [a, b].filter((u, i, arr) => arr.indexOf(u) === i).map(u => ({
    name: userName(names, u),
    values: days.map(d => num(daily.find(r => String(r.uid) === u && String(r.day).slice(0, 10) === d)?.sessions) ?? 0),
  }));
  const options = ids.map(id => ({ value: id, label: userName(names, id) }));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-4">
        <SelectBox label="User A" value={a} onChange={setA} options={options} />
        <span className="pb-2 text-sm text-slate-400">vs</span>
        <SelectBox label="User B" value={b} onChange={setB} options={options} />
        <div className="pb-2 text-xs text-slate-500">Uses all users in the date range (the header user filter does not apply here).</div>
      </div>
      <Panel title={`${an} vs ${bn}`} kpiIds={[25]} onExport={() => exportMetrics('coworker-user-comparison.csv', an, bn, metrics)}>
        <CompareTable aName={an} bName={bn} metrics={metrics} />
      </Panel>
      <div className="grid gap-6 xl:grid-cols-2">
        {[a, b].map((u, i) => (
          <Panel key={`${u}-${i}`} title={`${userName(names, u)} · top skills and objects`} kpiIds={[25]}>
            <div className="grid gap-6 md:grid-cols-2">
              <div>
                <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Skills</div>
                <BarList items={skillsOf(u).slice(0, 6).map(r => ({ label: skillLabel(String(r.skill)), value: num(r.runs) ?? 0 }))} color={i ? 'bg-teal-600' : 'bg-sky-600'} emptyText="No skill runs." />
              </div>
              <div>
                <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Objects read</div>
                <BarList items={objectsOf(u).slice(0, 6).map(r => ({ label: String(r.object), value: num(r.queries) ?? 0 }))} color={i ? 'bg-teal-600' : 'bg-sky-600'} emptyText="No read queries." />
              </div>
            </div>
          </Panel>
        ))}
      </div>
      <Panel title="Sessions per active day" kpiIds={[25]}>
        <GroupedBars xs={days.map(d => d.slice(5))} series={series} />
      </Panel>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Skills
// ---------------------------------------------------------------------------------------------

const SKILL_ROWS: { label: string; key: (r: Row) => number | null; format: (v: number | null) => string; better?: boolean; hint?: string }[] = [
  { label: 'Runs', key: r => num(r.runs), format: I, better: true },
  { label: 'Sessions', key: r => num(r.sessions), format: I, better: true },
  { label: 'Users', key: r => num(r.users), format: I, better: true },
  { label: 'Active days', key: r => num(r.active_days), format: I, better: true },
  { label: 'Run time p50', key: r => num(r.p50_ms), format: M, better: false },
  { label: 'Run time p90', key: r => num(r.p90_ms), format: M, better: false },
  { label: 'Run errors', key: r => num(r.errors), format: I, better: false },
  { label: 'Struggle rate', key: r => rate(num(r.struggled), num(r.sessions)), format: P, better: false, hint: 'Sessions that ran the skill with any struggle signal' },
  { label: 'Abandonment rate', key: r => rate(num(r.abandoned), num(r.ab_scored)), format: P, better: false },
  { label: 'Sessions with recovery reply', key: r => num(r.recovery), format: I, better: false },
  { label: 'Blocked-capability sessions', key: r => num(r.blocked), format: I, better: false },
  { label: 'Repeated identical actions', key: r => num(r.retries), format: I, better: false },
  { label: 'Read queries per session', key: r => rate(num(r.queries), num(r.sessions)), format: D },
  { label: 'Empty read rate', key: r => rate(num(r.zero_q), num(r.queries)), format: P, better: false },
  { label: 'Schema look-ups per session', key: r => rate(num(r.schema_calls), num(r.sessions)), format: D, better: false },
  { label: 'Turns per session', key: r => rate(num(r.turns), num(r.sessions)), format: D, better: false },
];

function SkillCompare() {
  const cmp = useView('compare');
  const rows = useMemo(() => cmp.data?.sections.skill_scorecard || [], [cmp.data]);
  const ids = rows.map(r => String(r.skill));
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  useEffect(() => {
    if (!ids.length) return;
    if (!a || !ids.includes(a)) setA(ids[0]);
    if (!b || !ids.includes(b)) setB(ids[1] || ids[0]);
  }, [ids.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

  if (cmp.error) return <ErrorBox message={cmp.error} />;
  if (!cmp.data) return <PageSkeleton tiles={4} />;
  if (!rows.length) return <Empty text="No skill runs in this period." />;

  const s = cmp.data.sections;
  const label = (k: string) => { const r = rows.find(x => String(x.skill) === k); return skillLabel(k, r?.label); };
  const ra = rows.find(r => String(r.skill) === a);
  const rb = rows.find(r => String(r.skill) === b);
  const metrics: CompareMetric[] = SKILL_ROWS.map(m => ({ label: m.label, format: m.format, better: m.better, hint: m.hint, a: ra ? m.key(ra) : null, b: rb ? m.key(rb) : null }));
  const weekly = s.skill_weekly || [];
  const weeks = [...new Set(weekly.map(r => String(r.week).slice(0, 10)))].sort();
  const series = [a, b].filter((k, i, arr) => arr.indexOf(k) === i).map(k => ({
    name: label(k),
    values: weeks.map(w => num(weekly.find(r => String(r.skill) === k && String(r.week).slice(0, 10) === w)?.runs) ?? 0),
  }));
  const objs = (k: string) => (s.skill_objects || []).filter(r => String(r.skill) === k);
  const options = ids.map(id => ({ value: id, label: label(id) }));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-4">
        <SelectBox label="Skill A" value={a} onChange={setA} options={options} />
        <span className="pb-2 text-sm text-slate-400">vs</span>
        <SelectBox label="Skill B" value={b} onChange={setB} options={options} />
      </div>
      <Panel title={`${label(a)} vs ${label(b)}`} kpiIds={[26]} onExport={() => exportMetrics('coworker-skill-comparison.csv', label(a), label(b), metrics)}>
        <CompareTable aName={label(a)} bName={label(b)} metrics={metrics} />
        <div className="mt-3 grid gap-2 text-xs text-slate-500 sm:grid-cols-2">
          <div>{label(a)}: first run {fmtDate(ra?.first_run)}, last run {fmtDate(ra?.last_run)}</div>
          <div>{label(b)}: first run {fmtDate(rb?.first_run)}, last run {fmtDate(rb?.last_run)}</div>
        </div>
      </Panel>
      <Panel title="Runs per week" kpiIds={[26, 30]}>
        <GroupedBars xs={weeks.map(w => `wk ${w.slice(5)}`)} series={series} unit=" runs" height={180} />
      </Panel>
      <div className="grid gap-6 xl:grid-cols-2">
        {[a, b].map((k, i) => (
          <Panel key={`${k}-${i}`} title={`${label(k)} · objects read`} kpiIds={[26]}>
            <BarList items={objs(k).slice(0, 7).map(r => ({ label: String(r.object), value: num(r.queries) ?? 0, hint: (num(r.zero_results) ?? 0) > 0 ? `${fmtInt(num(r.zero_results))} empty` : undefined }))}
              color={i ? 'bg-teal-600' : 'bg-sky-600'} emptyText="No read queries in sessions that ran this skill." />
            <div className="mt-2 text-xs text-slate-400">Read queries in sessions that ran the skill.</div>
          </Panel>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Periods
// ---------------------------------------------------------------------------------------------

function PeriodCompare() {
  const { filters, range, baseline, knownUsers } = useInsights();
  const prevF = previousPeriod(filters, range);
  const cur = useView('overview');
  const prev = useViewWith('overview', prevF);
  if (!prevF) {
    return <Empty text="Period comparison needs a bounded range. Pick 'Last 7 / 30 / 90 days' or 'Last 12 months' in the header." />;
  }
  if (cur.error || prev.error) return <ErrorBox message={(cur.error || prev.error)!} />;
  const a = overviewMetrics(cur.data, baseline);
  const b = overviewMetrics(prev.data, baseline);
  if (!a || !b) return <PageSkeleton tiles={4} />;
  const an = `This period (${filters.from} → ${filters.to})`;
  const bn = `Previous (${prevF.from} → ${prevF.to})`;
  const metrics: CompareMetric[] = [
    { label: 'Active users', a: a.users, b: b.users, format: I, better: true },
    { label: 'Coworker sessions', a: a.sessions, b: b.sessions, format: I, better: true },
    { label: 'Returning-user rate', a: a.returningRate, b: b.returningRate, format: P, better: true },
    { label: 'Turns per session', a: a.turnsPerSession, b: b.turnsPerSession, format: D, better: false },
    { label: 'Skill runs', a: a.skillRuns, b: b.skillRuns, format: I, better: true },
    { label: 'Skill-assisted session rate', a: a.skillRate, b: b.skillRate, format: P, better: true },
    { label: 'Delegations', a: a.delegations, b: b.delegations, format: I },
    { label: 'Read queries', a: a.queries, b: b.queries, format: I },
    { label: 'Ease Score', a: a.easeScore, b: b.easeScore, format: P, better: true },
    { label: 'Wait per answer p50', a: a.p50, b: b.p50, format: M, better: false },
    { label: 'Wait per answer p90', a: a.p90, b: b.p90, format: M, better: false },
    { label: 'Estimated hours returned', a: a.hoursReturned, b: b.hoursReturned, format: v => (v === null ? 'Set baseline' : `${fmtDec(v)} h`), better: true },
  ];
  return (
    <div className="space-y-6">
      {filters.user && <div className="text-xs text-slate-500">Scoped to {userName(knownUsers, filters.user)} (header user filter).</div>}
      <Panel title="This period vs the previous period" kpiIds={[27]} onExport={() => exportMetrics('coworker-period-comparison.csv', an, bn, metrics)}>
        <CompareTable aName={an} bName={bn} metrics={metrics} />
      </Panel>
      {(b.sessions ?? 0) === 0 && <div className="text-xs text-slate-500">No Coworker activity in the previous period, so every metric is new this period.</div>}
    </div>
  );
}

export default function Compare() {
  const [params, setParams] = useSearchParams();
  const mode = (params.get('mode') as Mode) || 'users';
  const cmp = useView('compare');
  const TABS: { key: Mode; label: string; icon: typeof Users }[] = [
    { key: 'users', label: 'User vs user', icon: Users },
    { key: 'skills', label: 'Skill vs skill', icon: Sparkles },
    { key: 'periods', label: 'Period vs period', icon: CalendarRange },
  ];
  return (
    <div className="space-y-6">
      <PageHeader title="Compare" subtitle="Put two users, two skills or two periods side by side." />
      <SectionErrors errors={cmp.data?.errors} />
      <div className="flex flex-wrap gap-1 border-b border-slate-200">
        {TABS.map(t => (
          <button key={t.key} onClick={() => setParams(p => { const n = new URLSearchParams(p); n.set('mode', t.key); return n; })}
            className={cn('-mb-px flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm', mode === t.key ? 'border-sky-600 font-medium text-sky-800' : 'border-transparent text-slate-600 hover:text-slate-900')}>
            <t.icon className="h-4 w-4" /> {t.label}
          </button>
        ))}
      </div>
      {mode === 'users' && <UserCompare />}
      {mode === 'skills' && <SkillCompare />}
      {mode === 'periods' && <PeriodCompare />}
      <div className="text-xs text-slate-400">{str(cmp.data?.asOf) && `As of ${str(cmp.data?.asOf).replace('T', ' ').slice(0, 16)} UTC.`}</div>
    </div>
  );
}
