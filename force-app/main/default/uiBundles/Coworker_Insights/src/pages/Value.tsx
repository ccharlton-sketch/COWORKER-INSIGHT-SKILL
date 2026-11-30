import { NiceSelect } from '@/components/insights/controls';
import { toast } from '@/components/ui/sonner';
import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router';
import { useInsights, useView } from '@/lib/state';
import { downloadCsv, fmtDec, fmtInt, fmtPct, num, objectLabel, rate, skillLabel, str } from '@/lib/format';
import { BarList, Empty, ErrorBox, KpiTile, PageHeader, Panel, Pill, SectionErrors, PageSkeleton } from '@/components/insights/kit';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { saveBaselines, type BaselineRow } from '@/api/insights';
import { netMinutes, summarize, valueRows, valueTotal, type ValueSummary } from '@/lib/value';

const SOURCES = ['Measured work records', 'Control group', 'Time study', 'Owner estimate'];

interface Draft { without: string; with: string; source: string; status: 'Draft' | 'Approved'; note: string; remove?: boolean }

const keyOf = (kind: string, target: string) => `${kind}:${target}`.toLowerCase();

function SummaryTable({ rows, label, total, fmtKey, csv }: {
  rows: ValueSummary[]; label: string; total: number | null; fmtKey: (k: string) => string; csv: string;
}) {
  if (!rows.length) return <Empty text="No requests in this period." />;
  return (
    <>
      <div className="overflow-x-auto">
        <Table>
          <TableHeader><TableRow>
            <TableHead>{label}</TableHead><TableHead className="text-right">Requests</TableHead><TableHead className="text-right">Valued</TableHead>
            <TableHead className="text-right">Hours</TableHead><TableHead className="text-right">Share</TableHead><TableHead>Basis</TableHead>
          </TableRow></TableHeader>
          <TableBody>
            {rows.map(r => (
              <TableRow key={r.key}>
                <TableCell className="font-medium">{fmtKey(r.key)}</TableCell>
                <TableCell className="text-right tabular-nums">{fmtInt(r.turns)}</TableCell>
                <TableCell className="text-right tabular-nums">{fmtInt(r.valued)}</TableCell>
                <TableCell className="text-right tabular-nums font-medium">{fmtDec(r.hours)}{r.provisional && <span className="ml-1 text-xs text-amber-700">prov.</span>}</TableCell>
                <TableCell className="text-right tabular-nums">{fmtPct(total ? r.hours / total : null)}</TableCell>
                <TableCell className="text-xs text-slate-500">{Object.entries(r.bases).map(([b, n]) => `${b} ${n}`).join(' · ')}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <div className="mt-2 flex justify-end">
        <button onClick={() => downloadCsv(csv, [label, 'Requests', 'Valued requests', 'Hours', 'Provisional'], rows.map(r => [fmtKey(r.key), r.turns, r.valued, Number(r.hours.toFixed(2)), r.provisional ? 'yes' : 'no']))}
          className="text-xs text-sky-700 hover:underline">Export CSV</button>
      </div>
    </>
  );
}

export default function Value() {
  const { baseline: legacy, refresh } = useInsights();
  const { data, error } = useView('value');
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [saving, setSaving] = useState(false);
  const [msg, setMsgRaw] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null);
  // Inline message stays for context; a toast confirms the outcome wherever the user has scrolled to.
  const setMsg = (v: { tone: 'good' | 'bad'; text: string } | null) => {
    setMsgRaw(v);
    if (v) (v.tone === 'good' ? toast.success : toast.error)(v.text);
  };
  const location = useLocation();
  const [flash, setFlash] = useState(false);
  const loaded = !!data;

  // The header "Baselines" button links to /value#baselines. Scroll to the editor once the page has rendered, and again
  // on every click (each navigation gets a new location key, even when already on this page).
  useEffect(() => {
    if (!loaded || location.hash !== '#baselines') return;
    const el = document.getElementById('baselines');
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setFlash(true);
    const t = setTimeout(() => setFlash(false), 1600);
    return () => clearTimeout(t);
  }, [loaded, location.key, location.hash]);

  const saved = useMemo(() => data?.baselines ?? [], [data]);
  const cube = data?.sections.theme_cube;
  const rows = useMemo(() => valueRows(cube, saved), [cube, saved]);
  const total = useMemo(() => valueTotal(cube, saved), [cube, saved]);

  // Candidate baseline targets: defaults, every skill and object seen in the period, and every saved baseline.
  const targets = useMemo(() => {
    const list: { kind: BaselineRow['kind']; target: string; label: string; requests: number }[] = [
      { kind: 'Default', target: 'skill', label: 'Any skill request without its own baseline', requests: rows.filter(r => r.skill && r.answered).reduce((a, r) => a + r.turns, 0) },
      { kind: 'Default', target: 'request', label: 'Any other answered request (with at least one action)', requests: rows.filter(r => !r.skill && r.answered && r.theme !== 'Conversation only').reduce((a, r) => a + r.turns, 0) },
    ];
    const skillLabels = new Map((data?.sections.skills || []).map(r => [String(r.skill), str(r.label)]));
    const bySkill = new Map<string, number>();
    const byObject = new Map<string, number>();
    rows.forEach(r => {
      if (!r.answered) return;
      if (r.skill) bySkill.set(r.skill, (bySkill.get(r.skill) ?? 0) + r.turns);
      if (r.object) byObject.set(r.object, (byObject.get(r.object) ?? 0) + r.turns);
    });
    saved.forEach(b => {
      if (b.kind === 'Skill' && !bySkill.has(b.target)) bySkill.set(b.target, 0);
      if (b.kind === 'Object' && !byObject.has(b.target)) byObject.set(b.target, 0);
    });
    [...bySkill.entries()].sort((a, b) => b[1] - a[1]).forEach(([k, n]) => list.push({ kind: 'Skill', target: k, label: skillLabel(k, skillLabels.get(k)), requests: n }));
    [...byObject.entries()].sort((a, b) => b[1] - a[1]).forEach(([k, n]) => list.push({ kind: 'Object', target: k, label: objectLabel(k), requests: n }));
    return list;
  }, [rows, saved, data]);

  // Initialise drafts from saved baselines (or the old browser-only defaults, as unsaved drafts).
  useEffect(() => {
    if (!data) return;
    const d: Record<string, Draft> = {};
    saved.forEach(b => {
      d[keyOf(b.kind, b.target)] = { without: b.without?.toString() ?? '', with: b.with?.toString() ?? '', source: b.source || 'Owner estimate',
        status: b.status === 'Approved' ? 'Approved' : 'Draft', note: b.note || '' };
    });
    if (!saved.length) {
      if (legacy.minutesPerSkillRun !== null) d[keyOf('Default', 'skill')] = { without: String(legacy.minutesPerSkillRun), with: '0', source: 'Owner estimate', status: 'Draft', note: 'Moved from browser-only baseline' };
      if (legacy.minutesPerSession !== null) d[keyOf('Default', 'request')] = { without: String(legacy.minutesPerSession), with: '0', source: 'Owner estimate', status: 'Draft', note: 'Moved from browser-only baseline' };
    }
    setDrafts(d);
  }, [data, saved, legacy.minutesPerSkillRun, legacy.minutesPerSession]);

  if (error) return <ErrorBox message={error} />;
  if (!data) return <PageSkeleton tiles={4} />;

  const canEdit = !!data.canEditBaselines;
  const savedBy = new Map(saved.map(b => [keyOf(b.kind, b.target), b]));
  const blank: Draft = { without: '', with: '', source: 'Owner estimate', status: 'Draft', note: '' };
  const changed = targets.filter(t => {
    const k = keyOf(t.kind, t.target);
    const d = drafts[k];
    const s = savedBy.get(k);
    if (!d) return false;
    if (!s) return d.without.trim() !== '';
    if (d.remove || d.without.trim() === '') return true;
    return Number(d.without) !== num(s.without) || Number(d.with || 0) !== (num(s.with) ?? 0) || d.source !== (s.source || 'Owner estimate')
      || d.status !== (s.status || 'Draft') || d.note !== (s.note || '');
  });

  // Rows the user started editing but that cannot be saved yet because "Min without" is empty.
  const incomplete = targets.filter(t => {
    const k = keyOf(t.kind, t.target);
    const d = drafts[k];
    if (!d || savedBy.has(k) || d.without.trim() !== '') return false;
    return d.with.trim() !== '' || d.source !== blank.source || d.status !== blank.status || d.note.trim() !== '';
  });
  const invalid = targets.filter(t => {
    const d = drafts[keyOf(t.kind, t.target)];
    if (!d || d.remove) return false;
    const bad = (v: string) => v.trim() !== '' && (isNaN(Number(v)) || Number(v) < 0);
    return bad(d.without) || bad(d.with);
  });
  const saveLabel = saving ? 'Saving…' : changed.length ? `Save ${changed.length} change${changed.length === 1 ? '' : 's'}` : 'No changes to save';
  const saveTitle = invalid.length ? 'Fix the highlighted minutes first (numbers of 0 or more).'
    : changed.length ? 'Save these baselines for everyone' : incomplete.length ? 'Enter "Min without" on the highlighted rows to save them.' : 'Edit a row to enable saving.';

  const set = (k: string, patch: Partial<Draft>) => setDrafts(prev => ({ ...prev, [k]: { ...(prev[k] || blank), ...patch } }));
  const save = async () => {
    setSaving(true);
    setMsg(null);
    try {
      await saveBaselines(changed.map(t => {
        const k = keyOf(t.kind, t.target);
        const d = drafts[k];
        if (d.remove || d.without.trim() === '') return { kind: t.kind, target: t.target, without: null, with: null, remove: true };
        return { kind: t.kind, target: t.target, without: Number(d.without), with: d.with.trim() === '' ? 0 : Number(d.with), source: d.source, status: d.status, note: d.note };
      }));
      setMsg({ tone: 'good', text: `Saved ${changed.length} baseline${changed.length === 1 ? '' : 's'}. Estimates now use the org-wide values for everyone.` });
      refresh();
    } catch (e) {
      setMsg({ tone: 'bad', text: (e as Error).message });
    } finally {
      setSaving(false);
    }
  };

  const bySkill = summarize(rows, r => r.skill || '(no skill)');
  const byObject = summarize(rows, r => r.object || '(no record object)');
  const byTheme = summarize(rows, r => r.theme);
  const hours = total.hours;
  const topSkill = bySkill.find(r => r.key !== '(no skill)' && r.hours > 0);
  const topObject = byObject.find(r => !r.key.startsWith('(') && r.hours > 0);

  return (
    <div className="space-y-6">
      <PageHeader title="Value by skill" subtitle="Estimated hours returned, split by skill, business object and theme, using org-wide baselines agreed with the process owner." />
      <SectionErrors errors={data.errors} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile id={15} value={hours !== null ? `${fmtDec(hours)} h` : ''} unavailable={total.unavailable} tone={total.provisional ? 'warn' : 'good'}
          sub={`${total.provisional ? 'Provisional: uses Draft baselines · ' : ''}${fmtInt(total.valued)} of ${fmtInt(total.answered)} answered requests valued`} />
        <KpiTile id={47} value={topSkill ? skillLabel(topSkill.key) : '—'} unavailable={hours === null ? total.unavailable : undefined}
          sub={topSkill ? `${fmtDec(topSkill.hours)} h · ${fmtPct(hours ? topSkill.hours / hours : null)} of hours` : 'No skill has a valued request yet'} />
        <KpiTile id={48} value={topObject ? objectLabel(topObject.key) : '—'} unavailable={hours === null ? total.unavailable : undefined}
          sub={topObject ? `${fmtDec(topObject.hours)} h · ${fmtPct(hours ? topObject.hours / hours : null)} of hours` : 'No object has a valued request yet'} />
        <KpiTile id={15} value={`${total.approvedCount} / ${total.baselineCount}`} tone={total.baselineCount && total.approvedCount === total.baselineCount ? 'good' : 'warn'}
          sub={`baselines approved · ${fmtPct(rate(total.specific, total.answered))} of answered requests use a skill or object baseline`} />
      </div>

      {hours !== null && (
        <div className="grid gap-6 xl:grid-cols-2">
          <Panel title="Hours returned by skill" kpiIds={[47]}>
            <BarList items={bySkill.filter(r => r.hours !== 0).map(r => ({ label: r.key === '(no skill)' ? 'Requests without a skill' : skillLabel(r.key), value: Number(r.hours.toFixed(2)), muted: r.key === '(no skill)', hint: `${fmtInt(r.valued)} req.` }))}
              format={v => `${fmtDec(v)} h`} emptyText="No valued requests yet." />
          </Panel>
          <Panel title="Hours returned by object" kpiIds={[48]}>
            <BarList items={byObject.filter(r => r.hours !== 0).map(r => ({ label: r.key.startsWith('(') ? 'No business object' : objectLabel(r.key), value: Number(r.hours.toFixed(2)), muted: r.key.startsWith('('), hint: `${fmtInt(r.valued)} req.` }))}
              format={v => `${fmtDec(v)} h`} color="bg-teal-600" emptyText="No valued requests yet." />
          </Panel>
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-2">
        <Panel title="By skill (reconciles to the headline)" kpiIds={[47]}>
          <SummaryTable rows={bySkill} label="Skill" total={hours} csv="coworker-hours-by-skill.csv" fmtKey={k => (k === '(no skill)' ? 'Requests without a skill' : skillLabel(k))} />
        </Panel>
        <Panel title="By object (reconciles to the headline)" kpiIds={[48]}>
          <SummaryTable rows={byObject} label="Object" total={hours} csv="coworker-hours-by-object.csv" fmtKey={k => (k.startsWith('(') ? 'No business object' : objectLabel(k))} />
        </Panel>
      </div>
      <Panel title="By theme" kpiIds={[15, 45]}>
        <SummaryTable rows={byTheme} label="Theme" total={hours} csv="coworker-hours-by-theme.csv" fmtKey={k => k} />
      </Panel>

      <section id="baselines" className={`scroll-mt-20 rounded-xl transition-shadow duration-500 ${flash ? 'ring-2 ring-sky-400 ring-offset-2' : ''}`}>
        <Panel title="Baselines (org-wide)" kpiIds={[15]}
          right={canEdit ? (
            <button onClick={save} disabled={saving || !changed.length || invalid.length > 0} title={saveTitle}
              className="rounded-md bg-sky-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-sky-700 disabled:cursor-not-allowed disabled:bg-slate-300">
              {saveLabel}
            </button>
          ) : <Pill>Read only</Pill>}>
          <p className="mb-3 text-sm text-slate-600">
            Minutes are <b>active person-time for one request</b>: without Coworker, and still spent with Coworker reading, checking and correcting the answer.
            The net (without − with) is what each answered request returns. A skill baseline wins over an object baseline, which wins over the defaults.
            Use measured records or a time study where you can; an owner estimate keeps the result provisional until it is approved.
            {!canEdit && ' Ask an admin for the "Coworker Insights - Value Admin" permission set to edit.'}
          </p>
          {canEdit && incomplete.length > 0 && (
            <div className="mb-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              Enter <b>Min without</b> for {incomplete.map(t => t.label).join(', ')} to save {incomplete.length === 1 ? 'it' : 'them'}. A baseline needs the minutes a request takes without Coworker; Source, Status and Note are saved with it.
            </div>
          )}
          {canEdit && invalid.length > 0 && (
            <div className="mb-3 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
              Minutes must be a number of 0 or more. Check {invalid.map(t => t.label).join(', ')}.
            </div>
          )}
          {msg && <div className={`mb-3 rounded-md px-3 py-2 text-sm ${msg.tone === 'good' ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800'}`}>{msg.text}</div>}
          <div className="overflow-x-auto">
            <Table sortable={false} paginate={false} maxHeight={null}>
              <TableHeader><TableRow>
                <TableHead>Applies to</TableHead><TableHead className="text-right">Answered req.</TableHead>
                <TableHead className="w-24">Min without</TableHead><TableHead className="w-24">Min with</TableHead><TableHead className="text-right">Net</TableHead>
                <TableHead>Source</TableHead><TableHead>Status</TableHead><TableHead>Note</TableHead><TableHead>Approved</TableHead><TableHead />
              </TableRow></TableHeader>
              <TableBody>
                {targets.map(t => {
                  const k = keyOf(t.kind, t.target);
                  const d = drafts[k] || blank;
                  const s = savedBy.get(k);
                  const net = d.without.trim() === '' ? null : netMinutes({ kind: t.kind, target: t.target, without: Number(d.without), with: Number(d.with || 0) });
                  const dirty = changed.includes(t);
                  const needsMinutes = incomplete.includes(t);
                  const isBad = invalid.includes(t);
                  const input = 'h-8 w-20 rounded-md border border-slate-200 px-2 text-sm tabular-nums disabled:bg-slate-50';
                  const withoutCls = `${input} ${isBad ? 'border-rose-400 bg-rose-50' : needsMinutes ? 'border-amber-400 bg-amber-50' : ''}`;
                  return (
                    <TableRow key={k} className={d.remove ? 'opacity-50' : dirty || needsMinutes ? 'bg-amber-50/40' : undefined}>
                      <TableCell>
                        <div className="flex items-center gap-1.5"><Pill>{t.kind}</Pill><span className="font-medium">{t.label}</span></div>
                        {t.kind !== 'Default' && <div className="font-mono text-xs text-slate-400">{t.target}</div>}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{fmtInt(t.requests)}</TableCell>
                      <TableCell><input aria-label={`Minutes without Coworker for ${t.label}`} className={withoutCls} inputMode="decimal" disabled={!canEdit} value={d.without} placeholder="—" onChange={e => set(k, { without: e.target.value, remove: false })} /></TableCell>
                      <TableCell><input aria-label={`Minutes with Coworker for ${t.label}`} className={input} inputMode="decimal" disabled={!canEdit} value={d.with} placeholder="0" onChange={e => set(k, { with: e.target.value })} /></TableCell>
                      <TableCell className={`text-right tabular-nums ${net !== null && net < 0 ? 'text-rose-700' : ''}`}>{net === null || isNaN(net) ? '—' : fmtDec(net)}</TableCell>
                      <TableCell>
                        <NiceSelect size="sm" ariaLabel="Source" disabled={!canEdit} value={d.source} onChange={v => set(k, { source: v })} className="h-8! min-w-36"
                          options={[...new Set([...SOURCES, d.source].filter(Boolean))].map(x => ({ value: x, label: x }))} />
                      </TableCell>
                      <TableCell>
                        <NiceSelect size="sm" ariaLabel="Status" disabled={!canEdit} value={d.status} onChange={v => set(k, { status: v as Draft['status'] })} className="h-8! min-w-24"
                          options={[{ value: 'Draft', label: 'Draft' }, { value: 'Approved', label: 'Approved' }]} />
                      </TableCell>
                      <TableCell><input aria-label="Note" className="h-8 w-44 rounded-md border border-slate-200 px-2 text-xs disabled:bg-slate-50" disabled={!canEdit} value={d.note} maxLength={255} placeholder="method, sample, owner" onChange={e => set(k, { note: e.target.value })} /></TableCell>
                      <TableCell className="text-xs text-slate-500">{s?.status === 'Approved' ? `${s.approvedBy ?? ''} · ${s.approvedOn ?? ''}` : s ? 'Draft' : 'Not set'}</TableCell>
                      <TableCell>{canEdit && s && !d.remove && <button className="text-xs text-rose-700 hover:underline" onClick={() => set(k, { remove: true })}>Remove</button>}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
          <p className="mt-3 text-xs text-slate-500">Conversation-only requests (no action) and requests that were not answered (all actions failed, or a capability was blocked) are valued at 0. Hours are capacity returned, not cash saved. Re-baseline when the process or team changes.</p>
        </Panel>
      </section>
    </div>
  );
}
