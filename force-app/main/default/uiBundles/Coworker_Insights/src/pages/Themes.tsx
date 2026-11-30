import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useInsights, useView } from '@/lib/state';
import { downloadCsv, fmtInt, fmtMs, fmtPct, num, objectLabel, rate, skillLabel, str, userName } from '@/lib/format';
import { BarList, Empty, ErrorBox, GroupedBars, KpiTile, PageHeader, Panel, Pill, SectionErrors, SelectBox, PageSkeleton } from '@/components/insights/kit';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { THEME_RULES, themeRank } from '@/lib/themes';
import { HIERARCHY_DIMS, TEAM_DIMS, teamOf, type TeamDim } from '@/lib/teams';
import type { Row } from '@/api/insights';

function topKeys(rows: Row[], key: string, n = 3) {
  const m = new Map<string, number>();
  rows.forEach(r => {
    const k = str(r[key]);
    if (k) m.set(k, (m.get(k) ?? 0) + (num(r.turns) ?? 0));
  });
  return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
}

export default function Themes() {
  const { knownUsers } = useInsights();
  const { data, error } = useView('themes');
  const [dim, setDim] = useState<TeamDim | 'user'>('user');

  const view = useMemo(() => {
    if (!data) return null;
    const s = data.sections;
    const themes = [...(s.themes || [])].sort((a, b) => (num(b.turns) ?? 0) - (num(a.turns) ?? 0) || themeRank(String(a.theme)) - themeRank(String(b.theme)));
    const cube = s.theme_cube || [];
    const total = themes.reduce((a, r) => a + (num(r.turns) ?? 0), 0);
    const sessions = themes.reduce((a, r) => a + (num(r.primary_sessions) ?? 0), 0);
    return { themes, cube, total, sessions, weekly: s.theme_weekly || [] };
  }, [data]);

  if (error) return <ErrorBox message={error} />;
  if (!data || !view) return <PageSkeleton tiles={4} />;
  const { themes, cube, total, sessions, weekly } = view;
  const work = themes.filter(t => t.theme !== 'Conversation only');
  const topWork = work[0];
  const struggleRate = (t: Row) => rate(num(t.struggle_turns), num(t.turns));
  const worst = [...work].filter(t => (num(t.turns) ?? 0) >= 3).sort((a, b) => (struggleRate(b) ?? 0) - (struggleRate(a) ?? 0))[0];

  // Weekly trend for the top 5 themes.
  const weeks = [...new Set(weekly.map(r => String(r.week).slice(0, 10)))].sort();
  const top5 = themes.slice(0, 5).map(t => String(t.theme));
  const series = top5.map(k => ({ name: k, values: weeks.map(w => num(weekly.find(r => r.theme === k && String(r.week).slice(0, 10) === w)?.turns) ?? 0) }));

  // Theme × user (or team) matrix from the per-request cube.
  const groupOf = (uid: unknown) => (dim === 'user' ? userName({ ...knownUsers, ...data.userNames }, uid) : teamOf(data.userInfo, uid, dim));
  const groups = new Map<string, Map<string, number>>();
  cube.forEach(r => {
    const g = groupOf(r.uid);
    const m = groups.get(g) || new Map<string, number>();
    m.set(String(r.theme), (m.get(String(r.theme)) ?? 0) + (num(r.turns) ?? 0));
    groups.set(g, m);
  });
  const groupRows = [...groups.entries()].map(([g, m]) => ({ g, m, total: [...m.values()].reduce((a, b) => a + b, 0) })).sort((a, b) => b.total - a.total);
  const matrixThemes = themes.map(t => String(t.theme));

  return (
    <div className="space-y-6">
      <PageHeader title="Request themes" subtitle="What people really use Coworker for. Every request is classified by what Coworker did for it, so the themes add up exactly to all requests." />
      <SectionErrors errors={data.errors} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile id={45} value={fmtInt(work.length)} sub={`${fmtInt(total)} requests in ${fmtInt(sessions)} conversations classified`} />
        <KpiTile id={45} value={topWork ? String(topWork.theme) : '—'}
          sub={topWork ? `${fmtPct(rate(num(topWork.turns), total))} of requests · ${fmtInt(num(topWork.primary_sessions))} conversations led by it` : 'No requests in this period'} />
        <KpiTile id={46} value={worst ? fmtPct(struggleRate(worst)) : '—'} tone={worst && (struggleRate(worst) ?? 0) >= 0.5 ? 'bad' : 'warn'}
          sub={worst ? `${String(worst.theme)} struggles most (failed action, empty read, apology or blocked)` : 'Not enough requests per theme yet'} />
        <KpiTile id={45} value={fmtPct(rate(num(themes.find(t => t.theme === 'Conversation only')?.turns) ?? 0, total))}
          sub="of requests needed no action (greetings, clarifications, follow-ups)" />
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Panel title="Requests by theme" kpiIds={[45]}
          onExport={() => downloadCsv('coworker-themes.csv', ['Theme', 'Requests', 'Share', 'Conversations touching', 'Conversations led', 'Users', 'Answered', 'Struggle requests', 'p50 wait (ms)'],
            themes.map(t => [String(t.theme), num(t.turns), rate(num(t.turns), total), num(t.sessions), num(t.primary_sessions), num(t.users), num(t.answered), num(t.struggle_turns), num(t.p50_ms)]))}>
          <BarList items={themes.map(t => ({ label: String(t.theme), value: num(t.turns) ?? 0, muted: t.theme === 'Conversation only',
            hint: `${fmtPct(rate(num(t.turns), total))} · ${fmtInt(num(t.sessions))} conv.` }))} format={v => `${fmtInt(v)} req.`} emptyText="No Coworker requests in this period." />
          <div className="mt-3 text-xs text-slate-400">Bars add up to {fmtInt(total)} requests. A conversation can touch several themes; “led” counts each conversation once, by its most frequent theme.</div>
        </Panel>
        <Panel title="Weekly trend (top 5 themes)" kpiIds={[46]}
          onExport={() => downloadCsv('coworker-themes-weekly.csv', ['Week starting', 'Theme', 'Requests', 'Conversations'], weekly.map(r => [String(r.week).slice(0, 10), String(r.theme), num(r.turns), num(r.sessions)]))}>
          {weeks.length ? <GroupedBars xs={weeks.map(w => `wk ${w.slice(5)}`)} series={series} unit=" req." /> : <Empty text="No requests in this period." />}
        </Panel>
      </div>

      <Panel title="Theme detail: what drives each theme" kpiIds={[45, 46]}>
        {themes.length ? (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow>
                <TableHead>Theme</TableHead><TableHead className="text-right">Requests</TableHead><TableHead className="text-right">Conv. led</TableHead>
                <TableHead className="text-right">Users</TableHead><TableHead className="text-right">Answered</TableHead><TableHead className="text-right">Struggle</TableHead>
                <TableHead className="text-right">p50 wait</TableHead><TableHead>Top skills</TableHead><TableHead>Top objects / agents</TableHead><TableHead>Example</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {themes.map(t => {
                  const rows = cube.filter(r => r.theme === t.theme);
                  const sr = struggleRate(t);
                  const skills = topKeys(rows, 'skill');
                  const objs = [...topKeys(rows, 'object', 2).map(([k, v]) => [objectLabel(k), v] as [string, number]), ...topKeys(rows, 'agent', 2)];
                  return (
                    <TableRow key={String(t.theme)}>
                      <TableCell className="font-medium">{String(t.theme)}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtInt(num(t.turns))}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtInt(num(t.primary_sessions) ?? 0)}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtInt(num(t.users))}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtPct(rate(num(t.answered), num(t.turns)))}</TableCell>
                      <TableCell className="text-right"><Pill tone={sr === null ? 'default' : sr >= 0.5 ? 'bad' : sr >= 0.2 ? 'warn' : 'good'}>{fmtPct(sr)}</Pill></TableCell>
                      <TableCell className="text-right tabular-nums">{fmtMs(num(t.p50_ms))}</TableCell>
                      <TableCell className="text-xs text-slate-600">{skills.length ? skills.map(([k, v]) => `${skillLabel(k)} (${v})`).join(', ') : <span className="text-slate-400">—</span>}</TableCell>
                      <TableCell className="text-xs text-slate-600">{objs.length ? objs.map(([k, v]) => `${k} (${v})`).join(', ') : <span className="text-slate-400">—</span>}</TableCell>
                      <TableCell>{t.example_sid ? <Link to={`/sessions/${String(t.example_sid)}`} className="text-xs text-sky-700 hover:underline">Open session</Link> : null}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        ) : <Empty text="No requests in this period." />}
      </Panel>

      <Panel title="Themes by person or team" kpiIds={[45, 51]}
        right={<SelectBox label="Group by" value={dim} onChange={v => setDim(v as TeamDim | 'user')}
          options={[{ value: 'user', label: 'User' }, ...TEAM_DIMS.filter(d => !HIERARCHY_DIMS.has(d.value))]} />}
        onExport={() => downloadCsv('coworker-themes-by-group.csv', ['Group', ...matrixThemes, 'Total'],
          groupRows.map(r => [r.g, ...matrixThemes.map(t => r.m.get(t) ?? 0), r.total]))}>
        {groupRows.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                <th className="py-2 pr-3 font-medium">{dim === 'user' ? 'User' : TEAM_DIMS.find(d => d.value === dim)?.label}</th>
                {matrixThemes.map(t => <th key={t} className="px-2 py-2 text-right font-medium">{t}</th>)}
                <th className="py-2 pl-2 text-right font-medium">Total</th>
              </tr></thead>
              <tbody>
                {groupRows.map(r => (
                  <tr key={r.g} className="border-b border-slate-100">
                    <td className="py-2 pr-3 font-medium text-slate-800">{r.g}</td>
                    {matrixThemes.map(t => {
                      const v = r.m.get(t) ?? 0;
                      const share = r.total ? v / r.total : 0;
                      return <td key={t} className="px-2 py-2 text-right tabular-nums">
                        <span className={v ? 'rounded px-1.5 py-0.5' : 'text-slate-300'} style={v ? { backgroundColor: `rgba(1,118,211,${0.08 + share * 0.5})` } : undefined}>{v || '·'}</span>
                      </td>;
                    })}
                    <td className="py-2 pl-2 text-right font-semibold tabular-nums">{fmtInt(r.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty text="No requests in this period." />}
      </Panel>

      <Panel title="How requests are classified" kpiIds={[45]}>
        <ol className="grid gap-2 text-sm sm:grid-cols-2">
          {THEME_RULES.map((r, i) => (
            <li key={r.theme} className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2">
              <span className="mr-1.5 text-xs font-semibold text-sky-700">{i + 1}.</span>
              <span className="font-medium text-slate-800">{r.theme}</span>
              <span className="text-slate-600"> · {r.rule}</span>
            </li>
          ))}
        </ol>
        <p className="mt-3 text-xs text-slate-500">Rules run in this order and the first match wins. Typed prompts are not recorded for Coworker in this org, so themes come from what Coworker did, not from what was typed. An admin can tune the rules in the Coworker Insights SQL resource (section theme_rules).</p>
      </Panel>
    </div>
  );
}
