import { useState } from 'react';
import { useInsights, useView } from '@/lib/state';
import { overviewMetrics } from '@/lib/metrics';
import { actionCategory, actionLabel, downloadCsv, fmtDateTime, fmtInt, fmtMs, fmtPct, first, num, rate, skillLabel, str, sum } from '@/lib/format';
import { BarList, Donut, Empty, ErrorBox, KpiTile, PageHeader, Panel, Pill, SectionErrors, PageSkeleton } from '@/components/insights/kit';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';

const KINDS = ['All', 'Skill', 'Enterprise search', 'Delegation', 'Record lookup'] as const;

export default function Requests() {
  const { baseline } = useInsights();
  const ov = useView('overview');
  const rq = useView('requests');
  const [kind, setKind] = useState<(typeof KINDS)[number]>('All');
  const m = overviewMetrics(ov.data, baseline);
  if (ov.error || rq.error) return <ErrorBox message={(ov.error || rq.error)!} />;
  if (!m || !rq.data) return <PageSkeleton tiles={4} />;

  const requests = rq.data.sections.requests || [];
  const shown = requests.filter(r => kind === 'All' || r.kind === kind);
  const actions = ov.data!.sections.actions || [];
  const writes = actions.filter(a => actionCategory(String(a.action)) === 'Write');
  const writeRuns = sum(writes, 'runs');
  const confirm = sum(writes, 'needs_confirmation');
  const top = requests[0];

  return (
    <div className="space-y-6">
      <PageHeader title="Requests & actions" subtitle="What people ask Coworker for most, and the actions Coworker takes to deliver it." />
      <SectionErrors errors={rq.data.errors} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile id={14} value={top ? (top.kind === 'Skill' ? skillLabel(String(top.request)) : str(top.request).slice(0, 40)) : '—'}
          sub={top ? `${top.kind} · ${fmtInt(num(top.runs))} times in ${fmtInt(num(top.sessions))} sessions` : 'No requests recorded'} />
        <KpiTile id={16} value={fmtInt(m.totalActions)} sub={`${m.actionsByCategory.map(c => `${c.label} ${fmtPct(rate(c.value, m.totalActions))}`).slice(0, 3).join(' · ')}`} />
        <KpiTile id={17} value={fmtInt(writeRuns)} sub={`${fmtPct(rate(confirm, writeRuns))} asked the user to confirm first`} />
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-[13px] font-medium text-slate-600">Actions per session</div>
          <div className="mt-2 text-[28px] font-semibold tabular-nums text-slate-900">{m.sessions ? (m.totalActions / m.sessions).toFixed(1) : '—'}</div>
          <div className="mt-1 text-xs text-slate-500">work Coworker does per conversation</div>
        </div>
      </div>

      <div className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-xs text-sky-900">
        Raw typed prompts are not recorded for Coworker sessions in this org, so requests come from what Coworker recorded itself:
        the skill it ran, its enterprise search queries, the requests it sent to other agents and the records it opened.
      </div>

      {(() => {
        const outs = rq.data!.sections.outputs || [];
        const rs = first(rq.data!.sections.reply_stats);
        const label = (k: string) => k.includes('__') ? `Action output: ${k.split('__')[1].replace(/([a-z])([A-Z])/g, '$1 $2')} (${k.split('__')[0]})` : k;
        return (
          <div className="grid gap-6 xl:grid-cols-3">
            <Panel title="Outputs produced" kpiIds={[43]} className="xl:col-span-2"
              onExport={() => downloadCsv('coworker-outputs.csv', ['Output', 'Count', 'Sessions'], outs.map(o => [label(String(o.kind)), num(o.outputs), num(o.sessions)]))}>
              <BarList items={outs.map(o => ({ label: label(String(o.kind)), value: num(o.outputs) ?? 0, hint: `${fmtInt(num(o.sessions))} sessions` }))} color="bg-emerald-600" emptyText="No replies in this period." />
            </Panel>
            <div className="grid gap-4">
              <KpiTile id={43} value={fmtInt(num(rs.replies))} sub={`replies · median ${fmtInt(num(rs.p50_chars))} characters · average ${fmtInt(num(rs.avg_chars))}`} />
              <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="text-[13px] font-medium text-slate-600">Latest Coworker reply</div>
                <div className="mt-2 text-lg font-semibold text-slate-900">{fmtDateTime(rs.last_reply)}</div>
                <div className="mt-1 text-xs text-slate-500">Shows how fresh the trace data is.</div>
              </div>
            </div>
          </div>
        );
      })()}

      <Panel title="Most used requests" kpiIds={[14]}
        right={
          <div className="flex gap-1">
            {KINDS.map(k => (
              <button key={k} onClick={() => setKind(k)}
                className={cn('rounded-md px-2 py-1 text-xs', kind === k ? 'bg-sky-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200')}>{k}</button>
            ))}
          </div>
        }
        onExport={() => downloadCsv('coworker-top-requests.csv', ['Type', 'Request', 'Times', 'Sessions'], shown.map(r => [String(r.kind), str(r.request), num(r.runs), num(r.sessions)]))}>
        {shown.length ? (
          <Table>
            <TableHeader><TableRow><TableHead className="w-12">#</TableHead><TableHead>Request</TableHead><TableHead>Type</TableHead><TableHead className="text-right">Times</TableHead><TableHead className="text-right">Sessions</TableHead></TableRow></TableHeader>
            <TableBody>
              {shown.map((r, i) => (
                <TableRow key={i}>
                  <TableCell className="text-slate-400">{i + 1}</TableCell>
                  <TableCell className="max-w-[640px] whitespace-normal break-words text-sm">{r.kind === 'Skill' ? <span className="font-medium">{skillLabel(String(r.request))}</span> : str(r.request)}</TableCell>
                  <TableCell><Pill>{String(r.kind)}</Pill></TableCell>
                  <TableCell className="text-right tabular-nums">{fmtInt(num(r.runs))}</TableCell>
                  <TableCell className="text-right tabular-nums">{fmtInt(num(r.sessions))}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : <Empty text="No requests of this type in this period." />}
      </Panel>

      <div className="grid gap-6 xl:grid-cols-5">
        <Panel title="Action mix" kpiIds={[16]} className="xl:col-span-2">
          <Donut items={m.actionsByCategory} centerLabel="actions" />
        </Panel>
        <Panel title="Every action Coworker took" kpiIds={[16, 17, 19]} className="xl:col-span-3"
          onExport={() => downloadCsv('coworker-actions.csv', ['Action', 'Category', 'Runs', 'Sessions', 'Avg ms', 'Needed confirmation', 'Errors'],
            actions.map(a => [actionLabel(String(a.action)), actionCategory(String(a.action)), num(a.runs), num(a.sessions), num(a.avg_ms), num(a.needs_confirmation), num(a.errors)]))}>
          <Table>
            <TableHeader><TableRow><TableHead>Action</TableHead><TableHead>Category</TableHead><TableHead className="text-right">Runs</TableHead><TableHead className="text-right">Sessions</TableHead><TableHead className="text-right">Avg time</TableHead><TableHead className="text-right">Confirm</TableHead></TableRow></TableHeader>
            <TableBody>
              {actions.map(a => (
                <TableRow key={String(a.action)}>
                  <TableCell className="font-medium">{actionLabel(String(a.action))}</TableCell>
                  <TableCell><Pill tone={actionCategory(String(a.action)) === 'Write' ? 'warn' : 'default'}>{actionCategory(String(a.action))}</Pill></TableCell>
                  <TableCell className="text-right tabular-nums">{fmtInt(num(a.runs))}</TableCell>
                  <TableCell className="text-right tabular-nums">{fmtInt(num(a.sessions))}</TableCell>
                  <TableCell className="text-right tabular-nums">{fmtMs(num(a.avg_ms))}</TableCell>
                  <TableCell className="text-right tabular-nums">{fmtInt(num(a.needs_confirmation))}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Panel>
      </div>
    </div>
  );
}
