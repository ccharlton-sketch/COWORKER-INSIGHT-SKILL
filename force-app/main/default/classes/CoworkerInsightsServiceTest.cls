@IsTest
private class CoworkerInsightsServiceTest {

    private class MockRunner implements CoworkerInsightsService.QueryRunner {
        public List<String> sqls = new List<String>();
        public Boolean failSkills = false;
        public List<Map<String, Object>> run(String queryName, String sql, String dataSpace) {
            sqls.add(sql);
            if (failSkills && queryName == 'skills') {
                throw new CoworkerInsightsService.CoworkerInsightsException('boom');
            }
            if (queryName == 'write_steps' || queryName == 'change_page') {
                return writeRows();
            }
            if (queryName == 'sessions') {
                return new List<Map<String, Object>>{ new Map<String, Object>{ 'sid' => 'a' }, new Map<String, Object>{ 'sid' => 'b' },
                    new Map<String, Object>{ 'sid' => 'c' } };
            }
            if (queryName == 'sessions_count' || queryName == 'change_page_count') {
                return new List<Map<String, Object>>{ new Map<String, Object>{ 'n_all' => 42, 'n_struggled' => 7 } };
            }
            if (queryName == 'timeline') {
                return new List<Map<String, Object>>{
                    new Map<String, Object>{ 'name' => 'soql', 'iid' => 'i1',
                        'inp' => '{"actionName": "soql", "actionInput": {"query": "SELECT Id, Name FROM Account WHERE Name = \'Acme\' LIMIT 5"}}',
                        'outp' => '{"actionResponse": {"error_message": "", "has_error": false, "count": 1, "records": [{"Id": "001000000000001AAA", "Name": "Acme", "Owner": {"Name": "Ann"}}]}}' }
                };
            }
            if (queryName == 'transcript') {
                return new List<Map<String, Object>>{ new Map<String, Object>{ 'iid' => 'i1',
                    'content' => '|[class SourceTypeMessage {\n    type: propertyType/search__agentMessage\n    property: null\n    value: {content=Hello **there**}\n    schema: {}\n}]' } };
            }
            if (queryName == 'soql_steps') {
                return new List<Map<String, Object>>{ new Map<String, Object>{ 'q' => 'SELECT Id, COUNT(Id) c FROM Case WHERE Status = \'New\' ORDER BY CreatedDate DESC LIMIT 5', 'zero' => '1', 'failed' => '0' } };
            }
            if (queryName == 'search_hits') {
                return new List<Map<String, Object>>{ new Map<String, Object>{ 'sid' => 's1', 'snippet' => 'value: {content=wallboard ready' } };
            }
            if (queryName == 'query_templates') {
                return new List<Map<String, Object>>{ new Map<String, Object>{ 'tpl' => 'SELECT Id FROM Case WHERE Status = ?', 'example' => 'SELECT Id FROM Case WHERE Status = \\\'New\\\'' } };
            }
            if (queryName == 'users') {
                return new List<Map<String, Object>>{
                    new Map<String, Object>{ 'uid' => String.valueOf(UserInfo.getUserId()), 'sessions' => 3, 'active_days' => 2 }
                };
            }
            return new List<Map<String, Object>>{ new Map<String, Object>{ 'value' => 1 } };
        }
    }

