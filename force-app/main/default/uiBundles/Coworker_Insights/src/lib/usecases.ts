/**
 * Actual vs target for use-case charters (Coworker_Use_Case__c), computed from the same data as the rest of the
 * dashboard: per-request counts (theme_cube) with baselines for hours, follow-through by theme, and business outcomes
 * by theme. Rates are stored and shown as percentages (0-100).
 */
import type { BaselineRow, FollowUp, Measure, Row, UseCase } from '@/api/insights';
import { fmtDec, fmtInt, num, str } from '@/lib/format';
import { valueRows } from '@/lib/value';

export const LOWER_IS_BETTER = new Set<Measure>(['Struggle rate']);
export const RATE_MEASURES = new Set<Measure>(['Follow-through rate', 'Struggle rate']);
/** Measures that need the follow-through data (Cases/Opportunities surfaced and acted on). */
export const OUTCOME_MEASURES = new Set<Measure>(['Follow-through rate', 'Opportunities advanced', 'Pipeline advanced', 'Cases closed', 'Meetings logged']);

export function unitOf(m: Measure): string {
  if (m === 'Hours returned') return 'h';
  if (RATE_MEASURES.has(m)) return '%';
  if (m === 'Pipeline advanced') return 'amount';
  return '';
}

export function fmtMeasure(m: Measure, v: number | null | undefined): string {
  if (v === null || v === undefined || isNaN(v)) return '—';
  if (m === 'Hours returned') return `${fmtDec(v)} h`;
  if (RATE_MEASURES.has(m)) return `${fmtDec(v)}%`;
  if (m === 'Pipeline advanced') return fmtInt(Math.round(v));
  return fmtInt(Math.round(v));
}

export interface Actual { value: number | null; note?: string; }

export function actualFor(uc: UseCase, cube: Row[] | undefined, baselines: BaselineRow[] | undefined, fu: FollowUp | undefined): Actual {
  const inScope = (r: Row) => str(r.theme) === uc.theme && (!uc.skill || str(r.skill).toLowerCase() === uc.skill.toLowerCase());
  const rows = (cube || []).filter(inScope);
  const skillNote = uc.skill && OUTCOME_MEASURES.has(uc.measure) ? 'Follow-through and outcomes are tracked per theme, so the skill filter does not apply.' : undefined;
  switch (uc.measure) {
    case 'Hours returned': {
      if (!baselines?.length) return { value: null, note: 'No baselines yet (Value by skill).' };
      const v = valueRows(rows, baselines);
      return { value: v.reduce((a, r) => a + r.minutes, 0) / 60, note: v.some(r => r.provisional) ? 'Provisional: uses Draft baselines.' : undefined };
    }
    case 'Requests':
      return { value: rows.reduce((a, r) => a + (num(r.turns) ?? 0), 0) };
    case 'Active users':
      return { value: new Set(rows.map(r => str(r.uid)).filter(Boolean)).size };
    case 'Struggle rate': {
      const turns = rows.reduce((a, r) => a + (num(r.turns) ?? 0), 0);
      const st = rows.reduce((a, r) => a + (num(r.struggle_turns) ?? 0), 0);
      return { value: turns ? (st / turns) * 100 : null, note: turns ? undefined : 'No requests in this theme yet.' };
    }
    case 'Follow-through rate': {
      if (!fu) return { value: null, note: 'Follow-through is loading or unavailable.' };
      const t = fu.by_theme.find(x => String(x.theme) === uc.theme);
      return { value: t && t.records ? (t.records_actioned / t.records) * 100 : null, note: t?.records ? skillNote : 'No surfaced Cases or Opportunities with a closed window in this theme.' };
    }
    default: {
      const o = fu?.outcomes?.by_theme?.find(x => x.theme === uc.theme);
      if (!fu?.outcomes) return { value: null, note: 'Outcomes are loading or unavailable.' };
      const v = !o ? 0 : uc.measure === 'Opportunities advanced' ? o.opps_advanced : uc.measure === 'Pipeline advanced' ? o.advanced_amount
        : uc.measure === 'Cases closed' ? o.cases_closed : o.meeting_records;
      return { value: v, note: skillNote };
    }
  }
}

/** Share of the way from baseline to target (1 = target reached). Null when baseline or target is missing. */
export function progress(uc: UseCase, actual: number | null): number | null {
  const t = num(uc.target);
  if (actual === null || t === null) return null;
  const b = num(uc.baseline) ?? (LOWER_IS_BETTER.has(uc.measure) ? 100 : 0);
  if (t === b) return actual === t ? 1 : null;
  return (actual - b) / (t - b);
}

export function progressTone(p: number | null): 'good' | 'warn' | 'bad' | 'default' {
  if (p === null) return 'default';
  if (p >= 1) return 'good';
  if (p >= 0.5) return 'warn';
  return 'bad';
}

export function progressLabel(p: number | null): string {
  if (p === null) return 'No target';
  if (p >= 1) return 'Target met';
  if (p >= 0.5) return 'Progressing';
  if (p > 0) return 'Behind';
  return 'Not started';
}
