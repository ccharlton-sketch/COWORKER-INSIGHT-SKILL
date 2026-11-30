import { Fragment, type ReactNode } from 'react';

/**
 * Minimal, safe Markdown renderer for Coworker replies: headings, paragraphs, lists, tables, code,
 * bold/italic/inline code and links. Produces React elements only (no raw HTML).
 * Relative Salesforce links are resolved against the org URL.
 */
export function Markdown({ text, orgUrl = '' }: { text: string; orgUrl?: string }) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const out: ReactNode[] = [];
  let i = 0;
  let key = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) body.push(lines[i++]);
      i++;
      out.push(<pre key={key++} className="my-2 overflow-x-auto rounded-md bg-slate-900 p-3 text-xs text-slate-100">{body.join('\n')}</pre>);
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < lines.length && /^\s*\|?\s*:?-{3,}/.test(lines[i + 1])) {
      const header = cells(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(cells(lines[i++]));
      out.push(
        <div key={key++} className="my-2 overflow-x-auto">
          <table className="min-w-full border-collapse text-xs">
            <thead><tr>{header.map((h, j) => <th key={j} className="border-b border-slate-200 bg-slate-50 px-2 py-1 text-left font-semibold text-slate-700">{inline(h, orgUrl)}</th>)}</tr></thead>
            <tbody>{rows.map((r, ri) => <tr key={ri}>{r.map((c, ci) => <td key={ci} className="border-b border-slate-100 px-2 py-1 align-top text-slate-700">{inline(c, orgUrl)}</td>)}</tr>)}</tbody>
          </table>
        </div>,
      );
      continue;
    }
    const h = /^\s*(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      const size = h[1].length <= 2 ? 'text-base' : 'text-sm';
      out.push(<div key={key++} className={`mt-3 mb-1 font-semibold text-slate-900 ${size}`}>{inline(h[2], orgUrl)}</div>);
      i++;
      continue;
    }
    if (/^\s*([-*•]|\d+[.)])\s+/.test(line)) {
      const ordered = /^\s*\d+[.)]/.test(line);
      const items: string[] = [];
      while (i < lines.length && /^\s*([-*•]|\d+[.)])\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*([-*•]|\d+[.)])\s+/, ''));
      const List = ordered ? 'ol' : 'ul';
      out.push(<List key={key++} className={`my-1 space-y-0.5 pl-5 ${ordered ? 'list-decimal' : 'list-disc'}`}>{items.map((it, j) => <li key={j}>{inline(it, orgUrl)}</li>)}</List>);
      continue;
    }
    if (/^\s*(---|\*\*\*)\s*$/.test(line)) {
      out.push(<hr key={key++} className="my-2 border-slate-200" />);
      i++;
      continue;
    }
    if (!line.trim()) {
      i++;
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^\s*(```|#{1,6}\s|[-*•]\s|\d+[.)]\s|\|)/.test(lines[i])) para.push(lines[i++]);
    if (!para.length) para.push(lines[i++]);
    out.push(<p key={key++} className="my-1">{inline(para.join(' '), orgUrl)}</p>);
  }
  return <div className="text-sm leading-relaxed text-slate-800">{out}</div>;
}

function cells(line: string): string[] {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());
}

function safeHref(url: string, orgUrl: string): string | null {
  if (/^https?:\/\//i.test(url)) return url;
  if (url.startsWith('/')) return orgUrl ? orgUrl + url : null;
  return null;
}

function inline(text: string, orgUrl: string): ReactNode {
  const parts: ReactNode[] = [];
  const re = /(\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*|`([^`]+)`|\*([^*\s][^*]*)\*)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    if (m[2] !== undefined) {
      const href = safeHref(m[3], orgUrl);
      parts.push(href
        ? <a key={k++} href={href} target="_blank" rel="noreferrer" className="text-sky-700 underline decoration-sky-300 hover:text-sky-900">{m[2]}</a>
        : <span key={k++} className="text-sky-700">{m[2]}</span>);
    } else if (m[4] !== undefined) parts.push(<strong key={k++} className="font-semibold">{m[4]}</strong>);
    else if (m[5] !== undefined) parts.push(<code key={k++} className="rounded bg-slate-100 px-1 font-mono text-xs">{m[5]}</code>);
    else if (m[6] !== undefined) parts.push(<em key={k++}>{m[6]}</em>);
    last = re.lastIndex;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <Fragment>{parts}</Fragment>;
}
