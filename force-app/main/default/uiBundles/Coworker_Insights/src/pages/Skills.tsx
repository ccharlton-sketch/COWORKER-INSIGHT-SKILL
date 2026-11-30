import { useInsights, useView } from '@/lib/state';
import { overviewMetrics } from '@/lib/metrics';
import { downloadCsv, fmtInt, fmtMs, fmtPct, num, rate, skillLabel, str, sum, withOthers, plural } from '@/lib/format';
import { BarList, Empty, ErrorBox, GroupedBars, KpiTile, PageHeader, Panel, Pill, SectionErrors, PageSkeleton } from '@/components/insights/kit';
import { Link } from 'react-router';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

export default function Skills() {
  const { baseline } = useInsights();
  const ov = useView('overview');
  const sk = useView('skills');
  const cmp = useView('compare');
  const m = overviewMetrics(ov.data, baseline);
  if (ov.error || sk.error) return <ErrorBox message={(ov.error || sk.error)!} />;
  if (!m || !sk.data) return <PageSkeleton tiles={4} />;

  const s = sk.data.sections;
  const skills = s.skills || [];
  const authoring = s.skill_authoring || [];
  const struggle = s.skill_struggle || [];
  const drafts = sum(authoring.filter(r => r.action === 'create_skill'), 'runs');
  const saveAttempts = sum(authoring.filter(r => r.action === 'create_skill_commit'), 'runs');
  const saves = saveAttempts - sum(authoring.filter(r => r.action === 'create_skill_commit'), 'errors');
  const updates = sum(authoring.filter(r => r.action === 'update_skill'), 'runs');
  const authoringRate = rate(saves, drafts);
  const savedSkills = [...new Set(authoring.filter(r => r.action === 'create_skill_commit' && r.skill !== '(not named)' && (num(r.runs) ?? 0) > (num(r.errors) ?? 0)).map(r => String(r.skill)))];
  const distinctSkills = skills.length;
  const rows = withOthers(skills, 'runs', m.skillRuns, 'skill');

  return (
    <div className="space-y-6">
      <PageHeader title="Skills" subtitle="Which Coworker skills people run, how often a skill is the answer, and whether users can build their own." />
      <SectionErrors errors={sk.data.errors} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile id={5} value={fmtInt(m.skillRuns)} sub={`${distinctSkills} distinct skills · top: ${skills[0] ? skillLabel(String(skills[0].skill), skills[0].label) : '—'}`} />
        <KpiTile id={6} value={fmtPct(m.skillRate)} sub={`${fmtInt(m.skillSessions)} of ${fmtInt(m.sessions)} sessions`} />
        <KpiTile id={7} value={drafts ? fmtPct(authoringRate) : ''} unavailable={drafts ? undefined : 'No skill drafts in this period.'}
          sub={`${fmtInt(saves)} saved of ${fmtInt(drafts)} drafts · ${fmtInt(saveAttempts - saves)} failed saves · ${fmtInt(updates)} updates`} tone={authoringRate !== null && authoringRate >= 0.8 ? 'good' : 'warn'} />
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-[13px] font-medium text-slate-600">Skills authored in range</div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {savedSkills.length ? savedSkills.map(k => <Pill key={k}>{skillLabel(k)}</Pill>) : <span className="text-sm text-slate-400">None</span>}
          </div>
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Panel title="Skill runs by skill" kpiIds={[5]}
          onExport={() => downloadCsv('coworker-skill-runs.csv', ['Skill', 'Runs', 'Sessions', 'Users', 'Avg duration (ms)'],
            rows.map(r => [r.__others ? 'All others' : skillLabel(String(r.skill), r.label), num(r.runs), num(r.sessions), num(r.users), num(r.avg_ms)]))}>
          <BarList items={rows.map(r => ({ label: r.__others ? 'All others' : skillLabel(String(r.skill), r.label), value: num(r.runs) ?? 0, muted: !!r.__others, hint: r.__others ? undefined : `${fmtInt(num(r.sessions))} sessions` }))}
            format={v => plural(v, 'run')} emptyText="No skill runs in this period." />
        </Panel>
        <Panel title="Where skills struggle" kpiIds={[20]}
          onExport={() => downloadCsv('coworker-skill-struggle.csv', ['Skill', 'Sessions', 'Struggled', 'Abandoned', 'Recovery replies', 'Repeated actions'],
            struggle.map(r => [String(r.skill), num(r.sessions), num(r.struggled), num(r.abandoned), num(r.recovery), num(r.retries)]))}>
          {struggle.length ? (
            <Table>
              <TableHeader><TableRow><TableHead>Skill</TableHead><TableHead className="text-right">Sessions</TableHead><TableHead className="text-right">Struggle rate</TableHead><TableHead className="text-right">Abandoned</TableHead><TableHead className="text-right">Recovery</TableHead></TableRow></TableHeader>
              <TableBody>
                {struggle.map(r => {
                  const sr = rate(num(r.struggled), num(r.sessions));
                  return (
                    <TableRow key={String(r.skill)}>
                      <TableCell className="font-medium">{skillLabel(String(r.skill))}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtInt(num(r.sessions))}</TableCell>
                      <TableCell className="text-right"><Pill tone={sr === null ? 'default' : sr >= 0.5 ? 'bad' : sr >= 0.25 ? 'warn' : 'good'}>{fmtPct(sr)}</Pill></TableCell>
                      <TableCell className="text-right tabular-nums">{fmtInt(num(r.abandoned))}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtInt(num(r.recovery))}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          ) : <Empty text="No skill runs in this period." />}
        </Panel>
      </div>

      {(() => {
        const weekly = (cmp.data?.sections.skill_weekly || []);
        const weeks = [...new Set(weekly.map(r => String(r.week).slice(0, 10)))].sort();
        const top = skills.slice(0, 5).map(r => String(r.skill));
        const series = top.map(k => ({ name: skillLabel(k, skills.find(r => String(r.skill) === k)?.label),
          values: weeks.map(w => num(weekly.find(r => String(r.skill) === k && String(r.week).slice(0, 10) === w)?.runs) ?? 0) }));
        return (
          <Panel title="Weekly skill trend (top 5 skills)" kpiIds={[30]}
            right={<Link to="/compare?mode=skills" className="text-xs text-sky-700 hover:underline">Compare two skills</Link>}
            onExport={() => downloadCsv('coworker-skill-weekly.csv', ['Week starting', 'Skill', 'Runs', 'Users'], weekly.map(r => [String(r.week).slice(0, 10), String(r.skill), num(r.runs), num(r.users)]))}>
            {cmp.data ? <GroupedBars xs={weeks.map(w => `wk ${w.slice(5)}`)} series={series} unit=" runs" /> : <div className="h-40 animate-pulse rounded bg-slate-100" />}
          </Panel>
        );
      })()}

      <Panel title="Skill authoring activity" kpiIds={[7, 17]}
        onExport={() => downloadCsv('coworker-skill-authoring.csv', ['Action', 'Skill', 'Count', 'Needed confirmation', 'Errors'],
          authoring.map(r => [String(r.action), String(r.skill), num(r.runs), num(r.needs_confirmation), num(r.errors)]))}>
        {authoring.length ? (
          <Table>
            <TableHeader><TableRow><TableHead>Step</TableHead><TableHead>Skill</TableHead><TableHead className="text-right">Count</TableHead><TableHead className="text-right">Asked to confirm</TableHead><TableHead className="text-right">Failed</TableHead><TableHead>Error</TableHead></TableRow></TableHeader>
            <TableBody>
              {authoring.map((r, i) => (
                <TableRow key={i}>
                  <TableCell>{{ create_skill: 'Draft', create_skill_commit: 'Save', update_skill: 'Update' }[String(r.action)] || String(r.action)}</TableCell>
                  <TableCell className="font-medium">{r.skill === '(not named)' ? <span className="italic text-slate-400">not named</span> : skillLabel(String(r.skill))}</TableCell>
                  <TableCell className="text-right tabular-nums">{fmtInt(num(r.runs))}</TableCell>
                  <TableCell className="text-right tabular-nums">{fmtInt(num(r.needs_confirmation))}</TableCell>
                  <TableCell className="text-right tabular-nums">{(num(r.errors) ?? 0) > 0 ? <Pill tone="bad">{fmtInt(num(r.errors))}</Pill> : '0'}</TableCell>
                  <TableCell className="max-w-72 truncate text-xs text-rose-700">{str(r.error_message)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : <Empty text="No skills were drafted or saved in this period." />}
      </Panel>

      <Panel title="Skill run details" kpiIds={[5, 19]}>
        <Table>
          <TableHeader><TableRow><TableHead>Skill</TableHead><TableHead>API name</TableHead><TableHead className="text-right">Runs</TableHead><TableHead className="text-right">Sessions</TableHead><TableHead className="text-right">Users</TableHead><TableHead className="text-right">Avg run time</TableHead></TableRow></TableHeader>
          <TableBody>
            {skills.map(r => (
              <TableRow key={String(r.skill)}>
                <TableCell className="font-medium">{skillLabel(String(r.skill), r.label)}</TableCell>
                <TableCell className="font-mono text-xs text-slate-500">{String(r.skill)}</TableCell>
                <TableCell className="text-right tabular-nums">{fmtInt(num(r.runs))}</TableCell>
                <TableCell className="text-right tabular-nums">{fmtInt(num(r.sessions))}</TableCell>
                <TableCell className="text-right tabular-nums">{fmtInt(num(r.users))}</TableCell>
                <TableCell className="text-right tabular-nums">{fmtMs(num(r.avg_ms))}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Panel>
    </div>
  );
}
