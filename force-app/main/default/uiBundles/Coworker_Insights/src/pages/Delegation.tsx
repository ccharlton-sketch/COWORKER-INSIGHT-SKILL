import { useInsights, useView } from '@/lib/state';
import { overviewMetrics } from '@/lib/metrics';
import { downloadCsv, fmtInt, fmtMs, fmtPct, num, rate, str, sum, plural } from '@/lib/format';
import { BarList, Empty, ErrorBox, KpiTile, PageHeader, Panel, SectionErrors, PageSkeleton } from '@/components/insights/kit';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

function agentLabel(a: string) {
  if (a.includes('__')) return a.split('__')[1].replace(/([a-z])([A-Z])/g, '$1 $2');
  return a;
}

export default function Delegation() {
  const { baseline } = useInsights();
  const ov = useView('overview');
  const dl = useView('delegation');
  const m = overviewMetrics(ov.data, baseline);
  if (ov.error || dl.error) return <ErrorBox message={(ov.error || dl.error)!} />;
  if (!m || !dl.data) return <PageSkeleton tiles={4} />;

  const rows = dl.data.sections.delegations || [];
  const total = sum(rows, 'runs');
  const followups = sum(rows, 'followups');
  const catalog = (ov.data!.sections.actions || []).find(a => a.action === 'agent_catalog');

  return (
    <div className="space-y-6">
      <PageHeader title="Delegation" subtitle="Which specialist agents Coworker hands work to, and whether those hand-offs complete in one go." />
      <SectionErrors errors={dl.data.errors} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile id={8} value={fmtPct(m.delegationRate)} sub={`${fmtInt(m.delegationSessions)} of ${fmtInt(m.sessions)} sessions delegated`} />
        <KpiTile id={9} value={total ? fmtPct(rate(followups, total)) : ''} unavailable={total ? undefined : 'No delegations in this period.'}
          sub={`${fmtInt(followups)} follow-ups of ${fmtInt(total)} delegations`} tone={rate(followups, total) !== null && rate(followups, total)! > 0.3 ? 'warn' : 'default'} />
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-[13px] font-medium text-slate-600">Agents delegated to</div>
          <div className="mt-2 text-[28px] font-semibold tabular-nums text-slate-900">{rows.filter(r => r.agent !== 'Unknown agent').length}</div>
          <div className="mt-1 text-xs text-slate-500">distinct target agents</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-[13px] font-medium text-slate-600">Agent catalog look-ups</div>
          <div className="mt-2 text-[28px] font-semibold tabular-nums text-slate-900">{fmtInt(num(catalog?.runs) ?? 0)}</div>
          <div className="mt-1 text-xs text-slate-500">times Coworker searched for the right agent</div>
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Panel title="Delegations by agent" kpiIds={[8]}
          onExport={() => downloadCsv('coworker-delegations.csv', ['Agent', 'Delegations', 'Sessions', 'Follow-ups', 'Avg wait (ms)'],
            rows.map(r => [agentLabel(String(r.agent)), num(r.runs), num(r.sessions), num(r.followups), num(r.avg_ms)]))}>
          <BarList items={rows.map(r => ({ label: agentLabel(String(r.agent)), value: num(r.runs) ?? 0, muted: r.agent === 'Unknown agent', hint: plural(num(r.sessions), 'session') }))}
            format={v => `${v}`} color="bg-violet-600" emptyText="Coworker did not delegate in this period." />
        </Panel>
        <Panel title="Hand-off quality" kpiIds={[9, 19]}>
          {rows.length ? (
            <Table>
              <TableHeader><TableRow><TableHead>Agent</TableHead><TableHead className="text-right">Delegations</TableHead><TableHead className="text-right">Follow-ups</TableHead><TableHead className="text-right">Avg wait</TableHead></TableRow></TableHeader>
              <TableBody>
                {rows.map(r => (
                  <TableRow key={String(r.agent)}>
                    <TableCell className="font-medium">{agentLabel(String(r.agent))}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtInt(num(r.runs))}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtInt(num(r.followups))}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtMs(num(r.avg_ms))}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : <Empty text="No delegations in this period." />}
        </Panel>
      </div>

      <Panel title="What users asked delegated agents to do" kpiIds={[14]}>
        {rows.length ? (
          <ul className="divide-y divide-slate-100">
            {rows.filter(r => str(r.sample_request)).map(r => (
              <li key={String(r.agent)} className="py-3">
                <div className="text-xs font-semibold uppercase tracking-wide text-violet-700">{agentLabel(String(r.agent))}</div>
                <div className="mt-1 text-sm text-slate-700">“{str(r.sample_request)}{str(r.sample_request).length >= 178 ? '…' : ''}”</div>
              </li>
            ))}
          </ul>
        ) : <Empty text="No delegation requests in this period." />}
      </Panel>
    </div>
  );
}
