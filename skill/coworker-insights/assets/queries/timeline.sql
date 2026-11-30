-- Coworker Insights section: timeline
-- Runtime placeholders: {agent}, {from}, {sid}, {to}, {userFilter}
-- Snapshot deviation from CoworkerInsightsSql: payload excerpts are 1500 characters (source: 6000) to keep the file small.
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
SELECT s.iid AS iid, s.t AS t, s.name AS name, s.ms AS ms,
       regexp_extract(s.inp, 'developer_name\\?": \\?"([^"\\]+)', 1) AS skill,
       CASE WHEN s.name = 'soql' THEN COALESCE(regexp_extract(s.inp, '(?i)\bFROM\s+([A-Za-z0-9_]+)\s*(WHERE|ORDER|GROUP|LIMIT|WITH|USING|\z|")', 1),
                regexp_extract(s.inp, '(?i)\bFROM\s+([A-Za-z0-9_]+)', 1))
            ELSE COALESCE(NULLIF(regexp_extract(s.outp, 'object_api_name\\?": \\?"([A-Za-z0-9_]+)', 1), ''),
                          regexp_extract(s.inp, '"(?:object_api_name|sobject|entity_name|object_name)": "([A-Za-z0-9_]+)"', 1)) END AS object,
       CASE WHEN s.name = 'soql' AND s.inp NOT LIKE '%COUNT()%' THEN regexp_extract(s.outp, '"count\\?": ([0-9]+)', 1) END AS rows_returned,
       regexp_extract(s.inp, 'agent_name\\?": \\?"([^"\\]+)', 1) AS agent,
       CASE WHEN s.outp LIKE '%ACTION_ERROR_RESPONSE%' OR regexp_like(s.outp, 'has_error\\?": true') THEN 1 ELSE 0 END AS failed,
       COALESCE(regexp_extract(s.outp, 'errorCode\\*":\\*"([A-Z_]+)', 1), regexp_extract(s.outp, '"error": "([A-Za-z]+Error)', 1)) AS error_code,
       CASE WHEN regexp_like(s.outp, 'needs_confirmation\\?": true') THEN 1 ELSE 0 END AS needs_confirmation,
       substr(s.inp, 1, 1500) AS inp, substr(s.outp, 1, 1500) AS outp
FROM steps s
WHERE s.sid = '{sid}'
ORDER BY s.t
LIMIT 400
