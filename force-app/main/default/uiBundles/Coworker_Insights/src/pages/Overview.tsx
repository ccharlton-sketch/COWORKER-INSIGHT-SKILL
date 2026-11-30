import { useState } from 'react';
import { Link } from 'react-router';
import {
  ArrowRight, MessagesSquare, Repeat2, Zap, Sparkles, Database, Rows3, FileSearch, Search, Share2, AlertTriangle,
  FilePlus2, FilePen, FileX2, Hourglass, ShieldAlert, Layers,
} from 'lucide-react';
import { previousPeriod, useInsights, useView, useViewWith } from '@/lib/state';
import { overviewMetrics, easeTone, hotspots, objectUse, topBy, type ObjectUse } from '@/lib/metrics';
import { actionLabel, fmtDec, fmtInt, fmtMs, fmtPct, num, objectLabel, skillLabel, surfaceLabel, str, withOthers, downloadCsv, plural } from '@/lib/format';
import { BarList, Delta, DeltaSkeleton, Donut, ErrorBox, KeyNumber, KpiTile, ObjectTile, PageHeader, Panel, SectionErrors, PageSkeleton, TrendChart } from '@/components/insights/kit';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

const TAB_KEY = 'coworkerInsights.overviewTab';

export default function Overview() {
  const { baseline, filters, range } = useInsights();
  const { data, loading, error } = useView('overview');
  const [tab, setTab] = useState<string>(() => localStorage.getItem(TAB_KEY) || 'activity');
  const chooseTab = (t: string) => {
    localStorage.setItem(TAB_KEY, t);
    setTab(t);
  };
  const prevF = previousPeriod(filters, range);
  const prev = useViewWith('overview', prevF);
  const m = overviewMetrics(data, baseline);
  const p = overviewMetrics(prev.data, baseline);
  const dl = (now: number | null | undefined, before: number | null | undefined, opts: { higherIsBetter?: boolean; pct?: boolean } = {}) =>
    prevF ? (p ? <Delta now={now} prev={before} {...opts} /> : <DeltaSkeleton />) : undefined;

  if (error) return <ErrorBox message={error} />;
  if (!m || !data) return <PageSkeleton tiles={5} />;

  const s = data.sections;
  const skillItems = withOthers(s.skills || [], 'runs', m.skillRuns, 'skill').slice(0, 7).map(r => ({
    label: r.__others ? 'All others' : skillLabel(String(r.skill), r.label),
    value: num(r.runs) ?? 0,
    muted: !!r.__others,
  }));
  const top = hotspots(m.ease, m.sessions).find(h => h.sessions > 0);

  const exportTiles = () =>
    downloadCsv(`coworker-kpis-${filters.from}-${filters.to}.csv`, ['KPI', 'Value'], [
      ['Active users', m.users], ['Coworker sessions', m.sessions], ['Returning-user rate', m.returningRate],
      ['Turns per session', m.turnsPerSession], ['Skill runs', m.skillRuns], ['Skill-assisted session rate', m.skillRate],
      ['Delegations', m.delegations], ['Delegation rate', m.delegationRate], ['Read queries', m.queries],
      ['Ease Score', m.easeScore], ['Wait per answer p50 (ms)', m.p50], ['Estimated hours returned', m.hoursReturned],
      ['Turns', m.counts.turns], ['Actions run', m.counts.actions], ['Records read (rows)', m.counts.recordsRead],
      ['Records opened', m.counts.recordsOpened], ['Searches', m.counts.searches], ['Failed actions', m.counts.failedActions],
      ['Records created (completed)', m.counts.created], ['Records updated (completed)', m.counts.updated],
      ['Records deleted (completed)', m.counts.deleted], ['Distinct records changed', m.counts.recordsChanged],
      ['Confirmation requests', m.counts.askedToConfirm], ['Failed writes', m.counts.failedWrites],
    ]);

  return (
    <div className="space-y-6">
      <div className="rounded-2xl relative overflow-hidden bg-gradient-to-br from-sky-900 via-sky-700 to-sky-600 p-6 text-white shadow-md">
        <div aria-hidden className="pointer-events-none absolute -top-24 -right-16 h-64 w-64 rounded-full bg-white/10 blur-2xl" />
        <div aria-hidden className="pointer-events-none absolute -bottom-28 right-40 h-56 w-56 rounded-full bg-sky-400/20 blur-3xl" />
        <div className="relative text-xs font-semibold uppercase tracking-wider text-sky-200">Coworker value overview</div>
        <h1 className="relative mt-1 max-w-5xl text-2xl font-semibold tracking-tight">
          Coworker handled {fmtInt(m.sessions)} conversations for {fmtInt(m.users)} {m.users === 1 ? 'person' : 'people'},
          running {fmtInt(m.skillRuns)} skills and {fmtInt(m.queries)} read queries.
        </h1>
        <p className="relative mt-2 max-w-3xl text-sm text-sky-100">
          {fmtPct(m.skillRate)} of conversations were answered with a skill and {fmtPct(m.delegationRate)} were handed to another agent.
          {m.easeScore !== null && <> {fmtPct(m.easeScore)} went smoothly, with no struggle signal.</>}
          {top && <> The biggest friction point is <span className="font-semibold text-white">{top.signal.toLowerCase()}</span> ({fmtInt(top.sessions)} sessions).</>}
        </p>
        <div className="relative mt-3 flex flex-wrap gap-2 text-xs">
          <span className="rounded-full bg-white/15 px-2.5 py-1">{data.from} → {data.to}</span>
          <span className="rounded-full bg-white/15 px-2.5 py-1">As of {data.asOf.replace('T', ' ').slice(0, 16)} UTC</span>
          {s.summary?.[0]?.last_session && <span className="rounded-full bg-white/15 px-2.5 py-1">Latest Coworker session {String(s.summary[0].last_session).slice(0, 16)} UTC</span>}
          {prevF && <span className="rounded-full bg-white/15 px-2.5 py-1">Arrows compare with {prevF.from} → {prevF.to}</span>}
          {loading && <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />Refreshing…</span>}
        </div>
      </div>

      <SectionErrors errors={data.errors} />

      <PageHeader title="Headline KPIs" subtitle="Adoption, skill use, delegation, data reads, ease and value."
        right={<button onClick={exportTiles} className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-50">Export KPIs (CSV)</button>} />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <KpiTile id={1} value={fmtInt(m.users)} sub={`${fmtInt(m.sessions)} sessions in range`} delta={dl(m.users, p?.users)} />
        <KpiTile id={2} value={fmtInt(m.sessions)} sub={`${fmtDec(m.sessions !== null ? m.sessions / Math.max(1, m.daily.filter(d => d.sessions > 0).length) : null)} per active day`} delta={dl(m.sessions, p?.sessions)} />
        <KpiTile id={3} value={fmtPct(m.returningRate)} sub={`${fmtInt(m.returningUsers)} of ${plural(m.users, 'user')} came back on another day`} tone={m.returningRate !== null && m.returningRate >= 0.5 ? 'good' : 'default'} delta={dl(m.returningRate, p?.returningRate, { pct: true })} />
        <KpiTile id={4} value={fmtDec(m.turnsPerSession)} sub={`${fmtInt(m.turns)} turns · turns per session`} delta={dl(m.turnsPerSession, p?.turnsPerSession, { higherIsBetter: false })} />
        <KpiTile id={15} value={m.hoursReturned !== null ? `${fmtDec(m.hoursReturned)} h` : ''} unavailable={m.hoursUnavailable}
          sub={<>{m.value.provisional ? 'Provisional estimate' : 'Estimate'} · {fmtInt(m.value.valued)} of {fmtInt(m.value.answered)} answered requests valued · {m.value.approvedCount}/{m.value.baselineCount} baselines approved · <Link to="/value" className="text-sky-700 hover:underline">by skill</Link></>}
          tone={m.value.provisional ? 'warn' : 'good'} />
        <KpiTile id={6} value={fmtPct(m.skillRate)} sub={`${fmtInt(m.skillSessions)} sessions used a skill · ${fmtInt(m.skillRuns)} runs`} delta={dl(m.skillRate, p?.skillRate, { pct: true })} />
        <KpiTile id={8} value={fmtPct(m.delegationRate)} sub={`${fmtInt(m.delegations)} delegations in ${fmtInt(m.delegationSessions)} sessions`} delta={dl(m.delegationRate, p?.delegationRate, { pct: true })} />
        <KpiTile id={10} value={fmtInt(m.queries)} sub={`${fmtDec(m.queriesPerSession)} per session · ${fmtInt(m.querySessions)} sessions`} delta={dl(m.queries, p?.queries)} />
        <KpiTile id={18} value={fmtPct(m.easeScore)} tone={easeTone(m.easeScore)} sub={`${fmtInt(m.sessions !== null && m.struggled !== null ? m.sessions - m.struggled : null)} of ${fmtInt(m.sessions)} sessions without struggle`} delta={dl(m.easeScore, p?.easeScore, { pct: true })} />
        <KpiTile id={19} value={fmtMs(m.p50)} sub={`p90 ${fmtMs(m.p90)} · avg ${fmtMs(m.avgTurnMs)}`} delta={dl(m.p50, p?.p50, { higherIsBetter: false })} />
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <Panel title="Coworker sessions per day" kpiIds={[2]} className="xl:col-span-2"
          onExport={() => downloadCsv('coworker-sessions-per-day.csv', ['Day (UTC)', 'Sessions'], m.daily.map(d => [d.day, d.sessions]))}>
          <TrendChart points={m.daily} />
        </Panel>
        <Panel title="Where Coworker is used" kpiIds={[4]}>
          <BarList items={(s.surfaces || []).map(r => ({ label: surfaceLabel(String(r.surface)), value: num(r.sessions) ?? 0 }))} format={v => plural(v, 'session')} />
        </Panel>
      </div>

      {(() => {
        const c = m.counts;
        const pc = p?.counts;
        const objs = objectUse(s.object_360);
        const pobjs = objectUse(prev.data?.sections.object_360);
        const lbl = (o: ObjectUse) => objectLabel(o.object);
        const skillChips = (s.skills || []).slice(0, 3).map(r => ({ label: skillLabel(String(r.skill), r.label), value: num(r.runs) ?? 0 }));
        const agentChips = (s.delegations || []).slice(0, 3).map(r => ({ label: str(r.agent).replace(/^QuickPages__/, ''), value: num(r.runs) ?? 0 }));
        const failChips = topBy(s.actions || [], r => num(r.failed) ?? 0, r => actionLabel(String(r.action)));
        const I = (v: number | null | undefined) => fmtInt(v ?? null);
        const lowerBetter = { higherIsBetter: false };
        return (
          <section className="space-y-3">
            <PageHeader title="Key numbers" subtitle="Plain counts for the period. Click a tile for the detail behind it; arrows compare with the previous period." />
            <Tabs value={tab} onValueChange={chooseTab}>
              <TabsList variant="line" className="h-9! gap-4 border-b border-slate-200 w-full justify-start rounded-none px-0">
                <TabsTrigger value="activity" className="flex-none px-1">Activity <span className="rounded-full bg-slate-100 px-1.5 text-xs text-slate-600 tabular-nums">{fmtInt(c.sessions)} conv.</span></TabsTrigger>
                <TabsTrigger value="changes" className="flex-none px-1">Record changes <span className="rounded-full bg-slate-100 px-1.5 text-xs text-slate-600 tabular-nums">{fmtInt(c.recordsChanged)}</span></TabsTrigger>
                <TabsTrigger value="objects" className="flex-none px-1">By business object <span className="rounded-full bg-slate-100 px-1.5 text-xs text-slate-600 tabular-nums">{fmtInt(objs.length)}</span></TabsTrigger>
              </TabsList>
              <TabsContent value="activity" className="mt-2 animate-page-in">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
              <KeyNumber icon={MessagesSquare} label="Conversations" value={I(c.sessions)} sub={`${I(m.users)} ${m.users === 1 ? 'user' : 'users'}`} delta={dl(c.sessions, pc?.sessions)} to="/sessions" />
              <KeyNumber icon={Repeat2} label="Turns (requests)" value={I(c.turns)} sub={`${fmtDec(m.turnsPerSession)} per conversation`} delta={dl(c.turns, pc?.turns)} to="/sessions" />
              <KeyNumber icon={Zap} label="Actions run" value={I(c.actions)} sub={`${fmtDec(c.actions !== null && m.sessions ? c.actions / m.sessions : null)} per conversation`} delta={dl(c.actions, pc?.actions)} to="/requests" />
              <KeyNumber icon={Sparkles} label="Skill runs" value={I(c.skillRuns)} sub={`${fmtPct(m.skillRate)} of conversations used a skill`} detail={skillChips} delta={dl(c.skillRuns, pc?.skillRuns)} to="/skills" />
              <KeyNumber icon={Database} label="Read queries" value={I(c.readQueries)} sub={`${fmtInt(m.querySessions)} conversations · ${fmtDec(m.queriesPerSession)} per conversation`} detail={topBy(objs, o => o.reads, lbl)} delta={dl(c.readQueries, pc?.readQueries)} to="/reads" />
              <KeyNumber icon={Rows3} label="Records read" value={I(c.recordsRead)} sub="rows returned by read queries" detail={topBy(objs, o => o.rows, lbl)} delta={dl(c.recordsRead, pc?.recordsRead)} to="/reads" />
              <KeyNumber icon={FileSearch} label="Records opened" value={I(c.recordsOpened)} sub="full record look-ups" detail={topBy(objs, o => o.opened, lbl)} delta={dl(c.recordsOpened, pc?.recordsOpened)} to="/sessions" />
              <KeyNumber icon={Search} label="Searches" value={I(c.searches)} sub="enterprise searches" delta={dl(c.searches, pc?.searches)} to="/requests" />
              <KeyNumber icon={Share2} label="Delegations" value={I(c.delegations)} sub={`to other agents · ${fmtPct(m.delegationRate)} of conversations`} detail={agentChips} delta={dl(c.delegations, pc?.delegations)} to="/delegation" />
              <KeyNumber icon={AlertTriangle} label="Failed actions" value={I(c.failedActions)} tone={(c.failedActions ?? 0) > 0 ? 'warn' : 'good'}
                sub={`${fmtPct(c.failedActions !== null && c.actions ? c.failedActions / c.actions : null, 1)} of actions · ${I(num(m.ease.failed_action_sessions))} conversations`} detail={failChips} delta={dl(c.failedActions, pc?.failedActions, lowerBetter)} to="/patterns" />
            </div>
              </TabsContent>
              <TabsContent value="changes" className="mt-2 space-y-3 animate-page-in">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
              <KeyNumber icon={FilePlus2} label="Records created" value={I(c.created)} tone="good"
                sub={`${I(c.createAttempts)} create actions · ${I(c.createdData)} data, ${I(c.createdConfig)} skills`} detail={topBy(objs, o => o.created, lbl)} delta={dl(c.created, pc?.created)} to="/changes" />
              <KeyNumber icon={FilePen} label="Records updated" value={I(c.updated)}
                sub={`${I(c.updateAttempts)} update actions`} detail={topBy(objs, o => o.updated, lbl)} delta={dl(c.updated, pc?.updated)} to="/changes" />
              <KeyNumber icon={FileX2} label="Records deleted" value={I(c.deleted)}
                sub={`${I(c.deleteAttempts)} delete actions`} detail={topBy(objs, o => o.deleted, lbl)} delta={dl(c.deleted, pc?.deleted)} to="/changes" />
              <KeyNumber icon={Layers} label="Distinct records changed" value={I(c.recordsChanged)} sub={`from ${I(c.writeActions)} write actions`} detail={topBy(objs, o => o.created + o.updated + o.deleted, lbl)} delta={dl(c.recordsChanged, pc?.recordsChanged)} to="/changes" />
              <KeyNumber icon={Hourglass} label="Confirmation requests" value={I(c.askedToConfirm)} sub="proposed changes Coworker asked to confirm" delta={dl(c.askedToConfirm, pc?.askedToConfirm)} to="/changes" />
              <KeyNumber icon={ShieldAlert} label="Failed writes" value={I(c.failedWrites)} tone={(c.failedWrites ?? 0) > 0 ? 'bad' : 'good'}
                sub={`${fmtPct(c.failedWrites !== null && c.writeActions ? c.failedWrites / c.writeActions : null)} of write actions`} detail={topBy(objs, o => o.failedWrites, lbl)} delta={dl(c.failedWrites, pc?.failedWrites, lowerBetter)} to="/changes" />
            </div>
            <div className="text-xs text-slate-400">Created, updated and deleted count completed writes only. Proposals awaiting confirmation and failed attempts are shown separately, so nothing is double counted.</div>
              </TabsContent>
              <TabsContent value="objects" className="mt-2 space-y-3 animate-page-in">
            {(() => {
              const CORE: [string, string][] = [['Case', 'Cases'], ['Account', 'Accounts'], ['Opportunity', 'Opportunities'], ['Contact', 'Contacts'], ['Lead', 'Leads']];
              const zero = (o: string): ObjectUse => ({ object: o, reads: 0, rows: 0, opened: 0, created: 0, updated: 0, deleted: 0, failedWrites: 0, writeActions: 0, sessions: 0, total: 0 });
              const get = (list: ObjectUse[], o: string) => list.find(x => x.object === o) || zero(o);
              const others = objs.filter(o => !CORE.some(([k]) => k === o.object));
              const sumO = (list: ObjectUse[]) => list.reduce((a, o) => ({ ...a, reads: a.reads + o.reads, rows: a.rows + o.rows, opened: a.opened + o.opened,
                created: a.created + o.created, updated: a.updated + o.updated, deleted: a.deleted + o.deleted, total: a.total + o.total }), zero('Other'));
              const ot = sumO(others);
              const pot = sumO(pobjs.filter(o => !CORE.some(([k]) => k === o.object)));
              return (
                <>
                  <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
                    {CORE.map(([api, label]) => {
                      const o = get(objs, api);
                      return <ObjectTile key={api} name={label} total={o.total} reads={o.reads} rows={o.rows} opened={o.opened} created={o.created} updated={o.updated} deleted={o.deleted}
                        sessions={o.sessions} muted={!o.total} delta={dl(o.total, prev.data ? get(pobjs, api).total : undefined)} to="/changes" />;
                    })}
                    <ObjectTile name={`Other objects (${others.length})`} total={ot.total} reads={ot.reads} rows={ot.rows} opened={ot.opened} created={ot.created} updated={ot.updated} deleted={ot.deleted}
                      sessions={null} delta={dl(ot.total, prev.data ? pot.total : undefined)} to="/changes"
                      extra={others.slice(0, 4).map(o => `${objectLabel(o.object)} ${o.total}`).join(' · ')} />
                  </div>
                  <div className="text-xs text-slate-400">“Times used” = read queries + records opened + write actions on that object. Created, updated and deleted count completed writes. Full per-object detail is under Record changes → Object 360.</div>
                </>
              );
            })()}
              </TabsContent>
            </Tabs>
          </section>
        );
      })()}


      <div className="grid gap-6 xl:grid-cols-2">
        <Panel title="Top skills" kpiIds={[5]} right={<Link to="/skills" className="flex items-center gap-1 text-xs text-sky-700 hover:underline">All skills <ArrowRight className="h-3 w-3" /></Link>}>
          <BarList items={skillItems} format={v => plural(v, 'run')} emptyText="No skill runs in this period." />
        </Panel>
        <Panel title="What Coworker does" kpiIds={[16]} right={<Link to="/requests" className="flex items-center gap-1 text-xs text-sky-700 hover:underline">Action detail <ArrowRight className="h-3 w-3" /></Link>}>
          <Donut items={m.actionsByCategory} centerLabel="actions" />
        </Panel>
      </div>
    </div>
  );
}
