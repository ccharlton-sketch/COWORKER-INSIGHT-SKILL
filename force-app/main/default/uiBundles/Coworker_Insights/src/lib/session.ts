import type { Row } from '@/api/insights';
import { actionLabel, fmtInt, fmtMs, num, objectLabel, skillLabel, str } from '@/lib/format';

export interface Part {
  kind: 'text' | 'tools' | 'output' | 'other';
  text?: string;
  name?: string;
  links?: string[];
  tools?: { description: string; status?: string; category?: string; count?: string }[];
}

export interface Turn {
  iid: string;
  index: number;
  started: unknown;
  ms: number | null;
  steps: Row[];
  parts: Part[];
  actionMs: number;
  request: string[];
  flags: { label: string; tone: 'good' | 'warn' | 'bad' | 'default' }[];
}

const RECOVERY = /(unfortunately|sorry|apologi|went wrong|try a different|couldn.t|could not|unable to)/i;
const BLOCKED = /(not enabled|insufficient access|insufficient privileges|not available in this org|don.t have access|do not have access)/i;

export function detail(st: Row): Row {
  return (st.detail || {}) as Row;
}

export function queryObject(q: unknown): string | null {
  const m = /\bFROM\s+([A-Za-z0-9_]+)/i.exec(str(q));
  return m ? m[1] : null;
}

export function isWriteStep(st: Row): boolean {
  return Boolean(detail(st).op);
}

/** What the user most likely asked, reconstructed from Coworker's actions in the turn. */
export function inferRequest(steps: Row[]): string[] {
  const out: string[] = [];
  const add = (s: string) => { if (s && !out.includes(s) && out.length < 4) out.push(s); };
  const objects = new Set<string>();
  let schema = false;
  for (const st of steps) {
    const d = detail(st);
    const name = String(st.name);
    if (name === 'delegate_to_agent') {
      const agent = str(d.agent) || 'another agent';
      add(d.request ? `Asked ${agent} to: “${str(d.request).slice(0, 220)}${str(d.request).length > 220 ? '…' : ''}”` : `Hand the work to ${agent}`);
    } else if (name === 'use_skill') add(`Run the “${skillLabel(str(d.skill) || str(st.skill), d.label)}” skill`);
    else if (d.op) {
      const verb = d.op === 'Created' ? 'Create' : d.op === 'Updated' ? 'Update' : d.op === 'Deleted' ? 'Delete' : 'Change';
      add(str(d.object) === 'GenAiPromptTemplate' ? `${verb} the “${skillLabel(str(d.target) || 'new')}” skill` : `${verb} a ${objectLabel(d.object)} record`);
    } else if (name === 'enterprise_search') add(d.search ? `Search Salesforce for “${str(d.search)}”` : 'Search Salesforce');
    else if (name === 'get_salesforce_core_record_content') add(`Open ${objectLabel(d.object)} ${str(d.recordName) || str(d.recordId)}`);
    else if (name === 'soql') { const o = queryObject(d.query); if (o) objects.add(o); }
    else if (name.startsWith('list_salesforce')) schema = true;
    else if (name === 'list_skills') add('See which skills are available');
    else if (name === 'agent_catalog') add('Find an agent that can help');
  }
  if (objects.size) add(`Look up ${[...objects].slice(0, 4).join(', ')} data`);
  if (schema && !out.length) add('Explore which objects and fields exist');
  if (!out.length) add(steps.length ? actionLabel(String(steps[0].name)) : 'Follow-up answered from the conversation so far (no actions)');
  return out;
}

export function replyText(parts: Part[]): string {
  return parts.filter(p => p.kind === 'text').map(p => p.text || '').join('\n\n');
}

export function turnFlags(steps: Row[], parts: Part[]): Turn['flags'] {
  const f: Turn['flags'] = [];
  const failed = steps.filter(s => num(s.failed) === 1).length;
  const empty = steps.filter(s => s.name === 'soql' && str(detail(s).rows) === '0').length;
  const confirm = steps.filter(s => num(s.needs_confirmation) === 1).length;
  const text = replyText(parts);
  if (failed) f.push({ label: `${failed} failed action${failed > 1 ? 's' : ''}`, tone: 'bad' });
  if (empty) f.push({ label: `${empty} empty read${empty > 1 ? 's' : ''}`, tone: 'warn' });
  if (confirm) f.push({ label: 'Asked to confirm', tone: 'warn' });
  if (BLOCKED.test(text)) f.push({ label: 'Blocked capability', tone: 'bad' });
  else if (RECOVERY.test(text)) f.push({ label: 'Recovery wording', tone: 'warn' });
  if (/\|\s*:?-{3,}/.test(text)) f.push({ label: 'Table', tone: 'good' });
  if (/\]\((https?:|\/)/.test(text) || parts.some(p => p.kind === 'output' && (p.links || []).length)) f.push({ label: 'Links', tone: 'good' });
  if (parts.some(p => p.kind === 'output')) f.push({ label: 'Output produced', tone: 'good' });
  return f;
}

export function buildTurns(turnsRows: Row[], steps: Row[], transcript: Row[]): Turn[] {
  const ids = turnsRows.map(t => String(t.iid));
  const turns: Turn[] = turnsRows.map((t, i) => {
    const s = steps.filter(st => String(st.iid) === String(t.iid));
    const parts = transcript.filter(m => String(m.iid) === String(t.iid)).flatMap(m => (m.parts || []) as Part[]);
    return {
      iid: String(t.iid), index: i + 1, started: t.started, ms: num(t.ms), steps: s, parts,
      actionMs: s.reduce((a, st) => a + (num(st.ms) ?? 0), 0), request: inferRequest(s), flags: turnFlags(s, parts),
    };
  });
  const orphan = steps.filter(st => !ids.includes(String(st.iid)));
  if (orphan.length) {
    turns.push({ iid: 'other', index: turns.length + 1, started: orphan[0].t, ms: null, steps: orphan, parts: [],
      actionMs: orphan.reduce((a, st) => a + (num(st.ms) ?? 0), 0), request: inferRequest(orphan), flags: turnFlags(orphan, []) });
  }
  return turns;
}

