import { NiceSelect } from '@/components/insights/controls';
import { toast } from '@/components/ui/sonner';
import { useEffect, useState } from 'react';
import { Mail, Send } from 'lucide-react';
import { useInsights, useView } from '@/lib/state';
import { fmtDateTime, fmtInt } from '@/lib/format';
import { ErrorBox, PageHeader, Panel, Pill, PageSkeleton } from '@/components/insights/kit';
import { saveSettings, sendDigest, type Settings as SettingsT } from '@/api/insights';

interface Form {
  creditsPerUnit: string; costPerCredit: string; currency: string;
  digestFrequency: SettingsT['digestFrequency']; digestHour: string; digestRecipients: string; eligibleAccess: string;
}

const toForm = (s: SettingsT): Form => ({
  creditsPerUnit: s.creditsPerUnit?.toString() ?? '', costPerCredit: s.costPerCredit?.toString() ?? '', currency: s.currency || 'USD',
  digestFrequency: s.digestFrequency || 'Off', digestHour: String(s.digestHour ?? 7), digestRecipients: (s.digestRecipients || []).join(', '),
  eligibleAccess: s.eligibleAccessDefault ? '' : (s.eligibleAccess || []).join(', '),
});

const split = (v: string) => v.split(/[,;\s]+/).map(x => x.trim()).filter(Boolean);

