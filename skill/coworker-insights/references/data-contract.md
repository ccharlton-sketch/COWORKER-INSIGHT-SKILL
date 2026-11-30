# Coworker Insights data contract

The dashboard renders one JSON snapshot. `assets/sample-data.json` is the canonical example (fictional). The page checks the snapshot against the rules below when it opens and when a file is imported, and names the first failing field. Every number on the page is computed in the browser from these inputs, using the same rules as the Coworker Insights app.

The snapshot mirrors what the app's own backend returns. Data Cloud section rows go in exactly as the query returned them, keyed by the column aliases in `assets/queries/<section>.sql`. CRM reads are added as small blocks. Do not rename columns, pre-compute KPIs or "clean up" values: the page normalizes Data Cloud formats itself (numbers as numbers or numeric strings, timestamps as `YYYY-MM-DD HH:MM:SS.mmm UTC` or ISO 8601, HTML-entity-encoded payloads).

## Contents
- Snapshot header
- Sections: required list and the unavailable-is-not-zero rule
- Previous period
- Session details
- People and teams
- Follow-through (`crm`)
- Value inputs: baselines, use cases, settings
- Options
- Size limits
- Section columns (one table per section)
- Checks before writing
- Reconciliation checklist

## Snapshot header

| Field | Type | Rule |
|---|---|---|
| `sample` | boolean | `false` for any real snapshot. `true` shows a "Sample data" badge. |
| `owner` | text | Display name of the person the dashboard was built for. |
| `role` | text | Their role, e.g. "Agentforce program owner". |
| `org.name` | text | Org or company name shown in the header. |
| `org.url` | text (may be empty) | The org's My Domain URL (`https://….my.salesforce.com`) for record links. Empty hides links. Never a proxy URL. |
| `agent.apiName` | text | The Coworker agent API name used as `{agent}` in every query (default `SearchAgent`). |
| `agent.label` | text | Display name, e.g. "Coworker". |
| `dataSpace` | text | Data Cloud data space queried (default `default`). |
| `asOf` | `YYYY-MM-DDTHH:MM` | When the data was read. Always shown; never label the page "Live". |
| `timezone` | text | Timezone of `asOf`. Data Cloud timestamps are UTC; the page shows them as UTC. |
| `period.from`, `period.to` | `YYYY-MM-DD` | Inclusive UTC dates. The queries use `{from}` = `from 00:00:00` and `{to}` = the day after `to`, `00:00:00` (exclusive). `to` ≥ `from`. |
| `period.label` | text | e.g. "Last 90 days". |

## Sections

`sections` is an object keyed by section name. Each value is the list of rows the query returned (possibly empty). **Every section in the list below must be present in `sections` or have an entry in `errors`.** A section that failed, was skipped or doesn't apply to this org (for example generative AI usage or feedback DMOs that are not provisioned) goes in `errors` as `{ "<section>": "<reason>" }`, and the page then shows those tiles as unavailable. Never substitute an empty list or zeros for a section you could not read: an empty list means "read successfully, nothing happened".

Required sections (56):

`summary`, `turns`, `daily`, `users`, `surfaces`, `actions`, `ease`, `skills`, `skill_authoring`, `skill_struggle`, `delegations`, `objects`, `query_totals`, `top_queries`, `requests`, `sessions`, `sessions_count`, `write_summary`, `write_daily`, `write_steps`, `object_360`, `user_scorecard`, `user_skills`, `user_objects`, `user_daily`, `skill_scorecard`, `skill_weekly`, `skill_objects`, `heatmap`, `latency`, `paths`, `transitions`, `failures`, `query_templates`, `soql_steps`, `slow_queries`, `problem_queries`, `outputs`, `reply_stats`, `wait_breakdown`, `write_totals`, `themes`, `theme_cube`, `theme_weekly`, `surfaced`, `surfaced_meta`, `agent_users`, `usage_cube`, `usage_daily`, `usage_sessions`, `usage_feature`, `feedback`, `quality_cube`, `quality_examples`, `confirm_rounds`, `user_last_use`.

Not part of the snapshot: `change_page`, `change_page_count` (the change log is built from `write_steps`), `transcript` and `search_hits` (conversation text is never embedded; see Options), and `session_info`, `timeline`, `timeline_turns` (they go in `sessionDetails`).

`errors` may also hold non-section keys for CRM reads: `userInfo`, `agentInfo`, `teamSizes`, `eligibility`, `hierarchy`, `followup`, `baselines`, `useCases`, `settings`.

