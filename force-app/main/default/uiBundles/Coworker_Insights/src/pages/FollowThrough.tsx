import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { AlertTriangle, Info } from 'lucide-react';
import { useInsights, useViewWith } from '@/lib/state';
import { downloadCsv, fmtDateTime, fmtInt, fmtPct, num, rate, skillLabel, userName } from '@/lib/format';
import { BarList, Empty, ErrorBox, KpiTile, PageHeader, Panel, Pill, SectionErrors, PageSkeleton } from '@/components/insights/kit';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { FollowAgg, Outcomes } from '@/api/insights';

const WINDOWS = [
  { h: 1, label: '1 hour' }, { h: 4, label: '4 hours' }, { h: 24, label: '24 hours' }, { h: 72, label: '3 days' }, { h: 168, label: '7 days' },
];

function fmtMinutes(m: number | null | undefined) {
  if (m === null || m === undefined) return '—';
  if (m < 60) return `${m} min`;
  if (m < 1440) return `${(m / 60).toFixed(1)} h`;
  return `${(m / 1440).toFixed(1)} days`;
}

function AggTable({ rows, label, keyName, fmtKey }: { rows: FollowAgg[]; label: string; keyName: string; fmtKey: (k: string) => string }) {
  if (!rows.length) return <Empty text="No closed windows yet." />;
  const sorted = [...rows].sort((a, b) => b.records - a.records);
  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader><TableRow>
          <TableHead>{label}</TableHead><TableHead className="text-right">Records</TableHead><TableHead className="text-right">Acted on</TableHead>
          <TableHead className="text-right">Rate</TableHead><TableHead className="text-right">By same user</TableHead><TableHead className="text-right">Before (control)</TableHead>
          <TableHead className="text-right">Uplift</TableHead><TableHead className="text-right">Median time</TableHead>
        </TableRow></TableHeader>
        <TableBody>
          {sorted.map(r => {
            const after = rate(r.records_actioned, r.records);
            const before = rate(r.records_prior, r.records);
            const up = after !== null && before !== null ? after - before : null;
            return (
              <TableRow key={String(r[keyName])}>
                <TableCell className="font-medium">{fmtKey(String(r[keyName]))}</TableCell>
                <TableCell className="text-right tabular-nums">{fmtInt(r.records)}</TableCell>
                <TableCell className="text-right tabular-nums">{fmtInt(r.records_actioned)}</TableCell>
                <TableCell className="text-right tabular-nums">{fmtPct(after)}</TableCell>
                <TableCell className="text-right tabular-nums">{fmtInt(r.records_by_user)}</TableCell>
                <TableCell className="text-right tabular-nums">{fmtPct(before)}</TableCell>
                <TableCell className="text-right"><Pill tone={up === null ? 'default' : up > 0.05 ? 'good' : up < -0.05 ? 'bad' : 'default'}>{up === null ? '—' : `${up >= 0 ? '+' : ''}${Math.round(up * 100)} pts`}</Pill></TableCell>
                <TableCell className="text-right tabular-nums">{fmtMinutes(r.median_minutes)}</TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

export default function FollowThrough() {
  const { filters, knownUsers } = useInsights();
  const [win, setWin] = useState(24);
  const f = useMemo(() => ({ ...filters, window: win }), [filters, win]);
  const { data, error, loading } = useViewWith('followup', f);

  if (error) return <ErrorBox message={error} />;
  if (!data) return <PageSkeleton tiles={5} />;
  const fu = data.followUp;
  const names = { ...knownUsers, ...data.userNames };
  const meta = data.sections.surfaced_meta?.[0] || {};

  const picker = (
    <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-0.5">
      {WINDOWS.map(w => (
        <button key={w.h} onClick={() => setWin(w.h)}
          className={`rounded-md px-2.5 py-1 text-xs ${win === w.h ? 'bg-sky-600 font-medium text-white' : 'text-slate-600 hover:bg-slate-50'}`}>{w.label}</button>
      ))}
      {loading && <span className="px-2 text-xs text-slate-400">loading…</span>}
    </div>
  );

  if (!fu) {
    return (
      <div className="space-y-6">
        <PageHeader title="Follow-through" subtitle="What happened to Cases and Opportunities after Coworker surfaced them." right={picker} />
        <SectionErrors errors={data.errors} />
        <Empty text="Follow-through is unavailable for this period." />
      </div>
    );
  }
  const t = fu.totals;
  const winLabel = WINDOWS.find(w => w.h === fu.window)?.label ?? `${fu.window} h`;
  const after = rate(t.records_actioned, t.records);
  const before = rate(t.records_prior, t.records);
  const uplift = after !== null && before !== null ? after - before : null;
  const answerRate = rate(t.actioned, t.answers);
  const kindTotal = fu.kinds.reduce((a, k) => a + k.count, 0);

  return (
    <div className="space-y-6">
      <PageHeader title="Follow-through" subtitle={`Did a Case or Opportunity Coworker surfaced get worked on within ${winLabel}? The same window before the answer is the control.`} right={picker} />
      <SectionErrors errors={data.errors} />

      <div className="flex items-start gap-2 rounded-lg border border-sky-100 bg-sky-50 px-4 py-3 text-sm text-sky-900">
        <Info className="mt-0.5 h-4 w-4 shrink-0" />
        <div>
          Coworker runs as the person using it, so a later change by that person can’t be proven to come from the answer. Treat this as a
          <b> follow-through signal</b>, not attribution. Activity counted: tracked field changes, comments, outbound emails, logged activities, feed posts and saves.
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <KpiTile id={49} value={t.records ? fmtPct(after) : ''} unavailable={t.records ? undefined : (t.open_window ? `All ${fmtInt(t.open_window)} answers are still inside the ${winLabel} window.` : 'No Cases or Opportunities surfaced in this period.')}
          tone={after !== null && after > 0 ? 'good' : 'default'}
          sub={`${fmtInt(t.records_actioned)} of ${fmtInt(t.records)} records acted on within ${winLabel}`} />
        <KpiTile id={50} value={uplift === null ? '' : `${uplift >= 0 ? '+' : ''}${Math.round(uplift * 100)} pts`} unavailable={uplift === null ? 'Needs closed windows.' : undefined}
          tone={uplift !== null && uplift > 0.05 ? 'good' : uplift !== null && uplift < -0.05 ? 'bad' : 'default'}
          sub={`after ${fmtPct(after)} vs before ${fmtPct(before)} (${fmtInt(t.records_prior)} records had earlier activity)`} />
        <KpiTile id={49} value={fmtPct(rate(t.records_by_user, t.records))} unavailable={t.records ? undefined : 'Needs closed windows.'}
          sub={`${fmtInt(t.records_by_user)} records acted on by the person who asked Coworker`} />
        <KpiTile id={49} value={fmtPct(answerRate)} unavailable={t.answers ? undefined : 'Needs closed windows.'}
          sub={`${fmtInt(t.actioned)} of ${fmtInt(t.answers)} answers (record × request) were followed by activity`} />
        <KpiTile id={49} value={fmtMinutes(t.median_minutes)} unavailable={t.actioned ? undefined : 'No follow-up activity yet.'}
          sub="median time from answer to first activity" />
      </div>

      <div className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
        <span className="font-semibold text-slate-800">Coverage · </span>
        {fmtInt(t.surfaced)} record mentions across {fmtInt(t.distinct_records)} distinct records ·
        {' '}{fmtInt(t.open_window)} answers still inside the {winLabel} window (excluded) ·
        {' '}{fmtInt(t.not_visible)} hidden by your record access ·
        {' '}{fmtInt(num(meta.truncated_results))} of {fmtInt(num(meta.result_steps))} stored results were shortened, so records after the cut-off are not counted.
        {(fu.unavailableSources?.length ?? 0) > 0 && <span className="ml-1 inline-flex items-center gap-1 text-amber-700"><AlertTriangle className="h-3 w-3" /> Not readable: {fu.unavailableSources!.join(', ')}.</span>}
        {(fu.cappedSources?.length ?? 0) > 0 && <span className="ml-1 text-amber-700">Capped at 10,000 rows: {fu.cappedSources!.join(', ')}.</span>}
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <Panel title="First activity after the answer" kpiIds={[49]}>
          <BarList items={[...fu.kinds].sort((a, b) => b.count - a.count).map(k => ({ label: k.kind, value: k.count, hint: fmtPct(rate(k.count, kindTotal)) }))}
            format={v => fmtInt(v)} emptyText="No activity followed an answer in this window." />
        </Panel>
        <Panel title="Time to first activity" kpiIds={[49]}>
          <BarList items={fu.time_to_action.map(b => ({ label: b.bucket, value: b.count }))} format={v => fmtInt(v)} color="bg-teal-600"
            emptyText="No activity followed an answer in this window." />
        </Panel>
        <Panel title="Fields changed" kpiIds={[49]}>
          <BarList items={[...fu.fields].sort((a, b) => b.count - a.count).slice(0, 10).map(x => ({ label: x.field, value: x.count }))}
            format={v => fmtInt(v)} color="bg-violet-600" emptyText="No tracked field changed after an answer." />
        </Panel>
      </div>

      {fu.outcomes && <OutcomesPanel o={fu.outcomes} winLabel={winLabel} />}

      <div className="grid gap-6 xl:grid-cols-2">
        <Panel title="By object" kpiIds={[49, 50]}><AggTable rows={fu.by_object} label="Object" keyName="object" fmtKey={k => k} /></Panel>
        <Panel title="By request theme" kpiIds={[49, 45]}><AggTable rows={fu.by_theme} label="Theme" keyName="theme" fmtKey={k => k} /></Panel>
        <Panel title="By skill" kpiIds={[49, 47]}><AggTable rows={fu.by_skill} label="Skill" keyName="skill" fmtKey={k => (k === '(no skill)' ? 'No skill' : skillLabel(k))} /></Panel>
        <Panel title="By user" kpiIds={[49]}><AggTable rows={fu.by_user} label="User" keyName="uid" fmtKey={k => userName(names, k)} /></Panel>
      </div>

      <Panel title="Records Coworker surfaces most" kpiIds={[49]}
        onExport={() => downloadCsv(`coworker-followthrough-records-${fu.window}h.csv`, ['Object', 'Record', 'Status', 'Answers', 'Followed by activity', 'Last surfaced'],
          fu.records.map(r => [String(r.object), String(r.label), String(r.status ?? ''), num(r.answers), num(r.actioned), String(r.last_surfaced)]))}>
        {fu.records.length ? (
          <Table>
            <TableHeader><TableRow>
              <TableHead>Record</TableHead><TableHead>Object</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Answers (closed windows)</TableHead>
              <TableHead className="text-right">Followed by activity</TableHead><TableHead>Last surfaced</TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {fu.records.map(r => (
                <TableRow key={String(r.rid)}>
                  <TableCell className="font-medium">{r.link ? <a href={String(r.link)} target="_blank" rel="noreferrer" className="text-sky-700 hover:underline">{String(r.label)}</a> : String(r.label)}</TableCell>
                  <TableCell>{String(r.object)}</TableCell>
                  <TableCell><Pill tone={r.closed ? 'good' : 'default'}>{String(r.status ?? '—')}</Pill></TableCell>
                  <TableCell className="text-right tabular-nums">{fmtInt(num(r.answers))}</TableCell>
                  <TableCell className="text-right tabular-nums">{(num(r.actioned) ?? 0) > 0 ? <Pill tone="good">{fmtInt(num(r.actioned))}</Pill> : '0'}</TableCell>
                  <TableCell className="text-xs text-slate-500">{fmtDateTime(r.last_surfaced)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : <Empty text={t.open_window ? `Answers in this period are still inside the ${winLabel} window. Try a shorter window.` : 'No Cases or Opportunities surfaced in this period.'} />}
      </Panel>

      <Panel title="Answers followed by activity" kpiIds={[49]}
        onExport={() => downloadCsv(`coworker-followthrough-examples-${fu.window}h.csv`, ['Object', 'Record', 'Surfaced', 'First activity', 'Minutes', 'Activity', 'Fields', 'By', 'Theme', 'Skill'],
          fu.examples.map(e => [String(e.object), String(e.label), String(e.surfaced), String(e.acted), num(e.minutes), String(e.kind), String(e.fields ?? ''), e.by === 'same' ? 'Same user' : 'Someone else', String(e.theme ?? ''), String(e.skill ?? '')]))}>
        {fu.examples.length ? (
          <Table>
            <TableHeader><TableRow>
              <TableHead>Record</TableHead><TableHead>Surfaced</TableHead><TableHead>First activity</TableHead><TableHead>Activity</TableHead>
              <TableHead>By</TableHead><TableHead>Theme / skill</TableHead><TableHead>Session</TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {fu.examples.map((e, i) => (
                <TableRow key={i}>
                  <TableCell className="font-medium">{e.link ? <a href={String(e.link)} target="_blank" rel="noreferrer" className="text-sky-700 hover:underline">{String(e.label)}</a> : String(e.label)}</TableCell>
                  <TableCell className="text-xs text-slate-500">{fmtDateTime(e.surfaced)}</TableCell>
                  <TableCell className="text-xs text-slate-500">{fmtDateTime(e.acted)} · {fmtMinutes(num(e.minutes))}</TableCell>
                  <TableCell className="text-xs">{String(e.kind)}{e.fields ? ` (${String(e.fields)})` : ''}</TableCell>
                  <TableCell className="text-xs">{e.by === 'same' ? <Pill tone="good">Same user</Pill> : userName(names, e.actor)}</TableCell>
                  <TableCell className="text-xs text-slate-600">{String(e.theme ?? '')}{e.skill ? ` · ${skillLabel(String(e.skill))}` : ''}</TableCell>
                  <TableCell>{e.sid ? <Link to={`/sessions/${String(e.sid)}`} className="text-xs text-sky-700 hover:underline">Open</Link> : null}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : <Empty text={`No surfaced record had activity within ${winLabel} of the answer.`} />}
      </Panel>
    </div>
  );
}

function OutcomesPanel({ o, winLabel }: { o: Outcomes; winLabel: string }) {
  const tile = (label: string, after: number, of: number, before: number | null, extra?: string) => (
    <div className="rounded-lg bg-slate-50 p-3">
      <div className="text-xs text-slate-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">{fmtInt(after)} <span className="text-sm font-normal text-slate-500">of {fmtInt(of)}</span></div>
      <div className="mt-0.5 text-xs text-slate-500">{before !== null ? `${fmtInt(before)} in the same window before (control)` : ''}{extra ? `${before !== null ? ' · ' : ''}${extra}` : ''}</div>
    </div>
  );
  const themes = (o.by_theme || []).filter(t => t.opps || t.cases).sort((a, b) => (b.opps + b.cases) - (a.opps + a.cases));
  return (
    <Panel title={`Business outcomes within ${winLabel}`} kpiIds={[62]}
      onExport={() => downloadCsv('coworker-business-outcomes.csv', ['Theme', 'Opportunities surfaced', 'Pipeline (current amount)', 'Advanced a stage', 'Amount advanced', 'Advanced before (control)', 'Won', 'Won amount', 'Open cases surfaced', 'Closed', 'Closed before (control)', 'Records with a meeting'],
        themes.map(t => [t.theme, t.opps, t.pipeline, t.opps_advanced, t.advanced_amount, t.opps_advanced_before, t.opps_won, t.won_amount, t.cases, t.cases_closed, t.cases_closed_before, t.meeting_records]))}>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {tile('Opportunities moved to a later stage', o.opps_advanced, o.opps, o.opps_advanced_before, `amount ${fmtInt(o.advanced_amount)} of ${fmtInt(o.pipeline)} surfaced`)}
        {tile('Opportunities won', o.opps_won, o.opps, null, `amount ${fmtInt(o.won_amount)}`)}
        {tile('Cases closed', o.cases_closed, o.cases, o.cases_closed_before)}
        {tile('Records with a meeting logged', o.meeting_records, o.opps + o.cases, o.meeting_records_before)}
      </div>
      {themes.length > 0 && (
        <div className="mt-4 overflow-x-auto">
          <Table>
            <TableHeader><TableRow>
              <TableHead>Theme</TableHead><TableHead className="text-right">Opps surfaced</TableHead><TableHead className="text-right">Advanced</TableHead>
              <TableHead className="text-right">Amount advanced</TableHead><TableHead className="text-right">Won</TableHead><TableHead className="text-right">Cases surfaced</TableHead>
              <TableHead className="text-right">Closed</TableHead><TableHead className="text-right">Meetings</TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {themes.map(t => (
                <TableRow key={t.theme}>
                  <TableCell className="font-medium">{t.theme}</TableCell>
                  <TableCell className="text-right tabular-nums">{fmtInt(t.opps)}</TableCell>
                  <TableCell className="text-right tabular-nums">{fmtInt(t.opps_advanced)}</TableCell>
                  <TableCell className="text-right tabular-nums">{fmtInt(t.advanced_amount)}</TableCell>
                  <TableCell className="text-right tabular-nums">{fmtInt(t.opps_won)}</TableCell>
                  <TableCell className="text-right tabular-nums">{fmtInt(t.cases)}</TableCell>
                  <TableCell className="text-right tabular-nums">{fmtInt(t.cases_closed)}</TableCell>
                  <TableCell className="text-right tabular-nums">{fmtInt(t.meeting_records)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <p className="mt-3 text-xs text-slate-500">
        Distinct surfaced records whose answer window has closed. “Moved to a later stage” = stage probability rose after the answer. Amounts are each Opportunity’s current amount in the org currency.
        Cases count only if still open when surfaced. Correlation, not attribution: a later stage move may have happened anyway, so compare with the control.
      </p>
    </Panel>
  );
}
