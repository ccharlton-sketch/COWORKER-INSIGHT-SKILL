/** Plain-language version of the theme_rules CASE in the CoworkerInsightsSql static resource (same order: first match wins). */
export const THEME_RULES: { theme: string; rule: string }[] = [
  { theme: 'Page building', rule: 'Delegated to a page agent (Pages Creator, Quick Pages) or ran a page action.' },
  { theme: 'Skill authoring', rule: 'Drafted, saved or updated a Coworker skill.' },
  { theme: 'Service ops monitoring', rule: 'Ran a wallboard / service-ops / queue skill, or read Omni-Channel objects (AgentWork, presence, queues, service resources).' },
  { theme: 'Case triage', rule: 'Ran a case skill, or read Cases, milestones, case comments, emails, entitlements or work orders.' },
  { theme: 'Pipeline research', rule: 'Ran a pipeline / opportunity / forecast / quote skill, or read Opportunities, Leads, Quotes, Campaigns or forecasts.' },
  { theme: 'Account & contact lookup', rule: 'Read Accounts or Contacts (and nothing that matched above).' },
  { theme: 'Knowledge & search', rule: 'Ran an enterprise search or read Knowledge.' },
  { theme: 'Delegated to another agent', rule: 'Handed the request to another agent not matched above.' },
  { theme: 'Data exploration', rule: 'Read other objects or explored objects and fields.' },
  { theme: 'Org & utility questions', rule: 'Only org, user, date or skill-catalogue utilities.' },
  { theme: 'Conversation only', rule: 'Answered without running any action (greetings, follow-ups, clarifications).' },
];

export const THEME_ORDER = THEME_RULES.map(t => t.theme);

export function themeRank(theme: string) {
  const i = THEME_ORDER.indexOf(theme);
  return i < 0 ? 99 : i;
}
