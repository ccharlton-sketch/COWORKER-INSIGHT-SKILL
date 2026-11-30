@IsTest
private class CoworkerInsightsV6Test {

    private class Runner implements CoworkerInsightsService.QueryRunner {
        public Map<String, String> sqls = new Map<String, String>();
        public String rid;
        public List<Map<String, Object>> run(String queryName, String sql, String dataSpace) {
            sqls.put(queryName, sql);
            String uid = String.valueOf(UserInfo.getUserId());
            if (queryName == 'surfaced') {
                return new List<Map<String, Object>>{
                    new Map<String, Object>{ 'rid' => rid, 'sid' => 's1', 'iid' => 'i1', 't' => '2026-01-05 10:00:00.250 UTC',
                        'uid' => uid, 'theme' => 'Case triage', 'skill' => 'cases_needing_attention' },
                    new Map<String, Object>{ 'rid' => 'not-an-id', 't' => '2026-01-05 10:00:00 UTC' }
                };
            }
            if (queryName == 'theme_cube' || queryName == 'user_scorecard' || queryName == 'agent_users') {
                return new List<Map<String, Object>>{ new Map<String, Object>{ 'uid' => uid, 'agent' => 'SearchAgent', 'turns' => 3 } };
            }
            return new List<Map<String, Object>>{ new Map<String, Object>{ 'value' => 1 } };
        }
    }

    private static Runner install() {
        Runner r = new Runner();
        CoworkerInsightsService.runner = r;
        CoworkerInsightsService.sectionsCache = CoworkerInsightsService.parseSections(
            '-- @section base\nWITH cw AS (SELECT 1 WHERE a = \'{agent}\' {userFilter})\n'
            + '-- @section flags\n, fl AS (SELECT 1)\n-- @section writes\n, w AS (SELECT 1)\n'
            + '-- @section theme_rules\n-- a comment that must be stripped\nCASE WHEN actions = 0 THEN \'11|Conversation only\' ELSE \'10|Other\' END\n'
            + '-- @section turnfeat\n, th AS (SELECT {themeCase} AS tk)\n'
            + '-- @section themes\n{base}\n{turnfeat}\nSELECT 1\n-- @section theme_cube\n{base}\n{turnfeat}\nSELECT 1\n'
            + '-- @section theme_weekly\n{base}\n{turnfeat}\nSELECT 1\n-- @section skills\n{base} SELECT 1\n'
            + '-- @section surfaced\n{base}\n{turnfeat}\nSELECT 1\n-- @section surfaced_meta\n{base} SELECT 1\n'
            + '-- @section user_scorecard\n{base}{flags} SELECT 1\n-- @section agent_users\nSELECT 1 WHERE t >= \'{from}\'\n');
        return r;
    }

    // ---------------------------------------------------------------------------------------------
    // Themes, value, teams views
    // ---------------------------------------------------------------------------------------------

    @IsTest
    static void themesViewInlinesRulesAndStripsComments() {
        Runner r = install();
        Map<String, Object> res = CoworkerInsightsService.load('themes', '2026-01-01', '2026-01-31', null, null, null, null);
        String sql = r.sqls.get('themes');
        Assert.isTrue(sql.contains('CASE WHEN actions = 0'), sql);
        Assert.isFalse(sql.contains('a comment that must be stripped'), sql);
        Assert.isFalse(sql.contains('{themeCase}') || sql.contains('{turnfeat}'), sql);
        Assert.isTrue(res.containsKey('userInfo'));
        Assert.isTrue(res.containsKey('baselines'));
        Assert.areEqual(0, ((Map<String, String>) res.get('errors')).size(), String.valueOf(res.get('errors')));
    }

    @IsTest
    static void teamsViewIgnoresUserFilterAndAddsTeamContext() {
        Runner r = install();
        Map<String, Object> res = CoworkerInsightsService.load('teams', null, null, String.valueOf(UserInfo.getUserId()), null, null, null);
        Assert.isNull(res.get('userId'), 'teams compares users, so the user filter is ignored');
        Map<String, Map<String, Object>> info = (Map<String, Map<String, Object>>) res.get('userInfo');
        Assert.isTrue(info.containsKey(String.valueOf(UserInfo.getUserId())));
        Assert.isTrue(res.containsKey('agentInfo'));
        Map<String, Map<String, Integer>> sizes = (Map<String, Map<String, Integer>>) res.get('teamSizes');
        Assert.isTrue(sizes.containsKey('profile'));
        Assert.isTrue(r.sqls.get('agent_users').contains('TIMESTAMP') || r.sqls.get('agent_users').contains('20'));
    }

