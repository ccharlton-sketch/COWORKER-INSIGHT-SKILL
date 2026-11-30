@IsTest
private class CoworkerInsightsV7Test {

    private class Runner implements CoworkerInsightsService.QueryRunner {
        public Map<String, String> sqls = new Map<String, String>();
        public List<Map<String, Object>> run(String queryName, String sql, String dataSpace) {
            sqls.put(queryName, sql);
            String uid = String.valueOf(UserInfo.getUserId());
            if (queryName == 'summary') {
                return new List<Map<String, Object>>{ new Map<String, Object>{ 'sessions' => 10, 'users' => 2 } };
            }
            if (queryName == 'turns') {
                return new List<Map<String, Object>>{ new Map<String, Object>{ 'turns' => 15 } };
            }
            if (queryName == 'ease') {
                return new List<Map<String, Object>>{ new Map<String, Object>{ 'struggled' => 4 } };
            }
            if (queryName == 'theme_cube') {
                return new List<Map<String, Object>>{
                    new Map<String, Object>{ 'uid' => uid, 'theme' => 'Case triage', 'skill' => 'cases_needing_attention', 'object' => 'Case', 'answered' => 1, 'turns' => 6 },
                    new Map<String, Object>{ 'uid' => uid, 'theme' => 'Conversation only', 'answered' => 1, 'turns' => 3 }
                };
            }
            if (queryName == 'usage_cube') {
                return new List<Map<String, Object>>{ new Map<String, Object>{ 'uid' => uid, 'units' => 40, 'tokens' => 50000, 'metered' => '1' } };
            }
            if (queryName == 'quality_cube') {
                return new List<Map<String, Object>>{ new Map<String, Object>{ 'uid' => uid, 'turns' => 10, 'partial_turns' => 2, 'id_turns' => 1 } };
            }
            if (queryName == 'surfaced') {
                return new List<Map<String, Object>>();
            }
            return new List<Map<String, Object>>{ new Map<String, Object>{ 'uid' => uid, 'value' => 1 } };
        }
    }

    private static Runner install() {
        Runner r = new Runner();
        CoworkerInsightsService.runner = r;
        String names = 'summary turns ease theme_cube usage_cube usage_daily usage_sessions usage_feature quality_cube quality_examples '
            + 'confirm_rounds feedback user_scorecard agent_users user_last_use surfaced surfaced_meta';
        String text = '-- @section base\nWITH cw AS (SELECT 1 WHERE a = \'{agent}\' {userFilter})\n-- @section flags\n, f AS (SELECT 1)\n'
            + '-- @section writes\n, w AS (SELECT 1)\n-- @section theme_rules\n\'10|Other\'\n-- @section turnfeat\n, th AS (SELECT {themeCase})\n';
        for (String n : names.split(' ')) {
            text += '-- @section ' + n + '\n{base}\n{turnfeat}\nSELECT 1 WHERE t >= \'{from}\'\n';
        }
        CoworkerInsightsService.sectionsCache = CoworkerInsightsService.parseSections(text);
        return r;
    }

    // ---------------------------------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------------------------------

    @IsTest
    static void usageAndQualityViewsLoad() {
        Runner r = install();
        Map<String, Object> u = CoworkerInsightsService.load('usage', null, null, null);
        Assert.isTrue(((Map<String, Object>) u.get('sections')).containsKey('usage_cube'));
        Assert.isTrue(u.containsKey('settings'));
        Assert.isTrue(u.containsKey('useCases'));
        Assert.isTrue(u.containsKey('userInfo'));
        Map<String, Object> q = CoworkerInsightsService.load('quality', null, null, null);
        Assert.isTrue(((Map<String, Object>) q.get('sections')).containsKey('confirm_rounds'));
        Assert.isTrue(r.sqls.containsKey('feedback'));
    }

    @IsTest
    static void teamsViewAddsEligibilityAndHierarchy() {
        install();
        Map<String, Object> t = CoworkerInsightsService.load('teams', null, null, null);
        Assert.isTrue(t.containsKey('eligibility'), String.valueOf(t.get('errors')));
        Assert.isTrue(t.containsKey('hierarchy'), String.valueOf(t.get('errors')));
        Map<String, Object> h = (Map<String, Object>) t.get('hierarchy');
        Assert.isTrue(((Map<String, Object>) h.get('chains')).containsKey(String.valueOf(UserInfo.getUserId())));
    }