## Previous period

`previous` powers period-over-period comparison (KPI 27) and the Executive summary trend. It is `null` when the period is "All time", otherwise:

| Field | Rule |
|---|---|
| `previous.from`, `previous.to` | The same number of days immediately before `period.from`. |
| `previous.sections` | `summary`, `turns`, `ease`, `actions`, `query_totals`, `write_totals`, `theme_cube` (required), and `usage_cube` (optional), run with the previous period's `{from}`/`{to}`. Same columns as the current sections. A failed one goes in `errors` as `previous.<section>`. |

## Session details

`sessionDetails` is a list (0–25 items, default 12) of drill-downs for the Session explorer (KPIs 34, 36, 42, 44). Pick the most recent sessions that struggled and the most recent smooth ones with several actions, half and half. Each item:

| Field | Rule |
|---|---|
| `sid` | Session id; must appear in `sections.sessions`. |
| `info` | The single row of `session_info.sql` for this sid. |
| `timeline` | Rows of `timeline.sql` for this sid (payload excerpts are 1,500 chars). |
| `turns` | Rows of `timeline_turns.sql` for this sid. |

Run those three queries with `{sid}` set to the session id and the same `{from}`/`{to}`.

## People and teams

| Field | Rule |
|---|---|
| `userNames` | `{ "<005 Id>": "Name" }` for every user Id in the snapshot that resolves to a User. |
| `userInfo` | `{ "<005 Id>": { name, role, profile, department, division, title, manager, managerId, active } }`. Values may be `null`. |
| `agentInfo` | `{ "<agent API name>": { label, kind: "Employee agent"|"Service agent"|"Bot", agentType } }` from `BotDefinition`. |
| `teamSizes` | `{ role|profile|department|division|title: { "<value>": <active standard users> } }`. |
| `eligibility` | `{ access: [names], unmatched: [names], total, capped, errors: [], users: [{ id, name, role, profile, department, division, title, managerId, manager, lastLogin, via: [names] }] }`. |
| `directory` | `{ capped, users: [[Id, Name, ManagerId|null, 1|0 active], …] }`: standard users for manager chains and roll-ups. |

How to read each one: `references/crm-sources.md`. If one can't be read, write `null` for it and add the reason to `errors`.

## Follow-through (`crm`)

`crm` holds what happened on surfaced Cases and Opportunities (KPIs 49, 50, 62, Use-case KPIs). The page computes rates, uplift, time to action and outcomes for any window from 1 to 168 hours.

| Field | Rule |
|---|---|
| `crm.records` | `[{ id, obj: "Case"|"Opportunity", label, status, closed, closedAt, lastModified, lastModifiedBy, amount, won }]` for the surfaced Ids the user can see. |
| `crm.events` | `[{ rid, t, uid, kind, detail }]`. `kind` is one of `Field changed`, `Comment added`, `Email sent`, `Stage, amount or close date updated`, `Activity logged`, `Meeting logged`, `Feed post`. `t` is UTC ISO 8601. Cover 168 hours before the first and after the last surfaced time. |
| `crm.stages` | `[{ rid, t, prob, stage }]`: Opportunity stage history up to 168 hours after the last surfaced time. |
| `crm.wonStages` | Won stage API names and labels. |
| `crm.unavailable` | Names of sources that could not be read (for example `Case history`). |
| `crm.capped` | Names of sources that hit the 10,000-row limit. |

`crm` is `null` (with `errors.followup`) only when the follow-through reads were not attempted.

## Value inputs

| Field | Rule |
|---|---|
| `baselines` | `[{ kind: "Skill"|"Object"|"Default", target, without, with, source, status: "Draft"|"Approved", approvedBy, approvedOn, note }]`. `without` > 0 and `with` ≥ 0 minutes, both ≤ 1,440. `Default` targets are `skill` or `request`. Unique `kind:target` (case-insensitive). Empty list = no baselines (hours show as unavailable). |
| `useCases` | `[{ name, theme, skill, owner, measure, baseline, target, targetDate, status, agreedBy, agreedOn, notes }]`. `measure` is one of `Hours returned`, `Requests`, `Active users`, `Follow-through rate`, `Opportunities advanced`, `Pipeline advanced`, `Cases closed`, `Meetings logged`, `Struggle rate`. `status` is `Proposed`, `Agreed` or `Retired`. Rates are percentages (0–100). |
| `settings` | `{ creditsPerUnit: number|null, costPerCredit: number|null, currency: ISO 4217 }`. `null` rates mean credits and cost are not estimated. |