    private static List<Map<String, Object>> writeRows() {
        String uid = String.valueOf(UserInfo.getUserId());
        return new List<Map<String, Object>>{
            // Truncated skill draft: fields come from the escaped response prefix.
            new Map<String, Object>{ 'sid' => 's1', 'uid' => uid, 't' => '2026-11-20', 'name' => 'create_skill', 'op' => 'Created',
                'status' => 'Awaiting confirmation', 'object' => 'GenAiPromptTemplate', 'record_id' => null, 'target' => null,
                'inp' => '{"actionName": "create_skill", "actionInput": {"_truncated": true, "_prefix": "{\\"developer_name\\": \\"my_skill\\", \\"description\\": \\"x\\"',
                'outp' => '{"actionResponse": {"_truncated": true, "_prefix": "{\\"needs_confirmation\\": true, \\"fields\\": {\\"MasterLabel\\": \\"My\\", \\"Content\\": \\"a \\\\\\"q\\\\\\" b\\"' },
            // Saved skill: response has an empty field map, so request arguments are used.
            new Map<String, Object>{ 'sid' => 's1', 'uid' => uid, 't' => '2026-11-20', 'name' => 'create_skill_commit', 'op' => 'Created',
                'status' => 'Completed', 'object' => 'GenAiPromptTemplate', 'record_id' => '2PTbm000001eSoFGAU', 'target' => 'my_skill',
                'inp' => '{"actionName": "create_skill_commit", "actionInput": {"developer_name": "my_skill", "label": "My", "body": "b"}}',
                'outp' => '{"actionResponse": {"success": true, "fields": {}}}' },
            // Generic record update with an explicit field map.
            new Map<String, Object>{ 'sid' => 's2', 'uid' => uid, 't' => '2026-11-21', 'name' => 'update_salesforce_record', 'op' => 'Updated',
                'status' => 'Failed', 'object' => 'Case', 'record_id' => '500000000000001AAA', 'target' => null,
                'inp' => '{"actionName": "update_salesforce_record", "actionInput": {"object_api_name": "Case", "record_id": "500000000000001AAA", "fields": {"Status": "Closed", "Priority": "High"}}}',
                'outp' => '{"actionResponse": {"has_error": true}}' },
            new Map<String, Object>{ 'sid' => 's2', 'uid' => uid, 't' => '2026-11-21', 'name' => 'delete_salesforce_record', 'op' => 'Deleted',
                'status' => 'Completed', 'object' => 'Case', 'record_id' => '500000000000001AAA', 'target' => null,
                'inp' => '{"actionInput": {"record_id": "500000000000001AAA"}}', 'outp' => '{"actionResponse": {"success": true}}' }
        };
    }

    private static MockRunner install() {
        MockRunner m = new MockRunner();
        CoworkerInsightsService.runner = m;
        CoworkerInsightsService.sectionsCache = CoworkerInsightsService.parseSections(
            'header\n-- @section base\nWITH cw AS (SELECT 1 FROM x WHERE a = \'{agent}\' AND t >= \'{from}\' AND t < \'{to}\' {userFilter})\n'
            + '-- @section flags\n, fl AS (SELECT 1)\n'
            + '-- @section summary\n{base} SELECT 1\n-- @section turns\n{base} SELECT 1\n-- @section daily\n{base} SELECT 1\n'
            + '-- @section surfaces\n{base} SELECT 1\n-- @section actions\n{base} SELECT 1\n-- @section ease\n{base}\n{flags} SELECT 1\n'
            + '-- @section skills\n{base} SELECT 1\n-- @section users\n{base} SELECT uid\n-- @section skill_authoring\n{base} SELECT 1\n'
            + '-- @section skill_struggle\n{base}{flags} SELECT 1\n-- @section delegations\n{base} SELECT 1\n'
            + '-- @section query_totals\n{base} SELECT 1\n-- @section objects\n{base} SELECT 1\n-- @section top_queries\n{base} SELECT 1\n'
            + '-- @section requests\n{base} SELECT 1\n-- @section sessions\n{base}{flags} SELECT 1 FROM fl {sessionWhere} ORDER BY {sessionOrder} LIMIT {limit} OFFSET {offset}\n'
            + '-- @section sessions_count\n{base}{flags} SELECT COUNT(*) FROM fl\n'
            + '-- @section change_page\n{base}{writes} SELECT 1 FROM w {changeWhere} LIMIT {limit} OFFSET {offset}\n'
            + '-- @section change_page_count\n{base}{writes} SELECT COUNT(*) FROM w {changeWhere}\n'
            + '-- @section writes\n, w AS (SELECT 1)\n'
            + '-- @section user_scorecard\n{base}{flags} SELECT uid\n-- @section user_skills\n{base} SELECT 1\n'
            + '-- @section user_objects\n{base} SELECT 1\n-- @section user_daily\n{base} SELECT 1\n'
            + '-- @section skill_scorecard\n{base}{flags} SELECT 1\n-- @section skill_weekly\n{base} SELECT 1\n'
            + '-- @section skill_objects\n{base} SELECT 1\n-- @section write_summary\n{base}{writes} SELECT 1\n'
            + '-- @section write_daily\n{base}{writes} SELECT 1\n-- @section write_steps\n{base}{writes} SELECT 1\n'
            + '-- @section object_360\n{base}{writes} SELECT 1\n-- @section heatmap\n{base} SELECT 1\n'
            + '-- @section latency\n{base} SELECT 1\n-- @section paths\n{base}{flags} SELECT 1\n'
            + '-- @section transitions\n{base} SELECT 1\n-- @section failures\n{base} SELECT 1\n'
            + '-- @section timeline\n{base} SELECT 1 WHERE sid = \'{sid}\'\n-- @section timeline_turns\n{base} SELECT \'{sid}\'\n'
            + '-- @section session_info\n{base}{flags} SELECT 1\n-- @section transcript\n{base} SELECT 1\n'
            + '-- @section search_hits\n{base} SELECT \'{kw}\'\n-- @section query_templates\n{base} SELECT 1\n'
            + '-- @section soql_steps\n{base} SELECT 1\n-- @section slow_queries\n{base} SELECT 1\n'
            + '-- @section problem_queries\n{base} SELECT 1\n-- @section outputs\n{base} SELECT 1\n'
            + '-- @section reply_stats\n{base} SELECT 1\n-- @section wait_breakdown\n{base} SELECT 1\n'
            + '-- @section write_totals\n{base}{writes} SELECT 1\n'
            + '-- @section theme_rules\nCASE WHEN actions = 0 THEN \'11|Conversation only\' END\n'
            + '-- @section turnfeat\n, th AS (SELECT {themeCase} AS tk)\n-- @section theme_cube\n{base}{turnfeat} SELECT 1');
        return m;
    }

