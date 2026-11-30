@IsTest
private class CoworkerInsightsDetailTest {

    private static final String ORG = 'https://example.my.salesforce.com';

    @IsTest
    static void sanitizeRewritesProxyLinks() {
        String s = CoworkerInsightsDetail.sanitize('Open https://cred.egress.example.io/api/v1/worker/sf-proxy/[REDACTED_SF_PROXY_CAP]/lightning/n/x?c=1 now &amp; then', ORG);
        System.assertEquals('Open ' + ORG + '/lightning/n/x?c=1 now & then', s);
        System.assertEquals(null, CoworkerInsightsDetail.sanitize(null, ORG));
    }

    @IsTest
    static void transcriptParsesTextToolsAndOutputs() {
        String content = '|[class SourceTypeMessage {\n    type: propertyType/search__agentMessage\n    property: null\n    value: {content=Let me check.}\n    schema: {}\n    meta: {}\n}, '
            + 'class SourceTypeMessage {\n    type: propertyType/search__toolBatch\n    property: null\n    value: {tools=[{id=tooluse_1, description=Heard back from Quick Pages Agent, count=1, status=success, category=agent_delegation}]}\n    schema: {}\n}, '
            + 'class TargetTypeMessage {\n    type: copilotActionOutput/QuickPages__BuildPagesUrl\n    property: \n    value: {pageUrl=https://h.egress.io/api/v1/worker/sf-proxy/abc/lightning/n/standard-salesforcepages?c__new=QQ}\n    schema: {}\n}]';
        List<Map<String, Object>> parts = CoworkerInsightsDetail.transcriptParts(content, ORG);
        System.assertEquals(3, parts.size());
        System.assertEquals('Let me check.', parts[0].get('text'));
        List<Map<String, Object>> tools = (List<Map<String, Object>>) parts[1].get('tools');
        System.assertEquals('Heard back from Quick Pages Agent', tools[0].get('description'));
        System.assertEquals('success', tools[0].get('status'));
        System.assertEquals('QuickPages__BuildPagesUrl', parts[2].get('name'));
        System.assertEquals(ORG + '/lightning/n/standard-salesforcepages?c__new=QQ', ((List<String>) parts[2].get('links'))[0]);
        System.assertEquals(1, CoworkerInsightsDetail.transcriptParts('plain reply', ORG).size());
        System.assertEquals(0, CoworkerInsightsDetail.transcriptParts('', ORG).size());
    }

