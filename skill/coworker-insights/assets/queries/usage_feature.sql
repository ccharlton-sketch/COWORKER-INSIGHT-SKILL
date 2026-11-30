-- Coworker Insights section: usage_feature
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