    @IsTest
    static void overviewLoadsAllSectionsAndResolvesUsers() {
        MockRunner m = install();
        Test.startTest();
        Map<String, Object> r = CoworkerInsightsService.load('overview', '2026-11-01', '2026-11-30', null);
        Test.stopTest();
        Map<String, Object> sections = (Map<String, Object>) r.get('sections');
        System.assertEquals(CoworkerInsightsService.VIEW_SECTIONS.get('overview').size(), sections.size());
        System.assert(m.sqls[0].contains('\'SearchAgent\''), 'agent substituted');
        System.assert(m.sqls[0].contains('2026-11-01 00:00:00'), 'from substituted');
        System.assert(m.sqls[0].contains('2026-12-01 00:00:00'), 'to is exclusive next day');
        Map<String, String> names = (Map<String, String>) r.get('userNames');
        System.assertEquals(UserInfo.getName(), names.get(String.valueOf(UserInfo.getUserId())));
    }

    @IsTest
    static void everyViewAndUserFilter() {
        MockRunner m = install();
        String uid = String.valueOf(UserInfo.getUserId()).substring(0, 15);
        for (String v : CoworkerInsightsService.VIEW_SECTIONS.keySet()) {
            Map<String, Object> r = CoworkerInsightsService.load(v, null, null, uid, v == 'session' ? '01a1fae3-fe44-71d7-9d55-a401421c0deb' : null,
                v == 'search' ? 'wallboard' : null);
            System.assertEquals(v, r.get('view'));
        }
        Boolean sawUser = false;
        for (String q : m.sqls) {
            if (q.contains('ssot__ParticipantId__c = \'' + String.valueOf(UserInfo.getUserId()) + '\'')) { sawUser = true; }
        }
        System.assert(sawUser, 'user id normalised to 18 characters');
        Boolean sawFlags = false;
        for (String s : m.sqls) { if (s.contains(', fl AS')) { sawFlags = true; } }
        System.assert(sawFlags, 'flags CTE expanded');
    }

    @IsTest
    static void failedSectionIsReportedNotZero() {
        MockRunner m = install();
        m.failSkills = true;
        Map<String, Object> r = CoworkerInsightsService.load('skills', null, null, null);
        Map<String, String> errors = (Map<String, String>) r.get('errors');
        System.assertEquals('boom', errors.get('skills'));
        System.assert(!((Map<String, Object>) r.get('sections')).containsKey('skills'));
    }

