import { NiceSelect } from '@/components/insights/controls';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useInsights, useView } from '@/lib/state';
import { overviewMetrics } from '@/lib/metrics';
import { downloadCsv, fmtDateTime, fmtDec, fmtInt, fmtMs, fmtPct, first, num, rate, str, withOthers, plural } from '@/lib/format';
import { BarList, Empty, ErrorBox, KpiTile, PageHeader, Panel, Pill, SectionErrors, PageSkeleton } from '@/components/insights/kit';
import type { Row } from '@/api/insights';
import { cn } from '@/lib/utils';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

export default function Reads() {
  const { baseline } = useInsights();
  const ov = useView('overview');
  const rd = useView('reads');
  const m = overviewMetrics(ov.data, baseline);
  const [objFilter, setObjFilter] = useState('all');
  const [text, setText] = useState('');
  const [clause, setClause] = useState('Selected');
  const [problem, setProblem] = useState('all');
  const templates = useMemo(() => (rd.data?.sections.query_templates || []).filter((r: Row) =>
    (objFilter === 'all' || r.object === objFilter) && (!text || str(r.tpl).toLowerCase().includes(text.toLowerCase()))), [rd.data, objFilter, text]);
  if (ov.error || rd.error) return <ErrorBox message={(ov.error || rd.error)!} />;
  if (!m || !rd.data) return <PageSkeleton tiles={4} />;

  const s = rd.data.sections;
  const t = first(s.query_totals);
  const queries = num(t.queries);
  const countQueries = num(t.count_queries) ?? 0;
  const rowQueries = queries !== null ? queries - countQueries : null;
  const zero = num(t.zero_results);
  const zeroRate = rate(zero, rowQueries);
  const objects = withOthers(s.objects || [], 'queries', queries, 'object');
  const zeroByObject = (s.objects || []).filter(o => (num(o.zero_results) ?? 0) > 0).sort((a, b) => (num(b.zero_results) ?? 0) - (num(a.zero_results) ?? 0));

  return (
    <div className="space-y-6">
      <PageHeader title="Read queries" subtitle="What data users read through Coworker, from which objects, and how often a lookup comes back empty." />
      <SectionErrors errors={rd.data.errors} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile id={10} value={fmtInt(queries)} sub={`${fmtDec(m.queriesPerSession)} per session · ${fmtInt(num(t.distinct_queries))} distinct queries`} />
        <KpiTile id={11} value={(s.objects || [])[0] ? String(s.objects[0].object) : '—'} sub={`${(s.objects || []).length} objects read · ${fmtPct(rate(num(s.objects?.[0]?.queries), queries))} of queries`} />
        <KpiTile id={12} value={fmtInt(num(t.records))} sub={`rows returned by ${fmtInt(rowQueries)} record queries (${fmtInt(countQueries)} count-only queries excluded)`} />
        <KpiTile id={13} value={fmtPct(zeroRate)} tone={zeroRate === null ? 'default' : zeroRate > 0.2 ? 'bad' : zeroRate > 0.1 ? 'warn' : 'good'}
          sub={`${fmtInt(zero)} of ${fmtInt(rowQueries)} record queries returned nothing`} />
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Panel title="Top objects read" kpiIds={[11]}
          onExport={() => downloadCsv('coworker-objects-read.csv', ['Object', 'Queries', 'Sessions', 'Empty results', 'Rows returned', 'Avg ms'],
            objects.map(o => [String(o.object), num(o.queries), num(o.sessions), num(o.zero_results), num(o.records), num(o.avg_ms)]))}>
          <BarList items={objects.slice(0, 12).map(o => ({ label: String(o.object), value: num(o.queries) ?? 0, muted: !!o.__others, hint: o.__others ? undefined : `${fmtInt(num(o.records))} rows` }))}
            format={v => plural(v, 'query', 'queries')} color="bg-teal-600" emptyText="No read queries in this period." />
        </Panel>
        <Panel title="Empty reads by object" kpiIds={[13, 20]}>
          {zeroByObject.length ? (
            <Table>
              <TableHeader><TableRow><TableHead>Object</TableHead><TableHead className="text-right">Queries</TableHead><TableHead className="text-right">Empty</TableHead><TableHead className="text-right">Empty rate</TableHead></TableRow></TableHeader>
              <TableBody>
                {zeroByObject.map(o => {
                  const recordQ = (num(o.queries) ?? 0) - (num(o.count_queries) ?? 0);
                  const r = rate(num(o.zero_results), recordQ);
                  return (
                    <TableRow key={String(o.object)}>
                      <TableCell className="font-medium">{String(o.object)}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtInt(num(o.queries))}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtInt(num(o.zero_results))}</TableCell>
                      <TableCell className="text-right"><Pill tone={r !== null && r >= 0.5 ? 'bad' : 'warn'}>{fmtPct(r)}</Pill></TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          ) : <div className="text-sm text-slate-500">No empty reads in this period.</div>}
        </Panel>
      </div>

      {(() => {
        const all = s.query_templates || [];
        const objs = [...new Set(all.map(r => String(r.object)))].sort();
        const topT = all[0];
        const fields = (s.read_fields || []).filter(f => f.clause === clause && (objFilter === 'all' || f.object === objFilter))
          .sort((a, b) => (num(b.uses) ?? 0) - (num(a.uses) ?? 0));
        const problems = (s.problem_queries || []).filter(p => problem === 'all' || p.problem === problem);
        return (
          <>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <div className="rounded-xl border border-sky-200 bg-sky-50 p-4 shadow-sm sm:col-span-2">
                <div className="flex items-center gap-1.5 text-[13px] font-medium text-sky-800"><span className="rounded bg-white px-1.5 py-0.5 text-xs font-semibold">37</span> Most used read query</div>
                <div className="mt-2 font-mono text-xs text-slate-800">{topT ? str(topT.tpl) : '—'}</div>
                <div className="mt-1 text-xs text-slate-600">{topT ? `${fmtInt(num(topT.runs))} runs in ${fmtInt(num(topT.sessions))} sessions · ${String(topT.object)}` : ''}</div>
              </div>
              <KpiTile id={37} value={fmtInt(all.length)} sub={`distinct query templates · top 10 cover ${fmtPct(rate(all.slice(0, 10).reduce((a, r) => a + (num(r.runs) ?? 0), 0), queries))} of reads`} />
              <KpiTile id={38} value={(() => { const f = (s.read_fields || []).filter(x => x.clause === 'Filter').sort((a, b) => (num(b.uses) ?? 0) - (num(a.uses) ?? 0))[0]; return f ? `${f.object}.${f.field}` : '—'; })()}
                sub="most filtered field" />
            </div>

            <Panel title="Most used read queries" kpiIds={[37]}
              right={
                <div className="flex flex-wrap gap-2">
                  <NiceSelect size="sm" ariaLabel="Object" value={objFilter} onChange={setObjFilter}
                    options={[{ value: 'all', label: 'All objects' }, ...objs.map(o => ({ value: o, label: o }))]} />
                  <input aria-label="Filter queries" value={text} onChange={e => setText(e.target.value)} placeholder="Filter text…" className="h-7 w-40 rounded-md border border-slate-200 bg-white px-2 text-xs shadow-xs transition-colors outline-none placeholder:text-slate-400 hover:border-slate-300 focus:border-sky-500 focus:ring-2 focus:ring-sky-100" />
                </div>
              }
              onExport={() => downloadCsv('coworker-query-templates.csv', ['Query template', 'Object', 'Runs', 'Sessions', 'Variants', 'Empty', 'Failed', 'Avg rows', 'Avg ms', 'p90 ms', 'Last run', 'Example'],
                templates.map(r => [str(r.tpl), String(r.object), num(r.runs), num(r.sessions), num(r.variants), num(r.zero_results), num(r.failed), num(r.avg_rows), num(r.avg_ms), num(r.p90_ms), str(r.last_run), str(r.example)]))}>
              {templates.length ? (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader><TableRow><TableHead>#</TableHead><TableHead>Query template (values replaced with ?)</TableHead><TableHead className="text-right">Runs</TableHead><TableHead className="text-right">Sessions</TableHead><TableHead className="text-right">Variants</TableHead><TableHead className="text-right">Avg rows</TableHead><TableHead className="text-right">Empty</TableHead><TableHead className="text-right">Failed</TableHead><TableHead className="text-right">p90</TableHead></TableRow></TableHeader>
                    <TableBody>
                      {templates.slice(0, 25).map((r, i) => (
                        <TableRow key={i}>
                          <TableCell className="text-slate-400 tabular-nums">{i + 1}</TableCell>
                          <TableCell className="min-w-96 max-w-[640px] whitespace-normal break-words font-mono text-xs text-slate-700" title={`Example: ${str(r.example)}`}>{str(r.tpl)}</TableCell>
                          <TableCell className="text-right font-medium tabular-nums">{fmtInt(num(r.runs))}</TableCell>
                          <TableCell className="text-right tabular-nums">{fmtInt(num(r.sessions))}</TableCell>
                          <TableCell className="text-right tabular-nums">{fmtInt(num(r.variants))}</TableCell>
                          <TableCell className="text-right tabular-nums">{num(r.avg_rows) === null ? <span className="text-slate-400">count</span> : fmtDec(num(r.avg_rows))}</TableCell>
                          <TableCell className="text-right">{(num(r.zero_results) ?? 0) > 0 ? <Pill tone="warn">{fmtInt(num(r.zero_results))}</Pill> : <span className="text-slate-400">0</span>}</TableCell>
                          <TableCell className="text-right">{(num(r.failed) ?? 0) > 0 ? <Pill tone="bad">{fmtInt(num(r.failed))}</Pill> : <span className="text-slate-400">0</span>}</TableCell>
                          <TableCell className="text-right tabular-nums">{fmtMs(num(r.p90_ms))}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              ) : <Empty text="No read queries match these filters." />}
              <p className="mt-2 text-xs text-slate-500">Hover a template to see a real example. Templates run often across sessions are good candidates for a skill or a saved report.</p>
            </Panel>

            <div className="grid gap-6 xl:grid-cols-2">
              <Panel title="Most requested fields" kpiIds={[38]}
                right={
                  <div className="flex gap-1">
                    {['Selected', 'Filter', 'Sort', 'Group', 'Aggregate'].map(c => (
                      <button key={c} onClick={() => setClause(c)} className={cn('rounded-md px-2 py-0.5 text-xs', clause === c ? 'bg-sky-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200')}>{c}</button>
                    ))}
                  </div>
                }
                onExport={() => downloadCsv('coworker-read-fields.csv', ['Object', 'Clause', 'Field', 'Uses', 'Empty', 'Failed'],
                  (s.read_fields || []).map(f => [String(f.object), String(f.clause), String(f.field), num(f.uses), num(f.empty), num(f.failed)]))}>
                <BarList items={fields.slice(0, 15).map(f => ({ label: <span className="font-mono text-xs">{String(f.object)}.{String(f.field)}</span>, value: num(f.uses) ?? 0,
                  hint: (num(f.empty) ?? 0) + (num(f.failed) ?? 0) > 0 ? `${fmtInt(num(f.empty))} empty · ${fmtInt(num(f.failed))} failed` : undefined }))}
                  format={v => `${fmtInt(v)} queries`} color="bg-teal-600" emptyText="No fields in this clause for this filter." />
                <p className="mt-2 text-xs text-slate-500">Object filter above applies here too.</p>
              </Panel>
              <Panel title="Slowest read queries" kpiIds={[39]}>
                <ul className="divide-y divide-slate-100">
                  {(s.slow_queries || []).slice(0, 8).map((r, i) => (
                    <li key={i} className="py-2">
                      <div className="flex items-center gap-2 text-xs">
                        <Pill tone={(num(r.ms) ?? 0) >= 1500 ? 'warn' : 'default'}>{fmtMs(num(r.ms))}</Pill>
                        <span className="text-slate-500">{String(r.object)} · {r.rows_returned == null ? 'no rows' : `${fmtInt(num(r.rows_returned))} rows`} · {fmtDateTime(r.t)}</span>
                        <Link to={`/sessions/${String(r.sid)}`} className="ml-auto text-sky-700 hover:underline">session</Link>
                      </div>
                      <div className="mt-1 break-words font-mono text-xs text-slate-700">{str(r.q)}</div>
                    </li>
                  ))}
                </ul>
              </Panel>
            </div>

            <Panel title={`Empty & failed read queries · ${problems.length}`} kpiIds={[39, 13]}
              right={
                <div className="flex gap-1">
                  {['all', 'Empty result', 'Failed'].map(p => (
                    <button key={p} onClick={() => setProblem(p)} className={cn('rounded-md px-2 py-0.5 text-xs', problem === p ? 'bg-sky-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200')}>{p === 'all' ? 'All' : p}</button>
                  ))}
                </div>
              }
              onExport={() => downloadCsv('coworker-problem-queries.csv', ['Time', 'Object', 'Problem', 'Error code', 'Reason', 'Query', 'Session'],
                problems.map(r => [str(r.t), String(r.object), String(r.problem), str(r.error_code), str(r.reason), str(r.q), String(r.sid)]))}>
              {problems.length ? (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader><TableRow><TableHead>When</TableHead><TableHead>Problem</TableHead><TableHead>Object</TableHead><TableHead>Query</TableHead><TableHead>Reason</TableHead><TableHead /></TableRow></TableHeader>
                    <TableBody>
                      {problems.slice(0, 40).map((r, i) => (
                        <TableRow key={i}>
                          <TableCell className="whitespace-nowrap text-xs">{fmtDateTime(r.t)}</TableCell>
                          <TableCell><Pill tone={r.problem === 'Failed' ? 'bad' : 'warn'}>{String(r.problem)}</Pill></TableCell>
                          <TableCell className="text-xs">{String(r.object)}</TableCell>
                          <TableCell className="min-w-80 max-w-[560px] whitespace-normal break-words font-mono text-xs text-slate-700">{str(r.q)}</TableCell>
                          <TableCell className="min-w-48 text-xs text-slate-600">{str(r.error_code) && <span className="font-mono text-rose-700">{str(r.error_code)}</span>} {str(r.reason) || (r.problem === 'Empty result' ? 'No matching records' : '')}</TableCell>
                          <TableCell><Link to={`/sessions/${String(r.sid)}`} className="text-xs text-sky-700 hover:underline">session</Link></TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              ) : <Empty text="No empty or failed read queries in this period." />}
            </Panel>
          </>
        );
      })()}

      <Panel title="Most repeated exact read queries" kpiIds={[10, 14]}
        onExport={() => downloadCsv('coworker-top-queries.csv', ['Query', 'Runs', 'Sessions', 'Empty results'],
          (s.top_queries || []).map(q => [str(q.query_text), num(q.runs), num(q.sessions), num(q.zero_results)]))}>
        <Table>
          <TableHeader><TableRow><TableHead>Query</TableHead><TableHead className="text-right">Runs</TableHead><TableHead className="text-right">Sessions</TableHead><TableHead className="text-right">Empty</TableHead></TableRow></TableHeader>
          <TableBody>
            {(s.top_queries || []).map((q, i) => (
              <TableRow key={i}>
                <TableCell className="max-w-[720px] whitespace-normal break-words font-mono text-xs text-slate-700">{str(q.query_text)}</TableCell>
                <TableCell className="text-right tabular-nums">{fmtInt(num(q.runs))}</TableCell>
                <TableCell className="text-right tabular-nums">{fmtInt(num(q.sessions))}</TableCell>
                <TableCell className="text-right tabular-nums">{fmtInt(num(q.zero_results))}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <p className="mt-3 text-xs text-slate-500">Queries repeated across many sessions are good candidates to turn into a skill or a saved report. Average read time: {fmtMs(num((ov.data!.sections.actions || []).find(a => a.action === 'soql')?.avg_ms))}.</p>
      </Panel>
    </div>
  );
}
