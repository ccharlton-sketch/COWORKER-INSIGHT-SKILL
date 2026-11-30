-- Coworker Insights section: paths
-- Runtime placeholders: {agent}, {from}, {to}, {userFilter}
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
