# How the page computes each figure

The template computes everything in the browser from the snapshot, with the same rules as the Coworker Insights app (its TypeScript `lib/` and its Apex post-processing). You never pre-compute these values; this file lets you explain a number, write the delivery summary, or check a result by hand. KPI numbers refer to `kpi-catalogue.md`.

## Contents
- Headline metrics (Value overview)
- Hours returned
- Ease Score and struggle hotspots
- Request themes
- Record changes and fields written
- Read fields
- Follow-through, uplift and outcomes
- Credits and tokens
- Teams, participation and manager roll-up
- Answer quality
- Use-case actuals
- Executive summary sentences

## Headline metrics (Value overview)

From `summary`, `turns`, `ease`, `actions`, `query_totals`, `write_totals`:

| Figure | Formula |
|---|---|
| Active users (1) | `summary.users` |
| Sessions (2) | `summary.sessions`; per active day = sessions ÷ days with ≥ 1 session (`daily`) |
| Returning-user rate (3) | `summary.returning_users ÷ summary.users` |
| Conversation depth (4) | `turns.turns ÷ summary.sessions` |
| Skill runs (5) | `actions[action = use_skill].runs` |
| Skill-assisted rate (6) | `ease.skill_sessions ÷ summary.sessions` |
| Delegation rate (8) | `ease.delegation_sessions ÷ summary.sessions` |
| Read queries (10) | `actions[action = soql].runs`; per session ÷ sessions |
| Wait per answer (19) | `turns.p50_ms`, `p90_ms`, `avg_ms` |
| Action mix (16) | `actions.runs` grouped: Read (soql, open record, list objects/fields), Search (enterprise search), Skill (use/list skills), Delegate (delegate, agent catalog), Write (draft/save/update skill), Utility (everything else) |
| Records created / updated / deleted | Σ `write_totals.changes` where op matches and `status = Completed` |
| Confirmation requests | Σ `write_totals.changes` where status is `Awaiting confirmation` or `Not confirmed` |
| Distinct records changed | Σ `write_totals.records` where `status = Completed` |

Deltas compare with the same figures computed from `previous.sections`: percentages show percentage-point change; counts show % change.

## Hours returned (15, 47, 48)

For every `theme_cube` row (one row = a group of requests with the same theme, user, skill, main object, agent and answered flag):
1. `theme = Conversation only` → 0 minutes. Not answered (`answered = 0`: blocked, or every action failed) → 0 minutes.
2. Otherwise use the first baseline that applies: the **skill** baseline for `skill`, else the **object** baseline for `object`, else the **Default skill** baseline if a skill ran, else the **Default request** baseline.
3. Minutes = (`without − with`) × `turns`. Hours = Σ minutes ÷ 60.

Any Draft baseline in use makes the result provisional. With no baselines at all, hours are unavailable (never 0). The by-skill, by-object and by-theme tables add up exactly to the headline. Hours are capacity returned, not cash.

## Ease Score and struggle hotspots (18, 20)

Ease Score = `(ease.sessions − ease.struggled) ÷ ease.sessions`. A session struggled if any of these happened: abandonment scored TRUE, a blocked-capability reply, an apology/recovery reply, an empty read query (not `COUNT()`), or a repeated identical action (same action and input more than once, utilities excluded). Tone: ≥ 75% good, ≥ 50% warn, below that bad.

Hotspots rank the signals by sessions affected: abandoned (÷ scored sessions), recovery reply, blocked capability, empty read, repeated action, and schema exploration (listing objects or fields; shown but not counted in the Ease Score).

## Request themes (45, 46)

Each request (turn) gets exactly one theme from ordered rules (first match wins): Page building, Skill authoring, Service ops monitoring, Case triage, Pipeline research, Account & contact lookup, Knowledge & search, Delegated to another agent, Data exploration, Org & utility questions, Conversation only (no action). The rules are in `assets/coworker-insights.sql` (`theme_rules`). Themes therefore add up to `turns.turns`. A conversation's "led by" theme is its most frequent theme (ties broken by rule order). Struggle per theme = turns with a failed action, empty read, recovery or blocked reply ÷ turns.

## Record changes and fields written (21–24, 36)

Counts come from `write_summary`, `write_daily` and `write_totals` (exact). Field names come from the newest 300 `write_steps` payloads, parsed the way the app does it:
1. A field map in the request (`fields`, `field_values`, `values`, `record`, `data`), else
2. the `fields` map the agent echoed back for confirmation, else
3. the request's top-level arguments minus identifiers (`record_id`, `object_api_name`, `confirm`, …). For skills, `developer_name/label/description/body` show as `DeveloperName/MasterLabel/Description/Content`.

