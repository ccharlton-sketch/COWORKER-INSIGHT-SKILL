import type { Row, ViewResult } from '@/api/insights';
import type { Baseline } from '@/lib/state';
import { valueTotal, type ValueTotal } from '@/lib/value';
import { actionCategory, first, num, rate, sum, type ActionCategory } from '@/lib/format';

export interface OverviewMetrics {
  sessions: number | null;
  users: number | null;
  returningUsers: number | null;
  returningRate: number | null;
  turns: number | null;
  turnsPerSession: number | null;
  p50: number | null;
  p90: number | null;
  avgTurnMs: number | null;
  skillRuns: number;
  skillSessions: number | null;
  skillRate: number | null;
  delegations: number;
  delegationSessions: number | null;
  delegationRate: number | null;
  queries: number;
  querySessions: number | null;
  queriesPerSession: number | null;
  struggled: number | null;
  easeScore: number | null;
  hoursReturned: number | null;
  hoursUnavailable?: string;
  /** Detail of the hours estimate: provisional flag, baseline counts and coverage. */
  value: ValueTotal;
  actionsByCategory: { label: ActionCategory; value: number }[];
  totalActions: number;
  ease: Row;
  daily: { day: string; sessions: number }[];
  counts: KeyCounts;
}

/** Plain volume counts for the Overview key-numbers strip. Null means unknown (section unavailable). */
export interface KeyCounts {
  sessions: number | null;
  turns: number | null;
  actions: number | null;
  skillRuns: number;
  readQueries: number;
  recordsRead: number | null;
  recordsOpened: number;
  searches: number;
  delegations: number;
  failedActions: number | null;
  created: number | null;
  updated: number | null;
  deleted: number | null;
  createAttempts: number | null;
  updateAttempts: number | null;
  deleteAttempts: number | null;
  createdData: number | null;
  createdConfig: number | null;
  askedToConfirm: number | null;
  failedWrites: number | null;
  writeActions: number | null;
  recordsChanged: number | null;
  skillsAuthored: number | null;
}

function actionRuns(actions: Row[] | undefined, name: string) {
  const r = (actions || []).find(a => a.action === name);
  return num(r?.runs) ?? 0;
}

export function fillDays(rows: Row[] | undefined, from: string, to: string): { day: string; sessions: number }[] {
  const byDay = new Map<string, number>();
  (rows || []).forEach(r => byDay.set(String(r.day).slice(0, 10), num(r.sessions) ?? 0));
  const out: { day: string; sessions: number }[] = [];
  const keys = [...byDay.keys()].sort();
  let start = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  // For long ranges start at the first active day so the chart is readable.
  const span = (end.getTime() - start.getTime()) / 86400000;
  if (span > 120 && keys.length) start = new Date(`${keys[0]}T00:00:00Z`);
  for (let d = start; d <= end; d = new Date(d.getTime() + 86400000)) {
    const k = d.toISOString().slice(0, 10);
    out.push({ day: k, sessions: byDay.get(k) ?? 0 });
    if (out.length > 400) break;
  }
  return out;
}