    @IsTest
    static void valueViewLoads() {
        install();
        Map<String, Object> res = CoworkerInsightsService.load('value', null, null, null, null, null, null);
        Assert.isTrue(((Map<String, Object>) res.get('sections')).containsKey('theme_cube'));
    }

    // ---------------------------------------------------------------------------------------------
    // Follow-through
    // ---------------------------------------------------------------------------------------------

    @IsTest
    static void followupViewBuildsFromSurfacedRows() {
        Runner r = install();
        r.rid = '500000000000001AAA';
        Map<String, Object> res = CoworkerInsightsService.load('followup', '2026-01-01', '2026-01-31', null, null, null, '4');
        Map<String, Object> sections = (Map<String, Object>) res.get('sections');
        Assert.isFalse(sections.containsKey('surfaced'), 'raw surfaced ids never leave the server');
        Map<String, Object> fu = (Map<String, Object>) res.get('followUp');
        Assert.areEqual(4, fu.get('window'));
        Map<String, Object> totals = (Map<String, Object>) fu.get('totals');
        Assert.areEqual(1, totals.get('surfaced'));
        Assert.areEqual(1, totals.get('not_visible'), 'a record the viewer cannot read is excluded and counted');
    }

    @IsTest
    static void windowIsValidated() {
        Assert.areEqual(24, CoworkerInsightsFollowUp.normalizeWindow(null));
        Assert.areEqual(168, CoworkerInsightsFollowUp.normalizeWindow('168'));
        try {
            CoworkerInsightsFollowUp.normalizeWindow('5');
            Assert.fail('expected an error');
        } catch (CoworkerInsightsService.CoworkerInsightsException e) {
            Assert.isTrue(e.getMessage().contains('168'));
        }
    }

    @IsTest
    static void computeSeparatesAfterBeforeAndActor() {
        String me = String.valueOf(UserInfo.getUserId());
        String other = '005000000000002AAA';
        Datetime t0 = Datetime.newInstanceGmt(2026, 1, 5, 10, 0, 0);
        CoworkerInsightsFollowUp.Rec c = new CoworkerInsightsFollowUp.Rec();
        c.id = '500000000000001AAA'; c.obj = 'Case'; c.label = '00001 · Printer'; c.status = 'New'; c.closed = false;
        CoworkerInsightsFollowUp.Rec o = new CoworkerInsightsFollowUp.Rec();
        o.id = '006000000000001AAA'; o.obj = 'Opportunity'; o.label = 'Big deal'; o.status = 'Prospecting'; o.closed = false;
        Map<String, CoworkerInsightsFollowUp.Rec> recs = new Map<String, CoworkerInsightsFollowUp.Rec>{ c.id => c, o.id => o };

        List<CoworkerInsightsFollowUp.Instance> inst = new List<CoworkerInsightsFollowUp.Instance>{
            instance(c.id, t0, me, 'Case triage', 'cases_needing_attention'),
            instance(o.id, t0, me, 'Pipeline research', null),
            instance(c.id, Datetime.now().addMinutes(-5), me, 'Case triage', null), // window still open
            instance('500000000000009AAA', t0, me, 'Case triage', null)              // not visible
        };
        List<CoworkerInsightsFollowUp.Event> events = new List<CoworkerInsightsFollowUp.Event>{
            new CoworkerInsightsFollowUp.Event(c.id, t0.addMinutes(-30), other, 'Comment added', null),
            new CoworkerInsightsFollowUp.Event(c.id, t0.addMinutes(20), me, 'Field changed', 'Status'),
            new CoworkerInsightsFollowUp.Event(c.id, t0.addMinutes(10), other, 'Email sent', null),
            new CoworkerInsightsFollowUp.Event(o.id, t0.addHours(30), me, 'Field changed', 'StageName') // outside 24 h
        };
        Map<String, Object> out = CoworkerInsightsFollowUp.compute(inst, recs, events, 24, Datetime.now(), 'https://x.my.salesforce.com');
        Map<String, Object> tot = (Map<String, Object>) out.get('totals');
        Assert.areEqual(2, tot.get('answers'));
        Assert.areEqual(1, tot.get('actioned'));
        Assert.areEqual(1, tot.get('by_user'));
        Assert.areEqual(1, tot.get('prior'));
        Assert.areEqual(1, tot.get('open_window'));
        Assert.areEqual(1, tot.get('not_visible'));
        Assert.areEqual(10L, tot.get('median_minutes'), 'time to the first action after the answer');
        List<Map<String, Object>> ex = (List<Map<String, Object>>) out.get('examples');
        Assert.areEqual(1, ex.size());
        Assert.areEqual('Email sent', ex[0].get('kind'));
        Assert.areEqual('same', ex[0].get('by'), 'the same user also acted within the window');
        Assert.areEqual('Status', ex[0].get('fields'));
        Assert.areEqual(2, ((List<Object>) out.get('by_object')).size());
        Assert.areEqual(5, ((List<Object>) out.get('time_to_action')).size());
    }

