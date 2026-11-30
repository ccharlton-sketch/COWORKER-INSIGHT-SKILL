-- Coworker Insights section: quality_cube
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
tc AS (SELECT tt.*, CASE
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
END AS tk FROM tt),
th AS (
  SELECT tc.*, CAST(substr(tk, 1, 2) AS INTEGER) AS prio, substr(tk, 4) AS theme,
         CASE WHEN blocked = 1 THEN 0 WHEN actions > 0 AND failed >= actions THEN 0 ELSE 1 END AS answered
  FROM tc
)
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