export default function SettingsPage() {
  const { refresh } = useInsights();
  const { data, error } = useView('teams');
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsgRaw] = useState<{ tone: 'good' | 'bad'; text: string; area: string } | null>(null);
  // Inline message stays for context; a toast confirms the outcome wherever the user has scrolled to.
  const setMsg = (v: { tone: 'good' | 'bad'; text: string; area: string } | null) => {
    setMsgRaw(v);
    if (v) (v.tone === 'good' ? toast.success : toast.error)(v.text);
  };

  useEffect(() => {
    if (data?.settings) setForm(toForm(data.settings));
  }, [data]);

  if (error) return <ErrorBox message={error} />;
  if (!data || !form || !data.settings) return <PageSkeleton tiles={3} />;
  const s = data.settings;
  const canEdit = s.canEdit;
  const elig = data.eligibility;
  const set = (patch: Partial<Form>) => setForm(f => (f ? { ...f, ...patch } : f));
  const input = 'h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-sm disabled:bg-slate-50';

  const run = async (area: string, fn: () => Promise<string>) => {
    setBusy(area);
    setMsg(null);
    try {
      const text = await fn();
      setMsg({ tone: 'good', text, area });
    } catch (e) {
      setMsg({ tone: 'bad', text: (e as Error).message, area });
    } finally {
      setBusy(null);
    }
  };
  const saveRate = () => run('rate', async () => {
    await saveSettings({ creditsPerUnit: form.creditsPerUnit === '' ? null : Number(form.creditsPerUnit), costPerCredit: form.costPerCredit === '' ? null : Number(form.costPerCredit), currency: form.currency });
    refresh();
    return 'Rate card saved. Credits and cost now use it on every page.';
  });
  const saveDigest = () => run('digest', async () => {
    const saved = await saveSettings({ digestFrequency: form.digestFrequency, digestHour: Number(form.digestHour), digestRecipients: split(form.digestRecipients) });
    refresh();
    return saved.digestFrequency === 'Off' ? 'Digest turned off.' : `Digest scheduled ${saved.digestFrequency.toLowerCase()}${saved.digestNextRun ? `; next run ${fmtDateTime(saved.digestNextRun)}` : ''}.`;
  });
  const saveAccess = () => run('access', async () => {
    await saveSettings({ eligibleAccess: split(form.eligibleAccess) });
    refresh();
    return 'Coworker access definition saved. Participation figures now use it.';
  });
  const send = (toMe: boolean) => run('digest', async () => {
    const r = await sendDigest(toMe);
    return `Sent “${r.subject}” to ${toMe ? 'you' : `${r.sent} recipient${r.sent === 1 ? '' : 's'}`}.`;
  });
  const note = (area: string) => msg && msg.area === area && (
    <div className={`mt-3 rounded-md px-3 py-2 text-sm ${msg.tone === 'good' ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800'}`}>{msg.text}</div>
  );
  const btn = 'rounded-md bg-sky-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-sky-700 disabled:cursor-not-allowed disabled:bg-slate-300';

  return (
    <div className="space-y-6">
      <PageHeader title="Settings" subtitle="Org-wide settings for Coworker Insights. Everyone sees the same values; only Value Admins can change them."
        right={canEdit ? <Pill tone="good">You can edit</Pill> : <Pill>Read only</Pill>} />
      {!canEdit && <div className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm text-slate-600">Ask an admin for the “Coworker Insights - Value Admin” permission set to change these settings.</div>}

      <Panel title="Credit rate card" kpiIds={[53, 54]}>
        <p className="mb-3 text-sm text-slate-600">
          Coworker usage is recorded in metered usage units. Enter your contract’s Flex Credits per unit to see estimated credits, and the price of one credit to see estimated cost.
          Leave blank to show units only.
        </p>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-xs text-slate-600">Flex Credits per usage unit<input className={input} disabled={!canEdit} inputMode="decimal" value={form.creditsPerUnit} placeholder="e.g. 2" onChange={e => set({ creditsPerUnit: e.target.value })} /></label>
          <label className="text-xs text-slate-600">Price per Flex Credit<input className={input} disabled={!canEdit} inputMode="decimal" value={form.costPerCredit} placeholder="e.g. 0.004" onChange={e => set({ costPerCredit: e.target.value })} /></label>
          <label className="text-xs text-slate-600">Currency<input className={input} disabled={!canEdit} maxLength={3} value={form.currency} onChange={e => set({ currency: e.target.value.toUpperCase() })} /></label>
        </div>
        {canEdit && <div className="mt-3"><button className={btn} disabled={busy !== null} onClick={saveRate}>{busy === 'rate' ? 'Saving…' : 'Save rate card'}</button></div>}
        {note('rate')}
      </Panel>

      <Panel title="Email digest" kpiIds={[64]}>
        <p className="mb-3 text-sm text-slate-600">
          A short summary of adoption, hours returned, credits, answer quality and follow-through, compared with the previous period, emailed to the people below.
          It runs as the person who saves the schedule.
        </p>
        <div className="grid gap-3 sm:grid-cols-4">
          <label className="text-xs text-slate-600">Frequency
            <NiceSelect ariaLabel="Frequency" className="mt-1 w-full" disabled={!canEdit} value={form.digestFrequency} onChange={v => set({ digestFrequency: v as Form['digestFrequency'] })}
              options={[{ value: 'Off', label: 'Off' }, { value: 'Weekly', label: 'Weekly (Mondays, last 7 days)' }, { value: 'Monthly', label: 'Monthly (1st, last 30 days)' }]} />
          </label>
          <label className="text-xs text-slate-600">Hour of day
            <NiceSelect ariaLabel="Hour of day" className="mt-1 w-full" disabled={!canEdit} value={String(form.digestHour)} onChange={v => set({ digestHour: v })}
              options={Array.from({ length: 24 }, (_, h) => ({ value: String(h), label: `${String(h).padStart(2, '0')}:00` }))} />
          </label>
          <label className="text-xs text-slate-600 sm:col-span-2">Recipients (comma-separated, up to 10)
            <input className={input} disabled={!canEdit} value={canEdit ? form.digestRecipients : `${fmtInt(s.digestRecipientCount)} recipient(s)`} placeholder="ops.lead@example.com, cio@example.com" onChange={e => set({ digestRecipients: e.target.value })} />
          </label>
        </div>
        <div className="mt-2 text-xs text-slate-500">
          {s.digestNextRun ? <>Next digest: <b>{fmtDateTime(s.digestNextRun)}</b>.</> : 'No digest is scheduled.'}
        </div>
        {canEdit && (
          <div className="mt-3 flex flex-wrap gap-2">
            <button className={btn} disabled={busy !== null || (form.digestFrequency !== 'Off' && !split(form.digestRecipients).length)} onClick={saveDigest}
              title={form.digestFrequency !== 'Off' && !split(form.digestRecipients).length ? 'Add at least one recipient' : undefined}>{busy === 'digest' ? 'Working…' : 'Save schedule'}</button>
            <button disabled={busy !== null} onClick={() => send(true)} className="flex items-center gap-1.5 rounded-md border border-slate-200 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50">
              <Mail className="h-4 w-4" /> Send me a test{s.myEmail ? ` (${s.myEmail})` : ''}
            </button>
            <button disabled={busy !== null || !s.digestRecipientCount} onClick={() => send(false)} title={!s.digestRecipientCount ? 'Save recipients first' : undefined}
              className="flex items-center gap-1.5 rounded-md border border-slate-200 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50">
              <Send className="h-4 w-4" /> Send to recipients now
            </button>
          </div>
        )}
        {note('digest')}
      </Panel>

      <Panel title="Who has Coworker access" kpiIds={[60]}>
        <p className="mb-3 text-sm text-slate-600">
          Participation counts people holding any of these permission sets, permission set groups or permission set licences. Leave blank for the standard Coworker ones.
        </p>
        <label className="text-xs text-slate-600">API names (comma-separated)
          <input className={input} disabled={!canEdit} value={form.eligibleAccess} placeholder={s.eligibleAccess.join(', ')} onChange={e => set({ eligibleAccess: e.target.value })} />
        </label>
        <div className="mt-2 text-xs text-slate-500">
          In use: {s.eligibleAccess.map(a => <code key={a} className="mr-1 rounded bg-slate-100 px-1">{a}</code>)}
          {elig && <> · <b>{fmtInt(elig.total)}</b> active user{elig.total === 1 ? ' holds' : 's hold'} one of them.</>}
          {elig?.unmatched?.length ? <span className="ml-1 text-amber-700">Not assigned to anyone (or not found): {elig.unmatched.join(', ')}.</span> : null}
        </div>
        {canEdit && <div className="mt-3"><button className={btn} disabled={busy !== null} onClick={saveAccess}>{busy === 'access' ? 'Saving…' : 'Save access definition'}</button></div>}
        {note('access')}
      </Panel>
    </div>
  );
}