    @IsTest
    static void stepDetailCoversActionKinds() {
        Map<String, Object> d = CoworkerInsightsDetail.stepDetail('delegate_to_agent',
            '{"actionName": "delegate_to_agent", "actionInput": {"_truncated": true, "_prefix": "{\\"bot_definition_id\\": \\"QuickPages__PagesCreator\\", \\"query\\": \\"Build a page\\""}}',
            '{"actionResponse": {"count": 1}}', true, ORG);
        System.assertEquals('QuickPages__PagesCreator', d.get('agent'));
        System.assertEquals('Build a page', d.get('request'));

        d = CoworkerInsightsDetail.stepDetail('enterprise_search', '{"actionInput": {"query": "wallboard"}}',
            '{"actionResponse": {"count": 2, "results": [{"fields": {"Name": "Call Volume"}}]}}', true, ORG);
        System.assertEquals('wallboard', d.get('search'));
        System.assertEquals('Call Volume', ((List<String>) d.get('topResults'))[0]);

        d = CoworkerInsightsDetail.stepDetail('get_salesforce_core_record_content', '{"actionInput": {"object_type": "Case", "record_id": "500000000000001AAA"}}',
            '{"actionResponse": {"record": {"CaseNumber": "00001253"}}}', true, ORG);
        System.assertEquals('Case', d.get('object'));
        System.assertEquals(ORG + '/500000000000001AAA', d.get('link'));
        System.assertEquals('00001253', d.get('recordName'));

        d = CoworkerInsightsDetail.stepDetail('update_skill', '{"actionInput": {"developer_name": "wall", "description": "New text"}}',
            '{"actionResponse": {"record_id": "2PT000000000001AAA", "needs_confirmation": true, "object_api_name": "GenAiPromptTemplate", "details": "About to update"}}', true, ORG);
        System.assertEquals('Updated', d.get('op'));
        System.assertEquals('Awaiting confirmation', d.get('status'));
        System.assertEquals('New text', ((Map<String, Object>) d.get('values')).get('Description'));

        d = CoworkerInsightsDetail.stepDetail('soql', '{"actionInput": {"query": "SELECT Id FROM Case"}}',
            '{"actionResponse": {"error": "API request failed: 400 [{\\"errorCode\\":\\"INVALID_FIELD\\"}] https://x.egress.io/api/v1/worker/sf-proxy/q:9443/services"}, "plannerMessageType": "ACTION_ERROR_RESPONSE"}', true, ORG);
        System.assert(String.valueOf(d.get('error')).contains(ORG + '/services'), String.valueOf(d.get('error')));
        System.assert(!String.valueOf(d.get('error')).contains('egress'));

        d = CoworkerInsightsDetail.stepDetail('soql', '{"actionInput": {"query": "SELECT Id FROM Case"}}',
            '{"actionResponse": {"count": 3, "records": [{"Id": "500A", "Subject": "Broken", "Status": "New"', true, ORG);
        List<Map<String, Object>> pv = (List<Map<String, Object>>) d.get('preview');
        System.assertEquals('Broken', pv[0].get('Subject'));

        d = CoworkerInsightsDetail.stepDetail('list_salesforce_entity_fields', '{"actionInput": {"entity_name": "Case", "search": "queue"}}', '{"actionResponse": {"count": 4}}', false, ORG);
        System.assertEquals(2, ((List<String>) d.get('args')).size());
        System.assertEquals('Other change', CoworkerInsightsDetail.writeOp('dml_commit'));
        System.assertEquals('Deleted', CoworkerInsightsDetail.writeOp('delete_record'));
        System.assertEquals('Created', CoworkerInsightsDetail.writeOp('create_record'));
        System.assertEquals('Not confirmed', CoworkerInsightsDetail.writeStatus('create_record', '{}'));
        System.assertEquals('Completed', CoworkerInsightsDetail.writeStatus('create_record', '{"success": true}'));
        System.assertEquals(true, CoworkerInsightsDetail.isWrite('create_record'));
        System.assertEquals(false, CoworkerInsightsDetail.isWrite('get_record'));
    }

    @IsTest
    static void readFieldsHandlesClauses() {
        List<Map<String, Object>> steps = new List<Map<String, Object>>{
            new Map<String, Object>{ 'q' => 'SELECT AccountId, Account.Name, COUNT(Id) c FROM Case WHERE Status != \\\'Closed\\\' AND Priority IN (\\\'High\\\') GROUP BY AccountId, Account.Name ORDER BY COUNT(Id) DESC LIMIT 1', 'zero' => '0', 'failed' => '1' },
            new Map<String, Object>{ 'q' => 'SELECT Id, (SELECT Id FROM Contacts) FROM Account', 'zero' => '1', 'failed' => '0' },
            new Map<String, Object>{ 'q' => null },
            new Map<String, Object>{ 'q' => 'not a query' }
        };
        Set<String> keys = new Set<String>();
        for (Map<String, Object> f : CoworkerInsightsDetail.readFields(steps)) {
            keys.add(f.get('object') + '|' + f.get('clause') + '|' + f.get('field'));
        }
        System.assert(keys.contains('Case|Selected|Account.Name'), String.valueOf(keys));
        System.assert(keys.contains('Case|Filter|Status'), String.valueOf(keys));
        System.assert(keys.contains('Case|Filter|Priority'), String.valueOf(keys));
        System.assert(keys.contains('Case|Group|AccountId'), String.valueOf(keys));
        System.assert(keys.contains('Case|Sort|COUNT(Id)'), String.valueOf(keys));
        System.assert(keys.contains('Account|Selected|Id'), String.valueOf(keys));
    }

    @IsTest
    static void helpers() {
        System.assertEquals('abc…', CoworkerInsightsDetail.clip('abcdef', 3));
        System.assertEquals(null, CoworkerInsightsDetail.clip(null, 3));
        System.assertEquals(null, CoworkerInsightsDetail.jsonString('{"a": "b"}', 'bad key'));
        System.assertEquals('x"y', CoworkerInsightsDetail.jsonString('{"a": "x\\"y"}', 'a'));
        System.assertEquals('SELECT \'a\'', CoworkerInsightsDetail.cleanQuery('SELECT \\\'a\\\''));
        System.assertNotEquals(null, CoworkerInsightsDetail.orgUrl());
        System.assertNotEquals(null, CoworkerInsightsDetail.canViewContent());
    }
}