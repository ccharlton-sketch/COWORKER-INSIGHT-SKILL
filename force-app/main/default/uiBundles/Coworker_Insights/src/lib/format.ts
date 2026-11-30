import { toast } from '@/components/ui/sonner';
import type { Row } from '@/api/insights';

/** Parses a Data Cloud value. Missing values stay null (unknown is not zero). */
export function num(v: unknown): number | null {
  if (v === null || v === undefined || v === '' || v === 'None' || v === 'NOT_SET') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

export function str(v: unknown): string {
  if (v === null || v === undefined || v === 'None') return '';
  return String(v).replace(/\\u00b7/g, '·').replace(/\\n/g, ' ').replace(/\\"/g, '"').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
}

export function fmtInt(v: number | null | undefined): string {
  if (v === null || v === undefined) return '—';
  return Math.round(v).toLocaleString();
}

export function fmtDec(v: number | null | undefined, d = 1): string {
  if (v === null || v === undefined) return '—';
  return v.toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d });
}

export function rate(n: number | null, d: number | null): number | null {
  if (n === null || d === null || d === 0) return null;
  return n / d;
}

export function fmtPct(v: number | null | undefined, d = 0): string {
  if (v === null || v === undefined) return '—';
  return `${(v * 100).toFixed(d)}%`;
}

export function fmtMs(v: number | null | undefined): string {
  if (v === null || v === undefined) return '—';
  if (v < 1000) return `${Math.round(v)} ms`;
  if (v < 60000) return `${(v / 1000).toFixed(1)} s`;
  return `${(v / 60000).toFixed(1)} min`;
}

export function fmtDate(v: unknown): string {
  const s = str(v);
  return s ? s.slice(0, 10) : '—';
}

export function fmtDateTime(v: unknown): string {
  const s = str(v);
  return s ? s.slice(0, 16).replace('T', ' ') + ' UTC' : '—';
}

export function first(rows: Row[] | undefined): Row {
  return rows && rows.length ? rows[0] : {};
}

export function sum(rows: Row[] | undefined, k: string): number {
  return (rows || []).reduce((a, r) => a + (num(r[k]) ?? 0), 0);
}

const ACTION_LABELS: Record<string, string> = {
  soql: 'Read query (SOQL)',
  list_salesforce_core_entities: 'List objects (schema)',
  list_salesforce_entity_fields: 'List fields (schema)',
  get_salesforce_core_record_content: 'Open record',
  use_skill: 'Run skill',
  list_skills: 'List skills',
  create_skill: 'Draft skill',
  create_skill_commit: 'Save skill',
  update_skill: 'Update skill',
  delegate_to_agent: 'Delegate to agent',
  agent_catalog: 'Browse agent catalog',
  enterprise_search: 'Enterprise search',
  date_calculator: 'Date calculator',
  org_info: 'Org info',
  user_info: 'User info',
};

export type ActionCategory = 'Read' | 'Search' | 'Skill' | 'Delegate' | 'Write' | 'Utility';

const ACTION_CATEGORY: Record<string, ActionCategory> = {
  soql: 'Read',
  get_salesforce_core_record_content: 'Read',
  list_salesforce_core_entities: 'Read',
  list_salesforce_entity_fields: 'Read',
  enterprise_search: 'Search',
  AnswerQuestionsWithKnowledge: 'Search',
  use_skill: 'Skill',
  list_skills: 'Skill',
  delegate_to_agent: 'Delegate',
  agent_catalog: 'Delegate',
  create_skill: 'Write',
  create_skill_commit: 'Write',
  update_skill: 'Write',
};

export function actionLabel(a: string) {
  return ACTION_LABELS[a] || a.replace(/_/g, ' ');
}

export function actionCategory(a: string): ActionCategory {
  return ACTION_CATEGORY[a] || 'Utility';
}

const SURFACE_LABELS: Record<string, string> = {
  LightningDesktopCopilot: 'Lightning Experience panel',
  'Core/IA': 'Core / IA',
  API: 'API',
  MIDAS: 'MIDAS',
  NOT_SET: 'Not recorded',
};

export function surfaceLabel(s: string) {
  return SURFACE_LABELS[s] || s;
}

export function skillLabel(devName: string, label?: unknown) {
  const l = str(label);
  if (l) return l;
  return devName.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}

/** Adds an "All others" row so the table reconciles to the tile total. */
export function withOthers<T extends Row>(rows: T[], valueKey: string, total: number | null, labelKey: string): T[] {
  if (total === null) return rows;
  const shown = sum(rows, valueKey);
  const rest = total - shown;
  if (rest <= 0) return rows;
  return [...rows, { [labelKey]: 'All others', [valueKey]: rest, __others: 1 } as unknown as T];
}

export function downloadCsv(filename: string, header: string[], rows: (string | number | null)[][]) {
  const esc = (v: string | number | null) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [header, ...rows].map(r => r.map(esc).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast.success(`Downloaded ${filename}`, { description: `${rows.length.toLocaleString()} row${rows.length === 1 ? '' : 's'} exported as CSV` });
}

export function plural(n: number | null | undefined, one: string, many = `${one}s`): string {
  return `${fmtInt(n ?? null)} ${n === 1 ? one : many}`;
}

const OBJECT_LABELS: Record<string, string> = {
  GenAiPromptTemplate: 'AI Agent Skill',
};

export function objectLabel(api: unknown): string {
  const a = str(api);
  if (!a || a === 'Unknown') return 'Unknown object';
  return OBJECT_LABELS[a] || a;
}

const STATUS_LABELS: Record<string, string> = {
  'Awaiting confirmation': 'Asked to confirm',
  'Not confirmed': 'No result recorded',
};

/** Display label for a write outcome. A confirmation request is a proposal; the confirmed save is its own row. */
export function statusLabel(s: unknown): string {
  const v = str(s);
  return STATUS_LABELS[v] || v;
}

/** Configuration objects Coworker can write (skills) vs business data records. */
export function isConfigObject(api: unknown): boolean {
  return str(api) === 'GenAiPromptTemplate';
}

export type ChangeStatus = 'Completed' | 'Awaiting confirmation' | 'Failed' | 'Not confirmed';

export function statusTone(s: unknown): 'good' | 'warn' | 'bad' | 'default' {
  const v = str(s);
  return v === 'Completed' ? 'good' : v === 'Failed' ? 'bad' : v === 'Awaiting confirmation' ? 'warn' : 'default';
}

export function opTone(s: unknown): 'good' | 'warn' | 'bad' | 'default' {
  const v = str(s);
  return v === 'Created' ? 'good' : v === 'Deleted' ? 'bad' : v === 'Updated' ? 'warn' : 'default';
}

export function userName(names: Record<string, string>, uid: unknown): string {
  const u = str(uid);
  return names[u] || (u ? u : 'Unknown user');
}

/** Money with an ISO currency code (falls back to a plain number when the code is unknown). */
export function fmtMoney(v: number | null | undefined, currency = 'USD', digits = 2): string {
  if (v === null || v === undefined || isNaN(v)) return '—';
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: digits }).format(v);
  } catch {
    return `${v.toFixed(digits)} ${currency}`;
  }
}

/** Compact large numbers: 1.2k, 3.4M. */
export function fmtCompact(v: number | null | undefined): string {
  if (v === null || v === undefined || isNaN(v)) return '—';
  return new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(v);
}
