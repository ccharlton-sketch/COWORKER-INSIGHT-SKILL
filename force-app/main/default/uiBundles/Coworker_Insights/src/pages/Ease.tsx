import { Link } from 'react-router';
import { useInsights, useView } from '@/lib/state';
import { easeTone, hotspots, overviewMetrics } from '@/lib/metrics';
import { downloadCsv, fmtDec, fmtInt, fmtMs, fmtPct, num, rate, skillLabel } from '@/lib/format';
import { BarList, ErrorBox, KpiTile, PageHeader, Panel, Pill, SectionErrors, PageSkeleton } from '@/components/insights/kit';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

export default function Ease() {
  const { baseline } = useInsights();
  const ov = useView('overview');
  const sk = useView('skills');
  const rd = useView('reads');
  const m = overviewMetrics(ov.data, baseline);
  if (ov.error) return <ErrorBox message={ov.error} />;
  if (!m) return <PageSkeleton tiles={4} />;

  const e = m.ease;
  const hs = hotspots(e, m.sessions);
  const abandonRate = rate(num(e.abandoned), num(e.ab_scored));
  const oneTurn = rate(num(e.one_turn_sessions), m.sessions);
  const skillStruggle = (sk.data?.sections.skill_struggle || []).map(r => ({ row: r, rate: rate(num(r.struggled), num(r.sessions)) }))
    .sort((a, b) => (b.rate ?? 0) - (a.rate ?? 0));
  const zeroObjects = (rd.data?.sections.objects || []).filter(o => (num(o.zero_results) ?? 0) > 0)
    .sort((a, b) => (num(b.zero_results) ?? 0) - (num(a.zero_results) ?? 0)).slice(0, 8);

  return (
    <div className="space-y-6">
      <PageHeader title="Ease & struggle" subtitle="How easy Coworker is to use, how long people wait, and exactly where they run into trouble." />
      <SectionErrors errors={ov.data?.errors} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile id={18} value={fmtPct(m.easeScore)} tone={easeTone(m.easeScore)}
          sub={`${fmtInt(m.sessions !== null && m.struggled !== null ? m.sessions - m.struggled : null)} smooth · ${fmtInt(m.struggled)} with a struggle signal`} />
        <KpiTile id={19} value={fmtMs(m.p50)} sub={`median wait per answer · p90 ${fmtMs(m.p90)}`} tone={m.p50 !== null && m.p50 > 30000 ? 'warn' : 'default'} />
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-[13px] font-medium text-slate-600">Abandonment rate</div>
          <div className={`mt-2 text-[28px] font-semibold tabular-nums ${abandonRate !== null && abandonRate > 0.3 ? 'text-rose-700' : 'text-slate-900'}`}>{fmtPct(abandonRate)}</div>
          <div className="mt-1 text-xs text-slate-500">{fmtInt(num(e.abandoned))} of {fmtInt(num(e.ab_scored))} scored sessions · avg deflection score {fmtDec(num(e.avg_deflection))}/5</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-[13px] font-medium text-slate-600">Answered in one turn</div>
          <div className="mt-2 text-[28px] font-semibold tabular-nums text-slate-900">{fmtPct(oneTurn)}</div>
          <div className="mt-1 text-xs text-slate-500">{fmtInt(num(e.one_turn_sessions))} sessions needed no follow-up turn</div>
        </div>
      </div>

      <Panel title="Struggle hotspots" kpiIds={[20]}
        onExport={() => downloadCsv('coworker-struggle-hotspots.csv', ['Signal', 'Sessions affected', 'Occurrences', 'Share of sessions', 'Meaning', 'Suggested fix'],
          hs.map(h => [h.signal, h.sessions, h.occurrences, h.share, h.meaning, h.fix]))}>
        <Table>
          <TableHeader><TableRow><TableHead>Signal</TableHead><TableHead className="text-right">Sessions</TableHead><TableHead className="text-right">Share</TableHead><TableHead className="text-right">Occurrences</TableHead><TableHead>What it means</TableHead><TableHead>Where to start</TableHead></TableRow></TableHeader>
          <TableBody>
            {hs.map(h => (
              <TableRow key={h.signal}>
                <TableCell className="font-medium">{h.signal}</TableCell>
                <TableCell className="text-right tabular-nums">{fmtInt(h.sessions)}</TableCell>
                <TableCell className="text-right"><Pill tone={h.share === null ? 'default' : h.share >= 0.3 ? 'bad' : h.share >= 0.1 ? 'warn' : 'good'}>{fmtPct(h.share)}</Pill></TableCell>
                <TableCell className="text-right tabular-nums">{h.occurrences === null ? '—' : fmtInt(h.occurrences)}</TableCell>
                <TableCell className="max-w-80 whitespace-normal text-xs text-slate-600">{h.meaning}</TableCell>
                <TableCell className="max-w-80 whitespace-normal text-xs text-slate-600">{h.fix}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <p className="mt-3 text-xs text-slate-500">
          Abandonment share uses scored sessions as the denominator. <Link to="/sessions?struggled=1" className="text-sky-700 hover:underline">Open the sessions that struggled →</Link>
        </p>
      </Panel>

      <div className="grid gap-6 xl:grid-cols-2">
        <Panel title="Struggle rate by skill" kpiIds={[20, 5]}>
          {sk.loading && !sk.data ? <div className="text-sm text-slate-500">Loading…</div> :
            <BarList items={skillStruggle.map(({ row, rate: rt }) => ({ label: skillLabel(String(row.skill)), value: Math.round((rt ?? 0) * 100), hint: `${fmtInt(num(row.struggled))}/${fmtInt(num(row.sessions))} sessions` }))}
              format={v => `${v}%`} color="bg-rose-500" emptyText="No skill runs in this period." />}
        </Panel>
        <Panel title="Empty reads by object" kpiIds={[13, 20]}>
          {rd.loading && !rd.data ? <div className="text-sm text-slate-500">Loading…</div> :
            <BarList items={zeroObjects.map(o => ({ label: String(o.object), value: num(o.zero_results) ?? 0, hint: `of ${fmtInt(num(o.queries))} queries` }))}
              format={v => `${v} empty`} color="bg-amber-500" emptyText="No empty reads in this period." />}
        </Panel>
      </div>
    </div>
  );
}
