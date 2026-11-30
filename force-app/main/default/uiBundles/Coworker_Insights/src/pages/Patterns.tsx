import { useInsights, useView } from '@/lib/state';
import { first } from '@/lib/format';
import { actionLabel, downloadCsv, fmtDateTime, fmtInt, fmtMs, fmtPct, num, rate, str } from '@/lib/format';
import { BarList, Empty, ErrorBox, Heatmap, KpiTile, PageHeader, Panel, Pill, SectionErrors, PageSkeleton } from '@/components/insights/kit';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

const DOW = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const ERROR_FIX: Record<string, string> = {
  INVALID_FIELD: 'Coworker guessed a field that does not exist. Add the right field names to the skill.',
  MALFORMED_QUERY: 'The read query was not valid. Give the skill a tested query pattern.',
  FUNCTIONALITY_NOT_ENABLED: 'A feature is off for this user or org. Enable it or stop offering the request.',
  SkillNotFoundError: 'A skill was called that does not exist for this agent (renamed or deleted).',
  HTTPError: 'A service call was rejected or dropped. Check the service and retry behaviour.',
};

export default function Patterns() {
  const { filters } = useInsights();
  const { data, error } = useView('patterns');
  if (error) return <ErrorBox message={error} />;
  if (!data) return <PageSkeleton tiles={4} />;
  const s = data.sections;
  const heat = (s.heatmap || []).map(r => ({ dow: num(r.dow) ?? 0, hr: num(r.hr) ?? 0, value: num(r.sessions) ?? 0 }));
  const peak = [...heat].sort((a, b) => b.value - a.value)[0];
  const byDow = DOW.slice(1).map((d, i) => ({ label: d, value: heat.filter(c => c.dow === i + 1).reduce((a, c) => a + c.value, 0) }));
  const latency = [...(s.latency || [])].sort((a, b) => (num(b.total_ms) ?? 0) - (num(a.total_ms) ?? 0));
  const totalMs = latency.reduce((a, r) => a + (num(r.total_ms) ?? 0), 0);
  const failures = s.failures || [];
  const totalFailures = failures.reduce((a, r) => a + (num(r.failures) ?? 0), 0);
  const totalRuns = latency.reduce((a, r) => a + (num(r.runs) ?? 0), 0);
  const paths = s.paths || [];
  const transitions = (s.transitions || []).filter(r => r.from_action !== r.to_action);
  const loops = (s.transitions || []).filter(r => r.from_action === r.to_action);
  const byAction = new Map<string, number>();
  failures.forEach(r => byAction.set(String(r.action), (byAction.get(String(r.action)) ?? 0) + (num(r.failures) ?? 0)));
  const pathLabel = (r: Record<string, unknown>) => [r.a1, r.a2, r.a3].filter(x => x && str(x)).map(x => actionLabel(String(x))).join('  →  ');

  return (
    <div className="space-y-6">
      <PageHeader title="Patterns & reliability" subtitle="When people use Coworker, how it usually solves requests, where users wait and what breaks." />
      <SectionErrors errors={data.errors} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile id={29} value={peak ? `${DOW[peak.dow].slice(0, 3)} ${String(peak.hr).padStart(2, '0')}:00` : '—'} sub={peak ? `Busiest hour (UTC) · ${fmtInt(peak.value)} sessions` : 'No sessions'} />
        <KpiTile id={31} value={fmtPct(rate(totalFailures, totalRuns), 1)} tone={totalFailures ? 'warn' : 'good'} sub={`${fmtInt(totalFailures)} of ${fmtInt(totalRuns)} actions failed`} />
        <KpiTile id={32} value={latency[0] ? actionLabel(String(latency[0].action)) : '—'} sub={latency[0] ? `${fmtPct(rate(num(latency[0].total_ms), totalMs))} of all action time · p90 ${fmtMs(num(latency[0].p90_ms))}` : ''} />
        <KpiTile id={33} value={paths[0] ? actionLabel(String(paths[0].a1)) : '—'} sub={paths[0] ? `Most common opening: ${pathLabel(paths[0])}` : 'No sessions'} />
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <Panel title="Activity heatmap · weekday × hour (UTC)" kpiIds={[29]} className="xl:col-span-2"
          onExport={() => downloadCsv('coworker-activity-heatmap.csv', ['Weekday', 'Hour (UTC)', 'Sessions'], heat.map(c => [DOW[c.dow], c.hr, c.value]))}>
          <Heatmap cells={heat} />
        </Panel>
        <Panel title="Sessions by weekday" kpiIds={[29]}>
          <BarList items={byDow} format={v => `${fmtInt(v)}`} />
        </Panel>
      </div>

      {(() => {
        const w = first(s.wait_breakdown);
        const turnMs = num(w.turn_ms) ?? 0;
        const actMs = num(w.action_ms) ?? 0;
        const think = Math.max(0, turnMs - actMs);
        const share = turnMs ? actMs / turnMs : null;
        return (
          <Panel title="Where the wait goes" kpiIds={[41]}>
            <div className="grid gap-6 lg:grid-cols-3">
              <div className="lg:col-span-2">
                <div className="flex h-6 overflow-hidden rounded-full bg-slate-100">
                  <div className="flex items-center justify-center bg-sky-600 text-xs font-medium text-white" style={{ width: `${(share ?? 0) * 100}%` }}>{share !== null && share > 0.08 ? `Actions ${fmtPct(share)}` : ''}</div>
                  <div className="flex flex-1 items-center justify-center bg-violet-400 text-xs font-medium text-white">Reasoning &amp; writing {fmtPct(share === null ? null : 1 - share)}</div>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                  <div><div className="text-xs text-slate-500">Total wait</div><div className="font-semibold tabular-nums">{fmtMs(turnMs)}</div></div>
                  <div><div className="text-xs text-slate-500">Inside actions</div><div className="font-semibold tabular-nums">{fmtMs(actMs)}</div></div>
                  <div><div className="text-xs text-slate-500">Reasoning &amp; writing</div><div className="font-semibold tabular-nums">{fmtMs(think)}</div></div>
                  <div><div className="text-xs text-slate-500">Median per turn</div><div className="font-semibold tabular-nums">{fmtMs(num(w.p50_reasoning_ms))} thinking · {fmtMs(num(w.p50_action_ms))} actions</div></div>
                </div>
              </div>
              <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
                {fmtInt(num(w.no_action_turns))} of {fmtInt(num(w.turns))} turns were answered without any action. When most of the wait is reasoning and writing, shorter skills, fewer exploratory steps and more focused answers usually help more than faster queries.
              </div>
            </div>
          </Panel>
        );
      })()}

      <Panel title="Action failure log" kpiIds={[31]}
        onExport={() => downloadCsv('coworker-action-failures.csv', ['Action', 'Error code', 'Reason', 'Failures', 'Sessions', 'Last seen'],
          failures.map(r => [actionLabel(String(r.action)), String(r.error_code), String(r.reason), num(r.failures), num(r.sessions), String(r.last_seen ?? '')]))}>
        {failures.length ? (
          <div className="space-y-6">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader><TableRow><TableHead>Action</TableHead><TableHead>Error</TableHead><TableHead>Reason</TableHead><TableHead className="text-right">Failures</TableHead><TableHead className="text-right">Sessions</TableHead><TableHead>Last seen</TableHead></TableRow></TableHeader>
                <TableBody>
                  {failures.map((r, i) => (
                    <TableRow key={i}>
                      <TableCell className="text-sm">{actionLabel(String(r.action))}</TableCell>
                      <TableCell><Pill tone="bad">{String(r.error_code)}</Pill></TableCell>
                      <TableCell className="min-w-72 text-xs text-slate-700" title={ERROR_FIX[String(r.error_code)]}>{str(r.reason)}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtInt(num(r.failures))}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtInt(num(r.sessions))}</TableCell>
                      <TableCell className="whitespace-nowrap text-xs">{fmtDateTime(r.last_seen)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <div className="grid gap-6 lg:grid-cols-2">
              <div>
                <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Failures by action</div>
                <BarList items={[...byAction.entries()].sort((a, b) => b[1] - a[1]).map(([a, n]) => ({ label: actionLabel(a), value: n }))} color="bg-rose-600" />
              </div>
              <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
                <div className="mb-1 font-semibold text-slate-800">What the codes usually mean</div>
                {[...new Set(failures.map(r => String(r.error_code)))].filter(c => ERROR_FIX[c]).map(c => <p key={c} className="mt-1"><span className="font-mono">{c}</span>: {ERROR_FIX[c]}</p>)}
              </div>
            </div>
          </div>
        ) : <Empty text="No failed actions in this period." />}
      </Panel>

      <Panel title="Slowest steps · where users wait" kpiIds={[32]}
        onExport={() => downloadCsv('coworker-step-latency.csv', ['Action', 'Runs', 'p50 (ms)', 'p90 (ms)', 'Max (ms)', 'Total time (ms)', 'Errors'],
          latency.map(r => [actionLabel(String(r.action)), num(r.runs), num(r.p50_ms), num(r.p90_ms), num(r.max_ms), num(r.total_ms), num(r.errors)]))}>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader><TableRow><TableHead>Action</TableHead><TableHead className="text-right">Runs</TableHead><TableHead className="text-right">p50</TableHead><TableHead className="text-right">p90</TableHead><TableHead className="text-right">Max</TableHead><TableHead className="w-1/4">Share of total action time</TableHead><TableHead className="text-right">Errors</TableHead></TableRow></TableHeader>
            <TableBody>
              {latency.map(r => {
                const share = rate(num(r.total_ms), totalMs) ?? 0;
                const p90 = num(r.p90_ms) ?? 0;
                return (
                  <TableRow key={String(r.action)}>
                    <TableCell className="text-sm">{actionLabel(String(r.action))}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtInt(num(r.runs))}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtMs(num(r.p50_ms))}</TableCell>
                    <TableCell className="text-right">{p90 >= 5000 ? <Pill tone="warn">{fmtMs(p90)}</Pill> : <span className="tabular-nums">{fmtMs(p90)}</span>}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtMs(num(r.max_ms))}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2"><div className="h-2 flex-1 rounded-full bg-slate-100"><div className="h-2 rounded-full bg-sky-600" style={{ width: `${Math.max(1, share * 100)}%` }} /></div><span className="w-10 text-right text-xs tabular-nums">{fmtPct(share)}</span></div>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{fmtInt(num(r.errors))}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      </Panel>

      <div className="grid gap-6">
        <Panel title="Common action paths · first three steps" kpiIds={[33]}
          onExport={() => downloadCsv('coworker-action-paths.csv', ['Path', 'Sessions', 'Struggled'], paths.map(r => [pathLabel(r), num(r.sessions), num(r.struggled)]))}>
          {paths.length ? (
            <Table>
              <TableHeader><TableRow><TableHead>Path</TableHead><TableHead className="text-right">Sessions</TableHead><TableHead className="text-right">Struggle rate</TableHead></TableRow></TableHeader>
              <TableBody>
                {paths.map((r, i) => {
                  const sr = rate(num(r.struggled), num(r.sessions));
                  return (
                    <TableRow key={i}>
                      <TableCell className="text-xs text-slate-800">{pathLabel(r)}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtInt(num(r.sessions))}</TableCell>
                      <TableCell className="text-right"><Pill tone={sr === null ? 'default' : sr >= 0.5 ? 'bad' : sr >= 0.25 ? 'warn' : 'good'}>{fmtPct(sr)}</Pill></TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          ) : <Empty text="No sessions in this period." />}
          <div className="mt-2 text-xs text-slate-400">Repeats of the same action are collapsed; utility look-ups (date, org and user info) are skipped.</div>
        </Panel>
        <Panel title="Most frequent next steps" kpiIds={[33]}>
          <BarList items={transitions.slice(0, 10).map(r => ({ label: `${actionLabel(String(r.from_action))} → ${actionLabel(String(r.to_action))}`, value: num(r.times) ?? 0, hint: `${fmtInt(num(r.sessions))} sessions` }))}
            format={v => `${fmtInt(v)}×`} emptyText="No multi-step sessions in this period." />
          {loops.length > 0 && (
            <div className="mt-4 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">
              Back-to-back repeats: {loops.slice(0, 4).map(r => `${actionLabel(String(r.from_action))} ×${fmtInt(num(r.times))}`).join(' · ')}. Long chains of the same action often mean Coworker is exploring rather than knowing where the data is.
            </div>
          )}
        </Panel>
      </div>
      <div className="text-xs text-slate-400">{filters.from} → {filters.to} (UTC).</div>
    </div>
  );
}