    @IsTest
    static void helpers() {
        Datetime d = CoworkerInsightsFollowUp.parseTs('2026-11-26 07:01:50.361 UTC');
        Assert.areEqual(Datetime.newInstanceGmt(2026, 11, 26, 7, 1, 50).getTime() + 361, d.getTime());
        Assert.isNotNull(CoworkerInsightsFollowUp.parseTs('2026-11-26T07:01:50Z'));
        Assert.isNull(CoworkerInsightsFollowUp.parseTs('yesterday'));
        Assert.areEqual('Under 15 min', CoworkerInsightsFollowUp.bucket(3));
        Assert.areEqual('15–60 min', CoworkerInsightsFollowUp.bucket(30));
        Assert.areEqual('1–4 h', CoworkerInsightsFollowUp.bucket(100));
        Assert.areEqual('4–24 h', CoworkerInsightsFollowUp.bucket(600));
        Assert.areEqual('1–7 days', CoworkerInsightsFollowUp.bucket(3000));
        Assert.areEqual(15L, CoworkerInsightsFollowUp.median(new List<Long>{ 10, 20 }));
        Assert.isNull(CoworkerInsightsFollowUp.median(new List<Long>()));

        CoworkerInsightsFollowUp.Rec r = new CoworkerInsightsFollowUp.Rec();
        r.id = '500000000000001AAA'; r.lastModified = Datetime.newInstanceGmt(2026, 1, 5, 11, 0, 0); r.lastModifiedBy = '005000000000002AAA';
        List<CoworkerInsightsFollowUp.Event> evs = new List<CoworkerInsightsFollowUp.Event>();
        CoworkerInsightsFollowUp.addLastModified(new Map<String, CoworkerInsightsFollowUp.Rec>{ r.id => r }, evs,
            Datetime.newInstanceGmt(2026, 1, 1), Datetime.newInstanceGmt(2026, 1, 10));
        Assert.areEqual(1, evs.size());
        Assert.areEqual('Record saved', evs[0].kind);
    }

    @IsTest
    static void buildReadsCrmRecordsInUserMode() {
        Case c;
        try {
            c = new Case(Subject = 'Coworker follow-up test', Status = 'New', Origin = 'Web');
            insert c;
            insert new CaseComment(ParentId = c.Id, CommentBody = 'Looked at it');
        } catch (Exception e) {
            c = null; // org validation rules may block test data; the pure logic is covered above
        }
        if (c == null) {
            return;
        }
        Datetime surfaced = Datetime.now().addDays(-3);
        List<Map<String, Object>> rows = new List<Map<String, Object>>{
            new Map<String, Object>{ 'rid' => String.valueOf(c.Id), 'sid' => 's1', 'iid' => 'i1',
                't' => surfaced.formatGmt('yyyy-MM-dd HH:mm:ss') + ' UTC', 'uid' => String.valueOf(UserInfo.getUserId()) }
        };
        Map<String, Object> out = CoworkerInsightsFollowUp.build(rows, 168, 'https://x');
        Map<String, Object> tot = (Map<String, Object>) out.get('totals');
        Assert.areEqual(0, tot.get('not_visible'));
        Assert.areEqual(1, tot.get('distinct_records'));
    }

    private static CoworkerInsightsFollowUp.Instance instance(String rid, Datetime t, String uid, String theme, String skill) {
        CoworkerInsightsFollowUp.Instance i = new CoworkerInsightsFollowUp.Instance();
        i.rid = rid; i.t = t; i.uid = uid; i.theme = theme; i.skill = skill; i.sid = 's-' + rid;
        return i;
    }

    // ---------------------------------------------------------------------------------------------
    // Baselines
    // ---------------------------------------------------------------------------------------------

    @IsTest
    static void saveRequiresPermission() {
        CoworkerInsightsValue.editOverride = false;
        try {
            CoworkerInsightsValue.save(new List<Object>{ new Map<String, Object>{ 'kind' => 'Skill', 'target' => 'x', 'without' => 10 } });
            Assert.fail('expected an error');
        } catch (CoworkerInsightsValue.BaselineException e) {
            Assert.isTrue(e.getMessage().contains('permission'));
        }
    }

