-- Coworker Insights section: query_templates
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
SELECT tpl, MAX(obj) AS object, COUNT(*) AS runs, COUNT(DISTINCT sid) AS sessions, COUNT(DISTINCT uid) AS users,
       COUNT(DISTINCT q) AS variants, SUM(zero) AS zero_results, SUM(failed) AS failed,
       AVG(CASE WHEN failed = 0 AND is_count = 0 THEN rows_returned END) AS avg_rows,
       AVG(ms) AS avg_ms, approx_percentile(ms, 0.9) AS p90_ms, MAX(t) AS last_run, MIN(q) AS example
FROM (
  SELECT s.sid, u.uid, s.t, s.ms, s.q,
         regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(s.q, '\\n', ' ', 'g'),
           '(&#39;|\\?'')[^''&\\]*(&#39;|\\?'')', '?', 'g'),
           '[0-9]{4}-[0-9]{2}-[0-9]{2}(T[0-9:.]+(Z|[+-][0-9:]+)?)?', '?', 'g'),
           '\b[0-9]+(\.[0-9]+)?\b', '?', 'g'), '\s+', ' ', 'g') AS tpl,
         COALESCE(regexp_extract(s.q, '(?i)\bFROM\s+([A-Za-z0-9_]+)', 1), 'Unparsed') AS obj,
         CASE WHEN regexp_like(s.outp, '"count\\?": 0,') AND s.q NOT LIKE '%COUNT()%' THEN 1 ELSE 0 END AS zero,
         CASE WHEN s.outp LIKE '%ACTION_ERROR_RESPONSE%' THEN 1 ELSE 0 END AS failed,
         CASE WHEN s.q LIKE '%COUNT()%' THEN 1 ELSE 0 END AS is_count,
         CAST(COALESCE(regexp_extract(s.outp, '"count\\?": ([0-9]+)', 1), '0') AS BIGINT) AS rows_returned
  FROM (SELECT sid, t, ms, outp, regexp_extract(inp, '"query": "([^"]{1,1000})', 1) AS q FROM steps WHERE name = 'soql') s
  LEFT JOIN usr u ON u.sid = s.sid
  WHERE s.q IS NOT NULL
) x
GROUP BY tpl
ORDER BY 3 DESC
LIMIT 60