Baselines, use cases and the rate card are business decisions. Take them from the org's Coworker Insights app objects or from the user. Never invent them.

## Options

| Field | Rule |
|---|---|
| `options.contentAccess` | Always `false` in a snapshot. Reply text (`transcript`) and search snippets are never embedded; the Session explorer shows actions and inferred requests instead. |
| `options.writePayloads` | `true` when `write_steps` keeps its `inp`/`outp` excerpts (needed for field-level change detail, KPIs 22–23). `false` when the user chose to blank them; write `""` for both, and the page then shows changes without field names. |
| `options.followUpWindows` | `[1, 4, 24, 72, 168]`. |

## Size limits

The whole snapshot should stay under 8 MB of compact JSON. The query caps keep it there: `theme_cube`, `usage_cube`, `quality_cube` and `surfaced` ≤ 5,000 rows each, `soql_steps` ≤ 2,000, `write_steps` ≤ 300, `sessions` ≤ 500, `sessionDetails` ≤ 25, `crm.events` ≤ 80,000. If a large org exceeds the limit, shorten the period rather than dropping rows from a section, and say so in the validation report.

## Section columns

Types: **text** = string (may be `null` where the query can return no match); **number** = finite number or numeric string (Data Cloud returns DECIMAL as a string such as `"3609.857143"`); **timestamp** = `YYYY-MM-DD HH:MM:SS.mmm UTC` (Data Cloud) or ISO 8601; **date** = `YYYY-MM-DD`. Every row of a section must have every column listed (value may be `null`).

### `summary` — KPIs 1–3

1 row. Sessions, distinct users, returning users (active on 2+ days), first and last session. Query: `assets/queries/summary.sql`.

| Column | Type |
|---|---|
| `sessions` | number |
| `users` | number |
| `returning_users` | number |
| `first_session` | timestamp |
| `last_session` | timestamp |

### `turns` — KPI 19

1 row. Requests (TURN interactions) and turn duration avg/p50/p90 in ms. Query: `assets/queries/turns.sql`.

| Column | Type |
|---|---|
| `turns` | number |
| `avg_ms` | number |
| `p50_ms` | number |
| `p90_ms` | number |

### `daily` — KPI 2

Sessions and users per UTC day. Query: `assets/queries/daily.sql`.

| Column | Type |
|---|---|
| `day` | timestamp |
| `sessions` | number |
| `users` | number |

### `users` — KPI 1

Top 50 users by sessions. Query: `assets/queries/users.sql`.

| Column | Type |
|---|---|
| `uid` | text |
| `sessions` | number |
| `active_days` | number |
| `last_seen` | timestamp |

### `surfaces` — KPI 4

Sessions per channel/surface (`NOT_SET` when not recorded). Query: `assets/queries/surfaces.sql`.

| Column | Type |
|---|---|
| `surface` | text |
| `sessions` | number |

### `actions` — KPIs 16–17

Every action name with runs, sessions, avg ms, confirmations, errors, failures. Query: `assets/queries/actions.sql`.

| Column | Type |
|---|---|
| `action` | text |
| `runs` | number |
| `sessions` | number |
| `avg_ms` | number |
| `needs_confirmation` | number |
| `errors` | number |
| `failed` | number |

### `ease` — KPIs 18, 20

1 row. Struggle signals and session mix (the Ease Score inputs). Query: `assets/queries/ease.sql`.

| Column | Type |
|---|---|
| `sessions` | number |
| `struggled` | number |
| `abandoned` | number |
| `ab_scored` | number |
| `avg_deflection` | number |
| `blocked` | number |
| `recovery_sessions` | number |
| `recovery_msgs` | number |
| `zero_q_sessions` | number |
| `zero_q` | number |
| `retry_sessions` | number |
| `retries` | number |
| `schema_sessions` | number |
| `schema_calls` | number |
| `one_turn_sessions` | number |
| `skill_sessions` | number |
| `delegation_sessions` | number |
| `query_sessions` | number |
| `search_sessions` | number |
| `write_sessions` | number |
| `turns` | number |
| `failed_actions` | number |
| `failed_action_sessions` | number |

### `skills` — KPIs 5, 6

Top 25 skills by runs. Query: `assets/queries/skills.sql`.

| Column | Type |
|---|---|
| `skill` | text |
| `label` | text |
| `runs` | number |
| `sessions` | number |
| `users` | number |
| `avg_ms` | number |

### `skill_authoring` — KPI 7