/** The second argument is kept for older callers; baselines are now org-wide and come with the view result. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function overviewMetrics(d: ViewResult | null, _legacy?: Baseline): OverviewMetrics | null {
  if (!d) return null;
  const s = d.sections;
  const summary = first(s.summary);
  const turns = first(s.turns);
  const ease = first(s.ease);
  const sessions = num(summary.sessions);
  const users = num(summary.users);
  const returningUsers = num(summary.returning_users);
  const turnCount = num(turns.turns);
  const skillRuns = actionRuns(s.actions, 'use_skill');
  const delegations = actionRuns(s.actions, 'delegate_to_agent');
  const queries = actionRuns(s.actions, 'soql');
  const skillSessions = num(ease.skill_sessions);
  const struggled = num(ease.struggled);

  const cats = new Map<ActionCategory, number>();
  (s.actions || []).forEach(a => {
    const c = actionCategory(String(a.action));
    cats.set(c, (cats.get(c) ?? 0) + (num(a.runs) ?? 0));
  });

  const value = valueTotal(s.theme_cube, d.baselines);
  const hoursReturned = value.hours;
  const hoursUnavailable = value.unavailable;

  const wt = s.write_totals;
  const w = (pred: (r: Row) => boolean, k = 'changes') => (wt ? wt.filter(pred).reduce((a, r) => a + (num(r[k]) ?? 0), 0) : null);
  const qt = first(s.query_totals);
  // With no sessions in the period, empty aggregates are genuinely zero (not unknown).
  const z = (v: number | null) => (v === null && sessions === 0 ? 0 : v);
  const counts: KeyCounts = {
    sessions,
    turns: z(num(ease.turns) ?? turnCount),
    actions: s.actions ? sum(s.actions, 'runs') : null,
    skillRuns, readQueries: queries,
    recordsRead: z(num(qt.records)),
    recordsOpened: actionRuns(s.actions, 'get_salesforce_core_record_content'),
    searches: actionRuns(s.actions, 'enterprise_search'),
    delegations,
    failedActions: z(num(ease.failed_actions)),
    created: w(r => r.op === 'Created' && r.status === 'Completed'),
    updated: w(r => r.op === 'Updated' && r.status === 'Completed'),
    deleted: w(r => r.op === 'Deleted' && r.status === 'Completed'),
    createAttempts: w(r => r.op === 'Created'),
    updateAttempts: w(r => r.op === 'Updated'),
    deleteAttempts: w(r => r.op === 'Deleted'),
    createdData: w(r => r.op === 'Created' && r.status === 'Completed' && r.scope === 'data'),
    createdConfig: w(r => r.op === 'Created' && r.status === 'Completed' && r.scope === 'config'),
    askedToConfirm: w(r => r.status === 'Awaiting confirmation' || r.status === 'Not confirmed'),
    failedWrites: w(r => r.status === 'Failed'),
    writeActions: w(() => true),
    recordsChanged: w(r => r.status === 'Completed', 'records'),
    skillsAuthored: w(r => r.op === 'Created' && r.status === 'Completed' && r.scope === 'config'),
  };

  return {
    counts,
    sessions, users, returningUsers,
    returningRate: rate(returningUsers, users),
    turns: turnCount,
    turnsPerSession: rate(turnCount, sessions),
    p50: num(turns.p50_ms), p90: num(turns.p90_ms), avgTurnMs: num(turns.avg_ms),
    skillRuns, skillSessions, skillRate: rate(skillSessions, sessions),
    delegations, delegationSessions: num(ease.delegation_sessions), delegationRate: rate(num(ease.delegation_sessions), sessions),
    queries, querySessions: num(ease.query_sessions), queriesPerSession: rate(queries, sessions),
    struggled,
    easeScore: sessions && struggled !== null ? (sessions - struggled) / sessions : null,
    hoursReturned, hoursUnavailable, value,
    actionsByCategory: [...cats.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value),
    totalActions: sum(s.actions, 'runs'),
    ease,
    daily: fillDays(s.daily, d.from, d.to),
  };
}

export function easeTone(v: number | null) {
  if (v === null) return 'default' as const;
  if (v >= 0.75) return 'good' as const;
  if (v >= 0.5) return 'warn' as const;
  return 'bad' as const;
}

export interface Hotspot {
  signal: string;
  sessions: number;
  occurrences: number | null;
  share: number | null;
  meaning: string;
  fix: string;
}

export function hotspots(ease: Row, sessions: number | null): Hotspot[] {
  const n = (k: string) => num(ease[k]) ?? 0;
  const list: Hotspot[] = [
    { signal: 'Abandoned conversation', sessions: n('abandoned'), occurrences: null, share: rate(n('abandoned'), num(ease.ab_scored)),
      meaning: 'Agentforce scored the user as having left without the answer they needed.',
      fix: 'Review abandoned sessions for unclear answers or missing data, then refine the skills involved.' },
    { signal: 'Apology or recovery reply', sessions: n('recovery_sessions'), occurrences: n('recovery_msgs'), share: rate(n('recovery_sessions'), sessions),
      meaning: 'Coworker said it could not do something, apologised, or had to try another approach.',
      fix: 'Look at which skills trigger recovery and tighten their steps or data access.' },
    { signal: 'Blocked capability', sessions: n('blocked'), occurrences: null, share: rate(n('blocked'), sessions),
      meaning: 'A feature or permission was not available (for example "Functionality Not Enabled").',
      fix: 'Enable the feature or grant access, or stop offering that request.' },
    { signal: 'Empty read query', sessions: n('zero_q_sessions'), occurrences: n('zero_q'), share: rate(n('zero_q_sessions'), sessions),
      meaning: 'A lookup returned no rows, often a wrong object, field or filter.',
      fix: 'Check the objects with the most empty reads and add field guidance to the skill.' },
    { signal: 'Repeated identical action', sessions: n('retry_sessions'), occurrences: n('retries'), share: rate(n('retry_sessions'), sessions),
      meaning: 'Coworker re-ran the same action with the same input in one session.',
      fix: 'Usually a loop or a refresh; review those skills for duplicate steps.' },
    { signal: 'Schema exploration overhead', sessions: n('schema_sessions'), occurrences: n('schema_calls'), share: rate(n('schema_sessions'), sessions),
      meaning: 'Coworker had to list objects and fields before answering. Not counted in the Ease Score.',
      fix: 'Turn frequent ad-hoc requests into skills that already know the objects and fields.' },
  ];
  return list.sort((a, b) => b.sessions - a.sessions);
}

export interface ObjectUse {
  object: string;
  reads: number; rows: number; opened: number; created: number; updated: number; deleted: number;
  failedWrites: number; writeActions: number; sessions: number; total: number;
}

/** Per-object usage from the object_360 section (reads, rows, opened, completed changes). */
export function objectUse(rows: Row[] | undefined): ObjectUse[] {
  return (rows || []).map(r => {
    const n = (k: string) => num(r[k]) ?? 0;
    return {
      object: String(r.object), reads: n('reads'), rows: n('rows_read'), opened: n('opened'), created: n('created'),
      updated: n('updated'), deleted: n('deleted'), failedWrites: n('failed_writes'), writeActions: n('write_actions'),
      sessions: n('sessions'), total: n('reads') + n('opened') + n('write_actions'),
    };
  });
}

/** Top-N label/value chips for a numeric key, skipping zeros. */
export function topBy<T>(items: T[], value: (t: T) => number, label: (t: T) => string, n = 3): { label: string; value: number }[] {
  return [...items].filter(t => value(t) > 0).sort((a, b) => value(b) - value(a)).slice(0, n).map(t => ({ label: label(t), value: value(t) }));
}
