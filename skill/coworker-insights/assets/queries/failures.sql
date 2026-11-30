-- Coworker Insights section: failures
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
SELECT action, error_code, reason, COUNT(*) AS failures, COUNT(DISTINCT sid) AS sessions, MAX(t) AS last_seen
FROM (
  SELECT name AS action, sid, t,
         COALESCE(regexp_extract(outp, 'errorCode\\*":\\*"([A-Z_]+)', 1),
                  regexp_extract(outp, '"error": "([A-Za-z]+Error)', 1),
                  CASE WHEN regexp_like(outp, 'has_error\\?": true') THEN 'ACTION_REPORTED_ERROR' END, 'ERROR') AS error_code,
         COALESCE(regexp_extract(outp, '(No such column ''[A-Za-z0-9_]+'' on entity ''[A-Za-z0-9_]+'')', 1),
                  regexp_extract(outp, '(Invalid field: ''[A-Za-z0-9_.]+'')', 1),
                  regexp_extract(outp, '(No skill named ''[A-Za-z0-9_]+'')', 1),
                  regexp_extract(outp, '(sObject type ''[A-Za-z0-9_]+'' is not supported)', 1),
                  regexp_extract(outp, '(Invalid aggregate function: [A-Z_]+)', 1),
                  regexp_extract(outp, '(missing value at ''[A-Za-z]+'')', 1),
                  regexp_extract(outp, '(unexpected token: ''?[A-Za-z0-9_]+''?)', 1),
                  CASE WHEN outp LIKE '%not currently enabled%' THEN 'Feature not enabled for this user or org' END,
                  CASE WHEN regexp_like(outp, '(?i)(connection reset|connection aborted|timed out|timeout)') THEN 'Connection dropped or timed out' END,
                  CASE WHEN regexp_like(outp, '(?i)insufficient (access|privileges)') THEN 'Insufficient access' END,
                  CASE WHEN regexp_extract(outp, 'failed: ([0-9]{3})', 1) IS NOT NULL THEN 'Request rejected (HTTP ' || regexp_extract(outp, 'failed: ([0-9]{3})', 1) || ')' END,
                  'Other error') AS reason
  FROM steps
  WHERE outp LIKE '%ACTION_ERROR_RESPONSE%' OR regexp_like(outp, 'has_error\\?": true')
) x
GROUP BY action, error_code, reason
ORDER BY 4 DESC
LIMIT 60