    @IsTest
    static void saveApproveUpdateAndRemove() {
        CoworkerInsightsValue.editOverride = true;
        List<Map<String, Object>> saved = CoworkerInsightsValue.save(new List<Object>{
            new Map<String, Object>{ 'kind' => 'Skill', 'target' => 'cases_needing_attention', 'without' => '20', 'with' => 4,
                'source' => 'Time study', 'status' => 'Approved', 'note' => 'n=30' },
            new Map<String, Object>{ 'kind' => 'Default', 'target' => 'request', 'without' => 6 }
        });
        Assert.areEqual(2, saved.size());
        Map<String, Object> skill;
        for (Map<String, Object> m : saved) {
            if (m.get('kind') == 'Skill') {
                skill = m;
            }
        }
        Assert.areEqual(16.0, (Decimal) skill.get('net'));
        Assert.areEqual('Approved', skill.get('status'));
        Assert.isNotNull(skill.get('approvedOn'));
        Coworker_Value_Baseline__c def = [SELECT Status__c, Source__c, Approved_By__c FROM Coworker_Value_Baseline__c WHERE Kind__c = 'Default'];
        Assert.areEqual('Draft', def.Status__c);
        Assert.areEqual('Owner estimate', def.Source__c);
        Assert.isNull(def.Approved_By__c);

        saved = CoworkerInsightsValue.save(new List<Object>{
            new Map<String, Object>{ 'kind' => 'Default', 'target' => 'request', 'remove' => true }
        });
        Assert.areEqual(1, saved.size());
    }

    @IsTest
    static void saveValidatesInput() {
        CoworkerInsightsValue.editOverride = true;
        List<Map<String, Object>> bad = new List<Map<String, Object>>{
            new Map<String, Object>{ 'kind' => 'Team', 'target' => 'x', 'without' => 1 },
            new Map<String, Object>{ 'kind' => 'Skill', 'target' => 'x; DROP', 'without' => 1 },
            new Map<String, Object>{ 'kind' => 'Default', 'target' => 'anything', 'without' => 1 },
            new Map<String, Object>{ 'kind' => 'Skill', 'target' => 'x', 'without' => -1 },
            new Map<String, Object>{ 'kind' => 'Skill', 'target' => 'x', 'without' => 'abc' },
            new Map<String, Object>{ 'kind' => 'Skill', 'target' => 'x' },
            new Map<String, Object>{ 'kind' => 'Skill', 'target' => 'x', 'without' => 5, 'status' => 'Final' },
            new Map<String, Object>{ 'kind' => 'Skill', 'target' => 'x', 'without' => 5, 'source' => 'Guess' }
        };
        for (Map<String, Object> b : bad) {
            try {
                CoworkerInsightsValue.save(new List<Object>{ b });
                Assert.fail('expected an error for ' + b);
            } catch (CoworkerInsightsValue.BaselineException e) {
                Assert.isNotNull(e.getMessage());
            }
        }
        try {
            CoworkerInsightsValue.save(new List<Object>{
                new Map<String, Object>{ 'kind' => 'Skill', 'target' => 'x', 'without' => 1 },
                new Map<String, Object>{ 'kind' => 'Skill', 'target' => 'X', 'without' => 2 } });
            Assert.fail('expected a duplicate error');
        } catch (CoworkerInsightsValue.BaselineException e) {
            Assert.isTrue(e.getMessage().contains('Duplicate'));
        }
    }

    @IsTest
    static void restPostSavesBaselines() {
        CoworkerInsightsValue.editOverride = true;
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/coworker-insights/v1';
        req.httpMethod = 'POST';
        req.requestBody = Blob.valueOf('{"action":"saveBaselines","baselines":[{"kind":"Object","target":"Case","without":12,"with":3}]}');
        RestContext.request = req;
        RestContext.response = new RestResponse();
        CoworkerInsightsRest.doPost();
        Assert.areEqual(200, RestContext.response.statusCode, RestContext.response.responseBody.toString());

        req.requestBody = Blob.valueOf('{"action":"other"}');
        CoworkerInsightsRest.doPost();
        Assert.areEqual(400, RestContext.response.statusCode);
        req.requestBody = Blob.valueOf('[1]');
        CoworkerInsightsRest.doPost();
        Assert.areEqual(400, RestContext.response.statusCode);
    }

    @IsTest
    static void restGetPassesWindow() {
        install();
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/coworker-insights/v1';
        req.httpMethod = 'GET';
        req.params.put('view', 'followup');
        req.params.put('window', '9');
        RestContext.request = req;
        RestContext.response = new RestResponse();
        CoworkerInsightsRest.doGet();
        Assert.areEqual(400, RestContext.response.statusCode, 'invalid window is rejected');
    }
}