    @IsTest
    static void rejectsBadInput() {
        install();
        List<List<String>> bad = new List<List<String>>{
            new List<String>{ 'nope', null, null, null },
            new List<String>{ 'overview', '2026/11/01', null, null },
            new List<String>{ 'overview', '2026-11-10', '2026-11-01', null },
            new List<String>{ 'overview', null, null, '001000000000000' },
            new List<String>{ 'overview', null, null, '005\' OR 1=1 --' }
        };
        for (List<String> b : bad) {
            try {
                CoworkerInsightsService.load(b[0], b[1], b[2], b[3]);
                System.assert(false, 'expected failure for ' + b);
            } catch (CoworkerInsightsService.CoworkerInsightsException e) {
                System.assertNotEquals(null, e.getMessage());
            }
        }
    }

    @IsTest
    static void realSqlResourceParses() {
        CoworkerInsightsService.sectionsCache = null;
        Map<String, String> s;
        try {
            s = CoworkerInsightsService.sections();
        } catch (CoworkerInsightsService.CoworkerInsightsException e) {
            return; // resource not visible in this context
        }
        for (List<String> names : CoworkerInsightsService.VIEW_SECTIONS.values()) {
            for (String n : names) {
                System.assert(s.containsKey(n), 'missing section ' + n);
            }
        }
        String sql = CoworkerInsightsService.buildSql('ease', new Map<String, String>{ '{agent}' => 'X', '{from}' => 'a', '{to}' => 'b', '{userFilter}' => '' });
        System.assert(!sql.contains('{base}') && !sql.contains('{flags}') && !sql.contains('{agent}'));
        String w = CoworkerInsightsService.buildSql('write_summary', new Map<String, String>{ '{agent}' => 'X', '{from}' => 'a', '{to}' => 'b', '{userFilter}' => '', '{sid}' => '' });
        System.assert(!w.contains('{writes}') && w.contains(', w AS ('));
    }

    @IsTest
    static void sessionsArePagedWithAllowListedFilters() {
        MockRunner m = install();
        Map<String, Object> r = CoworkerInsightsService.load('sessions', null, null, null, null, null, null, new Map<String, String>{
            'offset' => '50', 'limit' => '2', 'count' => '1', 'filter' => 'struggled', 'sort' => 'turns', 'dir' => 'asc' });
        Map<String, Object> page = (Map<String, Object>) r.get('page');
        System.assertEquals(true, page.get('hasMore'), 'look-ahead row means another page exists');
        System.assertEquals(2, ((List<Object>) ((Map<String, Object>) r.get('sections')).get('sessions')).size(), 'look-ahead row dropped');
        System.assertEquals(42, ((Map<String, Object>) page.get('counts')).get('n_all'));
        String sql = m.sqls[0];
        System.assert(sql.contains('WHERE struggled = 1') && sql.contains('ORDER BY turns ASC, started DESC') && sql.contains('LIMIT 3 OFFSET 50'), sql);

        // Unknown values are ignored, never copied into SQL.
        m.sqls.clear();
        r = CoworkerInsightsService.load('sessions', null, null, null, null, null, null, new Map<String, String>{
            'offset' => '-5', 'limit' => '99999999999', 'filter' => 'x; DROP', 'sort' => 'sid; --' });
        page = (Map<String, Object>) r.get('page');
        System.assertEquals(0, page.get('offset'));
        System.assertEquals(500, page.get('limit'));
        System.assert(!page.containsKey('counts'), 'counts only on request');
        System.assert(m.sqls[0].contains('ORDER BY started DESC') && !m.sqls[0].contains('DROP') && !m.sqls[0].contains('struggled'), m.sqls[0]);

        // Without a page request the list keeps its original first-200 behaviour.
        m.sqls.clear();
        r = CoworkerInsightsService.load('sessions', null, null, null, null, null, null);
        System.assert(!r.containsKey('page'));
        System.assert(m.sqls[0].contains('LIMIT 200 OFFSET 0'), m.sqls[0]);
    }

