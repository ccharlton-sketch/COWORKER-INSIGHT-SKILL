-- Coworker Insights section: feedback
-- Runtime placeholders: {from}, {to}
SELECT 'std' AS src, f.AiApplicationFeatureName__c AS feature, f.FeedbackTypeId__c AS ftype, f.CreatedById__c AS uid,
       CAST(date_trunc('day', f.CreatedDate__c) AS DATE) AS day, COUNT(*) AS n,
       SUM(CASE WHEN a.Id__c IS NOT NULL AND COALESCE(a.FeedbackText__c, a.ApplicationFeedbackText__c) IS NOT NULL THEN 1 ELSE 0 END) AS with_comment
FROM GenAiFeedback_std__dlm f
LEFT JOIN GenAiFeedbackAdditionalInfo_std__dlm a ON a.AiFeedbackId__c = f.Id__c
WHERE f.CreatedDate__c >= TIMESTAMP '{from}' AND f.CreatedDate__c < TIMESTAMP '{to}'
GROUP BY 1, 2, 3, 4, 5
UNION ALL
SELECT 'legacy' AS src, g.feature__c AS feature, g.feedback__c AS ftype, g.userId__c AS uid,
       CAST(date_trunc('day', CAST(g.timestamp__c AS TIMESTAMP)) AS DATE) AS day, COUNT(*) AS n, 0 AS with_comment
FROM GenAIFeedback__dlm g
WHERE CAST(g.timestamp__c AS TIMESTAMP) >= TIMESTAMP '{from}' AND CAST(g.timestamp__c AS TIMESTAMP) < TIMESTAMP '{to}'
GROUP BY 1, 2, 3, 4, 5