    // ---------------------------------------------------------------------------------------------
    // Settings and digest
    // ---------------------------------------------------------------------------------------------

    @IsTest
    static void settingsRequirePermission() {
        CoworkerInsightsValue.editOverride = false;
        try {
            CoworkerInsightsAdmin.saveSettings(new Map<String, Object>{ 'creditsPerUnit' => 2 });
            Assert.fail('expected an error');
        } catch (CoworkerInsightsAdmin.AdminException e) {
            Assert.isTrue(e.getMessage().contains('permission'));
        }
        Map<String, Object> s = CoworkerInsightsAdmin.settings();
        Assert.areEqual('Off', s.get('digestFrequency'));
        Assert.areEqual(0, ((List<String>) s.get('digestRecipients')).size(), 'recipients hidden without permission');
    }

    @IsTest
    static void saveSettingsSchedulesAndValidates() {
        CoworkerInsightsValue.editOverride = true;
        Map<String, Object> s = CoworkerInsightsAdmin.saveSettings(new Map<String, Object>{
            'creditsPerUnit' => '2', 'costPerCredit' => 0.005, 'currency' => 'eur',
            'digestRecipients' => new List<Object>{ 'a@example.com', 'A@example.com', 'b@example.com' },
            'digestFrequency' => 'Weekly', 'digestHour' => 8, 'eligibleAccess' => 'AISearchUser, Custom_PS'
        });
        Assert.areEqual(2, ((List<String>) s.get('digestRecipients')).size(), 'duplicates removed');
        Assert.areEqual('EUR', s.get('currency'));
        Assert.areEqual(new List<String>{ 'AISearchUser', 'Custom_PS' }, CoworkerInsightsAdmin.accessNames());
        Assert.areEqual(1, [SELECT COUNT() FROM CronTrigger WHERE CronJobDetail.Name = :CoworkerInsightsDigest.JOB_NAME]);
        CoworkerInsightsAdmin.saveSettings(new Map<String, Object>{ 'digestFrequency' => 'Off' });
        Assert.areEqual(0, [SELECT COUNT() FROM CronTrigger WHERE CronJobDetail.Name = :CoworkerInsightsDigest.JOB_NAME]);

        List<Map<String, Object>> bad = new List<Map<String, Object>>{
            new Map<String, Object>{ 'creditsPerUnit' => 'x' },
            new Map<String, Object>{ 'costPerCredit' => -1 },
            new Map<String, Object>{ 'currency' => 'EURO' },
            new Map<String, Object>{ 'digestRecipients' => 'not-an-email' },
            new Map<String, Object>{ 'digestFrequency' => 'Daily' },
            new Map<String, Object>{ 'digestHour' => 30 },
            new Map<String, Object>{ 'eligibleAccess' => 'bad name!' },
            new Map<String, Object>{ 'digestRecipients' => '', 'digestFrequency' => 'Monthly' }
        };
        for (Map<String, Object> b : bad) {
            try {
                CoworkerInsightsAdmin.saveSettings(b);
                Assert.fail('expected an error for ' + b);
            } catch (CoworkerInsightsAdmin.AdminException e) {
                Assert.isNotNull(e.getMessage());
            }
        }
    }

