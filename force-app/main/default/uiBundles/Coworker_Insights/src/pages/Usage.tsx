import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Info } from 'lucide-react';
import { useInsights, useView } from '@/lib/state';
import { downloadCsv, fmtCompact, fmtDateTime, fmtDec, fmtInt, fmtMoney, fmtPct, num, objectLabel, rate, skillLabel, str, userName } from '@/lib/format';
import { BarList, Empty, ErrorBox, GroupedBars, KpiTile, PageHeader, Panel, SectionErrors, SelectBox, PageSkeleton } from '@/components/insights/kit';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { modelLabel, usageBy, usageTotal, usageTypeLabel, type UsageAgg } from '@/lib/usage';
import { summarize, valueRows, valueTotal } from '@/lib/value';
import type { Row } from '@/api/insights';

type GroupKey = 'uid' | 'skill' | 'theme' | 'object' | 'model' | 'utype';
const GROUPS: { value: GroupKey; label: string }[] = [
  { value: 'uid', label: 'User' }, { value: 'skill', label: 'Skill' }, { value: 'theme', label: 'Theme' },
  { value: 'object', label: 'Business object' }, { value: 'model', label: 'Model' }, { value: 'utype', label: 'Usage type' },
];

export default function Usage() {
  const { knownUsers } = useInsights();
  const { data, error } = useView('usage');
  const [group, setGroup] = useState<GroupKey>('uid');

  const model = useMemo(() => {
    if (!data) return null;
    const s = data.sections;
    const st = data.settings;
    const cube = s.usage_cube || [];
    const total = usageTotal(cube, st);
    const value = valueTotal(s.theme_cube, data.baselines);
    const requests = (s.theme_cube || []).reduce((a, r) => a + (num(r.turns) ?? 0), 0);
    const hoursByTheme = new Map(summarize(valueRows(s.theme_cube, data.baselines), r => r.theme).map(x => [x.key, x.hours]));
    const hoursBySkill = new Map(summarize(valueRows(s.theme_cube, data.baselines), r => r.skill || '(no skill)').map(x => [x.key, x.hours]));
    const feature = s.usage_feature || [];
    const unlinked = feature.filter(r => String(r.linked) !== '1').reduce((a, r) => a + (num(r.units) ?? 0), 0);
    const unlinkedMetered = feature.filter(r => String(r.linked) !== '1' && String(r.metered) === '1').reduce((a, r) => a + (num(r.units) ?? 0), 0);
    return { s, st, cube, total, value, requests, hoursByTheme, hoursBySkill, unlinked, unlinkedMetered };
  }, [data]);

  if (error) return <ErrorBox message={error} />;
  if (!data || !model) return <PageSkeleton tiles={4} />;
  const { s, st, cube, total, value, requests, hoursByTheme, hoursBySkill, unlinked, unlinkedMetered } = model;
  const names = { ...knownUsers, ...data.userNames };
  const cur = st?.currency || 'USD';
  const hasRate = st?.creditsPerUnit != null;
  const hasCost = hasRate && st?.costPerCredit != null;
  const spend = (a: UsageAgg) => (hasRate ? a.credits ?? 0 : a.metered);
  const spendLabel = hasRate ? 'Flex Credits (est.)' : 'Metered units';
  const perHour = value.hours ? spend(total) / value.hours : null;

  const keyOf = (r: Row): string => {
    if (group === 'uid') return str(r.uid) || '(unknown user)';
    if (group === 'skill') return str(r.skill) || '(no skill)';
    if (group === 'theme') return str(r.theme) || 'Unclassified';
    if (group === 'object') return str(r.object) || '(no record object)';
    if (group === 'model') return modelLabel(r.model);
    return usageTypeLabel(r.utype);
  };
  const label = (k: string) => {
    if (group === 'uid') return userName(names, k);
    if (group === 'skill') return k === '(no skill)' ? 'Requests without a skill' : skillLabel(k);
    if (group === 'object') return k.startsWith('(') ? 'No business object' : objectLabel(k);
    return k;
  };
  const rows = usageBy(cube, keyOf, st);
  const hoursFor = (k: string) => (group === 'theme' ? hoursByTheme.get(k) : group === 'skill' ? hoursBySkill.get(k) : undefined);

  const daily = s.usage_daily || [];
  const days = daily.map(r => String(r.day).slice(0, 10));
  const models = usageBy(cube, r => modelLabel(r.model), st);
  const sessions = s.usage_sessions || [];

  return (
    <div className="space-y-6">
      <PageHeader title="Credits & tokens" subtitle="Generative AI usage recorded on Coworker sessions: metered units, tokens, estimated Flex Credits and cost, and where they go." />
      <SectionErrors errors={data.errors} />
      {!hasRate && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-sky-100 bg-sky-50 px-4 py-2.5 text-sm text-sky-900">
          <Info className="h-4 w-4 shrink-0" />
          No rate card yet, so figures are shown in metered usage units. Add Flex Credits per unit (and a price per credit) to see credits and cost.
          <Link to="/settings" className="font-medium text-sky-700 hover:underline">Open Settings</Link>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile id={53} value={hasRate ? fmtDec(total.credits) : fmtInt(total.metered)}
          sub={`${hasRate ? 'Flex Credits (est.) from ' : ''}${fmtInt(total.metered)} metered of ${fmtInt(total.units)} usage units${hasCost ? ` · ≈ ${fmtMoney(total.cost, cur)}` : ''}`} />
        <KpiTile id={53} value={fmtCompact(total.tokens)}
          sub={`tokens · ${fmtCompact(total.tokensIn)} in, ${fmtCompact(total.tokensOut)} out · ${fmtInt(rate(total.tokens, requests))} per request`} />
        <KpiTile id={54} value={perHour !== null ? fmtDec(perHour) : ''} unavailable={perHour === null ? (value.unavailable || 'No hours returned yet.') : undefined}
          tone={value.provisional ? 'warn' : 'default'}
          sub={`${hasRate ? 'credits' : 'metered units'} per hour returned (${fmtDec(value.hours)} h${value.provisional ? ', provisional' : ''})${hasCost && value.hours ? ` · ≈ ${fmtMoney((total.cost ?? 0) / value.hours, cur)} per hour` : ''}`} />
        <KpiTile id={55} value={models[0] ? models[0].key : '—'}
          sub={models[0] ? `${fmtPct(rate(models[0].tokens, total.tokens))} of tokens · ${models.length} model${models.length === 1 ? '' : 's'} in use` : 'No usage in this period'} />
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Panel title={`${spendLabel} per day`} kpiIds={[53]}
          onExport={() => downloadCsv('coworker-usage-daily.csv', ['Day', 'Usage units', 'Metered units', 'Tokens', 'Sessions'], daily.map(r => [String(r.day).slice(0, 10), num(r.units), num(r.metered_units), num(r.tokens), num(r.sessions)]))}>
          {days.length ? (
            <GroupedBars xs={days.map(d => d.slice(5))} series={[{ name: spendLabel, values: daily.map(r => (num(r.metered_units) ?? 0) * (hasRate ? Number(st!.creditsPerUnit) : 1)) }]} unit={hasRate ? ' credits' : ' units'} />
          ) : <Empty text="No usage recorded in this period." />}
        </Panel>
        <Panel title="Model mix" kpiIds={[55]}>
          <BarList items={models.map(m => ({ label: m.key, value: m.tokens, hint: `${fmtInt(m.metered)} metered units`, muted: m.key === 'No model (action)' }))}
            format={v => `${fmtCompact(v)} tokens`} color="bg-violet-600" emptyText="No usage recorded in this period." />
        </Panel>
      </div>

      <Panel title="Where the usage goes" kpiIds={[53, 54, 55]}
        right={<SelectBox label="Group by" value={group} onChange={v => setGroup(v as GroupKey)} options={GROUPS} />}
        onExport={() => downloadCsv(`coworker-usage-by-${group}.csv`, [GROUPS.find(g => g.value === group)!.label, 'Usage units', 'Metered units', 'Tokens in', 'Tokens out', 'Tokens', 'Credits (est.)', `Cost (est., ${cur})`, 'Hours returned'],
          rows.map(r => [label(r.key), r.units, r.metered, r.tokensIn, r.tokensOut, r.tokens, r.credits, r.cost, hoursFor(r.key) ?? null]))}>
        {rows.length ? (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow>
                <TableHead>{GROUPS.find(g => g.value === group)!.label}</TableHead>
                <TableHead className="text-right">Metered units</TableHead><TableHead className="text-right">Share</TableHead>
                <TableHead className="text-right">Tokens</TableHead><TableHead className="text-right">Out / in</TableHead>
                {hasRate && <TableHead className="text-right">Credits</TableHead>}{hasCost && <TableHead className="text-right">Cost</TableHead>}
                {(group === 'theme' || group === 'skill') && <><TableHead className="text-right">Hours returned</TableHead><TableHead className="text-right">{hasRate ? 'Credits' : 'Units'} / hour</TableHead></>}
              </TableRow></TableHeader>
              <TableBody>
                {rows.map(r => {
                  const h = hoursFor(r.key);
                  return (
                    <TableRow key={r.key}>
                      <TableCell className="font-medium">{label(r.key)}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtInt(r.metered)}{r.units !== r.metered && <span className="ml-1 text-xs text-slate-400">of {fmtInt(r.units)}</span>}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtPct(rate(r.metered, total.metered))}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtCompact(r.tokens)}</TableCell>
                      <TableCell className="text-right tabular-nums text-xs text-slate-500">{fmtDec(rate(r.tokensOut, r.tokensIn), 2)}</TableCell>
                      {hasRate && <TableCell className="text-right tabular-nums">{fmtDec(r.credits)}</TableCell>}
                      {hasCost && <TableCell className="text-right tabular-nums">{fmtMoney(r.cost, cur)}</TableCell>}
                      {(group === 'theme' || group === 'skill') && <>
                        <TableCell className="text-right tabular-nums">{h ? fmtDec(h) : '—'}</TableCell>
                        <TableCell className="text-right tabular-nums">{h ? fmtDec(spend(r) / h) : '—'}</TableCell>
                      </>}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        ) : <Empty text="No usage recorded on Coworker sessions in this period." />}
        <p className="mt-3 text-xs text-slate-500">Usage is matched to the request that caused it, so themes and skills reconcile with the rest of the dashboard. Hours come from the Value by skill baselines.</p>
      </Panel>

      <Panel title="Heaviest sessions" kpiIds={[55]}
        onExport={() => downloadCsv('coworker-heaviest-sessions.csv', ['Session', 'User', 'Started', 'Requests', 'Usage units', 'Tokens', 'Largest call (tokens)', 'Models'],
          sessions.map(r => [String(r.sid), userName(names, r.uid), String(r.started), num(r.requests), num(r.units), num(r.tokens), num(r.max_tokens), String(r.models ?? '')]))}>
        {sessions.length ? (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow>
                <TableHead>Started</TableHead><TableHead>User</TableHead><TableHead className="text-right">Requests</TableHead>
                <TableHead className="text-right">{hasRate ? 'Credits' : 'Units'}</TableHead><TableHead className="text-right">Tokens</TableHead>
                <TableHead className="text-right">Largest call</TableHead><TableHead>Models</TableHead><TableHead />
              </TableRow></TableHeader>
              <TableBody>
                {sessions.map(r => (
                  <TableRow key={String(r.sid)}>
                    <TableCell className="text-xs">{fmtDateTime(r.started)}</TableCell>
                    <TableCell>{userName(names, r.uid)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtInt(num(r.requests))}</TableCell>
                    <TableCell className="text-right tabular-nums font-medium">{hasRate ? fmtDec((num(r.units) ?? 0) * Number(st!.creditsPerUnit)) : fmtInt(num(r.units))}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtCompact(num(r.tokens))}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtCompact(num(r.max_tokens))}</TableCell>
                    <TableCell className="text-xs text-slate-500">{String(r.models ?? '').split(', ').map(modelLabel).join(', ')}</TableCell>
                    <TableCell><Link to={`/sessions/${String(r.sid)}`} className="text-xs text-sky-700 hover:underline">Open</Link></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : <Empty text="No usage recorded in this period." />}
        <p className="mt-3 text-xs text-slate-500">
          A session with many tokens per request or one very large call usually means a broad query or a long document in context, which is worth a look.
          {unlinked > 0 && ` Another ${fmtInt(unlinked)} usage units (${fmtInt(unlinkedMetered)} metered) were recorded under the Coworker feature without a traced session in this period and are not included above.`}
        </p>
      </Panel>
    </div>
  );
}
