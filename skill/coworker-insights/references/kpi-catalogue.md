# KPI catalogue

All 64 Coworker Insights KPIs, as defined in the Coworker Insights app. Each tile on the page shows its definition in an info popover. "Sources" names the snapshot inputs the page computes it from.

## Value overview

**1. Active users** (Adoption) — *How many people use Coworker?*  
Distinct users who had at least one Coworker session in the period (session participant with role USER).  
Sources: summary

**2. Coworker sessions** (Adoption) — *How much is Coworker used?*  
Distinct Coworker sessions started in the period, with the daily trend.  
Sources: summary, daily

**3. Returning-user rate** (Adoption) — *Do people come back?*  
Users active on 2 or more distinct days ÷ active users.  
Sources: summary

**4. Conversation depth** (Adoption) — *How much back-and-forth does a request take?*  
Conversation turns ÷ sessions, plus the mix of surfaces where Coworker is used.  
Sources: turns, surfaces

**15. Estimated hours returned** (Value) — *How much time does Coworker give back?*  
Σ answered requests × net minutes (minutes without Coworker − minutes with Coworker) of the baseline that applies: the skill it ran, else its main business object, else the default for skill or other requests. Conversation-only and unanswered requests count 0. Baselines are org-wide and owner-approved; any Draft baseline makes the result provisional. Capacity returned, not cash saved.  
Sources: theme_cube, baselines

## Executive summary

**64. Executive summary & digest** (Executive) — *What should leadership know this period?*  
A one-page plain-language summary of adoption, participation, value, credits, quality, follow-through and use cases, printable to PDF, and an optional weekly or monthly email digest to named recipients.  
Sources: summary, turns, ease, theme_cube, usage_cube, quality_cube, crm, useCases, previous

## Value by skill

**47. Hours returned by skill** (Value) — *Which skills give the most time back?*  
KPI 15 split by the skill each request ran. Rows add up to the headline hours; the baseline used and its approval status are shown per row.  
Sources: theme_cube, baselines

**48. Hours returned by object** (Value) — *Which business objects does the time come from?*  
KPI 15 split by each request’s main business object (the object it read most, or the record it opened). Rows add up to the headline hours.  
Sources: theme_cube, baselines

## Use-case KPIs

**63. Use-case KPI attainment** (Outcomes) — *Is each agreed use case hitting its target?*  
For each use case agreed with a business owner (theme, optional skill, outcome measure, baseline, target), the actual for the period computed from session traces and CRM records, and progress from baseline to target. Struggle rate counts as better when lower.  
Sources: useCases, theme_cube, baselines, crm

## Credits & tokens

**53. Usage units & tokens** (Credits) — *How much generative AI capacity does Coworker use?*  
Generative AI usage recorded on Coworker sessions (AI Agent Generative AI Usage): usage units (metered and not), input and output tokens, by user, skill, theme, model and day. With a rate card on the Settings page, metered units × Flex Credits per unit gives estimated credits, and credits × price gives estimated cost. Usage recorded under the Coworker feature but not linked to a traced session is shown separately.  
Sources: usage_cube, usage_daily, usage_feature, settings

**54. Credits per hour returned** (Credits) — *What does an hour of time back cost?*  
Estimated Flex Credits (or metered units when no rate card is set) ÷ estimated hours returned (KPI 15), overall and per skill and theme. Needs baselines and a rate card; Draft baselines make it provisional.  
Sources: usage_cube, theme_cube, baselines, settings

**55. Token governance** (Credits) — *Who and what drives consumption, and are there outliers?*  
Top consumers by user, skill and theme, the model mix, tokens per request, and the heaviest sessions by metered units (with the largest single call), so unusual prompting patterns can be reviewed.  
Sources: usage_cube, usage_sessions

## Follow-through

**49. Follow-through rate** (Follow-through) — *Did the answer lead to action?*  
Of the Cases and Opportunities Coworker surfaced (returned in a read query or opened), the share that had activity within the chosen window after the answer: a tracked field change, comment, outbound email, logged activity, feed post or save. Answers whose window has not closed yet are excluded. Coworker runs as the user, so this is a correlation signal, not attribution.  
Sources: surfaced, crm