    @IsTest
    static void digestSendsSummary() {
        install();
        CoworkerInsightsValue.editOverride = true;
        CoworkerInsightsAdmin.saveSettings(new Map<String, Object>{ 'creditsPerUnit' => 2, 'costPerCredit' => 0.01,
            'digestRecipients' => 'ops@example.com', 'digestFrequency' => 'Monthly' });
        Map<String, Object> out = CoworkerInsightsDigest.send(null);
        Assert.areEqual(1, out.get('sent'));
        Assert.isTrue(((String) out.get('subject')).contains('last 30 days'));
        Map<String, Object> sum = (Map<String, Object>) out.get('summary');
        Assert.areEqual(80, ((Decimal) sum.get('credits')).intValue(), '40 metered units × 2 credits');
        Assert.isNull(sum.get('hours'), 'no baselines yet');
        Assert.areEqual(0.6, ((Decimal) sum.get('ease')).setScale(1));

        Map<String, Object> cur = new Map<String, Object>{ 'users' => 1, 'sessions' => 5, 'hours' => 2.5, 'provisional' => true,
            'credits' => 10, 'cost' => 0.1, 'currency' => 'USD', 'meteredUnits' => 5, 'followThrough' => 0.5, 'topThemes' => new List<String>{ 'Case triage (3)' } };
        Map<String, Object> prev = new Map<String, Object>{ 'users' => 1, 'sessions' => 4 };
        String html = CoworkerInsightsDigest.html(cur, prev, 'last 7 days', 'https://acme.my.salesforce.com');
        Assert.isTrue(html.contains('acme--c.my.salesforce.app/app/c__Coworker_Insights'), html);
        Assert.isTrue(html.contains('Flex Credits'));
        Assert.isTrue(CoworkerInsightsDigest.plain(cur, prev, 'last 7 days').contains('up 25%'));
        Assert.isTrue(CoworkerInsightsDigest.narrative(new Map<String, Object>{ 'users' => 0, 'sessions' => 0 }, new Map<String, Object>()).contains('no change'));
        Assert.areEqual('0 0 7 ? * MON', CoworkerInsightsDigest.cronFor('Weekly', null));
        Assert.isNull(CoworkerInsightsDigest.cronFor('Off', 7));
        Assert.areEqual('https://x.example.com', CoworkerInsightsDigest.appUrl('https://x.example.com'));

        Test.startTest();
        new CoworkerInsightsDigest().execute(null);
        Test.stopTest();
    }

    @IsTest
    static void digestNeedsRecipients() {
        try {
            CoworkerInsightsDigest.send(null);
            Assert.fail('expected an error');
        } catch (CoworkerInsightsAdmin.AdminException e) {
            Assert.isTrue(e.getMessage().contains('recipients'));
        }
    }

    // ---------------------------------------------------------------------------------------------
    // Use cases
    // ---------------------------------------------------------------------------------------------

    @IsTest
    static void useCasesSaveAgreeAndRemove() {
        CoworkerInsightsValue.editOverride = true;
        List<Map<String, Object>> saved = CoworkerInsightsAdmin.saveUseCases(new List<Object>{
            new Map<String, Object>{ 'name' => 'Case triage in Tier 1', 'theme' => 'Case triage', 'skill' => 'cases_needing_attention',
                'measure' => 'Hours returned', 'baseline' => '0', 'target' => 20, 'targetDate' => '2027-03-31',
                'ownerId' => String.valueOf(UserInfo.getUserId()), 'status' => 'Agreed', 'notes' => 'Agreed with service lead' }
        });
        Assert.areEqual(1, saved.size());
        Map<String, Object> u = saved[0];
        Assert.areEqual('Agreed', u.get('status'));
        Assert.isNotNull(u.get('agreedBy'));
        CoworkerInsightsAdmin.saveUseCases(new List<Object>{
            new Map<String, Object>{ 'id' => u.get('id'), 'name' => 'Case triage in Tier 1', 'theme' => 'Case triage',
                'measure' => 'Cases closed', 'target' => 30, 'status' => 'Proposed' }
        });
        Coworker_Use_Case__c rec = [SELECT Measure__c, Agreed_By__c FROM Coworker_Use_Case__c];
        Assert.areEqual('Cases closed', rec.Measure__c);
        Assert.isNull(rec.Agreed_By__c, 'back to Proposed clears the sign-off');
        saved = CoworkerInsightsAdmin.saveUseCases(new List<Object>{ new Map<String, Object>{ 'id' => u.get('id'), 'remove' => true } });
        Assert.areEqual(0, saved.size());

        List<Map<String, Object>> bad = new List<Map<String, Object>>{
            new Map<String, Object>{ 'theme' => 'X', 'measure' => 'Requests' },
            new Map<String, Object>{ 'name' => 'A', 'measure' => 'Requests' },
            new Map<String, Object>{ 'name' => 'A', 'theme' => 'X', 'measure' => 'Revenue' },
            new Map<String, Object>{ 'name' => 'A', 'theme' => 'X', 'measure' => 'Requests', 'status' => 'Done' },
            new Map<String, Object>{ 'name' => 'A', 'theme' => 'X', 'measure' => 'Requests', 'skill' => 'bad skill' },
            new Map<String, Object>{ 'name' => 'A', 'theme' => 'X', 'measure' => 'Requests', 'status' => 'Agreed' },
            new Map<String, Object>{ 'name' => 'A', 'theme' => 'X', 'measure' => 'Requests', 'targetDate' => '31/03/2027' },
            new Map<String, Object>{ 'name' => 'A', 'theme' => 'X', 'measure' => 'Requests', 'ownerId' => 'nope' },
            new Map<String, Object>{ 'id' => String.valueOf(UserInfo.getUserId()), 'name' => 'A', 'theme' => 'X', 'measure' => 'Requests' }
        };
        for (Map<String, Object> b : bad) {
            try {
                CoworkerInsightsAdmin.saveUseCases(new List<Object>{ b });
                Assert.fail('expected an error for ' + b);
            } catch (CoworkerInsightsAdmin.AdminException e) {
                Assert.isNotNull(e.getMessage());
            }
        }
    }

