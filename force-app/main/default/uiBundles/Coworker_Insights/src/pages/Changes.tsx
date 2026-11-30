import { NiceSelect } from '@/components/insights/controls';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { usePagedList } from '@/lib/paging';
import { Pager, savedPageSize } from '@/components/ui/pager';
import { Link } from 'react-router';
import { FilePlus2, FilePen, FileX2, ShieldAlert, Hourglass, ExternalLink } from 'lucide-react';
import { useInsights, useView } from '@/lib/state';
import type { Row } from '@/api/insights';
import {
  downloadCsv, fmtDate, fmtDateTime, fmtInt, isConfigObject, num, objectLabel, opTone, plural, skillLabel, statusLabel, statusTone, str, userName,
} from '@/lib/format';
import { fillDays } from '@/lib/metrics';
import {
  BarList, Empty, ErrorBox, GroupedBars, KpiInfo, PageHeader, Panel, Pill, SectionErrors, PageSkeleton,
} from '@/components/insights/kit';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';

type Scope = 'all' | 'data' | 'config';
const OPS = ['Created', 'Updated', 'Deleted', 'Other change'] as const;
const STATUSES = ['Completed', 'Awaiting confirmation', 'Failed', 'Not confirmed'] as const;

function count(rows: Row[], pred: (r: Row) => boolean, key = 'changes') {
  return rows.filter(pred).reduce((a, r) => a + (num(r[key]) ?? 0), 0);
}

function OpTile({ icon: Icon, label, value, sub, tone }: {
  icon: typeof FilePlus2; label: string; value: number; sub: string; tone: string;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-[13px] font-medium text-slate-600">
          <span className={cn('flex h-7 w-7 items-center justify-center rounded-lg', tone)}><Icon className="h-4 w-4" /></span>
          {label}
        </div>
        <KpiInfo id={21} />
      </div>
      <div className="mt-2 text-[28px] font-semibold tabular-nums text-slate-900">{fmtInt(value)}</div>
      <div className="mt-1 text-xs text-slate-500">{sub}</div>
    </div>
  );
}

