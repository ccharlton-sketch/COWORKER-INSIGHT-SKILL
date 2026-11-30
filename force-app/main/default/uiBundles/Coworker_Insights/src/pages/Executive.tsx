import { useMemo } from 'react';
import { Link } from 'react-router';
import { AlertTriangle, CheckCircle2, Printer } from 'lucide-react';
import { useInsights, useView, useViewWith } from '@/lib/state';
import { overviewMetrics } from '@/lib/metrics';
import { fmtDateTime, fmtDec, fmtInt, fmtMoney, fmtPct, num, rate, str } from '@/lib/format';
import { BarList, ErrorBox, KpiTile, Panel, Pill, PageSkeleton } from '@/components/insights/kit';
import { usageTotal } from '@/lib/usage';
import { actualFor, fmtMeasure, progress, progressLabel, progressTone } from '@/lib/usecases';

const WINDOW = 168;

interface Point { tone: 'good' | 'warn'; text: string; to?: string }

export default function Executive() {
  const { filters } = useInsights();
  const ov = useView('overview');
  const us = useView('usage');
  const qu = useView('quality');
  const tm = useView('teams');
  const fuF = useMemo(() => ({ ...filters, window: WINDOW }), [filters]);
  const fu = useViewWith('followup', fuF);

  const err = ov.error || us.error || qu.error || tm.error;
  if (err) return <ErrorBox message={err} />;
  if (!ov.data) return <PageSkeleton tiles={5} />;
  const d = ov.data;
  const m = overviewMetrics(d)!;
  const st = d.settings;
  const cur = st?.currency || 'USD';
  const usage = us.data ? usageTotal(us.data.sections.usage_cube, st) : null;
  const hasRate = st?.creditsPerUnit != null;
  const spend = usage ? (hasRate ? usage.credits ?? 0 : usage.metered) : null;
  const hours = m.value.hours;
  const perHour = spend !== null && hours ? spend / hours : null;

  const q = qu.data?.sections.quality_cube;
  const qSum = (k: string) => (q || []).reduce((a, r) => a + (num(r[k]) ?? 0), 0);
  const qTurns = qSum('turns');
  const partial = q ? rate(qSum('partial_turns'), qTurns) : null;
  const ids = q ? rate(qSum('id_turns'), qTurns) : null;

  const elig = tm.data?.eligibility;
  const usedIds = new Set((tm.data?.sections.user_scorecard || []).map(r => String(r.uid)));
  const eligUsed = elig ? elig.users.filter(u => usedIds.has(u.id)).length : null;
  const participation = elig && elig.total ? rate(eligUsed, elig.total) : null;

  const ft = fu.data?.followUp?.totals;
  const follow = ft && ft.records ? rate(ft.records_actioned, ft.records) : null;
  const out = fu.data?.followUp?.outcomes;

  const themes = new Map<string, number>();
  (d.sections.theme_cube || []).forEach(r => { const t = str(r.theme); if (t && t !== 'Conversation only') themes.set(t, (themes.get(t) ?? 0) + (num(r.turns) ?? 0)); });
  const topThemes = [...themes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const ucs = (d.useCases || []).filter(u => u.status !== 'Retired').map(uc => {
    const a = actualFor(uc, d.sections.theme_cube, d.baselines, fu.data?.followUp);
    return { uc, a, p: progress(uc, a.value) };
  });

  // Plain-language headline.
  const sentences: string[] = [];
  sentences.push(`${fmtInt(m.users)} ${m.users === 1 ? 'person' : 'people'} used Coworker in ${fmtInt(m.sessions)} sessions and ${fmtInt(m.turns)} requests between ${filters.from} and ${filters.to}${participation !== null ? `, ${fmtPct(participation)} of the ${fmtInt(elig!.total)} with access` : ''}.`);
  if (topThemes[0]) sentences.push(`Most work was ${topThemes[0][0].toLowerCase()}${topThemes[1] ? `, then ${topThemes[1][0].toLowerCase()}` : ''}.`);
  sentences.push(hours !== null ? `Estimated time returned is ${fmtDec(hours)} hours${m.value.provisional ? ' (provisional until baselines are approved)' : ''}.` : 'Time returned is not estimated yet because no baselines are set.');
  if (spend !== null) sentences.push(hasRate ? `Coworker used about ${fmtDec(spend)} Flex Credits${usage?.cost != null ? ` (≈ ${fmtMoney(usage.cost, cur)})` : ''}${perHour !== null ? `, or ${fmtDec(perHour)} credits per hour returned` : ''}.` : `Coworker recorded ${fmtInt(spend)} metered usage units; add a rate card to see credits and cost.`);
  if (m.easeScore !== null) sentences.push(`${fmtPct(m.easeScore)} of sessions went smoothly (Ease Score).`);

  const points: Point[] = [];
  if (!m.value.baselineCount) points.push({ tone: 'warn', text: 'No time baselines: agree minutes per skill with the process owner to report hours returned.', to: '/value#baselines' });
  else if (m.value.provisional) points.push({ tone: 'warn', text: 'Hours returned use Draft baselines; approve them to make the figure final.', to: '/value#baselines' });
  if (!hasRate) points.push({ tone: 'warn', text: 'No credit rate card: credits and cost are shown as usage units.', to: '/settings' });
  if (partial !== null && partial >= 0.1) points.push({ tone: 'warn', text: `${fmtPct(partial)} of requests gave a partial answer on large data (row limit hit or "first N" reply).`, to: '/quality' });
  if (ids !== null && ids >= 0.03) points.push({ tone: 'warn', text: `${fmtPct(ids)} of replies showed raw record IDs instead of names.`, to: '/quality' });
  if (m.easeScore !== null && m.easeScore < 0.5) points.push({ tone: 'warn', text: `Fewer than half of sessions went smoothly (Ease Score ${fmtPct(m.easeScore)}); see where people struggle.`, to: '/ease' });
  if (elig && elig.total && eligUsed !== null && eligUsed < elig.total) points.push({ tone: 'warn', text: `${fmtInt(elig.total - eligUsed)} of ${fmtInt(elig.total)} people with Coworker access did not use it in this period.`, to: '/teams' });
  if (follow !== null && follow === 0) points.push({ tone: 'warn', text: `None of the ${fmtInt(ft!.records)} Cases and Opportunities Coworker surfaced had activity within 7 days.`, to: '/followup' });
  if (!ucs.length) points.push({ tone: 'warn', text: 'No use cases agreed with business owners yet.', to: '/usecases' });
  if (follow !== null && follow > 0) points.push({ tone: 'good', text: `${fmtPct(follow)} of surfaced records were worked on within 7 days.`, to: '/followup' });
  if (out && out.opps_advanced) points.push({ tone: 'good', text: `${fmtInt(out.opps_advanced)} surfaced opportunities moved to a later stage within 7 days.`, to: '/followup' });
  if (m.returningRate !== null && m.returningRate >= 0.5) points.push({ tone: 'good', text: `${fmtPct(m.returningRate)} of users came back on another day.` });
  const met = ucs.filter(u => (u.p ?? 0) >= 1).length;
  if (met) points.push({ tone: 'good', text: `${met} use case${met === 1 ? '' : 's'} at or above target.`, to: '/usecases' });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-xs font-medium uppercase tracking-wide text-sky-700">Executive summary · KPI 64</div>
          <h1 className="mt-1 text-2xl font-semibold text-slate-900">Coworker: {filters.from} to {filters.to}</h1>
          <div className="text-xs text-slate-500">Live from Agentforce session traces in Data Cloud · as of {fmtDateTime(d.asOf)}</div>
        </div>
        <div className="flex gap-2 print:hidden">
          <Link to="/settings" className="flex h-8 items-center rounded-md border border-slate-200 px-3 text-sm text-slate-700 hover:bg-slate-50">
            Email digest: {st?.digestFrequency && st.digestFrequency !== 'Off' ? st.digestFrequency.toLowerCase() : 'off'}
          </Link>
          <button onClick={() => window.print()} className="flex h-8 items-center gap-1.5 rounded-md bg-sky-600 px-3 text-sm font-medium text-white hover:bg-sky-700">
            <Printer className="h-4 w-4" /> Print or save as PDF
          </button>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5 text-[15px] leading-relaxed text-slate-800 shadow-sm">{sentences.join(' ')}</div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile id={1} value={fmtInt(m.users)} sub={participation !== null ? `${fmtPct(participation)} of ${fmtInt(elig!.total)} people with access` : `${fmtInt(m.sessions)} sessions`} />
        <KpiTile id={15} value={hours !== null ? `${fmtDec(hours)} h` : ''} unavailable={m.value.unavailable} tone={m.value.provisional ? 'warn' : 'good'}
          sub={m.value.provisional ? 'Provisional: Draft baselines' : `${fmtInt(m.value.valued)} requests valued`} />
        <KpiTile id={53} value={spend === null ? '' : hasRate ? fmtDec(spend) : fmtInt(spend)} loading={us.loading && !us.data}
          sub={hasRate ? `Flex Credits (est.)${usage?.cost != null ? ` · ≈ ${fmtMoney(usage.cost, cur)}` : ''}` : 'metered usage units (no rate card)'} />
        <KpiTile id={54} value={perHour !== null ? fmtDec(perHour) : ''} unavailable={perHour === null ? (hours === null ? 'Needs baselines.' : 'Needs usage data.') : undefined}
          sub={`${hasRate ? 'credits' : 'units'} per hour returned`} />
        <KpiTile id={18} value={fmtPct(m.easeScore)} tone={m.easeScore !== null && m.easeScore < 0.5 ? 'bad' : 'good'} sub="sessions with no struggle signal" />
        <KpiTile id={49} value={follow !== null ? fmtPct(follow) : ''} loading={fu.loading && !fu.data} unavailable={!fu.loading && follow === null ? 'No closed 7-day windows yet.' : undefined}
          sub={ft ? `of ${fmtInt(ft.records)} surfaced Cases and Opportunities worked on within 7 days` : ''} />
        <KpiTile id={58} value={partial !== null ? fmtPct(partial) : ''} loading={qu.loading && !qu.data} tone={partial !== null && partial >= 0.1 ? 'warn' : 'good'} sub="requests with a partial answer on large data" />
        <KpiTile id={63} value={ucs.length ? `${met} / ${ucs.length}` : '—'} tone={ucs.length && met === ucs.length ? 'good' : 'warn'} sub="use cases at or above target" />
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Panel title="What needs attention, and what is working">
          {points.length ? (
            <ul className="space-y-2">
              {points.map((p, i) => (
                <li key={i} className="flex items-start gap-2 text-sm">
                  {p.tone === 'good' ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />}
                  <span className="text-slate-800">{p.text}{p.to && <Link to={p.to} className="ml-1 text-sky-700 hover:underline print:hidden">Details</Link>}</span>
                </li>
              ))}
            </ul>
          ) : <div className="text-sm text-slate-500">Nothing stands out this period.</div>}
        </Panel>
        <Panel title="Top request themes" kpiIds={[45]}>
          <BarList items={topThemes.map(([t, n]) => ({ label: t, value: n, hint: fmtPct(rate(n, m.turns)) }))} format={v => `${fmtInt(v)} req.`} emptyText="No requests in this period." />
        </Panel>
      </div>

      <Panel title="Use cases agreed with business owners" kpiIds={[63]}>
        {ucs.length ? (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {ucs.map(({ uc, a, p }) => (
              <div key={uc.id} className="rounded-lg border border-slate-200 p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="font-medium text-slate-900">{uc.name}</div>
                  <Pill tone={progressTone(p)}>{progressLabel(p)}</Pill>
                </div>
                <div className="mt-1 text-xs text-slate-500">{uc.measure} · owner {uc.owner || 'not set'}</div>
                <div className="mt-2 text-sm"><b>{fmtMeasure(uc.measure, a.value)}</b> <span className="text-slate-500">vs target {fmtMeasure(uc.measure, num(uc.target))}</span></div>
              </div>
            ))}
          </div>
        ) : <div className="text-sm text-slate-500">No use cases yet. <Link to="/usecases" className="text-sky-700 hover:underline print:hidden">Add them on the Use-case KPIs page.</Link></div>}
      </Panel>

      <p className="text-xs text-slate-400">
        Exact aggregates from session traces. Hours use org-wide baselines; credits use the Settings rate card. Follow-through and outcomes use a 7-day window and are correlation, not attribution.
      </p>
    </div>
  );
}
