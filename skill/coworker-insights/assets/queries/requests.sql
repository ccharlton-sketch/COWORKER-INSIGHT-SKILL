-- Coworker Insights section: requests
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
