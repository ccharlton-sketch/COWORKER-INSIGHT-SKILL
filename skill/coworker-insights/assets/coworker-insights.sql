-- Coworker Insights: Data Cloud SQL (Agentforce Session Trace Data Model).
-- One "-- @section <name>" per query. Placeholders are substituted by CoworkerInsightsService after validation:
--   {agent} agent API name, {from}/{to} UTC timestamps 'yyyy-MM-dd HH:mm:ss', {userFilter} optional user clause,
--   {base} the shared CTEs below, {flags} the per-session struggle-signal CTEs, {writes} the write-action CTE,
--   {sid} a validated session id (session view only), {turnfeat} per-request (TURN) features and theme,
--   {themeCase} the theme_rules CASE expression. Lines starting with -- are stripped before a query runs.
-- Every value is an exact aggregate computed in Data Cloud. Nothing is sampled.

-- @section base
WITH cw AS (
  SELECT s.ssot__Id__c AS sid, s.ssot__StartTimestamp__c AS started, s.ssot__EndTimestamp__c AS ended,
         s.ssot__AiAgentChannelType__c AS channel
  FROM ssot__AiAgentSession__dlm s
  WHERE s.ssot__Id__c IN (SELECT p.ssot__AiAgentSessionId__c FROM ssot__AiAgentSessionParticipant__dlm p
                          WHERE p.ssot__AiAgentApiName__c = '{agent}')
    AND s.ssot__StartTimestamp__c >= TIMESTAMP '{from}'
    AND s.ssot__StartTimestamp__c < TIMESTAMP '{to}'
    {userFilter}
),
usr AS (
  SELECT p.ssot__AiAgentSessionId__c AS sid, MIN(p.ssot__ParticipantId__c) AS uid
  FROM ssot__AiAgentSessionParticipant__dlm p
  WHERE p.ssot__AiAgentSessionParticipantRole__c = 'USER'
    AND p.ssot__AiAgentSessionId__c IN (SELECT sid FROM cw)
  GROUP BY p.ssot__AiAgentSessionId__c
),
steps AS (
  SELECT i.ssot__AiAgentSessionId__c AS sid, i.ssot__Id__c AS iid, st.ssot__Name__c AS name,
         st.ssot__InputValueText__c AS inp, st.ssot__OutputValueText__c AS outp, st.ssot__StartTimestamp__c AS t,
         date_diff('millisecond', st.ssot__StartTimestamp__c, st.ssot__EndTimestamp__c) AS ms
  FROM ssot__AiAgentInteractionStep__dlm st
  JOIN ssot__AiAgentInteraction__dlm i ON st.ssot__AiAgentInteractionId__c = i.ssot__Id__c
  WHERE st.ssot__AiAgentInteractionStepType__c = 'ACTION_STEP'
    AND i.ssot__AiAgentSessionId__c IN (SELECT sid FROM cw)
)

-- @section flags
, msgs AS (
  SELECT m.ssot__AiAgentSessionId__c AS sid,
         MAX(CASE WHEN regexp_like(m.ssot__ContentText__c, '(?i)(not enabled|insufficient access|insufficient privileges|not available in this org|don.t have access|do not have access)') THEN 1 ELSE 0 END) AS blocked,
         MAX(CASE WHEN regexp_like(m.ssot__ContentText__c, '(?i)(unfortunately|sorry|apologi|went wrong|try a different|couldn.t|could not|unable to)') THEN 1 ELSE 0 END) AS recovery,
         SUM(CASE WHEN regexp_like(m.ssot__ContentText__c, '(?i)(unfortunately|sorry|apologi|went wrong|try a different|couldn.t|could not|unable to)') THEN 1 ELSE 0 END) AS recovery_msgs
  FROM ssot__AiAgentInteractionMessage__dlm m
  WHERE m.ssot__AiAgentInteractionMessageType__c = 'Output'
    AND m.ssot__AiAgentSessionId__c IN (SELECT sid FROM cw)
  GROUP BY m.ssot__AiAgentSessionId__c
),
tg AS (
  SELECT a.ssot__AiAgentSessionId__c AS sid,
         MAX(CASE WHEN d.ssot__Name__c = 'Abandonment Score' AND t.ssot__Value__c = 'TRUE' THEN 1 ELSE 0 END) AS abandoned,
         MAX(CASE WHEN d.ssot__Name__c = 'Abandonment Score' THEN 1 ELSE 0 END) AS ab_scored,
         AVG(CASE WHEN d.ssot__Name__c = 'Deflection Score' AND regexp_like(t.ssot__Value__c, '^[0-9.]+$') THEN CAST(t.ssot__Value__c AS DOUBLE) END) AS deflection
  FROM ssot__AiAgentTagAssociation__dlm a
  JOIN ssot__AiAgentTag__dlm t ON a.ssot__AiAgentTagId__c = t.ssot__Id__c
  JOIN ssot__AiAgentTagDefinition__dlm d ON t.ssot__AiAgentTagDefinitionId__c = d.ssot__Id__c
  WHERE a.ssot__AiAgentSessionId__c IN (SELECT sid FROM cw)
  GROUP BY a.ssot__AiAgentSessionId__c
),
ss AS (
  SELECT sid,
         COUNT(*) AS actions,
         SUM(CASE WHEN name = 'soql' THEN 1 ELSE 0 END) AS queries,
         SUM(CASE WHEN name = 'soql' AND regexp_like(outp, '"count\\?": 0,') AND inp NOT LIKE '%COUNT()%' THEN 1 ELSE 0 END) AS zero_q,
         SUM(CASE WHEN name IN ('list_salesforce_core_entities', 'list_salesforce_entity_fields') THEN 1 ELSE 0 END) AS schema_calls,
         SUM(CASE WHEN name = 'use_skill' THEN 1 ELSE 0 END) AS skills,
         SUM(CASE WHEN name = 'delegate_to_agent' THEN 1 ELSE 0 END) AS delegations,
         SUM(CASE WHEN name = 'enterprise_search' THEN 1 ELSE 0 END) AS searches,
         SUM(CASE WHEN regexp_like(name, '(?i)(create|insert|update|upsert|edit|modify|patch|merge|delete|remove|destroy|dml|commit|clone)')
                   AND NOT regexp_like(name, '(?i)^(get|list|search|describe|read|query)_') THEN 1 ELSE 0 END) AS writes,
         SUM(CASE WHEN regexp_like(name, '(?i)(create|insert|update|upsert|edit|modify|patch|merge|delete|remove|destroy|dml|commit|clone)')
                   AND NOT regexp_like(name, '(?i)^(get|list|search|describe|read|query)_')
                   AND outp NOT LIKE '%ACTION_ERROR_RESPONSE%' AND NOT regexp_like(outp, 'has_error\\?": true')
                   AND NOT regexp_like(outp, 'needs_confirmation\\?": true')
                   AND (regexp_like(outp, '"success\\?": true') OR regexp_like(name, '(?i)commit')) THEN 1 ELSE 0 END) AS writes_ok,
         SUM(CASE WHEN outp LIKE '%ACTION_ERROR_RESPONSE%' THEN 1 ELSE 0 END) AS failed_actions
  FROM steps GROUP BY sid
),
rt AS (
  SELECT sid, SUM(c - 1) AS retries
  FROM (SELECT sid, name, inp, COUNT(*) AS c FROM steps
        WHERE name NOT IN ('date_calculator', 'org_info', 'user_info', 'list_skills', 'agent_catalog')
        GROUP BY sid, name, inp HAVING COUNT(*) > 1) x
  GROUP BY sid
),
tn AS (
  SELECT i.ssot__AiAgentSessionId__c AS sid, COUNT(*) AS turns
  FROM ssot__AiAgentInteraction__dlm i
  WHERE i.ssot__AiAgentInteractionType__c = 'TURN' AND i.ssot__AiAgentSessionId__c IN (SELECT sid FROM cw)
  GROUP BY i.ssot__AiAgentSessionId__c
),
fl AS (
  SELECT c.sid, c.started, c.channel, u.uid,
         COALESCE(tn.turns, 0) AS turns,
         COALESCE(ss.actions, 0) AS actions, COALESCE(ss.queries, 0) AS queries, COALESCE(ss.zero_q, 0) AS zero_q,
         COALESCE(ss.schema_calls, 0) AS schema_calls, COALESCE(ss.skills, 0) AS skills,
         COALESCE(ss.delegations, 0) AS delegations, COALESCE(ss.searches, 0) AS searches, COALESCE(ss.writes, 0) AS writes,
         COALESCE(ss.writes_ok, 0) AS writes_ok, COALESCE(ss.failed_actions, 0) AS failed_actions,
         COALESCE(tg.abandoned, 0) AS abandoned, COALESCE(tg.ab_scored, 0) AS ab_scored, tg.deflection AS deflection,
         COALESCE(msgs.blocked, 0) AS blocked, COALESCE(msgs.recovery, 0) AS recovery, COALESCE(msgs.recovery_msgs, 0) AS recovery_msgs,
         COALESCE(rt.retries, 0) AS retries,
         CASE WHEN COALESCE(tg.abandoned, 0) = 1 OR COALESCE(msgs.blocked, 0) = 1 OR COALESCE(msgs.recovery, 0) = 1
                OR COALESCE(ss.zero_q, 0) > 0 OR COALESCE(rt.retries, 0) > 0 THEN 1 ELSE 0 END AS struggled
  FROM cw c
  LEFT JOIN usr u ON u.sid = c.sid
  LEFT JOIN tn ON tn.sid = c.sid
  LEFT JOIN ss ON ss.sid = c.sid
  LEFT JOIN tg ON tg.sid = c.sid
  LEFT JOIN msgs ON msgs.sid = c.sid
  LEFT JOIN rt ON rt.sid = c.sid
)

-- @section summary
{base}
SELECT (SELECT COUNT(*) FROM cw) AS sessions,
       (SELECT COUNT(DISTINCT uid) FROM usr) AS users,
       (SELECT COUNT(*) FROM (SELECT u.uid FROM cw c JOIN usr u ON u.sid = c.sid GROUP BY u.uid
                               HAVING COUNT(DISTINCT date_trunc('day', c.started)) >= 2) r) AS returning_users,
       (SELECT MIN(started) FROM cw) AS first_session,
       (SELECT MAX(started) FROM cw) AS last_session

-- @section turns
{base}
SELECT COUNT(*) AS turns,
       AVG(ms) AS avg_ms,
       approx_percentile(ms, 0.5) AS p50_ms,
       approx_percentile(ms, 0.9) AS p90_ms
FROM (SELECT date_diff('millisecond', i.ssot__StartTimestamp__c, i.ssot__EndTimestamp__c) AS ms
      FROM ssot__AiAgentInteraction__dlm i
      WHERE i.ssot__AiAgentInteractionType__c = 'TURN' AND i.ssot__AiAgentSessionId__c IN (SELECT sid FROM cw)) x