    @IsTest
    static void restActions() {
        install();
        CoworkerInsightsValue.editOverride = true;
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/coworker-insights/v1';
        req.httpMethod = 'POST';
        RestContext.request = req;
        RestContext.response = new RestResponse();
        req.requestBody = Blob.valueOf('{"action":"saveUseCases","useCases":[{"name":"Pipeline","theme":"Pipeline research","measure":"Pipeline advanced"}]}');
        CoworkerInsightsRest.doPost();
        Assert.areEqual(200, RestContext.response.statusCode, RestContext.response.responseBody.toString());
        req.requestBody = Blob.valueOf('{"action":"saveSettings","settings":{"digestRecipients":"x@example.com"}}');
        CoworkerInsightsRest.doPost();
        Assert.areEqual(200, RestContext.response.statusCode, RestContext.response.responseBody.toString());
        req.requestBody = Blob.valueOf('{"action":"sendDigest","toMe":true}');
        CoworkerInsightsRest.doPost();
        Assert.areEqual(200, RestContext.response.statusCode, RestContext.response.responseBody.toString());
        req.requestBody = Blob.valueOf('{"action":"saveSettings","settings":{"digestFrequency":"Hourly"}}');
        CoworkerInsightsRest.doPost();
        Assert.areEqual(400, RestContext.response.statusCode);
        CoworkerInsightsValue.editOverride = false;
        req.requestBody = Blob.valueOf('{"action":"sendDigest"}');
        CoworkerInsightsRest.doPost();
        Assert.areEqual(400, RestContext.response.statusCode);
    }

    // ---------------------------------------------------------------------------------------------
    // Eligibility, hierarchy, hours, outcomes
    // ---------------------------------------------------------------------------------------------

    @IsTest
    static void eligibilityAndHierarchy() {
        Map<String, Object> e = CoworkerInsightsAdmin.eligibility();
        Assert.isTrue(e.containsKey('users'));
        Assert.areEqual(CoworkerInsightsAdmin.DEFAULT_ACCESS, (List<String>) e.get('access'));
        Map<String, Object> h = CoworkerInsightsAdmin.hierarchy(new Set<String>{ String.valueOf(UserInfo.getUserId()), 'junk' });
        Assert.isTrue(((Map<String, List<String>>) h.get('chains')).containsKey(String.valueOf(UserInfo.getUserId())));
        Assert.areEqual(5, CoworkerInsightsAdmin.decimalOrNull('5', 'x', 10));
        Assert.isNull(CoworkerInsightsAdmin.decimalOrNull('', 'x', 10));
    }