**50. Uplift vs. before the answer** (Follow-through) — *Is the activity more than normal background change?*  
The follow-through rate minus the share of the same answers whose record had activity in the same-length window before the answer. A positive uplift suggests the answer prompted action.  
Sources: surfaced, crm

**62. Business outcomes after answers** (Outcomes) — *Did surfaced deals move and cases close?*  
For Opportunities Coworker surfaced: how many moved to a higher-probability stage, and how many were won, within the window after the answer (with the same window before as a control), plus their current amount. For Cases: how many closed within the window. For both: records with a meeting logged. Correlation, not attribution.  
Sources: surfaced, crm.stages, crm.events

## Compare

**25. User vs user** (Compare) — *How do two people use Coworker differently?*  
Side-by-side scorecard for two users: sessions, active days, skills, reads, delegations, changes, Ease Score, struggle signals and wait time, with their top skills and objects.  
Sources: user_scorecard, user_skills, user_objects, user_daily

**26. Skill vs skill** (Compare) — *Which of two skills works better?*  
Side-by-side scorecard for two skills: runs, users, run time p50/p90, struggle and abandonment in sessions that ran the skill, reads, empty reads and weekly trend.  
Sources: skill_scorecard, skill_weekly, skill_objects

**27. Period over period** (Compare) — *Is Coworker use growing or improving?*  
Headline KPIs for the selected period against the previous period of the same length, with change. Not available for “All time”.  
Sources: previous.*, summary, turns, ease, actions, query_totals, write_totals, theme_cube

## User leaderboard

**28. User leaderboard** (Adoption) — *Who gets the most from Coworker, and who struggles?*  
Every active user ranked by sessions, with skill use, reads, changes, Ease Score and wait time.  
Sources: user_scorecard

## Teams & agents

**51. Adoption by team** (Teams) — *Which teams use Coworker, and how much do they get from it?*  
Coworker users, sessions, requests, struggle rate, estimated hours and top theme per role, profile, department, division, title or manager, with adoption as Coworker users ÷ active standard users in that team.  
Sources: user_scorecard, theme_cube, userInfo, teamSizes, directory

**52. Coworker vs other employee agents** (Teams) — *How does Coworker compare with the other agents people use?*  
Users, sessions, requests, requests per session, failed-action rate and active days per agent that had an internal user in a session. Employee agents are those defined as internal copilots; agents without a definition (for example Pages Creator) are platform agents; service agents can be shown on request.  
Sources: agent_users, agentInfo

**60. People with access who don’t use it** (Teams) — *Who could use Coworker but hasn’t?*  
Active users holding any Coworker access (permission sets, groups or licences set on the Settings page) with no Coworker session in the period, with their team, manager, last login and last Coworker use ever. Participation = users with a session ÷ users with access.  
Sources: eligibility, user_last_use, userInfo

**61. Manager roll-up** (Teams) — *How is each manager’s whole organisation using Coworker?*  
For every manager in the reporting lines of Coworker users and users with access: direct and indirect reports, how many have access, how many used Coworker, sessions and estimated hours, rolled up through all levels.  
Sources: directory, eligibility, user_scorecard, theme_cube

## Request themes

**45. Request themes** (Themes) — *What do people really use Coworker for?*  
Every request (turn) is classified by what Coworker did for it, using ordered rules on the skills it ran, the objects it read, the agents it delegated to and its searches (for example Case triage, Pipeline research, Page building). The first matching rule wins, so requests add up exactly to the total. A conversation’s primary theme is the theme of most of its requests.  
Sources: themes, theme_cube

**46. Theme trend & struggle** (Themes) — *Which themes are growing, and which ones go wrong?*  
Weekly requests per theme, plus per theme the share of requests with a failed action, empty read, apology/recovery reply or blocked capability.  
Sources: theme_weekly, themes

## Skills

**5. Skill runs & top skills** (Skills) — *Which skills are users running?*  
Count of “run skill” actions, grouped by skill.  
Sources: skills, actions

**6. Skill-assisted session rate** (Skills) — *How often is a skill the answer?*  
Sessions with at least one skill run ÷ sessions.  
Sources: ease