-- @section daily
{base}
SELECT date_trunc('day', c.started) AS day, COUNT(*) AS sessions, COUNT(DISTINCT u.uid) AS users
FROM cw c LEFT JOIN usr u ON u.sid = c.sid
GROUP BY date_trunc('day', c.started)
ORDER BY 1

-- @section users
{base}
SELECT u.uid AS uid, COUNT(*) AS sessions, COUNT(DISTINCT date_trunc('day', c.started)) AS active_days,
       MAX(c.started) AS last_seen
FROM cw c JOIN usr u ON u.sid = c.sid
GROUP BY u.uid
ORDER BY 2 DESC
LIMIT 50

-- @section surfaces
{base}
SELECT COALESCE(channel, 'NOT_SET') AS surface, COUNT(*) AS sessions
FROM cw GROUP BY COALESCE(channel, 'NOT_SET') ORDER BY 2 DESC

-- @section actions
{base}
SELECT name AS action, COUNT(*) AS runs, COUNT(DISTINCT sid) AS sessions, AVG(ms) AS avg_ms,
       SUM(CASE WHEN regexp_like(outp, 'needs_confirmation\\?": true') THEN 1 ELSE 0 END) AS needs_confirmation,
       SUM(CASE WHEN (regexp_like(outp, 'has_error\\?": true') OR outp LIKE '%ACTION_ERROR_RESPONSE%') THEN 1 ELSE 0 END) AS errors,
       SUM(CASE WHEN outp LIKE '%ACTION_ERROR_RESPONSE%' THEN 1 ELSE 0 END) AS failed
FROM steps
GROUP BY name
ORDER BY 2 DESC

-- @section skills
{base}
SELECT regexp_extract(s.inp, 'developer_name\\?": \\?"([^"\\]+)', 1) AS skill,
       MAX(regexp_extract(s.outp, '"label\\?": \\?"([^"\\]+)', 1)) AS label,
       COUNT(*) AS runs, COUNT(DISTINCT s.sid) AS sessions, COUNT(DISTINCT u.uid) AS users, AVG(s.ms) AS avg_ms
FROM steps s LEFT JOIN usr u ON u.sid = s.sid
WHERE s.name = 'use_skill'
GROUP BY regexp_extract(s.inp, 'developer_name\\?": \\?"([^"\\]+)', 1)
ORDER BY 3 DESC
LIMIT 25

-- @section skill_authoring
{base}
SELECT name AS action,
       COALESCE(regexp_extract(inp, 'developer_name\\?": \\?"([^"\\]+)', 1), '(not named)') AS skill,
       COUNT(*) AS runs,
       SUM(CASE WHEN regexp_like(outp, 'needs_confirmation\\?": true') THEN 1 ELSE 0 END) AS needs_confirmation,
       SUM(CASE WHEN (regexp_like(outp, 'has_error\\?": true') OR outp LIKE '%ACTION_ERROR_RESPONSE%') THEN 1 ELSE 0 END) AS errors,
       MAX(COALESCE(NULLIF(regexp_extract(outp, 'error_message\\?": \\?"([^"\\]+)', 1), ''),
                    CASE WHEN outp LIKE '%not currently enabled%' THEN 'Feature not enabled for this user or org'
                         WHEN regexp_like(outp, '(?i)(connection reset|connection aborted|timed out|timeout)') THEN 'Connection dropped or timed out' END)) AS error_message
FROM steps
WHERE name IN ('create_skill', 'create_skill_commit', 'update_skill')
GROUP BY name, COALESCE(regexp_extract(inp, 'developer_name\\?": \\?"([^"\\]+)', 1), '(not named)')
ORDER BY 3 DESC

-- @section delegations
{base}
SELECT COALESCE(regexp_extract(inp, 'agent_name\\?": \\?"([^"\\]+)', 1), regexp_extract(inp, 'bot_definition_id\\?": \\?"([^"\\]+)', 1), 'Unknown agent') AS agent,
       COUNT(*) AS runs, COUNT(DISTINCT sid) AS sessions,
       SUM(CASE WHEN regexp_extract(inp, 'sequence_id\\?": ([0-9]+)', 1) IS NOT NULL
                 AND CAST(regexp_extract(inp, 'sequence_id\\?": ([0-9]+)', 1) AS INTEGER) > 1 THEN 1 ELSE 0 END) AS followups,
       AVG(ms) AS avg_ms,
       MAX(substr(regexp_extract(inp, 'query\\?": \\?"([^"\\]{1,400})', 1), 1, 180)) AS sample_request
FROM steps
WHERE name = 'delegate_to_agent'
GROUP BY COALESCE(regexp_extract(inp, 'agent_name\\?": \\?"([^"\\]+)', 1), regexp_extract(inp, 'bot_definition_id\\?": \\?"([^"\\]+)', 1), 'Unknown agent')
ORDER BY 2 DESC

-- @section objects
{base}
SELECT COALESCE(regexp_extract(inp, '(?i)\bFROM\s+([A-Za-z0-9_]+)\s*(WHERE|ORDER|GROUP|LIMIT|WITH|USING|\z|")', 1),
                regexp_extract(inp, '(?i)\bFROM\s+([A-Za-z0-9_]+)', 1), 'Unparsed') AS object,
       COUNT(*) AS queries, COUNT(DISTINCT sid) AS sessions,
       SUM(CASE WHEN regexp_like(outp, '"count\\?": 0,') AND inp NOT LIKE '%COUNT()%' THEN 1 ELSE 0 END) AS zero_results,
       SUM(CASE WHEN inp LIKE '%COUNT()%' THEN 0 ELSE CAST(COALESCE(regexp_extract(outp, '"count\\?": ([0-9]+)', 1), '0') AS BIGINT) END) AS records,
       SUM(CASE WHEN inp LIKE '%COUNT()%' THEN 1 ELSE 0 END) AS count_queries,
       AVG(ms) AS avg_ms
FROM steps
WHERE name = 'soql'
GROUP BY COALESCE(regexp_extract(inp, '(?i)\bFROM\s+([A-Za-z0-9_]+)\s*(WHERE|ORDER|GROUP|LIMIT|WITH|USING|\z|")', 1),
                  regexp_extract(inp, '(?i)\bFROM\s+([A-Za-z0-9_]+)', 1), 'Unparsed')
ORDER BY 2 DESC
LIMIT 25

-- @section query_totals
{base}
SELECT COUNT(*) AS queries, COUNT(DISTINCT sid) AS sessions,
       SUM(CASE WHEN regexp_like(outp, '"count\\?": 0,') AND inp NOT LIKE '%COUNT()%' THEN 1 ELSE 0 END) AS zero_results,
       SUM(CASE WHEN inp LIKE '%COUNT()%' THEN 0 ELSE CAST(COALESCE(regexp_extract(outp, '"count\\?": ([0-9]+)', 1), '0') AS BIGINT) END) AS records,
       SUM(CASE WHEN inp LIKE '%COUNT()%' THEN 1 ELSE 0 END) AS count_queries,
       COUNT(DISTINCT inp) AS distinct_queries
FROM steps
WHERE name = 'soql'

-- @section top_queries
{base}
SELECT substr(regexp_extract(inp, '"query": "([^"]{1,600})', 1), 1, 300) AS query_text,
       COUNT(*) AS runs, COUNT(DISTINCT sid) AS sessions,
       SUM(CASE WHEN regexp_like(outp, '"count\\?": 0,') AND inp NOT LIKE '%COUNT()%' THEN 1 ELSE 0 END) AS zero_results
FROM steps
WHERE name = 'soql'
GROUP BY substr(regexp_extract(inp, '"query": "([^"]{1,600})', 1), 1, 300)
ORDER BY 2 DESC
LIMIT 15

-- @section requests
{base}
SELECT kind, request, COUNT(*) AS runs, COUNT(DISTINCT sid) AS sessions
FROM (
  SELECT 'Skill' AS kind, regexp_extract(inp, 'developer_name\\?": \\?"([^"\\]+)', 1) AS request, sid FROM steps WHERE name = 'use_skill'
  UNION ALL
  SELECT 'Enterprise search' AS kind, lower(regexp_extract(inp, 'query\\?": \\?"([^"\\]{1,300})', 1)) AS request, sid FROM steps WHERE name = 'enterprise_search'
  UNION ALL
  SELECT 'Delegation' AS kind, substr(regexp_extract(inp, 'query\\?": \\?"([^"\\]{1,400})', 1), 1, 160) AS request, sid FROM steps WHERE name = 'delegate_to_agent'
  UNION ALL
  SELECT 'Record lookup' AS kind, regexp_extract(inp, '"(?:object_type|object_api_name|sobject|entity_name|object_name)": "([^"]+)"', 1) AS request, sid FROM steps WHERE name = 'get_salesforce_core_record_content'
) x
WHERE request IS NOT NULL
GROUP BY kind, request
ORDER BY 3 DESC
LIMIT 30

-- @section ease
{base}
{flags}
SELECT COUNT(*) AS sessions,
       SUM(struggled) AS struggled,
       SUM(abandoned) AS abandoned, SUM(ab_scored) AS ab_scored, AVG(deflection) AS avg_deflection,
       SUM(blocked) AS blocked, SUM(recovery) AS recovery_sessions, SUM(recovery_msgs) AS recovery_msgs,
       SUM(CASE WHEN zero_q > 0 THEN 1 ELSE 0 END) AS zero_q_sessions, SUM(zero_q) AS zero_q,
       SUM(CASE WHEN retries > 0 THEN 1 ELSE 0 END) AS retry_sessions, SUM(retries) AS retries,
       SUM(CASE WHEN schema_calls > 0 THEN 1 ELSE 0 END) AS schema_sessions, SUM(schema_calls) AS schema_calls,
       SUM(CASE WHEN turns <= 1 THEN 1 ELSE 0 END) AS one_turn_sessions,
       SUM(CASE WHEN skills > 0 THEN 1 ELSE 0 END) AS skill_sessions,
       SUM(CASE WHEN delegations > 0 THEN 1 ELSE 0 END) AS delegation_sessions,
       SUM(CASE WHEN queries > 0 THEN 1 ELSE 0 END) AS query_sessions,
       SUM(CASE WHEN searches > 0 THEN 1 ELSE 0 END) AS search_sessions,
       SUM(CASE WHEN writes > 0 THEN 1 ELSE 0 END) AS write_sessions,
       SUM(turns) AS turns,
       SUM(failed_actions) AS failed_actions,
       SUM(CASE WHEN failed_actions > 0 THEN 1 ELSE 0 END) AS failed_action_sessions
FROM fl

-- @section skill_struggle
{base}
{flags}
SELECT k.skill AS skill, COUNT(*) AS sessions, SUM(fl.struggled) AS struggled, SUM(fl.abandoned) AS abandoned,
       SUM(fl.recovery) AS recovery, SUM(fl.retries) AS retries
FROM (SELECT DISTINCT sid, regexp_extract(inp, 'developer_name\\?": \\?"([^"\\]+)', 1) AS skill FROM steps WHERE name = 'use_skill') k
JOIN fl ON fl.sid = k.sid
GROUP BY k.skill
ORDER BY 2 DESC
LIMIT 25