export default function Changes() {
  const { knownUsers, filters } = useInsights();
  const { data, error } = useView('changes');
  const [scope, setScope] = useState<Scope>('all');
  const [opFilter, setOpFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  // The audit trail is read from Data Cloud one page at a time, filtered on the server.
  const [trailPage, setTrailPage] = useState(0);
  const [trailSize, setTrailSize] = useState(() => savedPageSize());
  const trailQuery = useMemo(() => {
    const q: Record<string, string> = {};
    if (scope !== 'all') q.scope = scope;
    if (opFilter !== 'all') q.op = opFilter;
    if (statusFilter !== 'all') q.status = statusFilter;
    return q;
  }, [scope, opFilter, statusFilter]);
  useEffect(() => setTrailPage(0), [trailQuery, filters.from, filters.to, filters.user]);
  const trail = usePagedList('change_page', 'change_log', trailQuery, trailPage, trailSize);
  const trailTotal = trail.counts ? Number(trail.counts.n_all ?? 0) : null;
  useEffect(() => {
    if (trailTotal !== null && trailPage > 0 && trailPage * trailSize >= trailTotal) setTrailPage(Math.max(0, Math.ceil(trailTotal / trailSize) - 1));
  }, [trailTotal, trailPage, trailSize]);

  const inScope = (obj: unknown) => scope === 'all' || (scope === 'config' ? isConfigObject(obj) : !isConfigObject(obj));

  const s = data?.sections;
  const summary = useMemo(() => (s?.write_summary || []).filter(r => inScope(r.object)), [s, scope]); // eslint-disable-line react-hooks/exhaustive-deps
  const fields = useMemo(() => (s?.change_fields || []).filter(r => inScope(r.object)), [s, scope]); // eslint-disable-line react-hooks/exhaustive-deps
  const log = trail.rows;

  if (error) return <ErrorBox message={error} />;
  if (!data || !s) return <PageSkeleton tiles={5} />;

  const all = s.write_summary || [];
  const dataWrites = count(all, r => !isConfigObject(r.object));
  const configWrites = count(all, r => isConfigObject(r.object));
  const done = (op: string) => count(summary, r => r.op === op && r.status === 'Completed');
  const tried = (op: string) => count(summary, r => r.op === op);
  const failed = count(summary, r => r.status === 'Failed');
  const pending = count(summary, r => r.status === 'Awaiting confirmation' || r.status === 'Not confirmed');
  const total = count(summary, () => true);
  const recordsTouched = count(summary, r => r.status === 'Completed', 'records');

  // Operation × status matrix
  const matrix = OPS.map(op => ({ op, cells: STATUSES.map(st => count(summary, r => r.op === op && r.status === st)) }))
    .filter(r => r.cells.some(c => c > 0));

  // Daily series by status
  const daily = (s.write_daily || []);
  const days = fillDays(daily.map(r => ({ day: r.day, sessions: 1 })), data.from, data.to).map(d => d.day);
  const activeDays = days.filter(d => daily.some(r => String(r.day).slice(0, 10) === d));
  const xs = activeDays.length ? activeDays : [];
  const series = (['Completed', 'Awaiting confirmation', 'Failed'] as const).map(st => ({
    name: st,
    values: xs.map(d => daily.filter(r => String(r.day).slice(0, 10) === d && r.status === st).reduce((a, r) => a + (num(r.changes) ?? 0), 0)),
  }));

  // Fields, objects and users
  const fieldRows = [...fields].sort((a, b) => (num(b.changes) ?? 0) - (num(a.changes) ?? 0));
  const byObject = new Map<string, { created: number; updated: number; deleted: number; failed: number; pending: number; total: number }>();
  summary.forEach(r => {
    const k = String(r.object);
    const o = byObject.get(k) || { created: 0, updated: 0, deleted: 0, failed: 0, pending: 0, total: 0 };
    const n = num(r.changes) ?? 0;
    o.total += n;
    if (r.status === 'Completed') {
      if (r.op === 'Created') o.created += n;
      if (r.op === 'Updated') o.updated += n;
      if (r.op === 'Deleted') o.deleted += n;
    } else if (r.status === 'Failed') o.failed += n;
    else o.pending += n;
    byObject.set(k, o);
  });
  const byUser = new Map<string, number>();
  summary.forEach(r => byUser.set(String(r.uid), (byUser.get(String(r.uid)) ?? 0) + (num(r.changes) ?? 0)));
  const obj360 = s.object_360 || [];
  const meta = (s.change_meta || [])[0];

  return (
    <div className="space-y-6">
      <PageHeader title="Record changes" subtitle="What Coworker created, updated and deleted, which fields it wrote, and the full change trail."
        right={
          <div className="flex gap-1">
            {([['all', 'All changes'], ['data', 'Data records'], ['config', 'Configuration (skills)']] as [Scope, string][]).map(([k, l]) => (
              <button key={k} onClick={() => setScope(k)}
                className={cn('rounded-md px-2.5 py-1 text-xs', scope === k ? 'bg-sky-600 text-white' : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50')}>{l}</button>
            ))}
          </div>
        } />
      <SectionErrors errors={data.errors} />

      {dataWrites === 0 && (
        <div className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900">
          Coworker has not created, updated or deleted any business data records (such as Case or Account) in this period. All {fmtInt(configWrites)} write
          actions so far changed Coworker configuration: AI Agent Skills. Record changes will appear here automatically as soon as Coworker writes data.
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <OpTile icon={FilePlus2} label="Records created" value={done('Created')} tone="bg-emerald-50 text-emerald-700"
          sub={`${fmtInt(tried('Created'))} create actions · completed only`} />
        <OpTile icon={FilePen} label="Records updated" value={done('Updated')} tone="bg-amber-50 text-amber-700"
          sub={`${fmtInt(tried('Updated'))} update actions · completed only`} />
        <OpTile icon={FileX2} label="Records deleted" value={done('Deleted')} tone="bg-rose-50 text-rose-700"
          sub={`${fmtInt(tried('Deleted'))} delete actions · completed only`} />
        <OpTile icon={Hourglass} label="Confirmation requests" value={pending} tone="bg-slate-100 text-slate-700"
          sub="Coworker proposed a change and asked first; the confirmed save is counted separately" />
        <OpTile icon={ShieldAlert} label="Failed writes" value={failed} tone="bg-rose-50 text-rose-700"
          sub={`${total ? Math.round((failed / total) * 100) : 0}% of ${plural(total, 'write action')}`} />
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Panel title="Operation × outcome" kpiIds={[21]}
          onExport={() => downloadCsv('coworker-changes-by-operation.csv', ['Operation', ...STATUSES.map(statusLabel)], matrix.map(m => [m.op, ...m.cells]))}>
          {matrix.length ? (
            <Table>
              <TableHeader><TableRow><TableHead>Operation</TableHead>{STATUSES.slice(0, 3).map(st => <TableHead key={st} className="text-right">{statusLabel(st)}</TableHead>)}</TableRow></TableHeader>
              <TableBody>
                {matrix.map(m => (
                  <TableRow key={m.op}>
                    <TableCell><Pill tone={opTone(m.op)}>{m.op}</Pill></TableCell>
                    {m.cells.slice(0, 3).map((c, i) => <TableCell key={i} className="text-right tabular-nums">{fmtInt(c)}</TableCell>)}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : <Empty text="No write actions in this period." />}
          <div className="mt-3 text-xs text-slate-500">{fmtInt(recordsTouched)} distinct records changed (completed).</div>
        </Panel>
        <Panel title="Write actions per day" kpiIds={[21]}>
          <GroupedBars xs={xs.map(d => d.slice(5))} series={series.map(x => ({ ...x, name: statusLabel(x.name) }))} />
        </Panel>
      </div>

      <div className="grid gap-6">
        <Panel title="Which fields were changed" kpiIds={[22]}
          onExport={() => downloadCsv('coworker-fields-changed.csv', ['Object', 'Operation', 'Field', 'Write actions', 'Completed', 'Awaiting confirmation', 'Failed'],
            fieldRows.map(r => [String(r.object), String(r.op), String(r.field), num(r.changes), num(r.completed), num(r.proposed), num(r.failed)]))}>
          {fieldRows.length ? (
            <Table>
              <TableHeader><TableRow><TableHead>Field</TableHead><TableHead>Object</TableHead><TableHead>Operation</TableHead><TableHead className="text-right">Completed</TableHead><TableHead className="text-right">Asked to confirm</TableHead><TableHead className="text-right">Failed</TableHead></TableRow></TableHeader>
              <TableBody>
                {fieldRows.map((r, i) => (
                  <TableRow key={i}>
                    <TableCell className="font-mono text-xs font-medium">{String(r.field)}</TableCell>
                    <TableCell className="text-xs">{objectLabel(r.object)}</TableCell>
                    <TableCell><Pill tone={opTone(r.op)}>{String(r.op)}</Pill></TableCell>
                    <TableCell className="text-right tabular-nums">{fmtInt(num(r.completed))}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtInt(num(r.proposed))}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtInt(num(r.failed))}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : <Empty text="No fields were written in this period." />}
          {meta && num(meta.available) !== null && (num(meta.available) ?? 0) >= (num(meta.cap) ?? 0) && (
            <div className="mt-2 text-xs text-amber-700">Field detail covers the latest {fmtInt(num(meta.parsed))} write actions; counts above the tables are exact.</div>
          )}
        </Panel>
        <div className="grid gap-6 xl:grid-cols-2">
          <Panel title="Changes by object" kpiIds={[21]}
            onExport={() => downloadCsv('coworker-changes-by-object.csv', ['Object', 'Created', 'Updated', 'Deleted', 'Asked to confirm', 'Failed', 'Write actions'],
              [...byObject.entries()].map(([k, o]) => [k, o.created, o.updated, o.deleted, o.pending, o.failed, o.total]))}>
            {byObject.size ? (
              <Table>
                <TableHeader><TableRow><TableHead>Object</TableHead><TableHead className="text-right">Created</TableHead><TableHead className="text-right">Updated</TableHead><TableHead className="text-right">Deleted</TableHead><TableHead className="text-right">Asked to confirm</TableHead><TableHead className="text-right">Failed</TableHead></TableRow></TableHeader>
                <TableBody>
                  {[...byObject.entries()].sort((a, b) => b[1].total - a[1].total).map(([k, o]) => (
                    <TableRow key={k}>
                      <TableCell className="font-medium">{objectLabel(k)}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtInt(o.created)}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtInt(o.updated)}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtInt(o.deleted)}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtInt(o.pending)}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtInt(o.failed)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : <Empty text="No write actions in this period." />}
          </Panel>
          <Panel title="Changes by user" kpiIds={[21]}>
            <BarList items={[...byUser.entries()].sort((a, b) => b[1] - a[1]).map(([u, n]) => ({ label: userName({ ...knownUsers, ...data.userNames }, u), value: n }))}
              format={v => plural(v, 'write action')} emptyText="No write actions in this period." />
          </Panel>
        </div>
      </div>

      <Panel title={`Change audit trail${trailTotal !== null ? ` · ${fmtInt(trailTotal)} ${trailTotal === 1 ? 'entry' : 'entries'}` : ''}`} kpiIds={[23]}
        right={
          <div className="flex flex-wrap gap-2">
            <NiceSelect size="sm" ariaLabel="Operation" value={opFilter} onChange={setOpFilter}
              options={[{ value: 'all', label: 'All operations' }, ...OPS.map(o => ({ value: o, label: o }))]} />
            <NiceSelect size="sm" ariaLabel="Outcome" value={statusFilter} onChange={setStatusFilter}
              options={[{ value: 'all', label: 'All outcomes' }, ...STATUSES.map(o => ({ value: o, label: statusLabel(o) }))]} />
          </div>
        }
        onExport={async () => {
          const id = toast.loading('Preparing the CSV…');
          try {
            const all = await trail.fetchAll(5000, n => toast.loading(`Reading changes… ${fmtInt(n)}`, { id }));
            toast.dismiss(id);
            downloadCsv('coworker-change-trail.csv', ['Time (UTC)', 'User', 'Operation', 'Outcome', 'Object', 'Record Id', 'Target', 'Fields', 'Action', 'Session'],
          all.map(r => [str(r.t), userName(knownUsers, r.uid), String(r.op), statusLabel(r.status), String(r.object), str(r.record_id), str(r.target), str(r.fields), String(r.action), str(r.sid)]));
          } catch (e) {
            toast.error(`Export failed: ${(e as Error).message}`, { id });
          }
        }}>
        {trail.error && <div className="mb-2 text-sm text-rose-700">The change trail could not be read: {trail.error}</div>}
        {log.length ? (
          <div className={cn('overflow-x-auto transition-opacity duration-200', trail.loading && 'opacity-60')} aria-busy={trail.loading}>
            <Table paginate={false} sortable={false} maxHeight={trailSize <= 25 ? null : "70vh"} aria-label="Change audit trail">
              <TableHeader><TableRow><TableHead>When</TableHead><TableHead>User</TableHead><TableHead>Operation</TableHead><TableHead>Outcome</TableHead><TableHead>Object</TableHead><TableHead>Target / record</TableHead><TableHead>Fields</TableHead><TableHead>Session</TableHead></TableRow></TableHeader>
              <TableBody>
                {log.map((r, i) => (
                  <TableRow key={i}>
                    <TableCell className="whitespace-nowrap text-xs">{fmtDateTime(r.t)}</TableCell>
                    <TableCell className="text-sm">{userName(knownUsers, r.uid)}</TableCell>
                    <TableCell><Pill tone={opTone(r.op)}>{String(r.op)}</Pill></TableCell>
                    <TableCell><Pill tone={statusTone(r.status)}>{statusLabel(r.status)}</Pill></TableCell>
                    <TableCell className="text-xs">{objectLabel(r.object)}</TableCell>
                    <TableCell className="text-xs">
                      <div className="font-medium text-slate-800">{str(r.target) ? (isConfigObject(r.object) ? skillLabel(str(r.target)) : str(r.target)) : '—'}</div>
                      {str(r.record_id) && (str(r.link)
                        ? <a href={str(r.link)} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()} className="inline-flex items-center gap-0.5 font-mono text-xs text-sky-700 hover:underline">{str(r.record_id)}<ExternalLink className="h-3 w-3" /></a>
                        : <div className="font-mono text-xs text-slate-400">{str(r.record_id)}</div>)}
                    </TableCell>
                    <TableCell className="min-w-72">
                      <div className="flex flex-wrap gap-1">
                        {str(r.fields) ? str(r.fields).split(', ').map(f => <span key={f} className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-700">{f}</span>) : <span className="text-xs text-slate-400">—</span>}
                      </div>
                    </TableCell>
                    <TableCell>{str(r.sid) && <Link to={`/sessions/${str(r.sid)}`} className="whitespace-nowrap text-xs text-sky-700 hover:underline">Open session</Link>}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : <Empty text={trail.loading ? 'Loading changes…' : 'No changes match these filters.'} />}
        {(log.length > 0 || trailPage > 0) && (
          <Pager page={trailPage} pageSize={trailSize} total={trailTotal} hasMore={trail.info?.hasMore} loading={trail.loading} noun="changes"
            onPage={p => setTrailPage(Math.max(0, p))} onPageSize={n => { setTrailSize(n); setTrailPage(0); }} onPrefetch={trail.prefetch} />
        )}
      </Panel>

      <Panel title="Object 360 · reads and writes per object" kpiIds={[24]}
        onExport={() => downloadCsv('coworker-object-360.csv', ['Object', 'Read queries', 'Empty reads', 'Rows read', 'Created', 'Updated', 'Deleted', 'Failed writes', 'Sessions'],
          obj360.map(r => [String(r.object), num(r.reads), num(r.empty_reads), num(r.rows_read), num(r.created), num(r.updated), num(r.deleted), num(r.failed_writes), num(r.sessions)]))}>
        {obj360.length ? (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow><TableHead>Object</TableHead><TableHead className="text-right">Read queries</TableHead><TableHead className="text-right">Empty reads</TableHead><TableHead className="text-right">Rows read</TableHead><TableHead className="text-right">Created</TableHead><TableHead className="text-right">Updated</TableHead><TableHead className="text-right">Deleted</TableHead><TableHead className="text-right">Failed writes</TableHead><TableHead className="text-right">Sessions</TableHead></TableRow></TableHeader>
              <TableBody>
                {obj360.map(r => {
                  const er = (num(r.reads) ?? 0) ? (num(r.empty_reads) ?? 0) / (num(r.reads) ?? 1) : null;
                  return (
                    <TableRow key={String(r.object)}>
                      <TableCell className="font-medium">{objectLabel(r.object)}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtInt(num(r.reads))}</TableCell>
                      <TableCell className="text-right">{(num(r.empty_reads) ?? 0) > 0 ? <Pill tone={er !== null && er >= 0.25 ? 'bad' : 'warn'}>{fmtInt(num(r.empty_reads))}</Pill> : <span className="tabular-nums text-slate-400">0</span>}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtInt(num(r.rows_read))}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtInt(num(r.created))}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtInt(num(r.updated))}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtInt(num(r.deleted))}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtInt(num(r.failed_writes))}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtInt(num(r.sessions))}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        ) : <Empty text="No objects were read or written in this period." />}
        <div className="mt-2 text-xs text-slate-500">Data as of {fmtDate(data.asOf)}. Created/updated/deleted count completed writes only.</div>
      </Panel>
    </div>
  );
}
