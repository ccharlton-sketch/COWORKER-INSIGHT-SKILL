import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { ThumbsDown, ThumbsUp } from 'lucide-react';
import { useInsights, useView } from '@/lib/state';
import { downloadCsv, fmtDateTime, fmtDec, fmtInt, fmtPct, num, objectLabel, rate, skillLabel, str, userName } from '@/lib/format';
import { Empty, ErrorBox, KpiTile, PageHeader, Panel, Pill, SectionErrors, SelectBox, PageSkeleton } from '@/components/insights/kit';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { Row } from '@/api/insights';

type GroupKey = 'skill' | 'object' | 'theme' | 'uid';
const GROUPS: { value: GroupKey; label: string }[] = [
  { value: 'skill', label: 'Skill' }, { value: 'object', label: 'Business object' }, { value: 'theme', label: 'Theme' }, { value: 'uid', label: 'User' },
];
const FIELDS = ['turns', 'id_turns', 'json_turns', 'read_turns', 'capped_turns', 'partial_turns', 'partial_reply_turns', 'read_results',
  'capped_results', 'stored_shortened', 'confirmations', 'write_turns'] as const;
type QAgg = Record<typeof FIELDS[number], number> & { key: string };

function agg(rows: Row[], key: (r: Row) => string): QAgg[] {
  const m = new Map<string, QAgg>();
  rows.forEach(r => {
    const k = key(r);
    const a = m.get(k) || (Object.fromEntries([['key', k], ...FIELDS.map(f => [f, 0])]) as QAgg);
    FIELDS.forEach(f => { a[f] += num(r[f]) ?? 0; });
    m.set(k, a);
  });
  return [...m.values()].sort((a, b) => b.turns - a.turns);
}

/** Thumbs direction from either feedback model's type value. */
export function thumb(v: unknown): 'up' | 'down' | 'other' {
  const s = str(v).toLowerCase();
  if (/(good|up|positive|like|helpful|^1$|true)/.test(s) && !/(dislike|unhelpful|not)/.test(s)) return 'up';
  if (/(bad|down|negative|dislike|unhelpful|^0$|^-1$|false)/.test(s)) return 'down';
  return 'other';
}