-- @section sessions
{base}
{flags}
SELECT sid, started, channel, uid, turns, actions, queries, zero_q, schema_calls, skills, delegations, searches, writes,
       writes_ok, failed_actions, abandoned, ab_scored, deflection, blocked, recovery, retries, struggled
FROM fl
{sessionWhere}
ORDER BY {sessionOrder}, sid
LIMIT {limit} OFFSET {offset}

-- @section sessions_count
-- Row counts behind the Session explorer filter chips and pager (one row).
{base}
{flags}
SELECT COUNT(*) AS n_all,
       SUM(CASE WHEN struggled = 1 THEN 1 ELSE 0 END) AS n_struggled,
       SUM(CASE WHEN struggled = 0 THEN 1 ELSE 0 END) AS n_smooth,
       SUM(CASE WHEN skills > 0 THEN 1 ELSE 0 END) AS n_skill,
       SUM(CASE WHEN delegations > 0 THEN 1 ELSE 0 END) AS n_delegated,
       SUM(CASE WHEN writes > 0 THEN 1 ELSE 0 END) AS n_changed,
       SUM(CASE WHEN failed_actions > 0 THEN 1 ELSE 0 END) AS n_failed
FROM fl

-- =============================================================================================
-- v2 features: comparisons, record changes, patterns, reliability, session timeline
-- =============================================================================================

-- @section writes
, w AS (
  SELECT s.sid, s.iid, s.name, s.t, s.ms, s.inp, s.outp, u.uid,
         CASE WHEN regexp_like(s.name, '(?i)(delete|remove|destroy)') THEN 'Deleted'
              WHEN regexp_like(s.name, '(?i)(update|edit|upsert|modify|patch|merge)') THEN 'Updated'
              WHEN regexp_like(s.name, '(?i)(create|insert|add|clone|new)') THEN 'Created'
              ELSE 'Other change' END AS op,
         CASE WHEN s.outp LIKE '%ACTION_ERROR_RESPONSE%' OR regexp_like(s.outp, 'has_error\\?": true') THEN 'Failed'
              WHEN regexp_like(s.outp, 'needs_confirmation\\?": true') THEN 'Awaiting confirmation'
              WHEN regexp_like(s.outp, '"success\\?": true') OR regexp_like(s.name, '(?i)commit') THEN 'Completed'
              ELSE 'Not confirmed' END AS status,
         COALESCE(NULLIF(regexp_extract(s.outp, 'object_api_name\\?": \\?"([A-Za-z0-9_]+)', 1), ''),
                  regexp_extract(s.inp, '"(?:object_api_name|sobject|sobject_type|object_name|entity_name|objectApiName)": "([A-Za-z0-9_]+)"', 1),
                  CASE WHEN regexp_like(s.name, '(?i)skill') THEN 'GenAiPromptTemplate' END,
                  'Unknown') AS object,
         COALESCE(NULLIF(regexp_extract(s.outp, 'record_id\\?": \\?"([A-Za-z0-9]{15,18})', 1), ''),
                  regexp_extract(s.inp, '"(?:record_id|recordId|id|Id)": "([A-Za-z0-9]{15,18})"', 1)) AS record_id,
         COALESCE(regexp_extract(s.inp, 'developer_name\\?": \\?"([^"\\]+)', 1),
                  regexp_extract(s.inp, '"(?:name|Name|record_name)": "([^"]{1,80})"', 1)) AS target
  FROM steps s
  LEFT JOIN usr u ON u.sid = s.sid
  WHERE regexp_like(s.name, '(?i)(create|insert|update|upsert|edit|modify|patch|merge|delete|remove|destroy|dml|commit|clone)')
    AND NOT regexp_like(s.name, '(?i)^(get|list|search|describe|read|query)_')
)

-- @section write_summary
{base}
{writes}
SELECT op, status, object, name AS action, uid,
       COUNT(*) AS changes, COUNT(DISTINCT sid) AS sessions, COUNT(DISTINCT record_id) AS records,
       MAX(t) AS last_change
FROM w
GROUP BY op, status, object, name, uid
ORDER BY 6 DESC
LIMIT 500

-- @section write_daily
{base}
{writes}
SELECT date_trunc('day', t) AS day, op, status, COUNT(*) AS changes
FROM w
GROUP BY date_trunc('day', t), op, status
ORDER BY 1
LIMIT 2000

-- @section write_steps
{base}
{writes}
SELECT sid, uid, t, name, op, status, object, record_id, target,
       substr(inp, 1, 2500) AS inp, substr(outp, 1, 2500) AS outp
FROM w
ORDER BY t DESC
LIMIT 300

-- @section change_page
-- One page of the change audit trail, filtered by operation, outcome and scope.
{base}
{writes}
SELECT sid, iid, uid, t, name, op, status, object, record_id, target,
       substr(inp, 1, 2500) AS inp, substr(outp, 1, 2500) AS outp
FROM w
{changeWhere}
ORDER BY t DESC, iid
LIMIT {limit} OFFSET {offset}

-- @section change_page_count
{base}
{writes}
SELECT COUNT(*) AS n_all
FROM w
{changeWhere}

-- @section object_360
{base}
{writes}
SELECT object, SUM(reads) AS reads, SUM(empty_reads) AS empty_reads, SUM(rows_read) AS rows_read,
       SUM(created) AS created, SUM(updated) AS updated, SUM(deleted) AS deleted, SUM(failed_writes) AS failed_writes,
       SUM(write_actions) AS write_actions, SUM(opened) AS opened, COUNT(DISTINCT sid) AS sessions
FROM (
  SELECT COALESCE(regexp_extract(inp, '(?i)\bFROM\s+([A-Za-z0-9_]+)\s*(WHERE|ORDER|GROUP|LIMIT|WITH|USING|\z|")', 1),
                  regexp_extract(inp, '(?i)\bFROM\s+([A-Za-z0-9_]+)', 1), 'Unparsed') AS object, sid,
         1 AS reads,
         CASE WHEN regexp_like(outp, '"count\\?": 0,') AND inp NOT LIKE '%COUNT()%' THEN 1 ELSE 0 END AS empty_reads,
         CASE WHEN inp LIKE '%COUNT()%' THEN 0 ELSE CAST(COALESCE(regexp_extract(outp, '"count\\?": ([0-9]+)', 1), '0') AS BIGINT) END AS rows_read,
         0 AS created, 0 AS updated, 0 AS deleted, 0 AS failed_writes, 0 AS write_actions, 0 AS opened
  FROM steps WHERE name = 'soql'
  UNION ALL
  SELECT object, sid, 0, 0, 0,
         CASE WHEN op = 'Created' AND status = 'Completed' THEN 1 ELSE 0 END,
         CASE WHEN op = 'Updated' AND status = 'Completed' THEN 1 ELSE 0 END,
         CASE WHEN op = 'Deleted' AND status = 'Completed' THEN 1 ELSE 0 END,
         CASE WHEN status = 'Failed' THEN 1 ELSE 0 END,
         1, 0
  FROM w
  UNION ALL
  SELECT COALESCE(regexp_extract(inp, '"(?:object_type|object_api_name|sobject)": "([A-Za-z0-9_]+)"', 1), 'Unknown'), sid,
         0, 0, 0, 0, 0, 0, 0, 0, 1
  FROM steps WHERE name = 'get_salesforce_core_record_content'
) x
GROUP BY object
ORDER BY SUM(reads) + SUM(opened) + SUM(write_actions) DESC
LIMIT 40

-- @section user_scorecard
{base}
{flags}
, ut AS (
  SELECT u.uid, COUNT(*) AS turn_count, AVG(x.ms) AS avg_turn_ms, approx_percentile(x.ms, 0.5) AS p50_turn_ms,
         approx_percentile(x.ms, 0.9) AS p90_turn_ms
  FROM (SELECT i.ssot__AiAgentSessionId__c AS sid, date_diff('millisecond', i.ssot__StartTimestamp__c, i.ssot__EndTimestamp__c) AS ms
        FROM ssot__AiAgentInteraction__dlm i
        WHERE i.ssot__AiAgentInteractionType__c = 'TURN' AND i.ssot__AiAgentSessionId__c IN (SELECT sid FROM cw)) x
  JOIN usr u ON u.sid = x.sid
  GROUP BY u.uid
)
SELECT fl.uid AS uid, COUNT(*) AS sessions, COUNT(DISTINCT date_trunc('day', fl.started)) AS active_days,
       MIN(fl.started) AS first_seen, MAX(fl.started) AS last_seen,
       SUM(fl.turns) AS turns, SUM(fl.actions) AS actions, SUM(fl.queries) AS queries, SUM(fl.zero_q) AS zero_q,
       SUM(fl.schema_calls) AS schema_calls, SUM(fl.skills) AS skill_runs,
       SUM(CASE WHEN fl.skills > 0 THEN 1 ELSE 0 END) AS skill_sessions,
       SUM(fl.delegations) AS delegations, SUM(CASE WHEN fl.delegations > 0 THEN 1 ELSE 0 END) AS delegation_sessions,
       SUM(fl.searches) AS searches, SUM(fl.writes) AS writes,
       SUM(fl.struggled) AS struggled, SUM(fl.abandoned) AS abandoned, SUM(fl.ab_scored) AS ab_scored,
       SUM(fl.blocked) AS blocked, SUM(fl.recovery) AS recovery, SUM(fl.retries) AS retries,
       MAX(ut.avg_turn_ms) AS avg_turn_ms, MAX(ut.p50_turn_ms) AS p50_turn_ms, MAX(ut.p90_turn_ms) AS p90_turn_ms
FROM fl LEFT JOIN ut ON ut.uid = fl.uid
WHERE fl.uid IS NOT NULL
GROUP BY fl.uid
ORDER BY 2 DESC
LIMIT 100

-- @section user_skills
{base}
SELECT u.uid AS uid, regexp_extract(s.inp, 'developer_name\\?": \\?"([^"\\]+)', 1) AS skill, COUNT(*) AS runs
FROM steps s JOIN usr u ON u.sid = s.sid
WHERE s.name = 'use_skill'
GROUP BY u.uid, regexp_extract(s.inp, 'developer_name\\?": \\?"([^"\\]+)', 1)
ORDER BY 3 DESC
LIMIT 500

-- @section user_objects
{base}
SELECT u.uid AS uid,
       COALESCE(regexp_extract(s.inp, '(?i)\bFROM\s+([A-Za-z0-9_]+)\s*(WHERE|ORDER|GROUP|LIMIT|WITH|USING|\z|")', 1),
                regexp_extract(s.inp, '(?i)\bFROM\s+([A-Za-z0-9_]+)', 1), 'Unparsed') AS object,
       COUNT(*) AS queries
FROM steps s JOIN usr u ON u.sid = s.sid
WHERE s.name = 'soql'
GROUP BY u.uid, COALESCE(regexp_extract(s.inp, '(?i)\bFROM\s+([A-Za-z0-9_]+)\s*(WHERE|ORDER|GROUP|LIMIT|WITH|USING|\z|")', 1),
                regexp_extract(s.inp, '(?i)\bFROM\s+([A-Za-z0-9_]+)', 1), 'Unparsed')
