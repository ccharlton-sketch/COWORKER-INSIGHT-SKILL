/**
 * Hours-returned estimate from exact per-request counts (Data Cloud section theme_cube) and org-wide baselines.
 * Each answered request takes the net minutes (without − with Coworker) of the first baseline that applies:
 *   1. the skill it ran, 2. its main business object, 3. the default for skill requests or for other requests.
 * Conversation-only requests (no action) and requests that were not answered (all actions failed or a blocked
 * capability) are valued at 0. Any Draft baseline in use makes the result provisional.
 */
import type { BaselineRow, Row } from '@/api/insights';
import { num, str } from '@/lib/format';

export type Basis = 'Skill baseline' | 'Object baseline' | 'Default: skill request' | 'Default: other request' | 'No baseline'
  | 'Not answered' | 'Conversation only';

export interface ValuedRow {
  theme: string; uid: string; skill: string; object: string; agent: string;
  answered: boolean; turns: number; minutes: number; basis: Basis; provisional: boolean; struggleTurns: number;
}

export interface BaselineIndex {
  skill: Map<string, BaselineRow>;
  object: Map<string, BaselineRow>;
  defSkill?: BaselineRow;
  defRequest?: BaselineRow;
  count: number;
  approved: number;
}

export function netMinutes(b: BaselineRow | undefined): number | null {
  if (!b) return null;
  const w = num(b.without);
  if (w === null) return null;
  return w - (num(b.with) ?? 0);
}

export function indexBaselines(rows: BaselineRow[] | undefined): BaselineIndex {
  const idx: BaselineIndex = { skill: new Map(), object: new Map(), count: 0, approved: 0 };
  (rows || []).forEach(b => {
    idx.count++;
    if (b.status === 'Approved') idx.approved++;
    if (b.kind === 'Skill') idx.skill.set(b.target.toLowerCase(), b);
    else if (b.kind === 'Object') idx.object.set(b.target.toLowerCase(), b);
    else if (b.kind === 'Default' && b.target === 'skill') idx.defSkill = b;
    else if (b.kind === 'Default' && b.target === 'request') idx.defRequest = b;
  });
  return idx;
}

export function valueRows(cube: Row[] | undefined, baselines: BaselineRow[] | undefined): ValuedRow[] {
  const idx = indexBaselines(baselines);
  return (cube || []).map(r => {
    const turns = num(r.turns) ?? 0;
    const skill = str(r.skill);
    const object = str(r.object);
    const theme = str(r.theme) || 'Unclassified';
    const answered = String(r.answered) === '1' || r.answered === true;
    let basis: Basis = 'No baseline';
    let b: BaselineRow | undefined;
    if (theme === 'Conversation only') basis = 'Conversation only';
    else if (!answered) basis = 'Not answered';
    else if (skill && idx.skill.has(skill.toLowerCase())) { b = idx.skill.get(skill.toLowerCase()); basis = 'Skill baseline'; }
    else if (object && idx.object.has(object.toLowerCase())) { b = idx.object.get(object.toLowerCase()); basis = 'Object baseline'; }
    else if (skill && idx.defSkill) { b = idx.defSkill; basis = 'Default: skill request'; }
    else if (!skill && idx.defRequest) { b = idx.defRequest; basis = 'Default: other request'; }
    const net = netMinutes(b) ?? 0;
    return {
      theme, uid: str(r.uid), skill, object, agent: str(r.agent), answered, turns,
      minutes: b ? net * turns : 0, basis, provisional: !!b && b.status !== 'Approved',
      struggleTurns: num(r.struggle_turns) ?? 0,
    };
  });
}

const VALUED = new Set<Basis>(['Skill baseline', 'Object baseline', 'Default: skill request', 'Default: other request']);

export interface ValueSummary {
  key: string; turns: number; answered: number; valued: number; hours: number; provisional: boolean;
  bases: Partial<Record<Basis, number>>;
}

/** Groups valued rows; the sum of every group's hours equals the headline total. */
export function summarize(rows: ValuedRow[], key: (r: ValuedRow) => string): ValueSummary[] {
  const m = new Map<string, ValueSummary>();
  rows.forEach(r => {
    const k = key(r);
    const s = m.get(k) || { key: k, turns: 0, answered: 0, valued: 0, hours: 0, provisional: false, bases: {} };
    s.turns += r.turns;
    if (r.answered) s.answered += r.turns;
    if (VALUED.has(r.basis)) s.valued += r.turns;
    s.hours += r.minutes / 60;
    s.provisional = s.provisional || r.provisional;
    s.bases[r.basis] = (s.bases[r.basis] ?? 0) + r.turns;
    m.set(k, s);
  });
  return [...m.values()].sort((a, b) => b.hours - a.hours || b.turns - a.turns);
}

export interface ValueTotal {
  hours: number | null; provisional: boolean; turns: number; answered: number; valued: number;
  specific: number; baselineCount: number; approvedCount: number; unavailable?: string;
}

export function valueTotal(cube: Row[] | undefined, baselines: BaselineRow[] | undefined): ValueTotal {
  const idx = indexBaselines(baselines);
  const rows = valueRows(cube, baselines);
  const t = summarize(rows, () => 'all')[0];
  const specific = rows.filter(r => r.basis === 'Skill baseline' || r.basis === 'Object baseline').reduce((a, r) => a + r.turns, 0);
  const base = { turns: t?.turns ?? 0, answered: t?.answered ?? 0, valued: t?.valued ?? 0, specific, baselineCount: idx.count, approvedCount: idx.approved };
  if (!cube) return { ...base, hours: null, provisional: false, unavailable: 'Per-request counts are unavailable for this period.' };
  if (!idx.count) return { ...base, hours: null, provisional: false, unavailable: 'No baselines yet. Set owner-approved minutes per skill or object on the Value by skill page.' };
  return { ...base, hours: t?.hours ?? 0, provisional: t?.provisional ?? false };
}