**7. Skill authoring success** (Skills) — *Are users able to build their own skills?*  
Skills saved successfully ÷ skill drafts started, with failed saves and their reasons, and the list of skills authored.  
Sources: skill_authoring, write_totals

**30. Weekly skill trend** (Skills) — *Is skill adoption growing?*  
Skill runs per week for each skill.  
Sources: skill_weekly

## Delegation

**8. Delegation rate & top agents** (Delegation) — *Which agents does Coworker hand work to?*  
Sessions where Coworker delegated to another agent ÷ sessions, grouped by target agent.  
Sources: delegations, ease

**9. Delegation follow-up rate** (Delegation) — *Do delegations finish in one go?*  
Delegations that were follow-ups in an existing delegated conversation (sequence > 1) ÷ delegations.  
Sources: delegations

## Read queries

**10. Read queries run** (Read queries) — *How much data are users reading through Coworker?*  
Read queries (SOQL) Coworker ran, and queries per session.  
Sources: query_totals, ease

**11. Top objects read** (Read queries) — *Which business objects matter most?*  
Read queries grouped by the object in the FROM clause.  
Sources: objects

**12. Records surfaced** (Read queries) — *How much information reached the user?*  
Sum of rows returned by read queries (pure COUNT() queries excluded).  
Sources: query_totals

**13. Zero-result query rate** (Read queries) — *How often does a lookup come back empty?*  
Read queries that returned no rows ÷ read queries (pure COUNT() queries excluded, since 0 is a valid answer).  
Sources: query_totals

**37. Most used read queries** (Read queries) — *What do users read most?*  
Read queries grouped into templates (literal values replaced with ?), ranked by runs, with sessions, variants, empty and failed runs, rows and time.  
Sources: query_templates, top_queries

**38. Most requested fields** (Read queries) — *Which fields matter most?*  
Fields Coworker selects, filters on, sorts and groups by, per object, with how often each use came back empty or failed.  
Sources: soql_steps

**39. Slow & problem queries** (Reliability) — *Which exact queries are slow, empty or broken?*  
The slowest read queries and every empty or failed query with its exact text, error code and reason, linked to the session.  
Sources: slow_queries, problem_queries

## Requests & actions

**14. Most used requests** (Requests) — *What are people asking for most?*  
Top requests recorded by Coworker: skills run, enterprise search queries, delegation requests and record lookups. Raw typed prompts are not captured for Coworker in this org.  
Sources: requests

**16. Action mix** (Actions) — *What is Coworker actually doing?*  
Actions grouped as Read, Search, Skill, Delegate, Write and Utility.  
Sources: actions

**17. Write actions & confirmation rate** (Actions) — *How often does Coworker change things, and ask first?*  
Write actions (draft, save or update skill) and the share that required user confirmation.  
Sources: actions

**43. Outputs produced** (Requests) — *What does Coworker hand back?*  
Replies containing tables or links, and action outputs such as Quick Pages, plus reply length.  
Sources: outputs, reply_stats

## Record changes

**21. Records created, updated & deleted** (Record changes) — *How much does Coworker change in Salesforce?*  
Write actions Coworker ran, split by operation (created, updated, deleted) and outcome: completed, awaiting user confirmation, or failed. Proposals awaiting confirmation are not counted as changes made. Covers data records and configuration such as skills.  
Sources: write_totals, write_summary, write_daily

**22. Fields changed** (Record changes) — *Which fields does Coworker write?*  
Fields set by each write action, read from the field map Coworker sent or echoed back for confirmation, grouped by object and operation.  
Sources: write_steps

**23. Change audit trail** (Record changes) — *Who changed what, and when?*  
Every write action with time, user, operation, object, record Id, target and fields, newest first. Payload values are never shown.  
Sources: write_steps

**24. Object 360** (Record changes) — *Which objects does Coworker read and write?*  
Per object: read queries, empty reads, rows read, records created/updated/deleted (completed) and failed writes.  
Sources: object_360

## Ease & struggle

**18. Coworker Ease Score** (Ease) — *How easy is Coworker to use?*  
Sessions with no struggle signal ÷ sessions. Struggle signals: abandonment scored TRUE, an apology/recovery reply, a blocked-capability reply, an empty read query, or a repeated identical action.  
Sources: ease