ORDER BY 3 DESC
LIMIT 500

-- @section user_daily
{base}
SELECT u.uid AS uid, date_trunc('day', c.started) AS day, COUNT(*) AS sessions
FROM cw c JOIN usr u ON u.sid = c.sid
GROUP BY u.uid, date_trunc('day', c.started)
ORDER BY 2
LIMIT 3000

-- @section skill_scorecard
{base}
{flags}
, k AS (
  SELECT sid, t, ms, regexp_extract(inp, 'developer_name\\?": \\?"([^"\\]+)', 1) AS skill,
         regexp_extract(outp, '"label\\?": \\?"([^"\\]+)', 1) AS label,
         CASE WHEN outp LIKE '%ACTION_ERROR_RESPONSE%' THEN 1 ELSE 0 END AS err
  FROM steps WHERE name = 'use_skill'
),
kr AS (
  SELECT skill, MAX(label) AS label, COUNT(*) AS runs, AVG(ms) AS avg_ms, approx_percentile(ms, 0.5) AS p50_ms,
         approx_percentile(ms, 0.9) AS p90_ms, SUM(err) AS errors, MIN(t) AS first_run, MAX(t) AS last_run,
         COUNT(DISTINCT date_trunc('day', t)) AS active_days
  FROM k GROUP BY skill
),
ks AS (
  SELECT k2.skill, COUNT(*) AS sessions, COUNT(DISTINCT fl.uid) AS users, SUM(fl.struggled) AS struggled,
         SUM(fl.abandoned) AS abandoned, SUM(fl.ab_scored) AS ab_scored, SUM(fl.recovery) AS recovery,
         SUM(fl.blocked) AS blocked, SUM(fl.retries) AS retries, SUM(fl.queries) AS queries, SUM(fl.zero_q) AS zero_q,
         SUM(fl.turns) AS turns, SUM(fl.delegations) AS delegations, SUM(fl.schema_calls) AS schema_calls
  FROM (SELECT DISTINCT sid, skill FROM k) k2 JOIN fl ON fl.sid = k2.sid
  GROUP BY k2.skill
)
SELECT kr.skill AS skill, kr.label AS label, kr.runs AS runs, kr.avg_ms AS avg_ms, kr.p50_ms AS p50_ms, kr.p90_ms AS p90_ms,
       kr.errors AS errors, kr.first_run AS first_run, kr.last_run AS last_run, kr.active_days AS active_days,
       ks.sessions AS sessions, ks.users AS users, ks.struggled AS struggled, ks.abandoned AS abandoned, ks.ab_scored AS ab_scored,
       ks.recovery AS recovery, ks.blocked AS blocked, ks.retries AS retries, ks.queries AS queries, ks.zero_q AS zero_q,
       ks.turns AS turns, ks.delegations AS delegations, ks.schema_calls AS schema_calls
FROM kr LEFT JOIN ks ON ks.skill = kr.skill
ORDER BY 3 DESC
LIMIT 50

-- @section skill_weekly
{base}
SELECT date_trunc('week', s.t) AS week, regexp_extract(s.inp, 'developer_name\\?": \\?"([^"\\]+)', 1) AS skill,
       COUNT(*) AS runs, COUNT(DISTINCT u.uid) AS users
FROM steps s LEFT JOIN usr u ON u.sid = s.sid
WHERE s.name = 'use_skill'
GROUP BY date_trunc('week', s.t), regexp_extract(s.inp, 'developer_name\\?": \\?"([^"\\]+)', 1)
ORDER BY 1
LIMIT 2000

-- @section skill_objects
{base}
SELECT k.skill AS skill,
       COALESCE(regexp_extract(q.inp, '(?i)\bFROM\s+([A-Za-z0-9_]+)\s*(WHERE|ORDER|GROUP|LIMIT|WITH|USING|\z|")', 1),
                regexp_extract(q.inp, '(?i)\bFROM\s+([A-Za-z0-9_]+)', 1), 'Unparsed') AS object,
       COUNT(*) AS queries,
       SUM(CASE WHEN regexp_like(q.outp, '"count\\?": 0,') AND q.inp NOT LIKE '%COUNT()%' THEN 1 ELSE 0 END) AS zero_results
FROM (SELECT DISTINCT sid, regexp_extract(inp, 'developer_name\\?": \\?"([^"\\]+)', 1) AS skill FROM steps WHERE name = 'use_skill') k
JOIN steps q ON q.sid = k.sid AND q.name = 'soql'
GROUP BY k.skill, COALESCE(regexp_extract(q.inp, '(?i)\bFROM\s+([A-Za-z0-9_]+)\s*(WHERE|ORDER|GROUP|LIMIT|WITH|USING|\z|")', 1),
                regexp_extract(q.inp, '(?i)\bFROM\s+([A-Za-z0-9_]+)', 1), 'Unparsed')
ORDER BY 3 DESC
LIMIT 300

-- @section heatmap
{base}
SELECT day_of_week(started) AS dow, extract(hour FROM started) AS hr, COUNT(*) AS sessions
FROM cw
GROUP BY day_of_week(started), extract(hour FROM started)

-- @section latency
{base}
SELECT name AS action, COUNT(*) AS runs, AVG(ms) AS avg_ms, approx_percentile(ms, 0.5) AS p50_ms,
       approx_percentile(ms, 0.9) AS p90_ms, MAX(ms) AS max_ms, SUM(ms) AS total_ms,
       SUM(CASE WHEN outp LIKE '%ACTION_ERROR_RESPONSE%' THEN 1 ELSE 0 END) AS errors
FROM steps
GROUP BY name
ORDER BY 6 DESC

-- @section paths
{base}
{flags}
, d AS (
  SELECT sid, name, t, LAG(name) OVER (PARTITION BY sid ORDER BY t) AS prev
  FROM steps WHERE name NOT IN ('date_calculator', 'org_info', 'user_info')
),
r AS (
  SELECT sid, name, ROW_NUMBER() OVER (PARTITION BY sid ORDER BY t) AS rn
  FROM d WHERE prev IS NULL OR prev <> name
),
p AS (
  SELECT sid, MAX(CASE WHEN rn = 1 THEN name END) AS a1, MAX(CASE WHEN rn = 2 THEN name END) AS a2,
         MAX(CASE WHEN rn = 3 THEN name END) AS a3
  FROM r WHERE rn <= 3 GROUP BY sid
)
SELECT p.a1 AS a1, p.a2 AS a2, p.a3 AS a3, COUNT(*) AS sessions, SUM(fl.struggled) AS struggled
FROM p JOIN fl ON fl.sid = p.sid
GROUP BY p.a1, p.a2, p.a3
ORDER BY 4 DESC
LIMIT 15

-- @section transitions
{base}
SELECT prev AS from_action, name AS to_action, COUNT(*) AS times, COUNT(DISTINCT sid) AS sessions
FROM (SELECT sid, name, LAG(name) OVER (PARTITION BY sid ORDER BY t) AS prev FROM steps) x
WHERE prev IS NOT NULL
GROUP BY prev, name
ORDER BY 3 DESC
LIMIT 25

-- @section failures
{base}
SELECT action, error_code, reason, COUNT(*) AS failures, COUNT(DISTINCT sid) AS sessions, MAX(t) AS last_seen
FROM (
  SELECT name AS action, sid, t,
         COALESCE(regexp_extract(outp, 'errorCode\\*":\\*"([A-Z_]+)', 1),
                  regexp_extract(outp, '"error": "([A-Za-z]+Error)', 1),
                  CASE WHEN regexp_like(outp, 'has_error\\?": true') THEN 'ACTION_REPORTED_ERROR' END, 'ERROR') AS error_code,
         COALESCE(regexp_extract(outp, '(No such column ''[A-Za-z0-9_]+'' on entity ''[A-Za-z0-9_]+'')', 1),
                  regexp_extract(outp, '(Invalid field: ''[A-Za-z0-9_.]+'')', 1),
                  regexp_extract(outp, '(No skill named ''[A-Za-z0-9_]+'')', 1),
                  regexp_extract(outp, '(sObject type ''[A-Za-z0-9_]+'' is not supported)', 1),
                  regexp_extract(outp, '(Invalid aggregate function: [A-Z_]+)', 1),
                  regexp_extract(outp, '(missing value at ''[A-Za-z]+'')', 1),
                  regexp_extract(outp, '(unexpected token: ''?[A-Za-z0-9_]+''?)', 1),
                  CASE WHEN outp LIKE '%not currently enabled%' THEN 'Feature not enabled for this user or org' END,
                  CASE WHEN regexp_like(outp, '(?i)(connection reset|connection aborted|timed out|timeout)') THEN 'Connection dropped or timed out' END,
                  CASE WHEN regexp_like(outp, '(?i)insufficient (access|privileges)') THEN 'Insufficient access' END,
                  CASE WHEN regexp_extract(outp, 'failed: ([0-9]{3})', 1) IS NOT NULL THEN 'Request rejected (HTTP ' || regexp_extract(outp, 'failed: ([0-9]{3})', 1) || ')' END,
                  'Other error') AS reason
  FROM steps
  WHERE outp LIKE '%ACTION_ERROR_RESPONSE%' OR regexp_like(outp, 'has_error\\?": true')
) x
GROUP BY action, error_code, reason
ORDER BY 4 DESC
LIMIT 60

-- @section timeline
{base}
SELECT s.iid AS iid, s.t AS t, s.name AS name, s.ms AS ms,
       regexp_extract(s.inp, 'developer_name\\?": \\?"([^"\\]+)', 1) AS skill,
       CASE WHEN s.name = 'soql' THEN COALESCE(regexp_extract(s.inp, '(?i)\bFROM\s+([A-Za-z0-9_]+)\s*(WHERE|ORDER|GROUP|LIMIT|WITH|USING|\z|")', 1),
                regexp_extract(s.inp, '(?i)\bFROM\s+([A-Za-z0-9_]+)', 1))
            ELSE COALESCE(NULLIF(regexp_extract(s.outp, 'object_api_name\\?": \\?"([A-Za-z0-9_]+)', 1), ''),
                          regexp_extract(s.inp, '"(?:object_api_name|sobject|entity_name|object_name)": "([A-Za-z0-9_]+)"', 1)) END AS object,
       CASE WHEN s.name = 'soql' AND s.inp NOT LIKE '%COUNT()%' THEN regexp_extract(s.outp, '"count\\?": ([0-9]+)', 1) END AS rows_returned,
       regexp_extract(s.inp, 'agent_name\\?": \\?"([^"\\]+)', 1) AS agent,
       CASE WHEN s.outp LIKE '%ACTION_ERROR_RESPONSE%' OR regexp_like(s.outp, 'has_error\\?": true') THEN 1 ELSE 0 END AS failed,
       COALESCE(regexp_extract(s.outp, 'errorCode\\*":\\*"([A-Z_]+)', 1), regexp_extract(s.outp, '"error": "([A-Za-z]+Error)', 1)) AS error_code,
       CASE WHEN regexp_like(s.outp, 'needs_confirmation\\?": true') THEN 1 ELSE 0 END AS needs_confirmation,
       substr(s.inp, 1, 6000) AS inp, substr(s.outp, 1, 6000) AS outp
