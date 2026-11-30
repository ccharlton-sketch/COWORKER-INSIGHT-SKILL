-- Coworker Insights section: objects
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
SELECT COALESCE(regexp_extract(inp, '(?i)\bFROM\s+([A-Za-z0-9_]+)\s*(WHERE|ORDER|GROUP|LIMIT|WITH|USING|\z|")', 1),
                regexp_extract(inp, '(?i)\bFROM\s+([A-Za-z0-9_]+)', 1), 'Unparsed') AS object,
       COUNT(*) AS queries, COUNT(DISTINCT sid) AS sessions,
       SUM(CASE WHEN regexp_like(outp, '"count\\?": 0,') AND inp NOT LIKE '%COUNT()%' THEN 1 ELSE 0 END) AS zero_results,
       SUM(CASE WHEN inp LIKE '%COUNT()%' THEN 0 ELSE CAST(COALESCE(regexp_extract(outp, '"count\\?": ([0-9]+)', 1), '0') AS BIGINT) END) AS records,
       SUM(CASE WHEN inp LIKE '%COUNT()%' THEN 1 ELSE 0 END) AS count_queries,
       AVG(ms) AS avg_ms
FROM steps
WHERE name = 'soql'
GROUP BY COALESCE(regexp_extract(inp, '(?i)\bFROM\s+([A-Za-z0-9_]+)\s*(WHERE|ORDER|GROUP|LIMIT|WITH|USING|\z|")', 1),
                  regexp_extract(inp, '(?i)\bFROM\s+([A-Za-z0-9_]+)', 1), 'Unparsed')
ORDER BY 2 DESC
LIMIT 25
