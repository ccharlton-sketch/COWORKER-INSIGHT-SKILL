-- Coworker Insights section: object_360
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
, w AS (
  SELECT s.sid, s.iid, s.name, s.t, s.ms, s.inp, s.outp, u.uid,
         CASE WHEN regexp_like(s.name, '(?i)(delete|remove|destroy)') THEN 'Deleted'
              WHEN regexp_like(s.name, '(?i)(update|edit|upsert|modify|patch|merge)') THEN 'Updated'
              WHEN regexp_like(s.name, '(?i)(create|insert|add|clone|new)') THEN 'Created'
              ELSE 'Other change' END AS op,
         CASE WHEN s.outp LIKE '%ACTION_ERROR_RESPONSE%' OR regexp_like(s.outp, 'has_error\\?": true') THEN 'Failed'
              WHEN regexp_like(s.outp, 'needs_confirmation\\?": true') THEN 'Awaiting confirmation'
              WHEN regexp_like(s.outp, '"success\\?": true') OR regexp_like(s.name, '(?i)commit') THEN 'Completed'
              ELSE 'Not confirmed' END AS status,
         COALESCE(NULLIF(regexp_extract(s.outp, 'object_api_name\\?": \\?"([A-Za-z0-9_]+)', 1), ''),
                  regexp_extract(s.inp, '"(?:object_api_name|sobject|sobject_type|object_name|entity_name|objectApiName)": "([A-Za-z0-9_]+)"', 1),
                  CASE WHEN regexp_like(s.name, '(?i)skill') THEN 'GenAiPromptTemplate' END,
                  'Unknown') AS object,
         COALESCE(NULLIF(regexp_extract(s.outp, 'record_id\\?": \\?"([A-Za-z0-9]{15,18})', 1), ''),
                  regexp_extract(s.inp, '"(?:record_id|recordId|id|Id)": "([A-Za-z0-9]{15,18})"', 1)) AS record_id,
         COALESCE(regexp_extract(s.inp, 'developer_name\\?": \\?"([^"\\]+)', 1),
                  regexp_extract(s.inp, '"(?:name|Name|record_name)": "([^"]{1,80})"', 1)) AS target
  FROM steps s
  LEFT JOIN usr u ON u.sid = s.sid
  WHERE regexp_like(s.name, '(?i)(create|insert|update|upsert|edit|modify|patch|merge|delete|remove|destroy|dml|commit|clone)')
    AND NOT regexp_like(s.name, '(?i)^(get|list|search|describe|read|query)_')
)
SELECT object, SUM(reads) AS reads, SUM(empty_reads) AS empty_reads, SUM(rows_read) AS rows_read,
       SUM(created) AS created, SUM(updated) AS updated, SUM(deleted) AS deleted, SUM(failed_writes) AS failed_writes,
       SUM(write_actions) AS write_actions, SUM(opened) AS opened, COUNT(DISTINCT sid) AS sessions
FROM (
  SELECT COALESCE(regexp_extract(inp, '(?i)\bFROM\s+([A-Za-z0-9_]+)\s*(WHERE|ORDER|GROUP|LIMIT|WITH|USING|\z|")', 1),
                  regexp_extract(inp, '(?i)\bFROM\s+([A-Za-z0-9_]+)', 1), 'Unparsed') AS object, sid,
         1 AS reads,
         CASE WHEN regexp_like(outp, '"count\\?": 0,') AND inp NOT LIKE '%COUNT()%' THEN 1 ELSE 0 END AS empty_reads,
         CASE WHEN inp LIKE '%COUNT()%' THEN 0 ELSE CAST(COALESCE(regexp_extract(outp, '"count\\?": ([0-9]+)', 1), '0') AS BIGINT) END AS rows_read,
         0 AS created, 0 AS updated, 0 AS deleted, 0 AS failed_writes, 0 AS write_actions, 0 AS opened
  FROM steps WHERE name = 'soql'
  UNION ALL
  SELECT object, sid, 0, 0, 0,
         CASE WHEN op = 'Created' AND status = 'Completed' THEN 1 ELSE 0 END,
         CASE WHEN op = 'Updated' AND status = 'Completed' THEN 1 ELSE 0 END,
         CASE WHEN op = 'Deleted' AND status = 'Completed' THEN 1 ELSE 0 END,
         CASE WHEN status = 'Failed' THEN 1 ELSE 0 END,
         1, 0
  FROM w
  UNION ALL
  SELECT COALESCE(regexp_extract(inp, '"(?:object_type|object_api_name|sobject)": "([A-Za-z0-9_]+)"', 1), 'Unknown'), sid,
         0, 0, 0, 0, 0, 0, 0, 0, 1
  FROM steps WHERE name = 'get_salesforce_core_record_content'
) x
GROUP BY object
ORDER BY SUM(reads) + SUM(opened) + SUM(write_actions) DESC
LIMIT 40
