import { NiceSelect } from '@/components/insights/controls';
import { toast } from '@/components/ui/sonner';
import { useMemo, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useInsights, useView, useViewWith } from '@/lib/state';
import { downloadCsv, fmtInt, num, skillLabel, str } from '@/lib/format';
import { Empty, ErrorBox, KpiTile, PageHeader, Panel, Pill, SectionErrors, PageSkeleton } from '@/components/insights/kit';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { MEASURES, saveUseCases, type Measure, type UseCase } from '@/api/insights';
import { THEME_ORDER } from '@/lib/themes';
import { LOWER_IS_BETTER, OUTCOME_MEASURES, actualFor, fmtMeasure, progress, progressLabel, unitOf } from '@/lib/usecases';

const OUTCOME_WINDOW = 168;
const blank: UseCase = { name: '', theme: '', skill: '', measure: 'Hours returned', baseline: null, target: null, targetDate: '', status: 'Proposed', notes: '', ownerId: '' };

export default function UseCases() {
  const { filters, knownUsers, refresh } = useInsights();
  const { data, error } = useView('themes');
  const fuFilters = useMemo(() => ({ ...filters, window: OUTCOME_WINDOW }), [filters]);
  const fu = useViewWith('followup', fuFilters);
  const [form, setForm] = useState<UseCase | null>(null);
  const [saving, setSaving] = useState(false);
  const [msg, setMsgRaw] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null);
  // Inline message stays for context; a toast confirms the outcome wherever the user has scrolled to.
  const setMsg = (v: { tone: 'good' | 'bad'; text: string } | null) => {
    setMsgRaw(v);
    if (v) (v.tone === 'good' ? toast.success : toast.error)(v.text);
  };

  const themes = useMemo(() => {
    const seen = (data?.sections.themes || []).map(r => String(r.theme));
    return [...new Set([...seen, ...THEME_ORDER])].filter(t => t && t !== 'Conversation only');
  }, [data]);
  const skillsFor = (theme: string) => [...new Set((data?.sections.theme_cube || []).filter(r => !theme || str(r.theme) === theme).map(r => str(r.skill)).filter(Boolean))].sort();

  if (error) return <ErrorBox message={error} />;
  if (!data) return <PageSkeleton tiles={4} />;
  const canEdit = !!data.settings?.canEdit;
  const list = data.useCases || [];
  const followUp = fu.data?.followUp;
  const rows = list.map(uc => {
    const a = actualFor(uc, data.sections.theme_cube, data.baselines, followUp);
    const p = progress(uc, a.value);
    return { uc, a, p };
  });
  const active = rows.filter(r => r.uc.status !== 'Retired');
  const agreed = active.filter(r => r.uc.status === 'Agreed');
  const met = agreed.filter(r => (r.p ?? 0) >= 1).length;
  const owners = Object.entries({ ...knownUsers, ...data.userNames }).sort((a, b) => a[1].localeCompare(b[1]));

  const save = async (items: UseCase[], okText: string) => {
    setSaving(true);
    setMsg(null);
    try {
      await saveUseCases(items.map(u => ({ ...u, skill: u.skill || null, ownerId: u.ownerId || null, targetDate: u.targetDate || null })));
      setMsg({ tone: 'good', text: okText });
      setForm(null);
      refresh();
    } catch (e) {
      setMsg({ tone: 'bad', text: (e as Error).message });
    } finally {
      setSaving(false);
    }
  };
  const set = (patch: Partial<UseCase>) => setForm(f => (f ? { ...f, ...patch } : f));
  const input = 'h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-sm';

  return (
    <div className="space-y-6">
      <PageHeader title="Use-case KPIs" subtitle="Agree each Coworker use case with its business owner up front: what it covers, how success is measured, the baseline and the target. Actuals update live."
        right={canEdit && !form ? <button onClick={() => { setForm({ ...blank, theme: themes[0] ?? '' }); setMsg(null); }} className="flex h-8 items-center gap-1.5 rounded-md bg-sky-600 px-3 text-sm font-medium text-white hover:bg-sky-700"><Plus className="h-4 w-4" /> Add use case</button> : undefined} />
      <SectionErrors errors={{ ...data.errors, ...(fu.error ? { followup: fu.error } : {}) }} />
      {msg && <div className={`rounded-md px-3 py-2 text-sm ${msg.tone === 'good' ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800'}`}>{msg.text}</div>}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile id={63} value={fmtInt(active.length)} sub={`${fmtInt(agreed.length)} agreed · ${fmtInt(active.length - agreed.length)} proposed`} />
        <KpiTile id={63} value={agreed.length ? `${met} / ${agreed.length}` : '—'} tone={agreed.length && met === agreed.length ? 'good' : 'warn'} sub="agreed use cases at or above target" />
        <KpiTile id={63} value={fmtInt(active.filter(r => !r.uc.ownerId).length)} tone={active.some(r => !r.uc.ownerId) ? 'warn' : 'good'} sub="use cases without a business owner" />
        <KpiTile id={63} value={fmtInt(active.filter(r => num(r.uc.target) === null).length)} tone={active.some(r => num(r.uc.target) === null) ? 'warn' : 'good'} sub="use cases without a target" />
      </div>

      {form && (
        <Panel title={form.id ? `Edit: ${form.name}` : 'New use case'} kpiIds={[63]}>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            <label className="text-xs text-slate-600">Name<input className={input} value={form.name} maxLength={80} placeholder="e.g. Tier 1 case triage" onChange={e => set({ name: e.target.value })} /></label>
            <label className="text-xs text-slate-600">Request theme
              <NiceSelect ariaLabel="Request theme" className="mt-1 w-full" value={form.theme} onChange={v => set({ theme: v, skill: '' })}
                options={[{ value: '', label: 'Choose…' }, ...themes.map(t => ({ value: t, label: t }))]} />
            </label>
            <label className="text-xs text-slate-600">Skill (optional)
              <NiceSelect ariaLabel="Skill" className="mt-1 w-full" value={form.skill || ''} onChange={v => set({ skill: v })}
                options={[{ value: '', label: 'Any skill' }, ...skillsFor(form.theme).map(k => ({ value: k, label: skillLabel(k) }))]} />
            </label>
            <label className="text-xs text-slate-600">Business owner
              <NiceSelect ariaLabel="Business owner" className="mt-1 w-full" value={form.ownerId || ''} onChange={v => set({ ownerId: v })}
                options={[
                  { value: '', label: 'Not set' },
                  ...(form.ownerId && !owners.some(([id]) => id === form.ownerId) ? [{ value: form.ownerId, label: form.owner || form.ownerId }] : []),
                  ...owners.map(([id, n]) => ({ value: id, label: n })),
                ]} />
            </label>
            <label className="text-xs text-slate-600">Outcome measure
              <NiceSelect ariaLabel="Outcome measure" className="mt-1 w-full" value={form.measure} onChange={v => set({ measure: v as Measure })}
                options={MEASURES.map(m => ({ value: m, label: m }))} />
            </label>
            <label className="text-xs text-slate-600">Baseline {unitOf(form.measure) && `(${unitOf(form.measure)})`}<input className={input} inputMode="decimal" value={form.baseline ?? ''} placeholder={LOWER_IS_BETTER.has(form.measure) ? 'e.g. 40' : '0'} onChange={e => set({ baseline: e.target.value === '' ? null : (e.target.value as unknown as number) })} /></label>
            <label className="text-xs text-slate-600">Target {unitOf(form.measure) && `(${unitOf(form.measure)})`}<input className={input} inputMode="decimal" value={form.target ?? ''} onChange={e => set({ target: e.target.value === '' ? null : (e.target.value as unknown as number) })} /></label>
            <label className="text-xs text-slate-600">Target date<input type="date" className={input} value={form.targetDate || ''} onChange={e => set({ targetDate: e.target.value })} /></label>
            <label className="text-xs text-slate-600">Status
              <NiceSelect ariaLabel="Status" className="mt-1 w-full" value={form.status} onChange={v => set({ status: v as UseCase['status'] })}
                options={['Proposed', 'Agreed', 'Retired'].map(x => ({ value: x, label: x }))} />
            </label>
            <label className="text-xs text-slate-600 md:col-span-2 xl:col-span-3">Notes (how the baseline was measured, data source)<input className={input} value={form.notes || ''} maxLength={255} onChange={e => set({ notes: e.target.value })} /></label>
          </div>
          <p className="mt-3 text-xs text-slate-500">
            {LOWER_IS_BETTER.has(form.measure) ? 'Lower is better for this measure. ' : ''}
            {OUTCOME_MEASURES.has(form.measure) ? `Measured on Cases and Opportunities Coworker surfaced, within ${OUTCOME_WINDOW / 24} days of the answer, per theme. ` : ''}
            Marking a use case Agreed records who agreed it and when; it needs a target.
          </p>
          <div className="mt-3 flex gap-2">
            <button disabled={saving || !form.name.trim() || !form.theme} onClick={() => save([form], `Saved “${form.name}”.`)}
              className="rounded-md bg-sky-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-sky-700 disabled:cursor-not-allowed disabled:bg-slate-300"
              title={!form.name.trim() || !form.theme ? 'Enter a name and choose a theme' : undefined}>{saving ? 'Saving…' : 'Save use case'}</button>
            <button onClick={() => setForm(null)} className="rounded-md border border-slate-200 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50">Cancel</button>
          </div>
        </Panel>
      )}

      <Panel title="Use cases: actual vs target" kpiIds={[63]}
        onExport={() => downloadCsv('coworker-use-cases.csv', ['Use case', 'Theme', 'Skill', 'Owner', 'Measure', 'Baseline', 'Target', 'Actual', 'Progress', 'Status', 'Target date', 'Agreed by', 'Agreed on'],
          rows.map(({ uc, a, p }) => [uc.name, uc.theme, uc.skill ?? '', uc.owner ?? '', uc.measure, num(uc.baseline), num(uc.target), a.value === null ? null : Number(a.value.toFixed(2)), p === null ? null : Number(p.toFixed(2)), uc.status, uc.targetDate ?? '', uc.agreedBy ?? '', uc.agreedOn ?? '']))}>
        {rows.length ? (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow>
                <TableHead>Use case</TableHead><TableHead>Owner</TableHead><TableHead>Measure</TableHead><TableHead className="text-right">Baseline</TableHead>
                <TableHead className="text-right">Target</TableHead><TableHead className="text-right">Actual</TableHead><TableHead className="w-40">Progress</TableHead>
                <TableHead>Status</TableHead>{canEdit && <TableHead />}
              </TableRow></TableHeader>
              <TableBody>
                {rows.map(({ uc, a, p }) => (
                  <TableRow key={uc.id} className={uc.status === 'Retired' ? 'opacity-50' : undefined}>
                    <TableCell>
                      <div className="font-medium">{uc.name}</div>
                      <div className="text-xs text-slate-500">{uc.theme}{uc.skill ? ` · ${skillLabel(uc.skill)}` : ''}{uc.targetDate ? ` · by ${uc.targetDate}` : ''}</div>
                    </TableCell>
                    <TableCell className="text-xs">{uc.owner || <span className="text-amber-700">Not set</span>}</TableCell>
                    <TableCell className="text-xs">{uc.measure}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtMeasure(uc.measure, num(uc.baseline))}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtMeasure(uc.measure, num(uc.target))}</TableCell>
                    <TableCell className="text-right tabular-nums font-medium" title={a.note}>{fmtMeasure(uc.measure, a.value)}{a.note && <span className="ml-1 text-amber-600">*</span>}</TableCell>
                    <TableCell>
                      {p !== null ? (
                        <div>
                          <div className="h-2 rounded-full bg-slate-100"><div className={`h-2 rounded-full ${p >= 1 ? 'bg-emerald-500' : p >= 0.5 ? 'bg-amber-500' : 'bg-rose-500'}`} style={{ width: `${Math.max(3, Math.min(100, p * 100))}%` }} /></div>
                          <div className="mt-1 text-xs text-slate-500">{Math.round(p * 100)}% · {progressLabel(p)}</div>
                        </div>
                      ) : <span className="text-xs text-slate-400">{progressLabel(p)}</span>}
                    </TableCell>
                    <TableCell>
                      <Pill tone={uc.status === 'Agreed' ? 'good' : uc.status === 'Retired' ? 'default' : 'warn'}>{uc.status}</Pill>
                      {uc.status === 'Agreed' && uc.agreedBy && <div className="mt-1 text-xs text-slate-500">{uc.agreedBy} · {uc.agreedOn}</div>}
                    </TableCell>
                    {canEdit && (
                      <TableCell>
                        <div className="flex gap-1">
                          <button title="Edit" onClick={() => { setForm({ ...uc }); setMsg(null); window.scrollTo({ top: 0, behavior: 'smooth' }); }} className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-sky-700"><Pencil className="h-4 w-4" /></button>
                          <button title="Delete" onClick={() => { if (window.confirm(`Delete “${uc.name}”?`)) save([{ ...uc, remove: true }], `Deleted “${uc.name}”.`); }} className="rounded p-1 text-slate-500 hover:bg-rose-50 hover:text-rose-700"><Trash2 className="h-4 w-4" /></button>
                        </div>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : (
          <Empty text={canEdit ? 'No use cases yet. Add one per committed use case, for example "Tier 1 case triage: 20 hours returned per month, owner: Service lead".' : 'No use cases have been agreed yet. Ask a Coworker Insights admin to add them.'} />
        )}
        <p className="mt-3 text-xs text-slate-500">
          Actuals cover the selected date range. Progress runs from baseline to target{rows.some(r => r.a.note) ? '; * shows a note on hover' : ''}.
          {fu.loading && !followUp ? ' Loading follow-through outcomes…' : ''}
        </p>
      </Panel>

      {rows.some(r => r.a.note) && (
        <div className="space-y-1 text-xs text-slate-500">
          {rows.filter(r => r.a.note).map(r => <div key={r.uc.id}>* <b>{r.uc.name}</b>: {r.a.note}</div>)}
        </div>
      )}
    </div>
  );
}