Skill drafts, saves and updates with confirmations, errors and error message. Query: `assets/queries/skill_authoring.sql`.

| Column | Type |
|---|---|
| `action` | text |
| `skill` | text |
| `runs` | number |
| `needs_confirmation` | number |
| `errors` | number |
| `error_message` | text |

### `skill_struggle` — KPI 20

Struggle in sessions that ran each skill (top 25). Query: `assets/queries/skill_struggle.sql`.

| Column | Type |
|---|---|
| `skill` | text |
| `sessions` | number |
| `struggled` | number |
| `abandoned` | number |
| `recovery` | number |
| `retries` | number |

### `delegations` — KPIs 8, 9

Delegations per target agent with follow-ups and a sample request. Query: `assets/queries/delegations.sql`.

| Column | Type |
|---|---|
| `agent` | text |
| `runs` | number |
| `sessions` | number |
| `followups` | number |
| `avg_ms` | number |
| `sample_request` | text |

### `objects` — KPI 11

Read queries per object in the FROM clause (top 25). Query: `assets/queries/objects.sql`.

| Column | Type |
|---|---|
| `object` | text |
| `queries` | number |
| `sessions` | number |
| `zero_results` | number |
| `records` | number |
| `count_queries` | number |
| `avg_ms` | number |

### `query_totals` — KPIs 10, 12, 13

1 row. Read queries, sessions, empty results, rows returned, COUNT() queries, distinct queries. Query: `assets/queries/query_totals.sql`.

| Column | Type |
|---|---|
| `queries` | number |
| `sessions` | number |
| `zero_results` | number |
| `records` | number |
| `count_queries` | number |
| `distinct_queries` | number |

### `top_queries` — KPI 37

Top 15 exact query texts. Query: `assets/queries/top_queries.sql`.

| Column | Type |
|---|---|
| `query_text` | text |
| `runs` | number |
| `sessions` | number |
| `zero_results` | number |

### `requests` — KPI 14

Top 30 requests: skills run, enterprise searches, delegation requests, record lookups. Query: `assets/queries/requests.sql`.

| Column | Type |
|---|---|
| `kind` | text |
| `request` | text |
| `runs` | number |
| `sessions` | number |

### `sessions` — KPI 34

Newest sessions (default 200, max 500) with per-session counts and struggle flags. Run with `{limit}` = 200, `{offset}` = 0. Query: `assets/queries/sessions.sql`.

| Column | Type |
|---|---|
| `sid` | text |
| `started` | timestamp |
| `channel` | text |
| `uid` | text |
| `turns` | number |
| `actions` | number |
| `queries` | number |
| `zero_q` | number |
| `schema_calls` | number |
| `skills` | number |
| `delegations` | number |
| `searches` | number |
| `writes` | number |
| `writes_ok` | number |
| `failed_actions` | number |
| `abandoned` | number |
| `ab_scored` | number |
| `deflection` | number |
| `blocked` | number |
| `recovery` | number |
| `retries` | number |
| `struggled` | number |

### `sessions_count` — KPI 34

1 row. Session counts behind the explorer filters. Query: `assets/queries/sessions_count.sql`.

| Column | Type |
|---|---|
| `n_all` | number |
| `n_struggled` | number |
| `n_smooth` | number |
| `n_skill` | number |
| `n_delegated` | number |
| `n_changed` | number |
| `n_failed` | number |

### `write_summary` — KPI 21

Write actions grouped by operation, outcome, object, action and user. Query: `assets/queries/write_summary.sql`.

| Column | Type |
|---|---|
| `op` | text |
| `status` | text |
| `object` | text |
| `action` | text |
| `uid` | text |
| `changes` | number |
| `sessions` | number |
| `records` | number |
| `last_change` | timestamp |

### `write_daily` — KPI 21

Write actions per day, operation and outcome. Query: `assets/queries/write_daily.sql`.

| Column | Type |
|---|---|
| `day` | timestamp |
| `op` | text |
| `status` | text |
| `changes` | number |

### `write_steps` — KPIs 22, 23, 36

Newest 300 write actions with payload excerpts (2,500 chars). The page reads changed field names from them and never displays values. Query: `assets/queries/write_steps.sql`.

| Column | Type |
|---|---|
| `sid` | text |
| `uid` | text |
| `t` | timestamp |
| `name` | text |
| `op` | text |
| `status` | text |
| `object` | text |
| `record_id` | text |
| `target` | text |
| `inp` | text |
| `outp` | text |

### `object_360` — KPI 24

