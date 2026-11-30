import { useMemo, useState } from 'react';
import { useView } from '@/lib/state';
import { downloadCsv, fmtDate, fmtDec, fmtInt, fmtPct, num, rate } from '@/lib/format';
import { Empty, ErrorBox, KpiTile, PageHeader, Panel, Pill, SectionErrors, SelectBox, PageSkeleton } from '@/components/insights/kit';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { valueRows } from '@/lib/value';
import { NOT_SET, TEAM_DIMS, dimLabel, teamOf, type TeamDim } from '@/lib/teams';
import type { Hierarchy } from '@/api/insights';
import { CoworkerInsightsAgent } from '@/lib/coworker';
import type { Row } from '@/api/insights';

interface TeamRow {
  team: string; size: number | null; users: Set<string>; sessions: number; turns: number; struggled: number; skillSessions: number;
  hours: number; provisional: boolean; themes: Map<string, number>; agentUsers: Set<string>; agentSessions: number;
}

export default function Teams() {
  const { data, error } = useView('teams');
  const [dim, setDim] = useState<TeamDim>('role');
  const [showService, setShowService] = useState(false);

  const model = useMemo(() => {
    if (!data) return null;
    const s = data.sections;
    const info = data.userInfo || {};
    const agents = data.agentInfo || {};
    // Agents' own running users (Einstein Agent User profile) are not employees: keep them out of team counts, and an
    // undefined agent used only by such users is a service agent, not a platform agent.
    const isAgentUser = (uid: unknown) => info[String(uid)]?.profile === 'Einstein Agent User';
    const onlyAgentUsers = new Set<string>();
    const anyHuman = new Set<string>();
    (s.agent_users || []).forEach(r => (isAgentUser(r.uid) ? onlyAgentUsers : anyHuman).add(String(r.agent)));
    const kindOf = (a: string) => (a === CoworkerInsightsAgent ? 'Coworker' : agents[a]?.kind
      ?? (onlyAgentUsers.has(a) && !anyHuman.has(a) ? 'Service agent' : 'Platform agent'));
    const labelOf = (a: string) => (a === CoworkerInsightsAgent ? 'Coworker (Search Agent)' : agents[a]?.label ?? a);
    const au = (s.agent_users || []).filter(r => showService || kindOf(String(r.agent)) !== 'Service agent');
    const valued = valueRows(s.theme_cube, data.baselines);
    const hier = data.hierarchy;
    const sizes = sizesFor(dim, data.teamSizes, hier);

    const teams = new Map<string, TeamRow>();
    const team = (uid: unknown) => {
      const k = teamOf(info, uid, dim, hier);
      if (!teams.has(k)) teams.set(k, { team: k, size: sizes ? sizes[k] ?? null : null, users: new Set(), sessions: 0, turns: 0, struggled: 0,
        skillSessions: 0, hours: 0, provisional: false, themes: new Map(), agentUsers: new Set(), agentSessions: 0 });
      return teams.get(k)!;
    };
    (s.user_scorecard || []).forEach(r => {
      const t = team(r.uid);
      t.users.add(String(r.uid));
      t.sessions += num(r.sessions) ?? 0;
      t.turns += num(r.turns) ?? 0;
      t.struggled += num(r.struggled) ?? 0;
      t.skillSessions += num(r.skill_sessions) ?? 0;
    });
    valued.forEach(v => {
      const t = team(v.uid);
      t.hours += v.minutes / 60;
      t.provisional = t.provisional || v.provisional;
      t.themes.set(v.theme, (t.themes.get(v.theme) ?? 0) + v.turns);
    });
    au.filter(r => kindOf(String(r.agent)) !== 'Service agent' && !isAgentUser(r.uid)).forEach(r => {
      const t = team(r.uid);
      t.agentUsers.add(String(r.uid));
      t.agentSessions += num(r.sessions) ?? 0;
    });

    // Agent comparison.
    const agentRows = new Map<string, { agent: string; label: string; kind: string; users: Set<string>; sessions: number; turns: number; actions: number; failed: number; userDays: number; byTeam: Map<string, number> }>();
    au.forEach(r => {
      const a = String(r.agent);
      const row = agentRows.get(a) || { agent: a, label: labelOf(a), kind: kindOf(a), users: new Set<string>(), sessions: 0, turns: 0, actions: 0, failed: 0, userDays: 0, byTeam: new Map<string, number>() };
      row.users.add(String(r.uid));
      row.sessions += num(r.sessions) ?? 0;
      row.turns += num(r.turns) ?? 0;
      row.actions += num(r.actions) ?? 0;
      row.failed += num(r.failed_actions) ?? 0;
      row.userDays += num(r.active_days) ?? 0;
      const tk = teamOf(info, r.uid, dim, hier);
      row.byTeam.set(tk, (row.byTeam.get(tk) ?? 0) + (num(r.sessions) ?? 0));
      agentRows.set(a, row);
    });
    const agentList = [...agentRows.values()].sort((a, b) => (a.kind === 'Coworker' ? -1 : b.kind === 'Coworker' ? 1 : b.sessions - a.sessions));
    const teamList = [...teams.values()].filter(t => t.users.size || t.agentUsers.size).sort((a, b) => b.sessions - a.sessions || b.agentSessions - a.agentSessions);
    return { teamList, agentList };
  }, [data, dim, showService]);

  if (error) return <ErrorBox message={error} />;
  if (!data || !model) return <PageSkeleton tiles={4} />;
  const { teamList, agentList } = model;
  const cw = agentList.find(a => a.kind === 'Coworker');
  const employeeSessions = agentList.filter(a => a.kind !== 'Service agent').reduce((x, a) => x + a.sessions, 0);
  const usingTeams = teamList.filter(t => t.users.size);
  const coworkerUsers = usingTeams.reduce((a, t) => a + t.users.size, 0);
  const sizeKnown = usingTeams.every(t => t.size !== null);
  const sizeSum = usingTeams.reduce((a, t) => a + (t.size ?? 0), 0);
  const topTeam = usingTeams[0];
  const topTheme = (t: TeamRow) => [...t.themes.entries()].filter(([k]) => k !== 'Conversation only').sort((a, b) => b[1] - a[1])[0]?.[0] ?? '—';
  const allNotSet = usingTeams.length > 0 && usingTeams.every(t => t.team === '(not set)');
  const deptSizes = data.teamSizes?.department;
  const deptTotal = deptSizes ? Object.values(deptSizes).reduce((a, b) => a + b, 0) : 0;
  const deptBlank = deptSizes?.[NOT_SET] ?? 0;

  // Participation among people with Coworker access (KPI 60).
  const elig = data.eligibility;
  const usedIds = new Set((data.sections.user_scorecard || []).map(r => String(r.uid)));
  const lastUse = new Map((data.sections.user_last_use || []).map(r => [String(r.uid), r]));
  const eligUsers = elig?.users || [];
  const eligUsed = eligUsers.filter(u => usedIds.has(u.id));
  const nonUsers = eligUsers.filter(u => !usedIds.has(u.id));
  const usedWithoutAccess = [...usedIds].filter(id => !eligUsers.some(u => u.id === id) && data.userInfo?.[id]?.profile !== 'Einstein Agent User');

  // Manager roll-up (KPI 61): every manager on the reporting lines of users with access or with Coworker use.
  const rollup = buildRollup(data.hierarchy, eligUsers.map(u => u.id), data.sections.user_scorecard || [], valueRows(data.sections.theme_cube, data.baselines));

  return (
    <div className="space-y-6">
      <PageHeader title="Teams & agents" subtitle="Who uses Coworker by role, profile, department, division, title or manager, and how Coworker compares with the other agents your people use."
        right={<SelectBox label="Break down by" value={dim} onChange={v => setDim(v as TeamDim)} options={TEAM_DIMS} />} />
      <SectionErrors errors={data.errors} />
      {allNotSet && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">
          {dimLabel(dim)} is not filled in on the User records of Coworker users. Choose another breakdown, or populate the field on User.
        </div>
      )}
      {(dim === 'department' || dim === 'department_or_role') && deptTotal > 0 && deptBlank > 0 && (
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs text-slate-600">
          Department is blank on {fmtInt(deptBlank)} of {fmtInt(deptTotal)} active users ({fmtPct(rate(deptBlank, deptTotal))}).
          {dim === 'department' ? ' Try “Department (role if blank)” to fall back to the user’s role.' : ' Users without a department are grouped by role, marked “(role)”.'}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile id={51} value={fmtInt(usingTeams.length)} sub={`${dimLabel(dim).toLowerCase()} values with at least one Coworker user`} />
        <KpiTile id={51} value={sizeKnown && sizeSum ? fmtPct(rate(coworkerUsers, sizeSum)) : ''} unavailable={sizeKnown && sizeSum ? undefined : 'Team size is not available for this breakdown.'}
          sub={`${fmtInt(coworkerUsers)} Coworker users of ${fmtInt(sizeSum)} active users in those teams`} />
        <KpiTile id={51} value={topTeam ? topTeam.team : '—'} sub={topTeam ? `${fmtInt(topTeam.sessions)} sessions · ${fmtInt(topTeam.turns)} requests · top theme ${topTheme(topTeam)}` : 'No Coworker use in this period'} />
        <KpiTile id={52} value={fmtPct(rate(cw?.sessions ?? 0, employeeSessions))} sub={`of ${fmtInt(employeeSessions)} employee and platform agent sessions were Coworker`} />
      </div>

      <Panel title={`Coworker by ${dimLabel(dim).toLowerCase()}`} kpiIds={[51]}
        onExport={() => downloadCsv(`coworker-by-${dim}.csv`, [dimLabel(dim), 'Active users in team', 'Coworker users', 'Adoption', 'Sessions', 'Requests', 'Skill-session rate', 'Struggle rate', 'Est. hours', 'Top theme', 'Users of any employee agent', 'Employee-agent sessions'],
          teamList.map(t => [t.team, t.size, t.users.size, rate(t.users.size, t.size), t.sessions, t.turns, rate(t.skillSessions, t.sessions), rate(t.struggled, t.sessions), Number(t.hours.toFixed(2)), topTheme(t), t.agentUsers.size, t.agentSessions]))}>
        {teamList.length ? (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow>
                <TableHead>{dimLabel(dim)}</TableHead><TableHead className="text-right">Team size</TableHead><TableHead className="text-right">Coworker users</TableHead>
                <TableHead className="text-right">Adoption</TableHead><TableHead className="text-right">Sessions</TableHead><TableHead className="text-right">Requests</TableHead>
                <TableHead className="text-right">Skill sessions</TableHead><TableHead className="text-right">Struggle</TableHead><TableHead className="text-right">Est. hours</TableHead>
                <TableHead>Top theme</TableHead><TableHead className="text-right">Any employee agent</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {teamList.map(t => {
                  const sr = rate(t.struggled, t.sessions);
                  return (
                    <TableRow key={t.team}>
                      <TableCell className="font-medium">{t.team}</TableCell>
                      <TableCell className="text-right tabular-nums">{t.size === null ? '—' : fmtInt(t.size)}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtInt(t.users.size)}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtPct(rate(t.users.size, t.size))}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtInt(t.sessions)}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtInt(t.turns)}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtPct(rate(t.skillSessions, t.sessions))}</TableCell>
                      <TableCell className="text-right">{t.sessions ? <Pill tone={sr !== null && sr >= 0.5 ? 'bad' : sr !== null && sr >= 0.25 ? 'warn' : 'good'}>{fmtPct(sr)}</Pill> : '—'}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtDec(t.hours)}{t.provisional && <span className="ml-1 text-xs text-amber-700">prov.</span>}</TableCell>
                      <TableCell className="text-xs">{topTheme(t)}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtInt(t.agentUsers.size)} users · {fmtInt(t.agentSessions)} sess.</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        ) : <Empty text="No Coworker use in this period." />}
        <p className="mt-3 text-xs text-slate-500">Team size counts active standard users with that value today. Hours use the org-wide baselines (see Value by skill). Rates on small teams are directional.</p>
      </Panel>

      <Panel title="Participation: people with Coworker access" kpiIds={[60]}
        onExport={() => downloadCsv('coworker-access-non-users.csv', ['User', 'Role', 'Profile', 'Department', 'Manager', 'Access via', 'Last login', 'Last Coworker use', 'Coworker sessions (all time)'],
          nonUsers.map(u => [u.name, u.role, u.profile, u.department, u.manager, u.via.join(' '), u.lastLogin, lastUse.get(u.id) ? String(lastUse.get(u.id)!.last_use) : 'Never', num(lastUse.get(u.id)?.sessions_all) ?? 0]))}>
        {elig ? (
          <>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <div className="rounded-lg bg-slate-50 p-3"><div className="text-xs text-slate-500">People with access</div><div className="text-2xl font-semibold tabular-nums">{fmtInt(elig.total)}</div></div>
              <div className="rounded-lg bg-slate-50 p-3"><div className="text-xs text-slate-500">Used Coworker in period</div><div className="text-2xl font-semibold tabular-nums">{fmtInt(eligUsed.length)}</div></div>
              <div className="rounded-lg bg-slate-50 p-3"><div className="text-xs text-slate-500">Participation</div><div className="text-2xl font-semibold tabular-nums">{fmtPct(rate(eligUsed.length, elig.total))}</div></div>
              <div className="rounded-lg bg-slate-50 p-3"><div className="text-xs text-slate-500">Never used Coworker</div><div className="text-2xl font-semibold tabular-nums">{fmtInt(nonUsers.filter(u => !lastUse.has(u.id)).length)}</div></div>
            </div>
            <div className="mt-4">
              {nonUsers.length ? (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader><TableRow>
                      <TableHead>Has access, no session in this period</TableHead><TableHead>Role</TableHead><TableHead>Manager</TableHead><TableHead>Access via</TableHead>
                      <TableHead>Last login</TableHead><TableHead>Last Coworker use</TableHead>
                    </TableRow></TableHeader>
                    <TableBody>
                      {nonUsers.slice(0, 200).map(u => (
                        <TableRow key={u.id}>
                          <TableCell className="font-medium">{u.name}</TableCell>
                          <TableCell className="text-xs">{u.role ?? '—'}</TableCell>
                          <TableCell className="text-xs">{u.manager ?? '—'}</TableCell>
                          <TableCell className="text-xs text-slate-500">{u.via.join(', ')}</TableCell>
                          <TableCell className="text-xs">{u.lastLogin ? fmtDate(u.lastLogin) : 'Never'}</TableCell>
                          <TableCell className="text-xs">{lastUse.get(u.id) ? fmtDate(lastUse.get(u.id)!.last_use) : <Pill tone="warn">Never</Pill>}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              ) : <div className="rounded-lg border border-emerald-100 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">Everyone with Coworker access used it in this period.</div>}
            </div>
            <p className="mt-3 text-xs text-slate-500">
              Access = active users holding {elig.access.join(', ')} (change on the Settings page).
              {elig.unmatched.length > 0 && ` Not assigned to anyone: ${elig.unmatched.join(', ')}.`}
              {usedWithoutAccess.length > 0 && ` ${fmtInt(usedWithoutAccess.length)} Coworker user(s) do not hold any of these, so the access list may be incomplete.`}
              {elig.capped && ' Showing the first 2,000 people with access.'}
            </p>
          </>
        ) : <Empty text={data.errors?.eligibility ? `Coworker access could not be read: ${data.errors.eligibility}` : 'Coworker access is unavailable.'} />}
      </Panel>

      <Panel title="Manager roll-up" kpiIds={[61]}
        onExport={() => downloadCsv('coworker-manager-rollup.csv', ['Manager', 'Level', 'Direct reports', 'All reports', 'With Coworker access', 'Used Coworker', 'Participation', 'Sessions', 'Est. hours'],
          rollup.map(r => [r.name, r.depth, r.directs, r.total, r.access, r.users, rate(r.users, r.access), r.sessions, Number(r.hours.toFixed(2))]))}>
        {rollup.length ? (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow>
                <TableHead>Manager</TableHead><TableHead className="text-right">Direct</TableHead><TableHead className="text-right">All reports</TableHead>
                <TableHead className="text-right">With access</TableHead><TableHead className="text-right">Used Coworker</TableHead><TableHead className="text-right">Participation</TableHead>
                <TableHead className="text-right">Sessions</TableHead><TableHead className="text-right">Est. hours</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {rollup.map(r => (
                  <TableRow key={r.id}>
                    <TableCell><span className="font-medium" style={{ paddingLeft: `${r.depth * 16}px` }}>{r.depth > 0 && <span className="mr-1 text-slate-300">└</span>}{r.name}</span>{!r.active && <span className="ml-1 text-xs text-slate-400">(inactive)</span>}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtInt(r.directs)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtInt(r.total)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtInt(r.access)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtInt(r.users)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtPct(rate(r.users, r.access))}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtInt(r.sessions)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtDec(r.hours)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : <Empty text={data.errors?.hierarchy ? `The manager hierarchy could not be read: ${data.errors.hierarchy}` : 'No managers are set on the User records of people with access or Coworker users.'} />}
        <p className="mt-3 text-xs text-slate-500">Each manager’s numbers include everyone below them at any level. Report counts are active standard users. A manager sees their own reports and their reports’ reports.</p>
      </Panel>

      <Panel title="Coworker vs other agents" kpiIds={[52]}
        right={<label className="flex items-center gap-1.5 text-xs text-slate-600"><input type="checkbox" checked={showService} onChange={e => setShowService(e.target.checked)} /> Include service agents</label>}
        onExport={() => downloadCsv('coworker-vs-agents.csv', ['Agent', 'API name', 'Kind', 'Users', 'Sessions', 'Requests', 'Requests per session', 'Actions', 'Failed-action rate', 'User-days active'],
          agentList.map(a => [a.label, a.agent, a.kind, a.users.size, a.sessions, a.turns, rate(a.turns, a.sessions), a.actions, rate(a.failed, a.actions), a.userDays]))}>
        {agentList.length ? (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow>
                <TableHead>Agent</TableHead><TableHead>Kind</TableHead><TableHead className="text-right">Users</TableHead><TableHead className="text-right">Sessions</TableHead>
                <TableHead className="text-right">Requests</TableHead><TableHead className="text-right">Req. / session</TableHead><TableHead className="text-right">Failed actions</TableHead>
                <TableHead className="text-right">User-days</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {agentList.map(a => {
                  const fr = rate(a.failed, a.actions);
                  return (
                    <TableRow key={a.agent} className={a.kind === 'Coworker' ? 'bg-sky-50/60' : undefined}>
                      <TableCell><div className="font-medium">{a.label}</div><div className="font-mono text-xs text-slate-400">{a.agent}</div></TableCell>
                      <TableCell><Pill tone={a.kind === 'Coworker' ? 'good' : 'default'}>{a.kind}</Pill></TableCell>
                      <TableCell className="text-right tabular-nums">{fmtInt(a.users.size)}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtInt(a.sessions)}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtInt(a.turns)}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtDec(rate(a.turns, a.sessions))}</TableCell>
                      <TableCell className="text-right">{a.actions ? <Pill tone={fr !== null && fr >= 0.1 ? 'bad' : fr !== null && fr >= 0.03 ? 'warn' : 'good'}>{fmtPct(fr)}</Pill> : <span className="text-slate-400">no actions</span>}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtInt(a.userDays)}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        ) : <Empty text="No agent sessions with an internal user in this period." />}
        <p className="mt-3 text-xs text-slate-500">
          Counts sessions where the agent took part and an internal user (005…) was a participant. Employee agents are defined as internal copilots; agents with no definition in the org
          (for example Pages Creator, which Coworker delegates to) are platform agents. Service agents run as their own agent user, so they are hidden by default.
        </p>
      </Panel>

      {agentList.length > 1 && (
        <Panel title={`Agent sessions by ${dimLabel(dim).toLowerCase()}`} kpiIds={[52]}>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                <th className="py-2 pr-3 font-medium">{dimLabel(dim)}</th>
                {agentList.map(a => <th key={a.agent} className="px-2 py-2 text-right font-medium">{a.label}</th>)}
              </tr></thead>
              <tbody>
                {[...new Set(agentList.flatMap(a => [...a.byTeam.keys()]))].map(tk => (
                  <tr key={tk} className="border-b border-slate-100">
                    <td className="py-2 pr-3 font-medium text-slate-800">{tk}</td>
                    {agentList.map(a => <td key={a.agent} className="px-2 py-2 text-right tabular-nums">{a.byTeam.get(tk) ? fmtInt(a.byTeam.get(tk)!) : <span className="text-slate-300">·</span>}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </div>
  );
}

/** Team sizes for a breakdown: active users per value, or for manager breakdowns the manager's direct or total reports. */
function sizesFor(dim: TeamDim, teamSizes: Record<string, Record<string, number>> | undefined, hier: Hierarchy | undefined): Record<string, number> | undefined {
  if (teamSizes?.[dim]) return teamSizes[dim];
  if (!hier || !['manager', 'manager2', 'manager_top'].includes(dim)) return undefined;
  const out: Record<string, number> = {};
  Object.values(hier.managers).forEach(m => { out[m.name] = dim === 'manager' ? m.directs : m.total; });
  return out;
}

interface RollupRow { id: string; name: string; depth: number; directs: number; total: number; access: number; users: number; sessions: number; hours: number; active: boolean }

function buildRollup(hier: Hierarchy | undefined, accessIds: string[], scorecard: Row[], valued: { uid: string; minutes: number }[]): RollupRow[] {
  if (!hier) return [];
  const sessionsBy = new Map(scorecard.map(r => [String(r.uid), num(r.sessions) ?? 0]));
  const hoursBy = new Map<string, number>();
  valued.forEach(v => hoursBy.set(v.uid, (hoursBy.get(v.uid) ?? 0) + v.minutes / 60));
  const rows = new Map<string, RollupRow>();
  Object.entries(hier.managers).forEach(([id, m]) => rows.set(id, { id, name: m.name, depth: 0, directs: m.directs, total: m.total, access: 0, users: 0, sessions: 0, hours: 0, active: m.active }));
  const people = new Set([...accessIds, ...sessionsBy.keys()]);
  const access = new Set(accessIds);
  people.forEach(uid => {
    (hier.chains[uid] || []).forEach(mid => {
      const r = rows.get(mid);
      if (!r) return;
      if (access.has(uid)) r.access++;
      if (sessionsBy.has(uid)) { r.users++; r.sessions += sessionsBy.get(uid) ?? 0; r.hours += hoursBy.get(uid) ?? 0; }
    });
  });
  // Order as a tree: top managers first, each followed by the managers below them.
  const children = new Map<string, string[]>();
  const roots: string[] = [];
  rows.forEach((_, id) => {
    const parent = hier.managers[id]?.managerId;
    if (parent && rows.has(parent)) children.set(parent, [...(children.get(parent) || []), id]);
    else roots.push(id);
  });
  const out: RollupRow[] = [];
  const walk = (id: string, depth: number) => {
    const r = rows.get(id)!;
    out.push({ ...r, depth });
    (children.get(id) || []).sort((a, b) => rows.get(b)!.total - rows.get(a)!.total).forEach(c => walk(c, depth + 1));
  };
  roots.sort((a, b) => rows.get(b)!.total - rows.get(a)!.total).forEach(r => walk(r, 0));
  return out.filter(r => r.access || r.users);
}