    @IsTest
    static void changeTrailIsPagedAndParsed() {
        MockRunner m = install();
        Map<String, Object> r = CoworkerInsightsService.load('change_page', null, null, null, null, null, null, new Map<String, String>{
            'offset' => '0', 'limit' => '25', 'count' => '1', 'op' => 'Updated', 'status' => 'Failed', 'scope' => 'data' });
        Map<String, Object> sections = (Map<String, Object>) r.get('sections');
        List<Object> log = (List<Object>) sections.get('change_log');
        System.assert(!log.isEmpty() && !sections.containsKey('change_page'));
        System.assertEquals(false, ((Map<String, Object>) r.get('page')).get('hasMore'));
        String sql = m.sqls[0];
        System.assert(sql.contains('op = \'Updated\'') && sql.contains('status = \'Failed\'') && sql.contains('object <> \'GenAiPromptTemplate\''), sql);
        m.sqls.clear();
        CoworkerInsightsService.load('change_page', null, null, null, null, null, null, new Map<String, String>{
            'limit' => '10', 'op' => 'Hacked', 'scope' => 'config' });
        System.assert(!m.sqls[0].contains('Hacked') && m.sqls[0].contains('object = \'GenAiPromptTemplate\''), m.sqls[0]);
    }

    @IsTest
    static void restEndpoint() {
        install();
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/coworker-insights/v1';
        req.httpMethod = 'GET';
        req.params.put('view', 'delegation');
        RestContext.request = req;
        RestContext.response = new RestResponse();
        CoworkerInsightsRest.doGet();
        System.assertEquals(200, RestContext.response.statusCode);
        Map<String, Object> body = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        System.assertEquals('delegation', body.get('view'));

        req.params.put('view', 'bogus');
        RestContext.response = new RestResponse();
        CoworkerInsightsRest.doGet();
        System.assertEquals(400, RestContext.response.statusCode);
    }

    @IsTest
    static void changesDeriveFieldsAndDropPayloads() {
        install();
        Map<String, Object> r = CoworkerInsightsService.load('changes', null, null, null);
        Map<String, Object> sections = (Map<String, Object>) r.get('sections');
        System.assert(!sections.containsKey('write_steps'), 'raw payloads are not returned');
        List<Object> log = (List<Object>) sections.get('change_log');
        System.assertEquals(4, log.size());
        Map<String, Object> draft = (Map<String, Object>) log[0];
        System.assertEquals('MasterLabel, Content', draft.get('fields'));
        System.assertEquals('my_skill', draft.get('target'));
        Map<String, Object> saved = (Map<String, Object>) log[1];
        System.assertEquals('DeveloperName, MasterLabel, Content', saved.get('fields'));
        Map<String, Object> upd = (Map<String, Object>) log[2];
        System.assertEquals('Status, Priority', upd.get('fields'));
        Map<String, Object> del = (Map<String, Object>) log[3];
        System.assertEquals(0, del.get('field_count'));
        List<Object> fields = (List<Object>) sections.get('change_fields');
        System.assertEquals(5, fields.size());
    }

    @IsTest
    static void parserHelpers() {
        System.assertEquals(new List<String>{ 'a', 'b' }, CoworkerInsightsService.keysAt('{"a": {"x": 1}, "b": "q\\"c"', 0));
        System.assertEquals('{"k": "v"}', CoworkerInsightsService.unwrap('{"_prefix": "{\\"k\\": \\"v\\"}'));
        System.assertEquals('plain', CoworkerInsightsService.unwrap('plain'));
        System.assertEquals('', CoworkerInsightsService.unwrap(null));
        System.assertEquals(null, CoworkerInsightsService.normalizeSessionId(' '));
        try {
            CoworkerInsightsService.normalizeSessionId('x\' OR 1=1');
            System.assert(false, 'expected failure');
        } catch (CoworkerInsightsService.CoworkerInsightsException e) {
            System.assertNotEquals(null, e.getMessage());
        }
        try {
            CoworkerInsightsService.load('session', null, null, null, null);
            System.assert(false, 'session id required');
        } catch (CoworkerInsightsService.CoworkerInsightsException e) {
            System.assertNotEquals(null, e.getMessage());
        }
    }

    @IsTest
    static void compareIgnoresUserFilterAndSessionIsSubstituted() {
        MockRunner m = install();
        CoworkerInsightsService.load('compare', null, null, String.valueOf(UserInfo.getUserId()));
        for (String q : m.sqls) {
            System.assert(!q.contains('ssot__ParticipantId__c ='), 'compare view is not user-filtered');
        }
        m.sqls.clear();
        CoworkerInsightsService.load('session', null, null, null, '01a1fae3-fe44-71d7-9d55-a401421c0deb');
        Boolean substituted = false;
        for (String q : m.sqls) {
            substituted = substituted || q.contains('01a1fae3-fe44-71d7-9d55-a401421c0deb');
        }
        System.assert(substituted, 'session id substituted into the session queries');
    }