Per object: reads, empty reads, rows read, records created/updated/deleted, failed writes, opens. Query: `assets/queries/object_360.sql`.

| Column | Type |
|---|---|
| `object` | text |
| `reads` | number |
| `empty_reads` | number |
| `rows_read` | number |
| `created` | number |
| `updated` | number |
| `deleted` | number |
| `failed_writes` | number |
| `write_actions` | number |
| `opened` | number |
| `sessions` | number |

### `user_scorecard` — KPIs 25, 28, 51

Per user (top 100): sessions, days, turns, actions, skills, reads, delegations, writes, struggle, wait. Query: `assets/queries/user_scorecard.sql`.

| Column | Type |
|---|---|
| `uid` | text |
| `sessions` | number |
| `active_days` | number |
| `first_seen` | timestamp |
| `last_seen` | timestamp |
| `turns` | number |
| `actions` | number |
| `queries` | number |
| `zero_q` | number |
| `schema_calls` | number |
| `skill_runs` | number |
| `skill_sessions` | number |
| `delegations` | number |
| `delegation_sessions` | number |
| `searches` | number |
| `writes` | number |
| `struggled` | number |
| `abandoned` | number |
| `ab_scored` | number |
| `blocked` | number |
| `recovery` | number |
| `retries` | number |
| `avg_turn_ms` | number |
| `p50_turn_ms` | number |
| `p90_turn_ms` | number |

### `user_skills` — KPI 25

Skill runs per user. Query: `assets/queries/user_skills.sql`.

| Column | Type |
|---|---|
| `uid` | text |
| `skill` | text |
| `runs` | number |

### `user_objects` — KPI 25

Read queries per user and object. Query: `assets/queries/user_objects.sql`.

| Column | Type |
|---|---|
| `uid` | text |
| `object` | text |
| `queries` | number |

### `user_daily` — KPI 25

Sessions per user per day. Query: `assets/queries/user_daily.sql`.

| Column | Type |
|---|---|
| `uid` | text |
| `day` | timestamp |
| `sessions` | number |

### `skill_scorecard` — KPI 26

Per skill (top 50): runs, run time, errors, sessions, users, struggle, reads. Query: `assets/queries/skill_scorecard.sql`.

| Column | Type |
|---|---|
| `skill` | text |
| `label` | text |
| `runs` | number |
| `avg_ms` | number |
| `p50_ms` | number |
| `p90_ms` | number |
| `errors` | number |
| `first_run` | timestamp |
| `last_run` | timestamp |
| `active_days` | number |
| `sessions` | number |
| `users` | number |
| `struggled` | number |
| `abandoned` | number |
| `ab_scored` | number |
| `recovery` | number |
| `blocked` | number |
| `retries` | number |
| `queries` | number |
| `zero_q` | number |
| `turns` | number |
| `delegations` | number |
| `schema_calls` | number |

### `skill_weekly` — KPIs 26, 30

Skill runs and users per week. Query: `assets/queries/skill_weekly.sql`.

| Column | Type |
|---|---|
| `week` | timestamp |
| `skill` | text |
| `runs` | number |
| `users` | number |

### `skill_objects` — KPI 26

Read queries per skill session and object. Query: `assets/queries/skill_objects.sql`.

| Column | Type |
|---|---|
| `skill` | text |
| `object` | text |
| `queries` | number |
| `zero_results` | number |

### `heatmap` — KPI 29

Sessions by ISO weekday (1 = Monday) and UTC hour. Query: `assets/queries/heatmap.sql`.

| Column | Type |
|---|---|
| `dow` | number |
| `hr` | number |
| `sessions` | number |

### `latency` — KPI 32

Per action: runs, avg/p50/p90/max ms, total ms, errors. Query: `assets/queries/latency.sql`.

| Column | Type |
|---|---|
| `action` | text |
| `runs` | number |
| `avg_ms` | number |
| `p50_ms` | number |
| `p90_ms` | number |
| `max_ms` | number |
| `total_ms` | number |
| `errors` | number |

### `paths` — KPI 33

First three distinct actions per session (top 15) with struggled sessions. Query: `assets/queries/paths.sql`.

| Column | Type |
|---|---|
| `a1` | text |
| `a2` | text |
| `a3` | text |
| `sessions` | number |
| `struggled` | number |

### `transitions` — KPI 33

Most frequent action-to-action steps (top 25). Query: `assets/queries/transitions.sql`.

| Column | Type |
|---|---|
| `from_action` | text |
| `to_action` | text |
| `times` | number |
| `sessions` | number |

