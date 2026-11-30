# Scheduled refresh

Use this when the user asks to refresh an existing Coworker Insights dashboard, or when a scheduled task runs. The goal is a new verified snapshot in the saved file, with nothing else changed.

## Before reading any records

Reuse the setup confirmed earlier. Look for it in the saved `coworker-insights-setup.json` next to the dashboard, or in the conversation:

- Org name and My Domain URL; Salesforce connection to use
- Agent API name (default `SearchAgent`) and display label; data space
- Period rule (for example "last 30 days ending yesterday" or "previous calendar month") and whether to include the previous period
- Number of session timelines (default 12)
- Coworker access names (for participation)
- Where baselines, use cases and the rate card come from (the app's objects, or values the user gave, with their dates)
- Whether write payloads are kept (`options.writePayloads`)
- Follow-through: on or off

If the setup is missing, stop and ask for it. Do not rediscover it on a scheduled run; a silent change of agent, period rule or baselines is worse than a missed refresh.

## Steps

1. Read the current snapshot from the `<script id="workspace-data" type="application/json">` line of the saved `coworker-insights.html`, and keep it as the previous snapshot so you can report changes.
2. Work out the new period from the saved rule, in UTC. Compute `{from}` and `{to}` exactly as in `references/query-guide.md`.
3. Run the quick setup checks in the query guide (agent name present, sessions in the period, usage DMO available). Stop if the agent has no sessions in a period that should have activity; tracing may have been switched off.
4. Through the same Salesforce connection, read-only, run every current-period section, the previous-period set, and the session timelines (`references/query-guide.md`).
5. Run the CRM reads (`references/crm-sources.md`): people and teams, agent catalog, team sizes, access, directory, follow-through. Re-read baselines, use cases and the rate card from the app's objects if that is their saved source. If the user supplied them, reuse the saved values unchanged, and say so in the report.
6. Build the complete snapshot with `sample: false`, the verified `asOf`, and every unavailable section in `errors`.
7. Check it against "Checks before writing" in `references/data-contract.md`. Stop at the first access, permission, freshness or validation failure. Keep the last verified dashboard and report the blocker. Never publish a partial snapshot.
8. Fill a fresh copy of `assets/coworker-insights.html` exactly as in SKILL.md, saved as `coworker-insights.next.html`. Read the data line back. Replace the previous file only when the new one is complete.
9. Report briefly, comparing with the previous snapshot: active users, sessions, Ease Score, hours returned, credits, the biggest struggle hotspot, any new skill or theme in the top five, and anything that became unavailable.

If file edits are not possible in the environment, give the user the validated JSON and tell them to use the page's **Import data** button.

## Scheduling

Ask for frequency and timezone before creating a schedule. Scheduling depends on the Claude environment's own scheduled-tasks feature; the HTML cannot schedule anything itself. A weekly run early on Monday (for example 07:00 local time) for "the last 7 days" or "last 30 days" suits most program owners; a monthly run on the 1st suits an executive readout. Scheduled runs must use the same Salesforce connection, stay read-only, and never send emails or messages.

A prompt the user can paste into a scheduled task:

> Refresh my Coworker Insights dashboard with the coworker-insights skill. Reuse my saved setup and the same Salesforce connection, read-only. Keep my baselines, use cases and rate card as saved unless the Coworker Insights app has newer ones. Stop and tell me if anything is missing instead of publishing a partial snapshot.
