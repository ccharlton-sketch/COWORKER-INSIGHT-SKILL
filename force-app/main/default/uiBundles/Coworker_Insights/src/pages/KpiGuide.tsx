import { Link } from 'react-router';
import { KPIS } from '@/lib/kpis';
import { PageHeader } from '@/components/insights/kit';

export default function KpiGuide() {
  const groups = [...new Set(KPIS.map(k => k.group))];
  return (
    <div className="space-y-6">
      <PageHeader title="KPI guide" subtitle="The 44 Coworker KPIs: the question each answers and exactly how it is measured." />
      {groups.map(g => (
        <section key={g}>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">{g}</h3>
          <div className="grid gap-3 md:grid-cols-2">
            {KPIS.filter(k => k.group === g).map(k => (
              <Link key={k.id} to={k.page} className="block rounded-xl border border-slate-200 bg-white p-4 shadow-sm hover:border-sky-300">
                <div className="flex items-center gap-2">
                  <span className="rounded bg-sky-50 px-1.5 py-0.5 text-xs font-semibold text-sky-700">{k.id}</span>
                  <span className="font-semibold text-slate-900">{k.name}</span>
                </div>
                <div className="mt-1 text-sm italic text-slate-500">{k.question}</div>
                <p className="mt-2 text-sm text-slate-700">{k.definition}</p>
              </Link>
            ))}
          </div>
        </section>
      ))}
      <div className="rounded-lg border border-slate-200 bg-white p-4 text-xs text-slate-500">
        Source: Data Cloud Agentforce Session Trace Data Model (sessions, participants, interactions, steps, messages and
        Agentforce Insights scores) for the Coworker agent. Unknown values are shown as unavailable, never as zero. Rates on small
        samples are directional.
      </div>
    </div>
  );
}