export default function Quality() {
  const { knownUsers } = useInsights();
  const { data, error } = useView('quality');
  const [group, setGroup] = useState<GroupKey>('skill');

  const m = useMemo(() => {
    if (!data) return null;
    const s = data.sections;
    const cube = s.quality_cube || [];
    const total = agg(cube, () => 'all')[0];
    const chains = s.confirm_rounds || [];
    const done = chains.filter(c => (num(c.completed) ?? 0) > 0);
    const confirmDone = done.reduce((a, c) => a + (num(c.confirmations) ?? 0), 0);
    const completed = done.reduce((a, c) => a + (num(c.completed) ?? 0), 0);
    const turnsDone = done.map(c => num(c.turns_to_done) ?? 0);
    const multi = turnsDone.filter(t => t > 1).length;
    const abandoned = chains.filter(c => (num(c.completed) ?? 0) === 0);
    const fb = s.feedback || [];
    const up = fb.filter(r => thumb(r.ftype) === 'up').reduce((a, r) => a + (num(r.n) ?? 0), 0);
    const down = fb.filter(r => thumb(r.ftype) === 'down').reduce((a, r) => a + (num(r.n) ?? 0), 0);
    return { s, cube, total, chains, done, confirmDone, completed, turnsDone, multi, abandoned, fb, up, down };
  }, [data]);

  if (error) return <ErrorBox message={error} />;
  if (!data || !m) return <PageSkeleton tiles={4} />;
  const { s, cube, total, chains, done, confirmDone, completed, turnsDone, multi, abandoned, fb, up, down } = m;
  const names = { ...knownUsers, ...data.userNames };
  const t = total ?? (Object.fromEntries([['key', 'all'], ...FIELDS.map(f => [f, 0])]) as QAgg);
  const avgTurns = turnsDone.length ? turnsDone.reduce((a, b) => a + b, 0) / turnsDone.length : null;

  const keyOf = (r: Row) => (group === 'skill' ? str(r.skill) || '(no skill)' : group === 'object' ? str(r.object) || '(no record object)'
    : group === 'theme' ? str(r.theme) || 'Unclassified' : str(r.uid) || '(unknown user)');
  const label = (k: string) => (group === 'skill' ? (k === '(no skill)' ? 'Requests without a skill' : skillLabel(k))
    : group === 'object' ? (k.startsWith('(') ? 'No business object' : objectLabel(k)) : group === 'uid' ? userName(names, k) : k);
  const rows = agg(cube, keyOf);
  const tone = (v: number | null, warn: number, bad: number) => (v === null ? 'default' : v >= bad ? 'bad' : v >= warn ? 'warn' : 'good') as 'default' | 'bad' | 'warn' | 'good';
  const examples = s.quality_examples || [];
  const confirmByObject = new Map<string, { chains: number; completed: number; confirmations: number; turns: number; abandoned: number }>();
  chains.forEach(c => {
    const k = str(c.object) || 'Unknown';
    const a = confirmByObject.get(k) || { chains: 0, completed: 0, confirmations: 0, turns: 0, abandoned: 0 };
    a.chains++;
    a.completed += num(c.completed) ?? 0;
    if ((num(c.completed) ?? 0) > 0) { a.confirmations += num(c.confirmations) ?? 0; a.turns += num(c.turns_to_done) ?? 0; } else a.abandoned++;
    confirmByObject.set(k, a);
  });

  return (
    <div className="space-y-6">
      <PageHeader title="Answer quality" subtitle="Signals behind common Coworker complaints: raw IDs instead of names, answers cut short on large data, too many confirmation steps, and thumbs feedback." />
      <SectionErrors errors={data.errors} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile id={57} value={fmtPct(rate(t.id_turns, t.turns))} tone={tone(rate(t.id_turns, t.turns), 0.03, 0.1)}
          sub={`${fmtInt(t.id_turns)} of ${fmtInt(t.turns)} requests showed a bare record ID${t.json_turns ? ` · ${fmtInt(t.json_turns)} dumped raw JSON` : ''}`} />
        <KpiTile id={58} value={fmtPct(rate(t.partial_turns, t.turns))} tone={tone(rate(t.partial_turns, t.turns), 0.1, 0.25)}
          sub={`${fmtInt(t.capped_turns)} hit a row limit (${fmtPct(rate(t.capped_turns, t.read_turns))} of ${fmtInt(t.read_turns)} that read data) · ${fmtInt(t.partial_reply_turns)} said the list was partial`} />
        <KpiTile id={59} value={completed ? fmtDec(rate(confirmDone, completed), 1) : ''} unavailable={completed ? undefined : (chains.length ? `${fmtInt(chains.length)} change attempts, none completed yet.` : 'No changes attempted in this period.')}
          tone={tone(rate(confirmDone, completed), 1.01, 2)}
          sub={`confirmation prompts per completed change · ${fmtDec(avgTurns)} extra turns on average · ${fmtInt(multi)} of ${fmtInt(done.length)} needed more than one`} />
        <KpiTile id={56} value={up + down ? fmtPct(rate(up, up + down)) : ''} unavailable={up + down ? undefined : 'No thumbs-up or thumbs-down ratings yet. Ratings appear here as soon as users rate answers.'}
          tone={up + down && (rate(up, up + down) ?? 0) < 0.7 ? 'warn' : 'good'} sub={`${fmtInt(up)} up · ${fmtInt(down)} down`} />
      </div>

      <Panel title="Quality by group" kpiIds={[57, 58, 59]}
        right={<SelectBox label="Group by" value={group} onChange={v => setGroup(v as GroupKey)} options={GROUPS} />}
        onExport={() => downloadCsv(`coworker-quality-by-${group}.csv`, [GROUPS.find(g => g.value === group)!.label, 'Requests', 'Raw-ID replies', 'Raw JSON replies', 'Requests that read data', 'Hit row limit', 'Said partial', 'Partial (either)', 'Confirmation prompts', 'Requests with a change'],
          rows.map(r => [label(r.key), r.turns, r.id_turns, r.json_turns, r.read_turns, r.capped_turns, r.partial_reply_turns, r.partial_turns, r.confirmations, r.write_turns]))}>
        {rows.length ? (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow>
                <TableHead>{GROUPS.find(g => g.value === group)!.label}</TableHead><TableHead className="text-right">Requests</TableHead>
                <TableHead className="text-right">Raw IDs</TableHead><TableHead className="text-right">Partial answers</TableHead>
                <TableHead className="text-right">Hit row limit</TableHead><TableHead className="text-right">Confirmation prompts</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {rows.map(r => {
                  const idr = rate(r.id_turns, r.turns);
                  const pr = rate(r.partial_turns, r.turns);
                  return (
                    <TableRow key={r.key}>
                      <TableCell className="font-medium">{label(r.key)}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtInt(r.turns)}</TableCell>
                      <TableCell className="text-right">{r.id_turns ? <Pill tone={tone(idr, 0.03, 0.1)}>{fmtInt(r.id_turns)} · {fmtPct(idr)}</Pill> : <span className="text-slate-300">0</span>}</TableCell>
                      <TableCell className="text-right">{r.partial_turns ? <Pill tone={tone(pr, 0.1, 0.25)}>{fmtInt(r.partial_turns)} · {fmtPct(pr)}</Pill> : <span className="text-slate-300">0</span>}</TableCell>
                      <TableCell className="text-right tabular-nums">{r.read_turns ? `${fmtInt(r.capped_turns)} of ${fmtInt(r.read_turns)}` : '—'}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtInt(r.confirmations)}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        ) : <Empty text="No Coworker requests in this period." />}
        <p className="mt-3 text-xs text-slate-500">
          A row limit hit means a read query returned exactly as many rows as it asked for, so more records probably exist and the answer may be incomplete.
          Separately, the trace store shortened {fmtInt(t.stored_shortened)} of {fmtInt(t.read_results)} stored read results for logging; that does not affect what Coworker saw.
        </p>
      </Panel>

      <div className="grid gap-6 xl:grid-cols-2">
        <Panel title="Getting a change done" kpiIds={[59]}
          onExport={() => downloadCsv('coworker-confirmation-rounds.csv', ['Session', 'User', 'Object', 'Attempts', 'Confirmation prompts', 'Completed', 'Failed', 'Extra turns to done'],
            chains.map(c => [String(c.sid), userName(names, c.uid), objectLabel(c.object), num(c.attempts), num(c.confirmations), num(c.completed), num(c.failed), num(c.turns_to_done)]))}>
          {confirmByObject.size ? (
            <Table>
              <TableHeader><TableRow>
                <TableHead>Object</TableHead><TableHead className="text-right">Changes tried</TableHead><TableHead className="text-right">Completed</TableHead>
                <TableHead className="text-right">Prompts / change</TableHead><TableHead className="text-right">Extra turns</TableHead><TableHead className="text-right">Not finished</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {[...confirmByObject.entries()].sort((a, b) => b[1].chains - a[1].chains).map(([k, a]) => (
                  <TableRow key={k}>
                    <TableCell className="font-medium">{objectLabel(k)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtInt(a.chains)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtInt(a.completed)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtDec(rate(a.confirmations, a.completed))}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtDec(rate(a.turns, a.chains - a.abandoned))}</TableCell>
                    <TableCell className="text-right">{a.abandoned ? <Pill tone="warn">{fmtInt(a.abandoned)}</Pill> : '0'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : <Empty text="No create, update or delete was attempted in this period." />}
          <p className="mt-3 text-xs text-slate-500">One chain = the write attempts on one object in one session. Extra turns = user turns between the first attempt and the first completed write. {fmtInt(abandoned.length)} chain{abandoned.length === 1 ? '' : 's'} never completed.</p>
        </Panel>

        <Panel title="Thumbs feedback" kpiIds={[56]}
          onExport={fb.length ? () => downloadCsv('coworker-feedback.csv', ['Source', 'Feature', 'Rating', 'User', 'Day', 'Ratings', 'With comment'],
            fb.map(r => [String(r.src), String(r.feature ?? ''), String(r.ftype ?? ''), userName(names, r.uid), String(r.day), num(r.n), num(r.with_comment)])) : undefined}>
          {fb.length ? (
            <Table>
              <TableHeader><TableRow>
                <TableHead>Feature</TableHead><TableHead>Rating</TableHead><TableHead>User</TableHead><TableHead>Day</TableHead><TableHead className="text-right">Ratings</TableHead><TableHead className="text-right">Comments</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {fb.map((r, i) => (
                  <TableRow key={i} className={/coworker/i.test(str(r.feature)) ? 'bg-sky-50/50' : undefined}>
                    <TableCell className="text-xs">{str(r.feature) || '—'}</TableCell>
                    <TableCell>{thumb(r.ftype) === 'up' ? <ThumbsUp className="h-4 w-4 text-emerald-600" /> : thumb(r.ftype) === 'down' ? <ThumbsDown className="h-4 w-4 text-rose-600" /> : str(r.ftype)}</TableCell>
                    <TableCell className="text-xs">{userName(names, r.uid)}</TableCell>
                    <TableCell className="text-xs">{String(r.day).slice(0, 10)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtInt(num(r.n))}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtInt(num(r.with_comment))}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : <Empty text="No ratings recorded in this period. The feedback tables are connected, so thumbs up and down will show here once users rate Coworker answers." />}
        </Panel>
      </div>

      <Panel title="Flagged requests" kpiIds={[57, 58, 59]}
        onExport={() => downloadCsv('coworker-flagged-requests.csv', ['When', 'User', 'Theme', 'Skill', 'Object', 'Raw ID', 'Row limit hits', 'Said partial', 'Confirmation prompts', 'Session'],
          examples.map(e => [String(e.t), userName(names, e.uid), String(e.theme ?? ''), String(e.skill ?? ''), String(e.object ?? ''), num(e.id_reply), num(e.capped), num(e.partial_reply), num(e.confirmations), String(e.sid)]))}>
        {examples.length ? (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow>
                <TableHead>When</TableHead><TableHead>User</TableHead><TableHead>Theme / skill</TableHead><TableHead>Flags</TableHead><TableHead />
              </TableRow></TableHeader>
              <TableBody>
                {examples.slice(0, 40).map((e, i) => (
                  <TableRow key={i}>
                    <TableCell className="text-xs">{fmtDateTime(e.t)}</TableCell>
                    <TableCell className="text-xs">{userName(names, e.uid)}</TableCell>
                    <TableCell className="text-xs text-slate-600">{str(e.theme)}{e.skill && str(e.skill) ? ` · ${skillLabel(str(e.skill))}` : ''}</TableCell>
                    <TableCell className="space-x-1">
                      {(num(e.id_reply) ?? 0) > 0 && <Pill tone="warn">Raw ID</Pill>}
                      {(num(e.capped) ?? 0) > 0 && <Pill tone="warn">Row limit ×{fmtInt(num(e.capped))}</Pill>}
                      {(num(e.partial_reply) ?? 0) > 0 && <Pill tone="warn">Said partial</Pill>}
                      {(num(e.confirmations) ?? 0) > 0 && <Pill>Confirm ×{fmtInt(num(e.confirmations))}</Pill>}
                    </TableCell>
                    <TableCell><Link to={`/sessions/${String(e.sid)}`} className="text-xs text-sky-700 hover:underline">Open session</Link></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : <Empty text="No flagged requests in this period." />}
        <p className="mt-3 text-xs text-slate-500">Most recent first, up to 100. Reply text is not shown here; open the session to read it (needs the Conversation Content permission set).</p>
      </Panel>
    </div>
  );
}
