-- Coworker Insights section: delegations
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
