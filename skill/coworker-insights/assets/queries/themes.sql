-- Coworker Insights section: themes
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
