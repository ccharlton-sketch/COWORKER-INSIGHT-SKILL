-- Coworker Insights section: skill_authoring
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
