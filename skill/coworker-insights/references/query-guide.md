# Query guide: reading Coworker data from Data Cloud

Every Data Cloud number on the page comes from one of the 63 queries in `assets/queries/`. They are the Coworker Insights app's own SQL (`assets/coworker-insights.sql`, the `CoworkerInsightsSql` static resource), pre-expanded so each file runs on its own once you fill in a few placeholders. This file explains how to run them through the Salesforce MCP, which ones go into the snapshot, and how to handle errors.

## Contents
- What the queries read
- Running a query
- Placeholders
- Which queries to run
- Paging and limits
- Errors and missing data
- Assembling the snapshot efficiently
- Checking the setup before a full run

## What the queries read

The Agentforce Session Trace data model in Data Cloud. Session tracing must be enabled for the agent.

| DMO | Used for |
|---|---|
| `ssot__AiAgentSession__dlm` | Sessions, start/end time, channel (surface) |
| `ssot__AiAgentSessionParticipant__dlm` | Which agent took part (`{agent}` filter), which user (role `USER`) |
| `ssot__AiAgentInteraction__dlm` | Turns (requests, type `TURN`) and their duration |
| `ssot__AiAgentInteractionStep__dlm` | Action steps (`ACTION_STEP`): name, input and output payloads, duration |
| `ssot__AiAgentInteractionMessage__dlm` | Reply messages, scanned only for struggle and quality signals (no text leaves the query except in `transcript` and `search_hits`, which the snapshot never uses) |
| `ssot__AiAgentTag__dlm`, `…TagAssociation__dlm`, `…TagDefinition__dlm` | Abandonment and deflection scores |
| `AiAgentGenerativeAiUsage_std__dlm` | Generative AI usage: units, tokens, models (`usage_*` sections) |
| `GenAiFeedback_std__dlm`, `GenAiFeedbackAdditionalInfo_std__dlm`, `GenAIFeedback__dlm` | Thumbs feedback (`feedback`) |

The usage and feedback DMOs are not provisioned in every org. When they are missing, those queries fail; record the reason in `errors` and carry on.

## Running a query

Use the Salesforce MCP's REST tool (or Data Cloud query tool) to POST the SQL to the Data Cloud Query API v2:

```
POST /services/data/v65.0/ssot/queryv2
Content-Type: application/json

{"sql": "<the query text>"}
```

- Send the query exactly as written, after replacing the placeholders. Keep the SQL on as many lines as you like; JSON-escape it (quotes, backslashes, newlines) as any JSON string. The regular expressions contain backslashes (`\\?`, `\b`), and these must reach the engine unchanged: write each one as `\\` in the JSON body.
- Lines starting with `--` are comments; you may drop them.
- To query a data space other than `default`, add `?dataspace=<name>` to the URL.
- The response has `metadata` (column name → `{ placeInOrder, type }`), `data` (rows as arrays in `placeInOrder` order), `rowCount`, `done` and, for large results, `nextBatchId`.
- Turn each row array into an object keyed by column name using `placeInOrder`. Those objects are the section rows for the snapshot. Keep values exactly as returned: numbers stay numbers, DECIMAL columns arrive as strings such as `"3609.857143"`, and timestamps as `"2026-11-27 07:00:56.042 UTC"`.

## Placeholders

| Placeholder | Value |
|---|---|
| `{agent}` | The Coworker agent API name (default `SearchAgent`). Confirm it with: `SELECT ssot__AiAgentApiName__c, COUNT(*) FROM ssot__AiAgentSessionParticipant__dlm GROUP BY 1`. |
| `{from}` | `YYYY-MM-DD 00:00:00` for `period.from` (UTC). |
| `{to}` | `YYYY-MM-DD 00:00:00` for the day **after** `period.to` (exclusive end). |
| `{userFilter}` | Empty string. (The app uses it for a single-user view; the snapshot always covers everyone.) |
| `{limit}`, `{offset}` | `sessions.sql`: `200` and `0` (up to `500`). `change_page.sql` is not used. |
| `{sid}` | A session id, for `session_info`, `timeline`, `timeline_turns` only. |
| `{kw}` | Not used by the snapshot (`search_hits`). |

After replacing, no `{…}` may remain in the SQL. Ids and dates are the only values you insert; never put user-typed text into a query.

## Which queries to run

**Current period** (`{from}`/`{to}` = the period): every file except the ones listed under "Not run". That is these 56 sections, each saved under `sections.<name>`:

