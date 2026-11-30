-- Coworker Insights section: agent_users
-- Runtime placeholders: {from}, {to}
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
