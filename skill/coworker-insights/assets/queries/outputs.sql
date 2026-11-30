-- Coworker Insights section: outputs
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