/** One-line, rule-based summary of a session (no AI). */
export function summarize(info: Row, steps: Row[], turns: Turn[]): string {
  const clauses: string[] = [];
  const skills = new Map<string, number>();
  steps.filter(s => s.name === 'use_skill').forEach(s => { const k = skillLabel(str(detail(s).skill) || str(s.skill)); skills.set(k, (skills.get(k) ?? 0) + 1); });
  if (skills.size) clauses.push(`ran ${[...skills.entries()].map(([k, n]) => `${k}${n > 1 ? ` ×${n}` : ''}`).join(', ')}`);
  const reads = steps.filter(s => s.name === 'soql');
  if (reads.length) {
    const objs = [...new Set(reads.map(r => queryObject(detail(r).query)).filter(Boolean))].slice(0, 3);
    const empty = reads.filter(r => str(detail(r).rows) === '0').length;
    const failed = reads.filter(r => num(r.failed) === 1).length;
    clauses.push(`ran ${fmtInt(reads.length)} read ${reads.length === 1 ? 'query' : 'queries'} on ${objs.join(', ') || 'records'}${empty || failed ? ` (${[empty && `${empty} empty`, failed && `${failed} failed`].filter(Boolean).join(', ')})` : ''}`);
  }
  const dels = steps.filter(s => s.name === 'delegate_to_agent');
  if (dels.length) clauses.push(`handed work to ${[...new Set(dels.map(d => str(detail(d).agent) || 'another agent'))].join(', ')}`);
  const writes = steps.filter(isWriteStep);
  if (writes.length) {
    const by = (st: string) => writes.filter(w => detail(w).status === st).length;
    const bits = [by('Completed') && `${by('Completed')} completed`, by('Awaiting confirmation') && `${by('Awaiting confirmation')} asked to confirm`, by('Failed') && `${by('Failed')} failed`].filter(Boolean);
    clauses.push(`made ${writes.length} change${writes.length > 1 ? 's' : ''} (${bits.join(', ')})`);
  }
  const searches = steps.filter(s => s.name === 'enterprise_search').length;
  if (searches) clauses.push(`searched Salesforce ${searches}×`);
  const signals: string[] = [];
  if (num(info.abandoned) === 1) signals.push('the user appears to have abandoned the conversation');
  if (num(info.blocked) === 1) signals.push('Coworker hit a blocked capability');
  else if (num(info.recovery) === 1) signals.push('Coworker had to recover from a problem');
  if ((num(info.retries) ?? 0) > 0) signals.push(`${fmtInt(num(info.retries))} repeated actions`);
  const totalMs = turns.reduce((a, t) => a + (t.ms ?? 0), 0);
  const head = `${turns.length} turn${turns.length === 1 ? '' : 's'}, ${fmtMs(totalMs)} of waiting`;
  const body = clauses.length ? `Coworker ${clauses.join('; ')}` : 'Coworker answered without calling any action';
  return `${head}. ${body}.${signals.length ? ` Watch-outs: ${signals.join('; ')}.` : num(info.struggled) === 0 ? ' No struggle signals.' : ''}`;
}

/** Markdown export of a session. */
export function toMarkdown(meta: { started: string; user: string; surface: string; sid: string }, summary: string, turns: Turn[], content: boolean): string {
  const lines: string[] = [
    `# Coworker session ${meta.sid}`, '', `- Started: ${meta.started}`, `- User: ${meta.user}`, `- Surface: ${meta.surface}`, '', `**Summary:** ${summary}`, '',
  ];
  for (const t of turns) {
    lines.push(`## Turn ${t.index} · ${str(t.started).slice(0, 19)} · ${fmtMs(t.ms)}`, '');
    lines.push(`**Request (inferred from actions):** ${t.request.join(' · ')}`, '');
    if (t.steps.length) {
      lines.push('**Actions:**');
      for (const st of t.steps) {
        const d = detail(st);
        const bits = [d.skill && `skill ${d.skill}`, d.query && `\`${str(d.query)}\``, d.rows != null && d.rows !== '' && `${d.rows} rows`,
          d.agent && `agent ${d.agent}`, d.request && `request: ${str(d.request)}`, d.search && `search: ${d.search}`,
          d.op && `${d.op} ${d.object ?? ''} ${d.recordId ?? ''} (${d.status})`, Array.isArray(d.fields) && d.fields.length && `fields: ${d.fields.join(', ')}`,
          d.error && `error: ${d.error}`].filter(Boolean);
        lines.push(`- ${actionLabel(String(st.name))} (${fmtMs(num(st.ms))})${bits.length ? ': ' + bits.join(' · ') : ''}`);
      }
      lines.push('');
    }
    if (content) {
      const text = replyText(t.parts);
      if (text) lines.push('**Coworker replied:**', '', text, '');
      t.parts.filter(p => p.kind === 'output').forEach(p => lines.push(`_Output: ${p.name}_ ${(p.links || []).join(' ')}`));
    }
  }
  if (!content) lines.push('', '_Reply text omitted: requires the Coworker Insights - Conversation Content permission set._');
  return lines.join('\n');
}

export function downloadText(filename: string, text: string, type = 'text/markdown') {
  const blob = new Blob([text], { type: `${type};charset=utf-8` });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