### `failures` — KPI 31

Failed actions by action, error code and plain-language reason. Query: `assets/queries/failures.sql`.

| Column | Type |
|---|---|
| `action` | text |
| `error_code` | text |
| `reason` | text |
| `failures` | number |
| `sessions` | number |
| `last_seen` | timestamp |

### `query_templates` — KPI 37

Read queries grouped into templates (literals → ?), top 60. Query: `assets/queries/query_templates.sql`.

| Column | Type |
|---|---|
| `tpl` | text |
| `object` | text |
| `runs` | number |
| `sessions` | number |
| `users` | number |
| `variants` | number |
| `zero_results` | number |
| `failed` | number |
| `avg_rows` | number |
| `avg_ms` | number |
| `p90_ms` | number |
| `last_run` | timestamp |
| `example` | text |

### `soql_steps` — KPI 38

Newest 2,000 read queries (query text, failed, empty). The page parses the fields used per clause. Query: `assets/queries/soql_steps.sql`.

| Column | Type |
|---|---|
| `sid` | text |
| `t` | timestamp |
| `ms` | number |
| `q` | text |
| `failed` | number |
| `zero` | number |

### `slow_queries` — KPI 39

The 12 slowest read queries. Query: `assets/queries/slow_queries.sql`.

| Column | Type |
|---|---|
| `sid` | text |
| `t` | timestamp |
| `ms` | number |
| `q` | text |
| `object` | text |
| `rows_returned` | text |

### `problem_queries` — KPI 39

Newest 80 empty or failed read queries with error code and reason. Query: `assets/queries/problem_queries.sql`.

| Column | Type |
|---|---|
| `sid` | text |
| `t` | timestamp |
| `ms` | number |
| `q` | text |
| `object` | text |
| `problem` | text |
| `error_code` | text |
| `reason` | text |

### `outputs` — KPI 43

Replies with tables or links and action outputs (Quick Pages and similar). Query: `assets/queries/outputs.sql`.

| Column | Type |
|---|---|
| `kind` | text |
| `outputs` | number |
| `sessions` | number |

### `reply_stats` — KPI 43

1 row. Reply count and length. Query: `assets/queries/reply_stats.sql`.

| Column | Type |
|---|---|
| `replies` | number |
| `avg_chars` | number |
| `p50_chars` | number |
| `last_reply` | timestamp |

### `wait_breakdown` — KPI 41

1 row. Turn time split into time in actions and the rest. Query: `assets/queries/wait_breakdown.sql`.

| Column | Type |
|---|---|
| `turns` | number |
| `turn_ms` | number |
| `action_ms` | number |
| `no_action_turns` | number |
| `p50_reasoning_ms` | number |
| `p50_action_ms` | number |

### `write_totals` — KPIs 21, 24

Write actions by operation, outcome and scope (`data` or `config`). Query: `assets/queries/write_totals.sql`.

| Column | Type |
|---|---|
| `op` | text |
| `status` | text |
| `scope` | text |
| `changes` | number |
| `records` | number |
| `sessions` | number |

### `themes` — KPIs 45, 46

Requests per theme with answered, struggle, primary sessions. Query: `assets/queries/themes.sql`.

| Column | Type |
|---|---|
| `theme` | text |
| `prio` | number |
| `turns` | number |
| `sessions` | number |
| `users` | number |
| `answered` | number |
| `failed_turns` | number |
| `zero_turns` | number |
| `recovery_turns` | number |
| `blocked_turns` | number |
| `struggle_turns` | number |
| `actions` | number |
| `avg_ms` | number |
| `p50_ms` | number |
| `first_seen` | timestamp |
| `last_seen` | timestamp |
| `example_sid` | text |
| `primary_sessions` | number |

### `theme_cube` — KPIs 15, 45, 47, 48, 51, 63

Exact per-request counts by theme, user, skill, main object, agent and answered (max 5,000 rows). Drives hours returned. Query: `assets/queries/theme_cube.sql`.

| Column | Type |
|---|---|
| `theme` | text |
| `prio` | number |
| `uid` | text |
| `skill` | text |
| `object` | text |
| `agent` | text |
| `answered` | number |
| `turns` | number |
| `sessions` | number |
| `struggle_turns` | number |

### `theme_weekly` — KPI 46

Requests per theme per week. Query: `assets/queries/theme_weekly.sql`.

| Column | Type |
|---|---|
| `week` | timestamp |
| `theme` | text |
| `turns` | number |
| `sessions` | number |