FROM steps s
WHERE s.sid = '{sid}'
ORDER BY s.t
LIMIT 400

-- @section timeline_turns
{base}
SELECT i.ssot__Id__c AS iid, i.ssot__StartTimestamp__c AS started,
       date_diff('millisecond', i.ssot__StartTimestamp__c, i.ssot__EndTimestamp__c) AS ms,
       i.ssot__AiAgentInteractionType__c AS kind
FROM ssot__AiAgentInteraction__dlm i
WHERE i.ssot__AiAgentSessionId__c = '{sid}' AND i.ssot__AiAgentSessionId__c IN (SELECT sid FROM cw)
ORDER BY i.ssot__StartTimestamp__c
LIMIT 200

-- =============================================================================================
-- v3 features: conversation transcript, search, read-query templates, outputs, wait breakdown
-- =============================================================================================

-- @section session_info
{base}
{flags}
SELECT sid, started, channel, uid, turns, actions, queries, zero_q, schema_calls, skills, delegations, searches, writes,
       writes_ok, failed_actions, abandoned, ab_scored, deflection, blocked, recovery, retries, struggled,
       (SELECT MAX(c2.ended) FROM cw c2 WHERE c2.sid = '{sid}') AS ended
FROM fl
WHERE sid = '{sid}'

-- @section transcript
{base}
SELECT m.ssot__AiAgentInteractionId__c AS iid, m.ssot__MessageSentTimestamp__c AS sent,
       m.ssot__AiAgentInteractionMessageType__c AS kind, substr(m.ssot__ContentText__c, 1, 40000) AS content
FROM ssot__AiAgentInteractionMessage__dlm m
WHERE m.ssot__AiAgentSessionId__c = '{sid}' AND m.ssot__AiAgentSessionId__c IN (SELECT sid FROM cw)
ORDER BY m.ssot__MessageSentTimestamp__c
LIMIT 300

-- @section search_hits
{base}
SELECT x.sid AS sid, MIN(c.started) AS started, MAX(u.uid) AS uid, x.kind AS kind, COUNT(*) AS hits, MIN(x.snip) AS snippet
FROM (
  SELECT m.ssot__AiAgentSessionId__c AS sid, 'Coworker reply' AS kind,
         substr(m.ssot__ContentText__c, greatest(strpos(lower(m.ssot__ContentText__c), '{kw}') - 90, 1), 260) AS snip
  FROM ssot__AiAgentInteractionMessage__dlm m
  WHERE m.ssot__AiAgentInteractionMessageType__c = 'Output'
    AND m.ssot__AiAgentSessionId__c IN (SELECT sid FROM cw)
    AND lower(m.ssot__ContentText__c) LIKE '%{kw}%'
  UNION ALL
  SELECT sid, name AS kind, substr(inp, greatest(strpos(lower(inp), '{kw}') - 90, 1), 260) AS snip
  FROM steps
  WHERE lower(inp) LIKE '%{kw}%'
) x
JOIN cw c ON c.sid = x.sid
LEFT JOIN usr u ON u.sid = x.sid
GROUP BY x.sid, x.kind
ORDER BY 2 DESC
LIMIT 300

-- @section query_templates
{base}
SELECT tpl, MAX(obj) AS object, COUNT(*) AS runs, COUNT(DISTINCT sid) AS sessions, COUNT(DISTINCT uid) AS users,
       COUNT(DISTINCT q) AS variants, SUM(zero) AS zero_results, SUM(failed) AS failed,
       AVG(CASE WHEN failed = 0 AND is_count = 0 THEN rows_returned END) AS avg_rows,
       AVG(ms) AS avg_ms, approx_percentile(ms, 0.9) AS p90_ms, MAX(t) AS last_run, MIN(q) AS example
FROM (
  SELECT s.sid, u.uid, s.t, s.ms, s.q,
         regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(s.q, '\\n', ' ', 'g'),
           '(&#39;|\\?'')[^''&\\]*(&#39;|\\?'')', '?', 'g'),
           '[0-9]{4}-[0-9]{2}-[0-9]{2}(T[0-9:.]+(Z|[+-][0-9:]+)?)?', '?', 'g'),
           '\b[0-9]+(\.[0-9]+)?\b', '?', 'g'), '\s+', ' ', 'g') AS tpl,
         COALESCE(regexp_extract(s.q, '(?i)\bFROM\s+([A-Za-z0-9_]+)', 1), 'Unparsed') AS obj,
         CASE WHEN regexp_like(s.outp, '"count\\?": 0,') AND s.q NOT LIKE '%COUNT()%' THEN 1 ELSE 0 END AS zero,
         CASE WHEN s.outp LIKE '%ACTION_ERROR_RESPONSE%' THEN 1 ELSE 0 END AS failed,
         CASE WHEN s.q LIKE '%COUNT()%' THEN 1 ELSE 0 END AS is_count,
         CAST(COALESCE(regexp_extract(s.outp, '"count\\?": ([0-9]+)', 1), '0') AS BIGINT) AS rows_returned
  FROM (SELECT sid, t, ms, outp, regexp_extract(inp, '"query": "([^"]{1,1000})', 1) AS q FROM steps WHERE name = 'soql') s
  LEFT JOIN usr u ON u.sid = s.sid
  WHERE s.q IS NOT NULL
) x
GROUP BY tpl
ORDER BY 3 DESC
LIMIT 60

-- @section soql_steps
{base}
SELECT sid, t, ms, regexp_extract(inp, '"query": "([^"]{1,1000})', 1) AS q,
       CASE WHEN outp LIKE '%ACTION_ERROR_RESPONSE%' THEN 1 ELSE 0 END AS failed,
       CASE WHEN regexp_like(outp, '"count\\?": 0,') AND inp NOT LIKE '%COUNT()%' THEN 1 ELSE 0 END AS zero
FROM steps
WHERE name = 'soql'
ORDER BY t DESC
LIMIT 2000

-- @section slow_queries
{base}
SELECT sid, t, ms, regexp_extract(inp, '"query": "([^"]{1,1000})', 1) AS q,
       COALESCE(regexp_extract(inp, '(?i)\bFROM\s+([A-Za-z0-9_]+)', 1), 'Unparsed') AS object,
       regexp_extract(outp, '"count\\?": ([0-9]+)', 1) AS rows_returned
FROM steps
WHERE name = 'soql'
ORDER BY ms DESC
LIMIT 12

-- @section problem_queries
{base}
SELECT sid, t, ms, regexp_extract(inp, '"query": "([^"]{1,1000})', 1) AS q,
       COALESCE(regexp_extract(inp, '(?i)\bFROM\s+([A-Za-z0-9_]+)', 1), 'Unparsed') AS object,
       CASE WHEN outp LIKE '%ACTION_ERROR_RESPONSE%' THEN 'Failed' ELSE 'Empty result' END AS problem,
       regexp_extract(outp, 'errorCode\\*":\\*"([A-Z_]+)', 1) AS error_code,
       COALESCE(regexp_extract(outp, '(No such column ''[A-Za-z0-9_]+'' on entity ''[A-Za-z0-9_]+'')', 1),
                regexp_extract(outp, '(Invalid field: ''[A-Za-z0-9_.]+'')', 1),
                regexp_extract(outp, '(Invalid aggregate function: [A-Z_]+)', 1),
                regexp_extract(outp, '(missing value at ''[A-Za-z]+'')', 1),
                regexp_extract(outp, '(unexpected token: ''?[A-Za-z0-9_]+''?)', 1),
                regexp_extract(outp, '(sObject type ''[A-Za-z0-9_]+'' is not supported)', 1)) AS reason
FROM steps
WHERE name = 'soql'
  AND (outp LIKE '%ACTION_ERROR_RESPONSE%' OR (regexp_like(outp, '"count\\?": 0,') AND inp NOT LIKE '%COUNT()%'))
ORDER BY t DESC
LIMIT 80

-- @section outputs
{base}
SELECT kind, COUNT(*) AS outputs, COUNT(DISTINCT sid) AS sessions
FROM (
  SELECT m.ssot__AiAgentSessionId__c AS sid,
         regexp_extract(m.ssot__ContentText__c, 'copilotActionOutput/([A-Za-z0-9_]+)', 1) AS kind
  FROM ssot__AiAgentInteractionMessage__dlm m
  WHERE m.ssot__AiAgentInteractionMessageType__c = 'Output' AND m.ssot__AiAgentSessionId__c IN (SELECT sid FROM cw)
  UNION ALL
  SELECT m.ssot__AiAgentSessionId__c, 'Reply with a table'
  FROM ssot__AiAgentInteractionMessage__dlm m
  WHERE m.ssot__AiAgentInteractionMessageType__c = 'Output' AND m.ssot__AiAgentSessionId__c IN (SELECT sid FROM cw)
    AND regexp_like(m.ssot__ContentText__c, '\|\s*:?-{3,}')
  UNION ALL
  SELECT m.ssot__AiAgentSessionId__c, 'Reply with links'
  FROM ssot__AiAgentInteractionMessage__dlm m
  WHERE m.ssot__AiAgentInteractionMessageType__c = 'Output' AND m.ssot__AiAgentSessionId__c IN (SELECT sid FROM cw)
    AND regexp_like(m.ssot__ContentText__c, '\]\((https?:|/)')
) x
WHERE kind IS NOT NULL
GROUP BY kind
ORDER BY 2 DESC

-- @section reply_stats
{base}
SELECT COUNT(*) AS replies, AVG(length(m.ssot__ContentText__c)) AS avg_chars,
       approx_percentile(length(m.ssot__ContentText__c), 0.5) AS p50_chars,
       MAX(m.ssot__MessageSentTimestamp__c) AS last_reply
FROM ssot__AiAgentInteractionMessage__dlm m
WHERE m.ssot__AiAgentInteractionMessageType__c = 'Output' AND m.ssot__AiAgentSessionId__c IN (SELECT sid FROM cw)

-- @section wait_breakdown
{base}
SELECT COUNT(*) AS turns, SUM(t.ms) AS turn_ms, SUM(COALESCE(a.action_ms, 0)) AS action_ms,
       SUM(CASE WHEN a.actions IS NULL THEN 1 ELSE 0 END) AS no_action_turns,
       approx_percentile(t.ms - COALESCE(a.action_ms, 0), 0.5) AS p50_reasoning_ms,
       approx_percentile(COALESCE(a.action_ms, 0), 0.5) AS p50_action_ms
FROM (SELECT i.ssot__Id__c AS iid, date_diff('millisecond', i.ssot__StartTimestamp__c, i.ssot__EndTimestamp__c) AS ms
      FROM ssot__AiAgentInteraction__dlm i
      WHERE i.ssot__AiAgentInteractionType__c = 'TURN' AND i.ssot__AiAgentSessionId__c IN (SELECT sid FROM cw)) t
