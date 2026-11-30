/**
 * Credits & tokens from Data Cloud section usage_cube (AI Agent Generative AI Usage on Coworker sessions).
 * Estimated credits = metered units × Flex Credits per unit (rate card on the Settings page); cost = credits × price.
 */
import type { Row, Settings } from '@/api/insights';
import { num, str } from '@/lib/format';

export interface UsageAgg {
  key: string; units: number; metered: number; tokens: number; tokensIn: number; tokensOut: number; events: number;
  credits: number | null; cost: number | null;
}

export function credits(metered: number, s?: Settings): number | null {
  return s?.creditsPerUnit != null ? metered * Number(s.creditsPerUnit) : null;
}

export function cost(c: number | null, s?: Settings): number | null {
  return c !== null && s?.costPerCredit != null ? c * Number(s.costPerCredit) : null;
}

export function usageBy(rows: Row[] | undefined, key: (r: Row) => string, s?: Settings): UsageAgg[] {
  const m = new Map<string, UsageAgg>();
  (rows || []).forEach(r => {
    const k = key(r);
    const a = m.get(k) || { key: k, units: 0, metered: 0, tokens: 0, tokensIn: 0, tokensOut: 0, events: 0, credits: null, cost: null };
    const u = num(r.units) ?? 0;
    a.units += u;
    if (String(r.metered) === '1') a.metered += u;
    a.tokens += num(r.tokens) ?? 0;
    a.tokensIn += num(r.tokens_in) ?? 0;
    a.tokensOut += num(r.tokens_out) ?? 0;
    a.events += num(r.events) ?? 0;
    m.set(k, a);
  });
  return [...m.values()].map(a => {
    const c = credits(a.metered, s);
    return { ...a, credits: c, cost: cost(c, s) };
  }).sort((a, b) => b.metered - a.metered || b.tokens - a.tokens);
}

export function usageTotal(rows: Row[] | undefined, s?: Settings): UsageAgg {
  return usageBy(rows, () => 'all', s)[0] ?? { key: 'all', units: 0, metered: 0, tokens: 0, tokensIn: 0, tokensOut: 0, events: 0, credits: null, cost: null };
}

export function modelLabel(m: unknown): string {
  const s = str(m);
  if (!s || s === 'No model (action)') return 'No model (action)';
  return s.replace(/^anthropic\./, '').replace(/^OpenAI-/, '').replace(/-v\d+:\d+$/, '').replace(/-\d{8}(-v\d.*)?$/, '');
}

export function usageTypeLabel(t: unknown): string {
  const s = str(t);
  const map: Record<string, string> = {
    EmbeddedAI_StandardPrompts: 'Standard prompts', EmbeddedAI_BasicPrompts: 'Basic prompts',
    Agentforce_StandardAction: 'Standard actions', Agentforce_CustomAction: 'Custom actions', Unclassified: 'Unclassified',
  };
  return map[s] ?? s.replace(/_/g, ' ');
}