Deleted records list no fields. Values are never shown. When `options.writePayloads` is false, field detail is unavailable but every count still works.

## Read fields (38)

From the newest `soql_steps` (up to 2,000): each query's top-level `SELECT` items (plain fields, aggregates, subqueries), `WHERE` fields (left side of `= != <> < > <= >= LIKE IN INCLUDES EXCLUDES`), `ORDER BY` and `GROUP BY` fields, counted once per query and object, with how often that query came back empty or failed.

## Follow-through, uplift and outcomes (49, 50, 62)

Inputs: `surfaced` (Case/Opportunity Ids per request) and the `crm` block. For a chosen window W (1, 4, 24, 72 or 168 hours):
- An answer is (record, request). Answers whose record the user cannot see are "not visible"; answers whose window has not closed by `asOf` are excluded ("open window").
- Activity = any `crm.events` row for the record, plus a "Record saved" event at `lastModified` when no other event is within 5 seconds of it.
- **Acted on** = first activity in (t, t + W]. **Control** = any activity in [t − W, t). By the same user = an event by the user who asked.
- Follow-through rate = distinct records acted on ÷ distinct records with a closed window. Uplift = that rate − the control rate.
- Time to first activity buckets: under 15 min, 15–60 min, 1–4 h, 4–24 h, 1–7 days.
- Outcomes: an Opportunity **advanced** if a later stage-history row in (t, t + W] has higher probability than the row in force at t (control: the same test in [t − W, t)); **won** if a won-stage row falls in the window. A Case **closed** if `closedAt` falls in the window (counted only if open when surfaced). **Meetings** = an `Event` in the window. Amounts are each Opportunity's current amount.

The page notes, and so should you: the agent runs as the user, so this is a correlation signal, never attribution.

## Credits and tokens (53–55)

From `usage_cube`: usage units, metered units (`metered = 1`), tokens in/out. Credits = metered units × `settings.creditsPerUnit`; cost = credits × `settings.costPerCredit`. Credits per hour returned = credits (or metered units without a rate card) ÷ hours returned. `usage_feature` rows with `linked = 0` are usage under the Coworker feature without a traced session, shown separately and not in the totals.

## Teams, participation and manager roll-up (51, 52, 60, 61)

- Team of a user = the chosen `userInfo` attribute (role, profile, department, department-or-role, division, title, manager), or a manager-chain level from `directory` (manager's manager, top of the reporting line).
- Adoption = Coworker users in the team ÷ `teamSizes` for that value.
- Agents (52): `agent_users` grouped by agent; kind from `agentInfo` (Employee agent / Service agent / Bot), the Coworker agent itself, or "Platform agent" when undefined. Service agents (used only by agent users) are hidden unless included.
- Participation (60) = people in `eligibility.users` with a session in the period ÷ `eligibility.total`. "Never used" = no row in `user_last_use`.
- Manager roll-up (61): chains are built from `directory` (up to 10 levels). Each manager counts direct and all active reports, people with access below them, and Coworker users, sessions and hours below them.

## Answer quality (56–59)

From `quality_cube`: raw-ID reply rate = `id_turns ÷ turns` (warn ≥ 3%, bad ≥ 10%); partial answers = `partial_turns ÷ turns` (row limit hit or a "first N" reply; warn ≥ 10%, bad ≥ 25%). Confirmation rounds (59) from `confirm_rounds`: prompts per completed change and extra user turns between the first attempt and the first completed write. Feedback (56): ratings are "up" when the type reads like good/up/positive/like/helpful/1/true, "down" for bad/down/negative/dislike/unhelpful/0/−1/false.

## Use-case actuals (63)

Per use case (theme, optional skill): Hours returned (hours rule above on matching `theme_cube` rows), Requests (Σ turns), Active users (distinct uids), Struggle rate (struggle turns ÷ turns, %, lower is better), Follow-through rate (7-day, per theme), Opportunities advanced / Pipeline advanced / Cases closed / Meetings logged (7-day outcomes per theme). Progress = (actual − baseline) ÷ (target − baseline): ≥ 1 target met, ≥ 0.5 progressing, > 0 behind.

## Executive summary sentences (64)

The page writes them from the figures above: people and sessions (with participation when access is known), the top two themes, hours returned (or that baselines are missing), credits or metered units, Ease Score, and the change in sessions versus the previous period. Attention items: missing or Draft baselines, no rate card, partial answers ≥ 10%, raw IDs ≥ 3%, Ease Score < 50%, people with access who did not use it, zero follow-through, no agreed use cases. Good news: follow-through > 0, opportunities advanced, returning rate ≥ 50%, use cases at target.