LEFT JOIN (SELECT iid, SUM(ms) AS action_ms, COUNT(*) AS actions FROM steps GROUP BY iid) a ON a.iid = t.iid

-- @section write_totals
{base}
{writes}
SELECT op, status, CASE WHEN object = 'GenAiPromptTemplate' THEN 'config' ELSE 'data' END AS scope,
       COUNT(*) AS changes, COUNT(DISTINCT record_id) AS records, COUNT(DISTINCT sid) AS sessions
FROM w
GROUP BY op, status, CASE WHEN object = 'GenAiPromptTemplate' THEN 'config' ELSE 'data' END

-- =============================================================================================
-- v6 features: request themes, per-skill value, follow-through on surfaced records, teams & agents
-- =============================================================================================

-- @section theme_rules
-- One CASE expression classifying a request (TURN). Evaluated top to bottom; the first match wins.
-- Returns 'NN|Theme label' (NN = priority). Inputs: names/skills/agents/objs are '|'-delimited lists, actions = step count.
CASE
  WHEN actions = 0 THEN '11|Conversation only'
  WHEN regexp_like(agents, '(?i)page') OR regexp_like(names, '(?i)\|[a-z_]*page[a-z_]*\|') THEN '01|Page building'
  WHEN regexp_like(names, '\|(create_skill|create_skill_commit|update_skill)\|') THEN '02|Skill authoring'
  WHEN regexp_like(skills, '(?i)(wallboard|service_ops|queue|omni|workload|capacity)')
    OR regexp_like(objs, '\|(AgentWork|AgentWork__c|UserServicePresence|UserServicePresence__c|Group|GroupMember|PendingServiceRouting|ServiceResource|ServicePresenceStatus|ServiceChannel)\|') THEN '03|Service ops monitoring'
  WHEN regexp_like(skills, '(?i)case') OR regexp_like(objs, '\|(Case|CaseMilestone|CaseComment|CaseHistory|EmailMessage|Entitlement|ServiceContract|WorkOrder)\|') THEN '04|Case triage'
  WHEN regexp_like(skills, '(?i)(pipeline|opportunit|deal|forecast|quote)')
    OR regexp_like(objs, '\|(Opportunity|OpportunityLineItem|OpportunityHistory|OpportunityContactRole|Lead|Quote|QuoteLineItem|ForecastingItem|Campaign|CampaignMember)\|') THEN '05|Pipeline research'
  WHEN regexp_like(objs, '\|(Account|Contact|AccountContactRelation|AccountTeamMember)\|') THEN '06|Account & contact lookup'
  WHEN regexp_like(names, '\|enterprise_search\|') OR regexp_like(objs, '(?i)knowledge') THEN '07|Knowledge & search'
  WHEN regexp_like(names, '\|delegate_to_agent\|') THEN '08|Delegated to another agent'
  WHEN regexp_like(names, '\|(soql|get_salesforce_core_record_content|list_salesforce_core_entities|list_salesforce_entity_fields)\|') THEN '09|Data exploration'
  ELSE '10|Org & utility questions'
END

-- @section turnfeat
, tf AS (
  SELECT i.ssot__Id__c AS iid, i.ssot__AiAgentSessionId__c AS sid, i.ssot__StartTimestamp__c AS t,
         date_diff('millisecond', i.ssot__StartTimestamp__c, i.ssot__EndTimestamp__c) AS ms
  FROM ssot__AiAgentInteraction__dlm i
  WHERE i.ssot__AiAgentInteractionType__c = 'TURN' AND i.ssot__AiAgentSessionId__c IN (SELECT sid FROM cw)
),
so AS (
  SELECT iid, t, COALESCE(regexp_extract(inp, '(?i)\bFROM\s+([A-Za-z0-9_]+)\s*(WHERE|ORDER|GROUP|LIMIT|WITH|USING|\z|")', 1),
                          regexp_extract(inp, '(?i)\bFROM\s+([A-Za-z0-9_]+)', 1)) AS obj
  FROM steps WHERE name = 'soql'
  UNION ALL
  SELECT iid, t, regexp_extract(inp, '"(?:object_type|object_api_name|sobject)": "([A-Za-z0-9_]+)"', 1) AS obj
  FROM steps WHERE name = 'get_salesforce_core_record_content'
),
oc AS (SELECT iid, obj, COUNT(*) AS c, MIN(t) AS t0 FROM so WHERE obj IS NOT NULL GROUP BY iid, obj),
po AS (SELECT iid, obj FROM (SELECT iid, obj, ROW_NUMBER() OVER (PARTITION BY iid ORDER BY c DESC, t0) AS rn FROM oc) x WHERE rn = 1),
tob AS (SELECT iid, '|' || array_join(array_agg(obj), '|') || '|' AS objs FROM oc GROUP BY iid),
ts AS (
  SELECT iid, COUNT(*) AS actions,
         SUM(CASE WHEN outp LIKE '%ACTION_ERROR_RESPONSE%' OR regexp_like(outp, 'has_error\\?": true') THEN 1 ELSE 0 END) AS failed,
         SUM(CASE WHEN name = 'soql' AND regexp_like(outp, '"count\\?": 0,') AND inp NOT LIKE '%COUNT()%' THEN 1 ELSE 0 END) AS zero_q,
         '|' || array_join(array_agg(DISTINCT name), '|') || '|' AS names,
         '|' || COALESCE(array_join(array_agg(DISTINCT CASE WHEN name = 'use_skill' THEN regexp_extract(inp, 'developer_name\\?": \\?"([^"\\]+)', 1) END), '|'), '') || '|' AS skills,
         MIN(CASE WHEN name = 'use_skill' THEN regexp_extract(inp, 'developer_name\\?": \\?"([^"\\]+)', 1) END) AS skill,
         '|' || COALESCE(array_join(array_agg(DISTINCT CASE WHEN name = 'delegate_to_agent' THEN COALESCE(regexp_extract(inp, 'agent_name\\?": \\?"([^"\\]+)', 1), 'Unknown agent') END), '|'), '') || '|' AS agents,
         MIN(CASE WHEN name = 'delegate_to_agent' THEN COALESCE(regexp_extract(inp, 'agent_name\\?": \\?"([^"\\]+)', 1), 'Unknown agent') END) AS agent
  FROM steps GROUP BY iid
),
tmsg AS (
  SELECT m.ssot__AiAgentInteractionId__c AS iid,
         MAX(CASE WHEN regexp_like(m.ssot__ContentText__c, '(?i)(not enabled|insufficient access|insufficient privileges|not available in this org|don.t have access|do not have access)') THEN 1 ELSE 0 END) AS blocked,
         MAX(CASE WHEN regexp_like(m.ssot__ContentText__c, '(?i)(unfortunately|sorry|apologi|went wrong|try a different|couldn.t|could not|unable to)') THEN 1 ELSE 0 END) AS recovery
  FROM ssot__AiAgentInteractionMessage__dlm m
  WHERE m.ssot__AiAgentInteractionMessageType__c = 'Output' AND m.ssot__AiAgentSessionId__c IN (SELECT sid FROM cw)
  GROUP BY m.ssot__AiAgentInteractionId__c
),
tt AS (
  SELECT tf.iid, tf.sid, tf.t, tf.ms, u.uid,
         COALESCE(ts.actions, 0) AS actions, COALESCE(ts.failed, 0) AS failed, COALESCE(ts.zero_q, 0) AS zero_q,
         COALESCE(ts.names, '||') AS names, COALESCE(ts.skills, '||') AS skills, COALESCE(ts.agents, '||') AS agents,
         COALESCE(tob.objs, '||') AS objs, ts.skill, ts.agent, po.obj,
         COALESCE(tmsg.blocked, 0) AS blocked, COALESCE(tmsg.recovery, 0) AS recovery
  FROM tf
  LEFT JOIN usr u ON u.sid = tf.sid
  LEFT JOIN ts ON ts.iid = tf.iid
  LEFT JOIN tob ON tob.iid = tf.iid
  LEFT JOIN po ON po.iid = tf.iid
  LEFT JOIN tmsg ON tmsg.iid = tf.iid
),
tc AS (SELECT tt.*, {themeCase} AS tk FROM tt),
th AS (
  SELECT tc.*, CAST(substr(tk, 1, 2) AS INTEGER) AS prio, substr(tk, 4) AS theme,
         CASE WHEN blocked = 1 THEN 0 WHEN actions > 0 AND failed >= actions THEN 0 ELSE 1 END AS answered
  FROM tc
)

-- @section themes
{base}
{turnfeat}
, sp AS (
  SELECT sid, theme FROM (
    SELECT sid, theme, ROW_NUMBER() OVER (PARTITION BY sid ORDER BY c DESC, prio) AS rn
    FROM (SELECT sid, theme, prio, COUNT(*) AS c FROM th GROUP BY sid, theme, prio) a) b
  WHERE rn = 1
),
spc AS (SELECT theme, COUNT(*) AS primary_sessions FROM sp GROUP BY theme)
SELECT th.theme AS theme, MIN(th.prio) AS prio, COUNT(*) AS turns, COUNT(DISTINCT th.sid) AS sessions,
       COUNT(DISTINCT th.uid) AS users, SUM(th.answered) AS answered,
       SUM(CASE WHEN th.failed > 0 THEN 1 ELSE 0 END) AS failed_turns,
       SUM(CASE WHEN th.zero_q > 0 THEN 1 ELSE 0 END) AS zero_turns,
       SUM(th.recovery) AS recovery_turns, SUM(th.blocked) AS blocked_turns,
       SUM(CASE WHEN th.failed > 0 OR th.zero_q > 0 OR th.recovery = 1 OR th.blocked = 1 THEN 1 ELSE 0 END) AS struggle_turns,
       SUM(th.actions) AS actions, AVG(th.ms) AS avg_ms, approx_percentile(th.ms, 0.5) AS p50_ms,
       MIN(th.t) AS first_seen, MAX(th.t) AS last_seen, MAX(th.sid) AS example_sid,
       MAX(spc.primary_sessions) AS primary_sessions
FROM th LEFT JOIN spc ON spc.theme = th.theme
GROUP BY th.theme
ORDER BY 3 DESC

-- @section theme_cube
{base}
{turnfeat}
SELECT theme, prio, uid, COALESCE(skill, '') AS skill, COALESCE(obj, '') AS object, COALESCE(agent, '') AS agent,
       answered, COUNT(*) AS turns, COUNT(DISTINCT sid) AS sessions,
       SUM(CASE WHEN failed > 0 OR zero_q > 0 OR recovery = 1 OR blocked = 1 THEN 1 ELSE 0 END) AS struggle_turns
FROM th
GROUP BY theme, prio, uid, COALESCE(skill, ''), COALESCE(obj, ''), COALESCE(agent, ''), answered
ORDER BY 8 DESC
LIMIT 5000

-- @section theme_weekly
{base}
{turnfeat}
SELECT date_trunc('week', t) AS week, theme, COUNT(*) AS turns, COUNT(DISTINCT sid) AS sessions
FROM th
GROUP BY date_trunc('week', t), theme
ORDER BY 1
LIMIT 3000

