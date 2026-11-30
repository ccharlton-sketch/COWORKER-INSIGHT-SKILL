-- Coworker Insights section: user_last_use
-- Runtime placeholders: {agent}
SELECT p.ssot__ParticipantId__c AS uid, MAX(s.ssot__StartTimestamp__c) AS last_use, COUNT(DISTINCT s.ssot__Id__c) AS sessions_all
FROM ssot__AiAgentSessionParticipant__dlm p
JOIN ssot__AiAgentSession__dlm s ON s.ssot__Id__c = p.ssot__AiAgentSessionId__c
WHERE p.ssot__AiAgentSessionParticipantRole__c = 'USER'
  AND p.ssot__AiAgentSessionId__c IN (SELECT p1.ssot__AiAgentSessionId__c FROM ssot__AiAgentSessionParticipant__dlm p1
                                      WHERE p1.ssot__AiAgentApiName__c = '{agent}')
GROUP BY p.ssot__ParticipantId__c