    @IsTest
    static void hoursMirrorsDashboard() {
        List<Map<String, Object>> cube = new List<Map<String, Object>>{
            new Map<String, Object>{ 'theme' => 'Case triage', 'skill' => 'cases_needing_attention', 'object' => 'Case', 'answered' => '1', 'turns' => 4 },
            new Map<String, Object>{ 'theme' => 'Case triage', 'object' => 'Case', 'answered' => '1', 'turns' => 2 },
            new Map<String, Object>{ 'theme' => 'Pipeline research', 'object' => 'Opportunity', 'answered' => '1', 'turns' => 3 },
            new Map<String, Object>{ 'theme' => 'Conversation only', 'answered' => '1', 'turns' => 5 },
            new Map<String, Object>{ 'theme' => 'Case triage', 'object' => 'Case', 'answered' => '0', 'turns' => 1 }
        };
        List<Map<String, Object>> b = new List<Map<String, Object>>{
            new Map<String, Object>{ 'kind' => 'Skill', 'target' => 'cases_needing_attention', 'without' => 20.0, 'with' => 5.0, 'status' => 'Approved' },
            new Map<String, Object>{ 'kind' => 'Object', 'target' => 'Case', 'without' => 10.0, 'with' => 4.0, 'status' => 'Approved' },
            new Map<String, Object>{ 'kind' => 'Default', 'target' => 'request', 'without' => 6.0, 'with' => 2.0, 'status' => 'Draft' }
        };
        Map<String, Object> h = CoworkerInsightsValue.hours(cube, b);
        // 4×15 + 2×6 + 3×4 = 84 min = 1.4 h
        Assert.areEqual(1.4, (Decimal) h.get('hours'));
        Assert.areEqual(true, h.get('provisional'));
        Assert.areEqual(9, h.get('valued'));
        Assert.isNull(CoworkerInsightsValue.hours(cube, new List<Map<String, Object>>()).get('hours'));
    }

    @IsTest
    static void outcomesCountAdvancesWinsClosuresAndMeetings() {
        String me = String.valueOf(UserInfo.getUserId());
        Datetime t0 = Datetime.newInstanceGmt(2026, 1, 5, 10, 0, 0);
        CoworkerInsightsFollowUp.Rec o = new CoworkerInsightsFollowUp.Rec();
        o.id = '006000000000001AAA'; o.obj = 'Opportunity'; o.amount = 1000;
        CoworkerInsightsFollowUp.Rec c = new CoworkerInsightsFollowUp.Rec();
        c.id = '500000000000001AAA'; c.obj = 'Case'; c.closedAt = t0.addHours(5);
        Map<String, CoworkerInsightsFollowUp.Rec> recs = new Map<String, CoworkerInsightsFollowUp.Rec>{ o.id => o, c.id => c };
        CoworkerInsightsFollowUp.Instance i1 = new CoworkerInsightsFollowUp.Instance();
        i1.rid = o.id; i1.t = t0; i1.uid = me; i1.theme = 'Pipeline research';
        CoworkerInsightsFollowUp.Instance i2 = new CoworkerInsightsFollowUp.Instance();
        i2.rid = c.id; i2.t = t0; i2.uid = me; i2.theme = 'Case triage';
        List<CoworkerInsightsFollowUp.StageRow> stages = new List<CoworkerInsightsFollowUp.StageRow>{
            new CoworkerInsightsFollowUp.StageRow(o.id, t0.addDays(-10), 10, 'Prospecting'),
            new CoworkerInsightsFollowUp.StageRow(o.id, t0.addHours(2), 100, 'Closed Won')
        };
        List<CoworkerInsightsFollowUp.Event> events = new List<CoworkerInsightsFollowUp.Event>{
            new CoworkerInsightsFollowUp.Event(o.id, t0.addHours(1), me, 'Meeting logged', null)
        };
        Map<String, Object> out = CoworkerInsightsFollowUp.outcomes(new List<CoworkerInsightsFollowUp.Instance>{ i1, i2 }, recs, stages,
            new Set<String>{ 'Closed Won' }, events, 24, Datetime.now());
        Assert.areEqual(1, out.get('opps_advanced'));
        Assert.areEqual(1000, (Decimal) out.get('advanced_amount'));
        Assert.areEqual(1, out.get('opps_won'));
        Assert.areEqual(1, out.get('cases_closed'));
        Assert.areEqual(1, out.get('meeting_records'));
        Assert.areEqual(0, out.get('opps_advanced_before'));
        Assert.areEqual(2, ((List<Object>) out.get('by_theme')).size());
        Assert.isFalse(CoworkerInsightsFollowUp.rose(stages, t0.addDays(-20), t0.addDays(-15)));
    }
}