### `surfaced` — KPIs 49, 50, 62

Case (500) and Opportunity (006) Ids Coworker returned or opened, one row per record per request (max 5,000). Query: `assets/queries/surfaced.sql`.

| Column | Type |
|---|---|
| `rid` | text |
| `sid` | text |
| `iid` | text |
| `t` | timestamp |
| `uid` | text |
| `theme` | text |
| `skill` | text |
| `mentions` | number |

### `surfaced_meta` — KPI 49

1 row. Result steps, results the trace store shortened, results over the 100-Id parse cap. Query: `assets/queries/surfaced_meta.sql`.

| Column | Type |
|---|---|
| `result_steps` | number |
| `truncated_results` | number |
| `over_cap_results` | number |

### `agent_users` — KPI 52

Every agent with an internal user in the period, per agent and user. Ignores the Coworker scope. Query: `assets/queries/agent_users.sql`.

| Column | Type |
|---|---|
| `agent` | text |
| `uid` | text |
| `sessions` | number |
| `turns` | number |
| `active_days` | number |
| `last_seen` | timestamp |
| `actions` | number |
| `failed_actions` | number |

### `usage_cube` — KPIs 53–55

Generative AI usage on Coworker sessions by user, theme, skill, object, model, usage type, metered, billable. Query: `assets/queries/usage_cube.sql`.

| Column | Type |
|---|---|
| `uid` | text |
| `theme` | text |
| `skill` | text |
| `object` | text |
| `model` | text |
| `utype` | text |
| `metered` | number |
| `billable` | number |
| `events` | number |
| `requests` | number |
| `sessions` | number |
| `tokens_in` | number |
| `tokens_out` | number |
| `tokens` | number |
| `units` | number |

### `usage_daily` — KPI 53

Usage units, metered units, tokens per day. Query: `assets/queries/usage_daily.sql`.

| Column | Type |
|---|---|
| `day` | date |
| `units` | number |
| `metered_units` | number |
| `tokens` | number |
| `sessions` | number |

### `usage_sessions` — KPI 55

The 25 heaviest sessions by metered units. Query: `assets/queries/usage_sessions.sql`.

| Column | Type |
|---|---|
| `sid` | text |
| `uid` | text |
| `started` | timestamp |
| `events` | number |
| `requests` | number |
| `units` | number |
| `tokens` | number |
| `max_tokens` | number |
| `models` | text |

### `usage_feature` — KPI 53

All usage under the Coworker feature, linked or not to a traced session. Query: `assets/queries/usage_feature.sql`.

| Column | Type |
|---|---|
| `feature` | text |
| `linked` | number |
| `metered` | number |
| `skip_reason` | text |
| `events` | number |
| `units` | number |
| `tokens` | number |
| `users` | number |

### `feedback` — KPI 56

Thumbs ratings per source, feature, rating, user and day. No comment text. Query: `assets/queries/feedback.sql`.

| Column | Type |
|---|---|
| `src` | text |
| `feature` | text |
| `ftype` | text |
| `uid` | text |
| `day` | date |
| `n` | number |
| `with_comment` | number |

### `quality_cube` — KPIs 57–59

Per theme, skill, object and user: raw-Id replies, JSON replies, capped and partial results, confirmations, writes. Query: `assets/queries/quality_cube.sql`.

| Column | Type |
|---|---|
| `theme` | text |
| `skill` | text |
| `object` | text |
| `uid` | text |
| `turns` | number |
| `replies` | number |
| `id_turns` | number |
| `json_turns` | number |
| `read_turns` | number |
| `capped_turns` | number |
| `partial_turns` | number |
| `partial_reply_turns` | number |
| `read_results` | number |
| `capped_results` | number |
| `stored_shortened` | number |
| `confirmations` | number |
| `write_turns` | number |

### `quality_examples` — KPIs 57, 58

Newest 100 requests with a quality flag (no text). Query: `assets/queries/quality_examples.sql`.

| Column | Type |
|---|---|
| `sid` | text |
| `iid` | text |
| `t` | timestamp |
| `uid` | text |
| `theme` | text |
| `skill` | text |
| `object` | text |
| `id_reply` | number |
| `capped` | number |
| `partial_reply` | number |
| `confirmations` | number |

### `confirm_rounds` — KPI 59

Per session and object: write attempts, confirmations, completed, failed, turns to done. Query: `assets/queries/confirm_rounds.sql`.