-- @section surfaced
-- Case (500) and Opportunity (006) record Ids returned by Coworker's read queries and record opens, one row per
-- record per request. "Id" keys are expanded with a 1..100 numbers table because the engine has no regex-array UNNEST.
{base}
{turnfeat}
, dg AS (SELECT 0 AS d UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4
         UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9),
nn AS (SELECT a.d * 10 + b.d + 1 AS n FROM dg a, dg b),
sr AS (
  SELECT s.sid, s.iid, s.t,
         regexp_extract(split_part(s.outp, '"Id', nn.n + 1), '^\\?": \\?"((?:500|006)[A-Za-z0-9]{12,15})', 1) AS rid
  FROM steps s, nn
  WHERE s.name IN ('soql', 'get_salesforce_core_record_content')
    AND nn.n <= (length(s.outp) - length(replace(s.outp, '"Id', ''))) / 3
)
SELECT sr.rid AS rid, sr.sid AS sid, sr.iid AS iid, MIN(sr.t) AS t, MAX(th.uid) AS uid, MAX(th.theme) AS theme,
       MAX(th.skill) AS skill, COUNT(*) AS mentions
FROM sr LEFT JOIN th ON th.iid = sr.iid
WHERE sr.rid IS NOT NULL
GROUP BY sr.rid, sr.sid, sr.iid
ORDER BY 4 DESC
LIMIT 5000

-- @section surfaced_meta
{base}
SELECT COUNT(*) AS result_steps,
       SUM(CASE WHEN outp LIKE '%_truncated%' THEN 1 ELSE 0 END) AS truncated_results,
       SUM(CASE WHEN (length(outp) - length(replace(outp, '"Id', ''))) / 3 > 100 THEN 1 ELSE 0 END) AS over_cap_results
FROM steps
WHERE name IN ('soql', 'get_salesforce_core_record_content')

-- @section agent_users
-- Every agent with an internal-user (005) participant, per agent and user. Ignores the Coworker scope on purpose.
WITH sess AS (
  SELECT s.ssot__Id__c AS sid, s.ssot__StartTimestamp__c AS started
  FROM ssot__AiAgentSession__dlm s
  WHERE s.ssot__StartTimestamp__c >= TIMESTAMP '{from}' AND s.ssot__StartTimestamp__c < TIMESTAMP '{to}'
),
ag AS (
  SELECT DISTINCT p.ssot__AiAgentSessionId__c AS sid, p.ssot__AiAgentApiName__c AS agent
  FROM ssot__AiAgentSessionParticipant__dlm p
  WHERE p.ssot__AiAgentApiName__c IS NOT NULL AND p.ssot__AiAgentApiName__c <> 'NOT_SET'
    AND p.ssot__AiAgentSessionId__c IN (SELECT sid FROM sess)
),
us AS (
  SELECT p.ssot__AiAgentSessionId__c AS sid, MIN(p.ssot__ParticipantId__c) AS uid
  FROM ssot__AiAgentSessionParticipant__dlm p
  WHERE p.ssot__AiAgentSessionParticipantRole__c = 'USER' AND p.ssot__ParticipantId__c LIKE '005%'
    AND p.ssot__AiAgentSessionId__c IN (SELECT sid FROM sess)
  GROUP BY p.ssot__AiAgentSessionId__c
),
tn AS (
  SELECT i.ssot__AiAgentSessionId__c AS sid, COUNT(*) AS turns
  FROM ssot__AiAgentInteraction__dlm i
  WHERE i.ssot__AiAgentInteractionType__c = 'TURN' AND i.ssot__AiAgentSessionId__c IN (SELECT sid FROM us)
  GROUP BY i.ssot__AiAgentSessionId__c
),
fa AS (
  SELECT i.ssot__AiAgentSessionId__c AS sid, COUNT(*) AS actions,
         SUM(CASE WHEN st.ssot__OutputValueText__c LIKE '%ACTION_ERROR_RESPONSE%' OR regexp_like(st.ssot__OutputValueText__c, 'has_error\\?": true') THEN 1 ELSE 0 END) AS failed
  FROM ssot__AiAgentInteractionStep__dlm st
  JOIN ssot__AiAgentInteraction__dlm i ON st.ssot__AiAgentInteractionId__c = i.ssot__Id__c
  WHERE st.ssot__AiAgentInteractionStepType__c = 'ACTION_STEP' AND i.ssot__AiAgentSessionId__c IN (SELECT sid FROM us)
  GROUP BY i.ssot__AiAgentSessionId__c
)
SELECT ag.agent AS agent, us.uid AS uid, COUNT(*) AS sessions, SUM(COALESCE(tn.turns, 0)) AS turns,
       COUNT(DISTINCT date_trunc('day', sess.started)) AS active_days, MAX(sess.started) AS last_seen,
       SUM(COALESCE(fa.actions, 0)) AS actions, SUM(COALESCE(fa.failed, 0)) AS failed_actions
FROM ag
JOIN us ON us.sid = ag.sid
JOIN sess ON sess.sid = ag.sid
LEFT JOIN tn ON tn.sid = ag.sid
LEFT JOIN fa ON fa.sid = ag.sid
GROUP BY ag.agent, us.uid
ORDER BY 3 DESC
LIMIT 3000

-- ================================================================================================
-- v7: credits & tokens, answer quality, feedback, eligibility
-- ================================================================================================

-- @section usage_cube
-- Generative AI usage (metered units and tokens) recorded on Coworker sessions, per request feature.
{base}
{turnfeat}
, ug AS (
  SELECT u.AiAgentSessionId__c AS sid, u.AiAgentInteractionId__c AS iid, u.UserId__c AS uuid,
         COALESCE(u.GenAiGatewayModelName__c, u.ModelProviderModelName__c, 'No model (action)') AS model,
         COALESCE(u.UsageTypeCode__c, 'Unclassified') AS utype,
         CASE WHEN lower(CAST(u.IsMeteredIndicator__c AS VARCHAR)) = 'true' THEN 1 ELSE 0 END AS metered,
         CASE WHEN lower(CAST(u.IsBillableIndicator__c AS VARCHAR)) = 'true' THEN 1 ELSE 0 END AS billable,
         COALESCE(u.PromptInputTokenCount__c, 0) AS tin, COALESCE(u.PromptCompletionTokenCount__c, 0) AS tout,
         COALESCE(u.PromptTotalTokenCount__c, 0) AS tok, COALESCE(u.UsageQuantity__c, 0) AS units
  FROM AiAgentGenerativeAiUsage_std__dlm u
  WHERE u.AiAgentSessionId__c IN (SELECT sid FROM cw)
)
SELECT COALESCE(th.uid, usr.uid, ug.uuid) AS uid, COALESCE(th.theme, 'Unclassified') AS theme, th.skill, th.obj AS object,
       ug.model, ug.utype, ug.metered, ug.billable,
       COUNT(*) AS events, COUNT(DISTINCT ug.iid) AS requests, COUNT(DISTINCT ug.sid) AS sessions,
       SUM(ug.tin) AS tokens_in, SUM(ug.tout) AS tokens_out, SUM(ug.tok) AS tokens, SUM(ug.units) AS units
FROM ug
LEFT JOIN th ON th.iid = ug.iid
LEFT JOIN usr ON usr.sid = ug.sid
GROUP BY 1, 2, 3, 4, 5, 6, 7, 8
LIMIT 5000

-- @section usage_daily
{base}
SELECT CAST(date_trunc('day', u.Timestamp__c) AS DATE) AS day,
       SUM(COALESCE(u.UsageQuantity__c, 0)) AS units,
       SUM(CASE WHEN lower(CAST(u.IsMeteredIndicator__c AS VARCHAR)) = 'true' THEN COALESCE(u.UsageQuantity__c, 0) ELSE 0 END) AS metered_units,
       SUM(COALESCE(u.PromptTotalTokenCount__c, 0)) AS tokens,
       COUNT(DISTINCT u.AiAgentSessionId__c) AS sessions
FROM AiAgentGenerativeAiUsage_std__dlm u
WHERE u.AiAgentSessionId__c IN (SELECT sid FROM cw)
GROUP BY 1
ORDER BY 1

-- @section usage_sessions
-- Heaviest Coworker sessions by metered units (governance outliers).
{base}
, us AS (
  SELECT u.AiAgentSessionId__c AS sid, COUNT(*) AS events, COUNT(DISTINCT u.AiAgentInteractionId__c) AS requests,
         SUM(COALESCE(u.UsageQuantity__c, 0)) AS units, SUM(COALESCE(u.PromptTotalTokenCount__c, 0)) AS tokens,
         MAX(COALESCE(u.PromptTotalTokenCount__c, 0)) AS max_tokens,
         array_join(array_agg(DISTINCT u.GenAiGatewayModelName__c), ', ') AS models
  FROM AiAgentGenerativeAiUsage_std__dlm u
  WHERE u.AiAgentSessionId__c IN (SELECT sid FROM cw)
  GROUP BY u.AiAgentSessionId__c
)
SELECT us.sid, usr.uid, cw.started, us.events, us.requests, us.units, us.tokens, us.max_tokens, us.models
FROM us JOIN cw ON cw.sid = us.sid LEFT JOIN usr ON usr.sid = us.sid
ORDER BY us.units DESC, us.tokens DESC
LIMIT 25

-- @section usage_feature
-- All usage recorded under the Coworker feature in the period, linked or not to a traced Coworker session.
{base}
SELECT COALESCE(u.FeatureDescriptorName__c, 'Unknown') AS feature,
       CASE WHEN u.AiAgentSessionId__c IN (SELECT sid FROM cw) THEN 1 ELSE 0 END AS linked,
       CASE WHEN lower(CAST(u.IsMeteredIndicator__c AS VARCHAR)) = 'true' THEN 1 ELSE 0 END AS metered,
       COALESCE(u.MeteringSkipReasonCode__c, 'NOT_SKIPPED') AS skip_reason,
       COUNT(*) AS events, SUM(COALESCE(u.UsageQuantity__c, 0)) AS units, SUM(COALESCE(u.PromptTotalTokenCount__c, 0)) AS tokens,
       COUNT(DISTINCT u.UserId__c) AS users
FROM AiAgentGenerativeAiUsage_std__dlm u
WHERE u.Timestamp__c >= TIMESTAMP '{from}' AND u.Timestamp__c < TIMESTAMP '{to}'
  AND (u.FeatureDescriptorName__c = 'AgentforceCoworker' OR u.AiAgentSessionId__c IN (SELECT sid FROM cw))
GROUP BY 1, 2, 3, 4

-- @section feedback
-- Thumbs up / down on generated answers (both feedback models), per feature and user. No comment text.
SELECT 'std' AS src, f.AiApplicationFeatureName__c AS feature, f.FeedbackTypeId__c AS ftype, f.CreatedById__c AS uid,
       CAST(date_trunc('day', f.CreatedDate__c) AS DATE) AS day, COUNT(*) AS n,
       SUM(CASE WHEN a.Id__c IS NOT NULL AND COALESCE(a.FeedbackText__c, a.ApplicationFeedbackText__c) IS NOT NULL THEN 1 ELSE 0 END) AS with_comment