`summary`, `turns`, `daily`, `users`, `surfaces`, `actions`, `ease`, `skills`, `skill_authoring`, `skill_struggle`, `delegations`, `objects`, `query_totals`, `top_queries`, `requests`, `sessions`, `sessions_count`, `write_summary`, `write_daily`, `write_steps`, `object_360`, `user_scorecard`, `user_skills`, `user_objects`, `user_daily`, `skill_scorecard`, `skill_weekly`, `skill_objects`, `heatmap`, `latency`, `paths`, `transitions`, `failures`, `query_templates`, `soql_steps`, `slow_queries`, `problem_queries`, `outputs`, `reply_stats`, `wait_breakdown`, `write_totals`, `themes`, `theme_cube`, `theme_weekly`, `surfaced`, `surfaced_meta`, `agent_users`, `usage_cube`, `usage_daily`, `usage_sessions`, `usage_feature`, `feedback`, `quality_cube`, `quality_examples`, `confirm_rounds`, `user_last_use`.

`user_last_use` ignores the date range by design (all-time last use), and `agent_users` ignores the agent filter (every agent with an internal user).

**Previous period** (`{from}`/`{to}` = the same number of days immediately before): `summary`, `turns`, `ease`, `actions`, `query_totals`, `write_totals`, `theme_cube`, and `usage_cube` if usage is available. Save them under `previous.sections`. Skip the previous period when the user asks for "all time".

**Session drill-downs**: choose up to 12 session ids from `sections.sessions` (default 6 most recent with `struggled = 1` and more than one turn, plus 6 most recent with `struggled = 0` and at least three actions; up to 25 if the user asks). For each, run `session_info.sql`, `timeline.sql` and `timeline_turns.sql` with `{sid}`, and save `{ sid, info: <the one session_info row>, timeline: [...], turns: [...] }` in `sessionDetails`.

**Not run** for a snapshot: `change_page`, `change_page_count` (the page builds the change log from `write_steps`), `transcript` and `search_hits` (they return conversation text, which a snapshot never contains).

Independent queries can run in parallel, but stay within the MCP's concurrency. The heaviest are `surfaced`, `theme_cube`, `usage_cube`, `quality_cube` and `soql_steps`.

## Paging and limits

- If a response has `nextBatchId`, fetch `GET /services/data/v65.0/ssot/queryv2/{nextBatchId}` and append its `data`. Repeat until there is no `nextBatchId`, up to 10 extra batches. If there are still more, stop and shorten the period: the section would otherwise be incomplete (that is the app's rule too).
- Each query has its own `LIMIT` (for example `theme_cube` 5,000, `soql_steps` 2,000, `write_steps` 300). Those caps are part of the contract; keep whatever comes back within them.

## Errors and missing data

Errors come back as a list, for example `[{"errorCode": "INTERNAL_ERROR", "message": "{\"error\": …}"}]`. The inner `message` is itself JSON; read it for the cause.

| Cause | What to do |
|---|---|
| `Unknown table` / `unknown column` on a usage or feedback DMO | The DMO is not provisioned. Add `errors.<section> = "Generative AI usage is not available in this org"` (or feedback) and continue. |
| Unknown session-trace DMO, or `summary` returns 0 sessions for a period that should have activity | Session tracing is off, the agent name is wrong, or the data space is wrong. Stop and tell the user. |
| A timeout | Retry once. If it fails again, shorten the period and say so. |
| Permission error | The connected user lacks Data Cloud access. Stop and tell the user which permission is missing. |
| Any other single-section failure | Put the message in `errors.<section>` and continue. The page shows that panel as unavailable. |

Never write an empty list or zeros for a section that failed. An empty list means the query ran and found nothing.

## Assembling the snapshot efficiently

A busy org returns thousands of rows (`theme_cube`, `surfaced`, `soql_steps`). Copying them by hand is slow and error-prone. If your environment can run code and save files (Claude Code, Cowork, or Claude Desktop with code execution), save each MCP response to `raw/<section>.json` and build the snapshot with a short script: convert `data` arrays to row objects, merge the CRM blocks, and write one JSON object. Then fill the template as described in SKILL.md. Never edit values; only reshape them.

In a chat-only environment, keep the period short (for example the last 30 days) so the results stay small, and say in the validation report that the period was shortened for that reason.

## Checking the setup before a full run

Run these three quick checks first; they catch most setup problems in seconds:

1. Agent name: `SELECT ssot__AiAgentApiName__c AS agent, COUNT(*) AS n FROM ssot__AiAgentSessionParticipant__dlm GROUP BY 1 ORDER BY 2 DESC LIMIT 20`.
2. Activity in the period: `summary.sql` with the placeholders filled. `sessions` should be more than 0.
3. Usage availability: `SELECT COUNT(*) FROM AiAgentGenerativeAiUsage_std__dlm LIMIT 1`. If this fails, mark the four `usage_*` sections unavailable up front.