    @IsTest
    static void sessionViewParsesStepsAndTranscriptWithContent() {
        install();
        CoworkerInsightsDetail.contentOverride = true;
        Map<String, Object> r = CoworkerInsightsService.load('session', null, null, null, '01a1fae3-fe44-71d7-9d55-a401421c0deb', null);
        Map<String, Object> sections = (Map<String, Object>) r.get('sections');
        Map<String, Object> step = ((List<Map<String, Object>>) sections.get('timeline'))[0];
        System.assert(!step.containsKey('inp') && !step.containsKey('outp'), 'raw payloads dropped');
        Map<String, Object> d = (Map<String, Object>) step.get('detail');
        System.assertEquals('SELECT Id, Name FROM Account WHERE Name = \'Acme\' LIMIT 5', d.get('query'));
        System.assertEquals('1', d.get('rows'));
        List<Map<String, Object>> preview = (List<Map<String, Object>>) d.get('preview');
        System.assertEquals('Acme', preview[0].get('Name'));
        System.assertEquals('Ann', preview[0].get('Owner'));
        Map<String, Object> msg = ((List<Map<String, Object>>) sections.get('transcript'))[0];
        List<Map<String, Object>> parts = (List<Map<String, Object>>) msg.get('parts');
        System.assertEquals('Hello **there**', parts[0].get('text'));
        System.assertEquals(true, r.get('contentAccess'));
    }

    @IsTest
    static void contentIsRestrictedWithoutPermission() {
        install();
        CoworkerInsightsDetail.contentOverride = false;
        Map<String, Object> r = CoworkerInsightsService.load('session', null, null, null, '01a1fae3-fe44-71d7-9d55-a401421c0deb', null);
        Map<String, Object> sections = (Map<String, Object>) r.get('sections');
        System.assert(!sections.containsKey('transcript'));
        System.assert(((List<String>) r.get('restricted')).contains('transcript'));
        Map<String, Object> d = (Map<String, Object>) ((List<Map<String, Object>>) sections.get('timeline'))[0].get('detail');
        System.assert(!d.containsKey('preview'), 'no row preview without permission');
        Map<String, Object> s2 = (Map<String, Object>) CoworkerInsightsService.load('search', null, null, null, null, 'wallboard').get('sections');
        System.assertEquals(null, ((List<Map<String, Object>>) s2.get('search_hits'))[0].get('snippet'));
    }

    @IsTest
    static void readsDeriveFieldsAndSearchValidates() {
        install();
        Map<String, Object> sections = (Map<String, Object>) CoworkerInsightsService.load('reads', null, null, null).get('sections');
        System.assert(!sections.containsKey('soql_steps'));
        List<Map<String, Object>> fields = (List<Map<String, Object>>) sections.get('read_fields');
        Set<String> keys = new Set<String>();
        for (Map<String, Object> f : fields) { keys.add(f.get('clause') + ':' + f.get('field')); }
        System.assert(keys.contains('Selected:Id'), String.valueOf(keys));
        System.assert(keys.contains('Aggregate:COUNT(Id)'), String.valueOf(keys));
        System.assert(keys.contains('Filter:Status'), String.valueOf(keys));
        System.assert(keys.contains('Sort:CreatedDate'), String.valueOf(keys));
        Map<String, Object> tpl = ((List<Map<String, Object>>) sections.get('query_templates'))[0];
        System.assertEquals('SELECT Id FROM Case WHERE Status = \'New\'', tpl.get('example'));
        for (String bad : new List<String>{ 'x', 'a\' OR 1=1', '100%' }) {
            try {
                CoworkerInsightsService.load('search', null, null, null, null, bad);
                System.assert(false, 'expected failure for ' + bad);
            } catch (CoworkerInsightsService.CoworkerInsightsException e) {
                System.assertNotEquals(null, e.getMessage());
            }
        }
    }

    @IsTest
    static void defaultRunnerIsDataCloud() {
        System.assert(CoworkerInsightsService.runner instanceof CoworkerInsightsService.DataCloudQueryRunner);
    }
}