FROM GenAiFeedback_std__dlm f
LEFT JOIN GenAiFeedbackAdditionalInfo_std__dlm a ON a.AiFeedbackId__c = f.Id__c
WHERE f.CreatedDate__c >= TIMESTAMP '{from}' AND f.CreatedDate__c < TIMESTAMP '{to}'
GROUP BY 1, 2, 3, 4, 5
UNION ALL
SELECT 'legacy' AS src, g.feature__c AS feature, g.feedback__c AS ftype, g.userId__c AS uid,
       CAST(date_trunc('day', CAST(g.timestamp__c AS TIMESTAMP)) AS DATE) AS day, COUNT(*) AS n, 0 AS with_comment
FROM GenAIFeedback__dlm g
WHERE CAST(g.timestamp__c AS TIMESTAMP) >= TIMESTAMP '{from}' AND CAST(g.timestamp__c AS TIMESTAMP) < TIMESTAMP '{to}'
GROUP BY 1, 2, 3, 4, 5

-- @section quality_cube
-- Per request: replies that show bare record Ids, reads whose result was shortened, confirmation prompts, writes.
{base}
{turnfeat}
, qm AS (
  SELECT m.ssot__AiAgentInteractionId__c AS iid, COUNT(*) AS replies,
         MAX(CASE WHEN regexp_like(m.ssot__ContentText__c, '(^|[^A-Za-z0-9/=])(001|003|005|006|00Q|00T|00U|500|701|0WO|a[0-9][0-9A-Za-z])[A-Za-z0-9]{12}([A-Za-z0-9]{3})?([^A-Za-z0-9]|$)') THEN 1 ELSE 0 END) AS id_reply,
         MAX(CASE WHEN regexp_like(m.ssot__ContentText__c, '(^|\n)\s*[\[{]\s*\n?\s*"') THEN 1 ELSE 0 END) AS json_reply,
         MAX(CASE WHEN regexp_like(m.ssot__ContentText__c, '(?i)(showing (the )?(first|top) [0-9]+|only (the )?(first|top) [0-9]+|truncated|cut off|too many (records|results|rows)|more than [0-9]+ (records|results|rows|cases)|limited to [0-9]+|partial (list|results)|first [0-9]+ (of|records|results|rows))') THEN 1 ELSE 0 END) AS partial_reply
  FROM ssot__AiAgentInteractionMessage__dlm m
  WHERE m.ssot__AiAgentInteractionMessageType__c = 'Output' AND m.ssot__AiAgentSessionId__c IN (SELECT sid FROM cw)
  GROUP BY m.ssot__AiAgentInteractionId__c
),
qs AS (
  SELECT iid,
         SUM(CASE WHEN name IN ('soql', 'get_salesforce_core_record_content') THEN 1 ELSE 0 END) AS reads,
         SUM(CASE WHEN name IN ('soql', 'get_salesforce_core_record_content') AND outp LIKE '%_truncated%' THEN 1 ELSE 0 END) AS truncated,
         SUM(CASE WHEN (name = 'soql' AND CAST(NULLIF(regexp_extract(inp, '(?i)LIMIT\s+([0-9]+)', 1), '') AS INTEGER) > 1
                   AND CAST(NULLIF(regexp_extract(outp, 'count\\?": ([0-9]+)', 1), '') AS INTEGER) >= CAST(NULLIF(regexp_extract(inp, '(?i)LIMIT\s+([0-9]+)', 1), '') AS INTEGER)) THEN 1 ELSE 0 END) AS capped,
         SUM(CASE WHEN regexp_like(outp, 'needs_confirmation\\?": true') THEN 1 ELSE 0 END) AS confirmations,
         SUM(CASE WHEN regexp_like(name, '(?i)(create|insert|update|upsert|edit|modify|patch|merge|delete|remove|destroy|dml|commit|clone)')
                   AND NOT regexp_like(name, '(?i)^(get|list|search|describe|read|query)_') THEN 1 ELSE 0 END) AS writes
  FROM steps GROUP BY iid
)
SELECT th.theme, th.skill, th.obj AS object, th.uid,
       COUNT(*) AS turns, SUM(COALESCE(qm.replies, 0)) AS replies,
       SUM(COALESCE(qm.id_reply, 0)) AS id_turns, SUM(COALESCE(qm.json_reply, 0)) AS json_turns,
       SUM(CASE WHEN COALESCE(qs.reads, 0) > 0 THEN 1 ELSE 0 END) AS read_turns,
       SUM(CASE WHEN COALESCE(qs.capped, 0) > 0 THEN 1 ELSE 0 END) AS capped_turns,
       SUM(CASE WHEN COALESCE(qs.capped, 0) > 0 OR COALESCE(qm.partial_reply, 0) > 0 THEN 1 ELSE 0 END) AS partial_turns,
       SUM(COALESCE(qm.partial_reply, 0)) AS partial_reply_turns,
       SUM(COALESCE(qs.reads, 0)) AS read_results, SUM(COALESCE(qs.capped, 0)) AS capped_results,
       SUM(COALESCE(qs.truncated, 0)) AS stored_shortened,
       SUM(COALESCE(qs.confirmations, 0)) AS confirmations,
       SUM(CASE WHEN COALESCE(qs.writes, 0) > 0 THEN 1 ELSE 0 END) AS write_turns
FROM th
LEFT JOIN qm ON qm.iid = th.iid
LEFT JOIN qs ON qs.iid = th.iid
GROUP BY 1, 2, 3, 4
LIMIT 5000

-- @section quality_examples
-- Most recent requests with a quality flag (no text; open the session to read it).
{base}
{turnfeat}
, qm AS (
  SELECT m.ssot__AiAgentInteractionId__c AS iid,
         MAX(CASE WHEN regexp_like(m.ssot__ContentText__c, '(^|[^A-Za-z0-9/=])(001|003|005|006|00Q|00T|00U|500|701|0WO|a[0-9][0-9A-Za-z])[A-Za-z0-9]{12}([A-Za-z0-9]{3})?([^A-Za-z0-9]|$)') THEN 1 ELSE 0 END) AS id_reply,
         MAX(CASE WHEN regexp_like(m.ssot__ContentText__c, '(?i)(showing (the )?(first|top) [0-9]+|only (the )?(first|top) [0-9]+|truncated|cut off|too many (records|results|rows)|more than [0-9]+ (records|results|rows|cases)|limited to [0-9]+|partial (list|results)|first [0-9]+ (of|records|results|rows))') THEN 1 ELSE 0 END) AS partial_reply
  FROM ssot__AiAgentInteractionMessage__dlm m
  WHERE m.ssot__AiAgentInteractionMessageType__c = 'Output' AND m.ssot__AiAgentSessionId__c IN (SELECT sid FROM cw)
  GROUP BY m.ssot__AiAgentInteractionId__c
),
qs AS (
  SELECT iid,
         SUM(CASE WHEN (name = 'soql' AND CAST(NULLIF(regexp_extract(inp, '(?i)LIMIT\s+([0-9]+)', 1), '') AS INTEGER) > 1
                   AND CAST(NULLIF(regexp_extract(outp, 'count\\?": ([0-9]+)', 1), '') AS INTEGER) >= CAST(NULLIF(regexp_extract(inp, '(?i)LIMIT\s+([0-9]+)', 1), '') AS INTEGER)) THEN 1 ELSE 0 END) AS capped,
         SUM(CASE WHEN regexp_like(outp, 'needs_confirmation\\?": true') THEN 1 ELSE 0 END) AS confirmations
  FROM steps GROUP BY iid
)
SELECT th.sid, th.iid, th.t, th.uid, th.theme, th.skill, th.obj AS object,
       COALESCE(qm.id_reply, 0) AS id_reply, COALESCE(qs.capped, 0) AS capped, COALESCE(qm.partial_reply, 0) AS partial_reply,
       COALESCE(qs.confirmations, 0) AS confirmations
FROM th
LEFT JOIN qm ON qm.iid = th.iid
LEFT JOIN qs ON qs.iid = th.iid
WHERE COALESCE(qm.id_reply, 0) > 0 OR COALESCE(qs.capped, 0) > 0 OR COALESCE(qm.partial_reply, 0) > 0 OR COALESCE(qs.confirmations, 0) > 0
ORDER BY th.t DESC
LIMIT 100

-- @section confirm_rounds
-- Per session and object: write attempts, confirmation prompts, and the user turns it took to get the change done.
{base}
{writes}
, ch AS (
  SELECT sid, MIN(uid) AS uid, object, COUNT(*) AS attempts,
         SUM(CASE WHEN status = 'Awaiting confirmation' THEN 1 ELSE 0 END) AS confirmations,
         SUM(CASE WHEN status = 'Completed' THEN 1 ELSE 0 END) AS completed,
         SUM(CASE WHEN status = 'Failed' THEN 1 ELSE 0 END) AS failed,
         MIN(t) AS first_t, MIN(CASE WHEN status = 'Completed' THEN t END) AS done_t
  FROM w GROUP BY sid, object
),
ti AS (
  SELECT i.ssot__AiAgentSessionId__c AS sid, i.ssot__StartTimestamp__c AS t
  FROM ssot__AiAgentInteraction__dlm i
  WHERE i.ssot__AiAgentInteractionType__c = 'TURN' AND i.ssot__AiAgentSessionId__c IN (SELECT sid FROM cw)
)
SELECT ch.sid, ch.uid, ch.object, ch.attempts, ch.confirmations, ch.completed, ch.failed, ch.first_t, ch.done_t,
       SUM(CASE WHEN ch.done_t IS NOT NULL AND ti.t > ch.first_t AND ti.t <= ch.done_t THEN 1 ELSE 0 END) AS turns_to_done
FROM ch LEFT JOIN ti ON ti.sid = ch.sid
GROUP BY ch.sid, ch.uid, ch.object, ch.attempts, ch.confirmations, ch.completed, ch.failed, ch.first_t, ch.done_t
LIMIT 5000

-- @section user_last_use
-- Last Coworker session per user, all time (for the list of people with access who have not used it).
SELECT p.ssot__ParticipantId__c AS uid, MAX(s.ssot__StartTimestamp__c) AS last_use, COUNT(DISTINCT s.ssot__Id__c) AS sessions_all
FROM ssot__AiAgentSessionParticipant__dlm p
JOIN ssot__AiAgentSession__dlm s ON s.ssot__Id__c = p.ssot__AiAgentSessionId__c
WHERE p.ssot__AiAgentSessionParticipantRole__c = 'USER'
  AND p.ssot__AiAgentSessionId__c IN (SELECT p1.ssot__AiAgentSessionId__c FROM ssot__AiAgentSessionParticipant__dlm p1
                                      WHERE p1.ssot__AiAgentApiName__c = '{agent}')
GROUP BY p.ssot__ParticipantId__c

