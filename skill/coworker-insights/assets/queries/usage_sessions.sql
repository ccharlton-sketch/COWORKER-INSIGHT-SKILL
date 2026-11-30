-- Coworker Insights section: usage_sessions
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