**19. Wait per answer** (Ease) — *How long do users wait?*  
Median (p50), p90 and average turn duration, from the user request to the end of the response.  
Sources: turns

**20. Struggle hotspots** (Struggle) — *Where are users struggling?*  
Struggle signals ranked by how many sessions they affect, with struggle by skill and empty reads by object.  
Sources: ease, skill_struggle, objects

## Patterns & reliability

**29. Activity heatmap** (Patterns) — *When do people use Coworker?*  
Sessions by weekday and hour of day (UTC).  
Sources: heatmap

**31. Action failure log** (Reliability) — *What breaks, and why?*  
Failed actions grouped by action, error code and a plain-language reason (for example an invalid field or a feature that is not enabled).  
Sources: failures

**32. Slowest steps** (Reliability) — *Where do users wait?*  
Per action: runs, p50, p90 and maximum duration, plus total time spent, so the biggest sources of waiting stand out.  
Sources: latency

**33. Common action paths** (Patterns) — *How does Coworker usually solve a request?*  
The first three distinct actions of each session, grouped, with the share of those sessions that struggled; plus the most frequent action-to-action steps.  
Sources: paths, transitions

**41. Where the wait goes** (Ease) — *Is the wait spent on actions or on Coworker thinking and writing?*  
Turn time split into time inside actions and the remainder (reasoning and writing the answer), with turns answered without any action.  
Sources: wait_breakdown

## Answer quality

**56. Answer feedback** (Quality) — *Do people rate Coworker’s answers up or down?*  
Thumbs-up and thumbs-down ratings on generated answers (both feedback data models), per feature, user and day, and whether a comment was left. Comment text is not shown. Empty until users start rating answers.  
Sources: feedback

**57. Raw record IDs in replies** (Quality) — *Does Coworker show IDs instead of record names?*  
Requests whose reply contains a bare Salesforce record ID (common key prefixes, not inside a link) ÷ requests, by skill, object and theme. Replies that dump raw JSON are counted alongside.  
Sources: quality_cube, quality_examples

**58. Partial answers on large data** (Quality) — *How often does a big data set get cut short?*  
Requests where a read query returned exactly its row limit (so more rows likely exist) or the reply says it shows only the first or top N, ÷ all requests (row-limit hits are also shown ÷ requests that read data). Separate from the trace store shortening long results for logging, which is shown as coverage only.  
Sources: quality_cube, quality_examples

**59. Confirmation rounds per change** (Quality) — *How many steps does it take to get a change done?*  
Per session and object: write attempts, confirmation prompts, and user turns between the first write attempt and the first completed write. Reported as confirmation prompts per completed change and the share of changes that needed more than one extra turn.  
Sources: confirm_rounds

## Session explorer

**34. Session timeline** (Ease) — *What exactly happened in this session?*  
Step-by-step replay of one session: each turn and action with duration, skill, object, rows returned, delegated agent, confirmation and error code.  
Sources: sessions, sessions_count, sessionDetails

**35. Conversation replay** (Conversations) — *What did the user ask and what did Coworker answer?*  
Per turn: the request (inferred from Coworker’s actions, because typed prompts are not recorded in this org), Coworker’s full reply, its progress notes and outputs, and every action with query text, rows, preview, errors and written values. Reply text needs the Conversation Content permission set.  
Sources: sessionDetails (actions only; reply text never embedded)

**36. Records changed per session** (Record changes) — *Which record changed in which session, and how?*  
Each write in a session with operation, outcome, object, record (linked), target, fields and the values Coworker sent.  
Sources: sessionDetails

**42. Turn quality flags** (Conversations) — *Which turns went wrong?*  
Per turn: failed actions, empty reads, confirmation requests, apology or recovery wording, blocked-capability wording, and whether the reply delivered a table, link or page.  
Sources: sessionDetails

**44. Session summary & export** (Conversations) — *What happened, in one line?*  
A plain-language summary generated from the session’s actions and signals (no AI), and a Markdown export of the full session.  
Sources: sessionDetails

## Conversation search

**40. Conversation search** (Conversations) — *Where did this topic come up?*  
Search Coworker replies and action inputs (queries, skills, search terms, delegation requests) for a word; results link to the session.  
Sources: searched in the page over action inputs (no reply text)
