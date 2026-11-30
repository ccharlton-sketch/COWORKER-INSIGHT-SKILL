-- Coworker Insights section: search_hits
-- Runtime placeholders: {agent}, {from}, {kw}, {to}, {userFilter}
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
SELECT x.sid AS sid, MIN(c.started) AS started, MAX(u.uid) AS uid, x.kind AS kind, COUNT(*) AS hits, MIN(x.snip) AS snippet
FROM (
  SELECT m.ssot__AiAgentSessionId__c AS sid, 'Coworker reply' AS kind,
         substr(m.ssot__ContentText__c, greatest(strpos(lower(m.ssot__ContentText__c), '{kw}') - 90, 1), 260) AS snip
  FROM ssot__AiAgentInteractionMessage__dlm m
  WHERE m.ssot__AiAgentInteractionMessageType__c = 'Output'
    AND m.ssot__AiAgentSessionId__c IN (SELECT sid FROM cw)
    AND lower(m.ssot__ContentText__c) LIKE '%{kw}%'
  UNION ALL
  SELECT sid, name AS kind, substr(inp, greatest(strpos(lower(inp), '{kw}') - 90, 1), 260) AS snip
  FROM steps
  WHERE lower(inp) LIKE '%{kw}%'
) x
JOIN cw c ON c.sid = x.sid
LEFT JOIN usr u ON u.sid = x.sid
GROUP BY x.sid, x.kind
ORDER BY 2 DESC
LIMIT 300