| Column | Type |
|---|---|
| `sid` | text |
| `uid` | text |
| `object` | text |
| `attempts` | number |
| `confirmations` | number |
| `completed` | number |
| `failed` | number |
| `first_t` | timestamp |
| `done_t` | timestamp |
| `turns_to_done` | number |

### `user_last_use` — KPI 60

Last Coworker session per user, all time. Query: `assets/queries/user_last_use.sql`.

| Column | Type |
|---|---|
| `uid` | text |
| `last_use` | timestamp |
| `sessions_all` | number |

### Session detail rows

`sessionDetails[].info` has the `sessions` columns plus `ended` (timestamp). `sessionDetails[].timeline` columns: `iid`, `t`, `name`, `ms`, `skill`, `object`, `rows_returned`, `agent`, `failed`, `error_code`, `needs_confirmation`, `inp`, `outp`. `sessionDetails[].turns` columns: `iid`, `started`, `ms`, `kind`.

## Checks before writing

Run through every item before filling the template. These are the page's own rules: a snapshot that breaks an error-level rule shows an error banner instead of the dashboard.

Errors (must fix):
- The snapshot is a JSON object with `sample` (boolean), and non-empty text `owner`, `role`, `org.name`, `agent.apiName`, `agent.label`.
- `asOf` matches `YYYY-MM-DDTHH:MM`. `period.from` and `period.to` are real dates and `to` ≥ `from`.
- `sections` is an object. Every required section is either a list in `sections` or a key in `errors` (not both missing). Every row is an object with every column listed for that section.
- `summary`, `turns`, `ease`, `query_totals`, `sessions_count`, `reply_stats`, `wait_breakdown` and `surfaced_meta` have at most one row.
- Row caps: `theme_cube`, `usage_cube`, `quality_cube`, `surfaced`, `confirm_rounds` ≤ 5,000; `soql_steps` ≤ 2,000; `write_steps` ≤ 300; `sessions` ≤ 500; `users` ≤ 50; `user_scorecard` ≤ 100.
- Number columns hold a finite number, a numeric string or `null`, never `true`/`false` or other text.
- `sessions[].sid` values are unique. Every `sessionDetails[].sid` appears in `sections.sessions`, and `sessionDetails` has at most 25 items.
- `previous` is `null` or has `from` ≤ `to` < `period.from` and the required previous sections (each a list or an `errors` key `previous.<section>`).
- `baselines[]`: `kind` is `Skill`, `Object` or `Default`; `without` is a number from 0 to 1,440 exclusive of 0; `with` from 0 to 1,440; `status` is `Draft` or `Approved`; `kind:target` is unique.
- `useCases[]`: `measure` and `status` use the listed values.
- `settings.currency` is a three-letter ISO 4217 code; `creditsPerUnit` and `costPerCredit` are `null` or numbers ≥ 0.
- `crm` is `null` or an object whose `records`, `events`, `stages`, `wonStages`, `unavailable` and `capped` are lists. Every `crm.records[].obj` is `Case` or `Opportunity`.
- `options.contentAccess` is `false`.

Warnings (investigate; publish only if genuinely right):
- `summary.sessions` differs from `ease.sessions` or from `sessions_count.n_all` (they come from the same session set).
- `turns.turns` differs from the sum of `theme_cube.turns` (every request has exactly one theme). A difference usually means `theme_cube` hit its 5,000-row cap.
- `summary.last_session` is after `asOf`, or `summary.first_session` is before `period.from`.
- `userNames` is missing for more than 10% of the user Ids in `user_scorecard`.
- `surfaced` has rows but `crm.records` is empty and `crm.unavailable` is empty.
- A baseline is Draft (hours are labelled provisional — expected, but tell the user).

## Reconciliation checklist

Resolve every error above, then check and record in the validation report:
- Sessions: `summary.sessions` = `ease.sessions` = `sessions_count.n_all`.
- Requests: `turns.turns` = Σ `theme_cube.turns` (or note the cap).
- Read queries: `query_totals.queries` = the `runs` of action `soql` in `actions`.
- Changes: Σ `write_totals.changes` = Σ `write_summary.changes` (unless `write_summary` hit 500 rows).
- Agent API name and data space used, and the exact `{from}`/`{to}` timestamps.
- Sections in `errors`, with the reason each one could not be read.
- CRM sources unavailable or capped, and records not visible to the user.
- Baselines: count, how many Approved, and their source (app objects or the user).
- Rate card: from the app's settings, from the user, or not set.
- Whether write payloads were kept (`options.writePayloads`).
