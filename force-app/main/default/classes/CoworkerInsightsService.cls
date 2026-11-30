/**
 * Coworker Insights: live adoption, skill, delegation, read-query, action and struggle analytics for the
 * Coworker (Search Agent) employee agent, computed in Data Cloud from the Agentforce Session Trace Data Model.
 *
 * Every number is an exact aggregate returned by Data Cloud SQL (static resource CoworkerInsightsSql).
 * Nothing is copied into Salesforce records and no record-level data is exported.
 */
public with sharing class CoworkerInsightsService {

    /** API name of the Coworker agent as recorded on AiAgentSessionParticipant. */
    public static final String AGENT_API_NAME = 'SearchAgent';
    public static final String DATA_SPACE = 'default';
    private static final String SQL_RESOURCE = 'CoworkerInsightsSql';
    private static final Integer MAX_NEXT_BATCHES = 10;

    /** Sections each dashboard view loads. */
    public static final Map<String, List<String>> VIEW_SECTIONS = new Map<String, List<String>>{
        'overview'   => new List<String>{ 'summary', 'turns', 'daily', 'surfaces', 'actions', 'ease', 'skills', 'users',
                                          'query_totals', 'write_totals', 'object_360', 'delegations', 'theme_cube' },
        'skills'     => new List<String>{ 'skills', 'skill_authoring', 'skill_struggle' },
        'delegation' => new List<String>{ 'delegations' },
        'reads'      => new List<String>{ 'query_totals', 'objects', 'top_queries', 'query_templates', 'soql_steps',
                                          'slow_queries', 'problem_queries' },
        'requests'   => new List<String>{ 'requests', 'outputs', 'reply_stats' },
        'sessions'   => new List<String>{ 'sessions' },
        'change_page'=> new List<String>{ 'change_page' },
        'compare'    => new List<String>{ 'user_scorecard', 'user_skills', 'user_objects', 'user_daily',
                                          'skill_scorecard', 'skill_weekly', 'skill_objects' },
        'changes'    => new List<String>{ 'write_summary', 'write_daily', 'write_steps', 'object_360' },
        'patterns'   => new List<String>{ 'heatmap', 'latency', 'paths', 'transitions', 'failures', 'wait_breakdown' },
        'session'    => new List<String>{ 'session_info', 'timeline', 'timeline_turns', 'transcript' },
        'search'     => new List<String>{ 'search_hits' },
        'themes'     => new List<String>{ 'themes', 'theme_cube', 'theme_weekly' },
        'value'      => new List<String>{ 'theme_cube', 'skills' },
        'followup'   => new List<String>{ 'surfaced', 'surfaced_meta' },
        'teams'      => new List<String>{ 'user_scorecard', 'theme_cube', 'agent_users', 'user_last_use' },
        'usage'      => new List<String>{ 'usage_cube', 'usage_daily', 'usage_sessions', 'usage_feature', 'theme_cube' },
        'quality'    => new List<String>{ 'quality_cube', 'quality_examples', 'confirm_rounds', 'feedback' },
        'digest'     => new List<String>{ 'summary', 'turns', 'ease', 'theme_cube', 'usage_cube', 'quality_cube' }
    };

    /** Views that return per-user attributes (role, profile, department, division, title) for team breakdowns. */
    private static final Set<String> USER_INFO_VIEWS = new Set<String>{ 'themes', 'value', 'followup', 'teams', 'usage', 'quality' };

    /** Sections that return conversation text; skipped unless the user holds the content permission. */
    private static final Set<String> CONTENT_SECTIONS = new Set<String>{ 'transcript' };

    /** Views that compare users side by side, so a single-user filter is not applied. */
    private static final Set<String> IGNORE_USER_FILTER = new Set<String>{ 'compare', 'teams' };
    /** Record-level list sections that are read one page at a time, with the query that counts their rows. */
    private static final Map<String, String> PAGED_SECTIONS = new Map<String, String>{
        'sessions' => 'sessions_count', 'change_page' => 'change_page_count'
    };
    private static final Integer DEFAULT_PAGE_SIZE = 200;
    private static final Integer MAX_PAGE_SIZE = 500;
    private static final Integer MAX_OFFSET = 1000000;
    /** Session explorer filters (fixed allow-list; never built from user text). */
    private static final Map<String, String> SESSION_FILTERS = new Map<String, String>{
        'struggled' => 'struggled = 1', 'smooth' => 'struggled = 0', 'skill' => 'skills > 0',
        'delegated' => 'delegations > 0', 'changed' => 'writes > 0', 'failed' => 'failed_actions > 0'
    };
    /** Session explorer sortable columns. */
    private static final Set<String> SESSION_SORTS = new Set<String>{
        'started', 'turns', 'actions', 'skills', 'delegations', 'queries', 'zero_q', 'writes', 'failed_actions'
    };
    private static final Set<String> CHANGE_OPS = new Set<String>{ 'Created', 'Updated', 'Deleted', 'Other change' };
    private static final Set<String> CHANGE_STATUSES = new Set<String>{ 'Completed', 'Awaiting confirmation', 'Failed', 'Not confirmed' };

    /** Max write steps parsed for field-level detail (counts themselves are exact SQL aggregates). */
    private static final Integer MAX_PARSED_WRITES = 300;

    @TestVisible
    private static QueryRunner runner = new DataCloudQueryRunner();
    @TestVisible
    private static Map<String, String> sectionsCache;

    public class CoworkerInsightsException extends Exception {}

    // ---------------------------------------------------------------------------------------------
    // Public API
    // ---------------------------------------------------------------------------------------------

    /**
     * Loads one dashboard view.
     * @param view     one of VIEW_SECTIONS keys
     * @param fromDate inclusive start date (UTC), yyyy-MM-dd; null = 90 days ago
     * @param toDate   inclusive end date (UTC), yyyy-MM-dd; null = today
     * @param userId   optional User Id to scope to one user
     */
    public static Map<String, Object> load(String view, String fromDate, String toDate, String userId) {
        return load(view, fromDate, toDate, userId, null);
    }

    /**
     * Loads one dashboard view, optionally for one session (view 'session').
     * @param sessionId Coworker session id, required for the 'session' view
     */
    public static Map<String, Object> load(String view, String fromDate, String toDate, String userId, String sessionId) {
        return load(view, fromDate, toDate, userId, sessionId, null);
    }

    /**
     * Full entry point.
     * @param keyword search term for the 'search' view (letters, digits, space and . _ - : @ # only)
     */
    public static Map<String, Object> load(String view, String fromDate, String toDate, String userId, String sessionId, String keyword) {
        return load(view, fromDate, toDate, userId, sessionId, keyword, null);
    }

    /**
     * @param window follow-up window in hours for the 'followup' view (1, 4, 24, 72 or 168; default 24)
     */
    public static Map<String, Object> load(String view, String fromDate, String toDate, String userId, String sessionId,
                                           String keyword, String window) {
        return load(view, fromDate, toDate, userId, sessionId, keyword, window, null);
    }

    /**
     * @param paging optional page request for record-level lists (views 'sessions' and 'change_page'):
     *               offset, limit (1-500), count ('1' = also return row counts), filter / sort / dir (sessions),
     *               op / status / scope (change_page). Every value is checked against a fixed allow-list.
     */
    public static Map<String, Object> load(String view, String fromDate, String toDate, String userId, String sessionId,
                                           String keyword, String window, Map<String, String> paging) {
        String v = String.isBlank(view) ? 'overview' : view.trim().toLowerCase();
        if (!VIEW_SECTIONS.containsKey(v)) {
            throw new CoworkerInsightsException('Unknown view: ' + v.escapeHtml4());
        }
        Date d1 = parseDate(fromDate, Date.today().addDays(-89));
        Date d2 = parseDate(toDate, Date.today());
        if (d2 < d1) {
            throw new CoworkerInsightsException('The end date is before the start date.');
        }
        String uid = IGNORE_USER_FILTER.contains(v) ? null : normalizeUserId(userId);
        String sid = normalizeSessionId(sessionId);
        if (v == 'session' && sid == null) {
            throw new CoworkerInsightsException('A session id is required for the session view.');
        }
        String kw = normalizeKeyword(keyword);
        if (v == 'search' && kw == null) {
            throw new CoworkerInsightsException('Enter at least 2 characters to search.');
        }
        Integer windowHours = CoworkerInsightsFollowUp.normalizeWindow(window);
        Boolean content = CoworkerInsightsDetail.canViewContent();
        String org = CoworkerInsightsDetail.orgUrl();
        List<String> restricted = new List<String>();

        Map<String, String> params = new Map<String, String>{
            '{agent}' => AGENT_API_NAME,
            '{from}' => formatTs(d1),
            '{to}' => formatTs(d2.addDays(1)),
            '{sid}' => sid == null ? '' : sid,
            '{kw}' => kw == null ? '' : kw,
            '{userFilter}' => uid == null ? '' :
                'AND s.ssot__Id__c IN (SELECT p2.ssot__AiAgentSessionId__c FROM ssot__AiAgentSessionParticipant__dlm p2 '
                + 'WHERE p2.ssot__AiAgentSessionParticipantRole__c = \'USER\' AND p2.ssot__ParticipantId__c = \'' + uid + '\')'
        };

        PageRequest page = new PageRequest(paging);
        params.putAll(page.sqlParams());

        Map<String, Object> sections = new Map<String, Object>();
        Map<String, String> errors = new Map<String, String>();
        Set<String> userIds = new Set<String>();
        Map<String, Object> pageInfo = null;
        for (String section : VIEW_SECTIONS.get(v)) {
            if (CONTENT_SECTIONS.contains(section) && !content) {
                restricted.add(section);
                continue;
            }
            try {
                List<Map<String, Object>> rows = runner.run(section, buildSql(section, params), DATA_SPACE);
                if (page.active && PAGED_SECTIONS.containsKey(section)) {
                    pageInfo = page.trim(rows);
                    if (page.wantCount) {
                        try {
                            List<Map<String, Object>> c = runner.run(PAGED_SECTIONS.get(section),
                                buildSql(PAGED_SECTIONS.get(section), params), DATA_SPACE);
                            pageInfo.put('counts', c.isEmpty() ? new Map<String, Object>() : c[0]);
                        } catch (Exception e) {
                            errors.put(PAGED_SECTIONS.get(section), e.getMessage());
                        }
                    }
                }
                sections.put(section, rows);
                collectUserIds(rows, userIds);
            } catch (Exception e) {
                // A failed section is reported as unavailable, never as zero.
                errors.put(section, e.getMessage());
            }
        }

        if (sections.containsKey('write_steps')) {
            deriveChanges(sections);
        }
        if (sections.containsKey('change_page')) {
            List<Map<String, Object>> log = new List<Map<String, Object>>();
            for (Map<String, Object> r : (List<Map<String, Object>>) sections.remove('change_page')) {
                log.add(changeLogRow(r, new List<String>()));
            }
            sections.put('change_log', log);
        }
        postProcess(sections, content, org);
        Map<String, Object> followUp = null;
        if (sections.containsKey('surfaced')) {
            List<Map<String, Object>> surfaced = (List<Map<String, Object>>) sections.remove('surfaced');
            try {
                followUp = CoworkerInsightsFollowUp.build(surfaced, windowHours, org);
                collectUserIds((List<Map<String, Object>>) followUp.get('examples'), userIds);
                collectActorIds((List<Map<String, Object>>) followUp.get('examples'), userIds);
                collectUserIds((List<Map<String, Object>>) followUp.get('by_user'), userIds);
            } catch (Exception e) {
                errors.put('followup', e.getMessage());
            }
        }

        Map<String, Object> result = new Map<String, Object>{
            'view' => v,
            'agent' => AGENT_API_NAME,
            'from' => String.valueOf(d1),
            'to' => String.valueOf(d2),
            'userId' => uid,
            'asOf' => System.now().formatGmt('yyyy-MM-dd\'T\'HH:mm:ss\'Z\''),
            'sections' => sections,
            'errors' => errors,
            'userNames' => userNames(userIds),
            'contentAccess' => content,
            'restricted' => restricted,
            'orgUrl' => org,
            'baselines' => CoworkerInsightsValue.load(),
            'canEditBaselines' => CoworkerInsightsValue.canEdit(),
            'settings' => CoworkerInsightsAdmin.settings(),
            'useCases' => CoworkerInsightsAdmin.useCases()
        };
        if (pageInfo != null) {
            result.put('page', pageInfo);
        }
        if (followUp != null) {
            result.put('followUp', followUp);
            result.put('surfacedLimit', 5000);
        }
        Map<String, Object> eligibility = null;
        if (v == 'teams') {
            try {
                eligibility = CoworkerInsightsAdmin.eligibility();
                for (Object o : (List<Object>) eligibility.get('users')) {
                    userIds.add(String.valueOf(((Map<String, Object>) o).get('id')));
                }
                result.put('eligibility', eligibility);
            } catch (Exception e) {
                errors.put('eligibility', e.getMessage());
            }
        }
        if (USER_INFO_VIEWS.contains(v)) {
            result.put('userInfo', userInfo(userIds));
        }
        if (v == 'teams') {
            result.put('agentInfo', agentInfo());
            result.put('teamSizes', teamSizes());
            try {
                result.put('hierarchy', CoworkerInsightsAdmin.hierarchy(userIds));
            } catch (Exception e) {
                errors.put('hierarchy', e.getMessage());
            }
        }
        return result;
    }

    // ---------------------------------------------------------------------------------------------
    // SQL assembly
    // ---------------------------------------------------------------------------------------------

    @TestVisible
    private static String buildSql(String section, Map<String, String> params) {
        Map<String, String> s = sections();
        if (!s.containsKey(section)) {
            throw new CoworkerInsightsException('Missing SQL section: ' + section);
        }
        String sql = s.get(section)
            .replace('{base}', s.get('base'))
            .replace('{flags}', s.get('flags'))
            .replace('{writes}', s.containsKey('writes') ? s.get('writes') : '')
            .replace('{turnfeat}', s.containsKey('turnfeat') ? s.get('turnfeat') : '')
            .replace('{themeCase}', s.containsKey('theme_rules') ? s.get('theme_rules') : '\'00|Unclassified\'');
        for (String key : params.keySet()) {
            sql = sql.replace(key, params.get(key));
        }
        return sql;
    }

    @TestVisible
    private static Map<String, String> sections() {
        if (sectionsCache != null) {
            return sectionsCache;
        }
        List<StaticResource> res = [SELECT Body FROM StaticResource WHERE Name = :SQL_RESOURCE LIMIT 1];
        if (res.isEmpty()) {
            throw new CoworkerInsightsException('Static resource ' + SQL_RESOURCE + ' is missing.');
        }
        sectionsCache = parseSections(res[0].Body.toString());
        return sectionsCache;
    }

    @TestVisible
    private static Map<String, String> parseSections(String text) {
        Map<String, String> out = new Map<String, String>();
        String current;
        List<String> buffer = new List<String>();
        for (String line : text.replace('\r\n', '\n').split('\n')) {
            if (line.startsWith('-- @section ')) {
                if (current != null) {
                    out.put(current, String.join(buffer, '\n').trim());
                }
                current = line.substringAfter('-- @section ').trim();
                buffer = new List<String>();
            } else if (current != null && !line.trim().startsWith('--')) {
                buffer.add(line);
            }
        }
        if (current != null) {
            out.put(current, String.join(buffer, '\n').trim());
        }
        return out;
    }

    // ---------------------------------------------------------------------------------------------
    // Input validation
    // ---------------------------------------------------------------------------------------------

    @TestVisible
    private static Date parseDate(String value, Date fallback) {
        if (String.isBlank(value)) {
            return fallback;
        }
        Pattern p = Pattern.compile('^\\d{4}-\\d{2}-\\d{2}$');
        if (!p.matcher(value.trim()).matches()) {
            throw new CoworkerInsightsException('Dates must be yyyy-MM-dd.');
        }
        return Date.valueOf(value.trim());
    }

    @TestVisible
    private static String normalizeUserId(String value) {
        if (String.isBlank(value)) {
            return null;
        }
        String v = value.trim();
        Pattern p = Pattern.compile('^005[A-Za-z0-9]{12}([A-Za-z0-9]{3})?$');
        if (!p.matcher(v).matches()) {
            throw new CoworkerInsightsException('Invalid user id.');
        }
        return String.valueOf(Id.valueOf(v));
    }

    @TestVisible
    private static String normalizeSessionId(String value) {
        if (String.isBlank(value)) {
            return null;
        }
        String v = value.trim();
        Pattern p = Pattern.compile('^[A-Za-z0-9-]{8,80}$');
        if (!p.matcher(v).matches()) {
            throw new CoworkerInsightsException('Invalid session id.');
        }
        return v;
    }

    private static String formatTs(Date d) {
        return Datetime.newInstanceGmt(d.year(), d.month(), d.day(), 0, 0, 0).formatGmt('yyyy-MM-dd HH:mm:ss');
    }

    // ---------------------------------------------------------------------------------------------
    // Post-processing: parse payloads into display-ready detail and drop raw text
    // ---------------------------------------------------------------------------------------------

    @TestVisible
    private static void postProcess(Map<String, Object> sections, Boolean content, String org) {
        if (sections.containsKey('timeline')) {
            for (Map<String, Object> r : (List<Map<String, Object>>) sections.get('timeline')) {
                r.put('detail', CoworkerInsightsDetail.stepDetail(asString(r.get('name')), asString(r.remove('inp')),
                    asString(r.remove('outp')), content, org));
            }
        }
        if (sections.containsKey('transcript')) {
            for (Map<String, Object> r : (List<Map<String, Object>>) sections.get('transcript')) {
                r.put('parts', CoworkerInsightsDetail.transcriptParts(asString(r.remove('content')), org));
            }
        }
        if (sections.containsKey('soql_steps')) {
            List<Map<String, Object>> steps = (List<Map<String, Object>>) sections.remove('soql_steps');
            sections.put('read_fields', CoworkerInsightsDetail.readFields(steps));
            sections.put('read_meta', new List<Map<String, Object>>{ new Map<String, Object>{ 'parsed' => steps.size(), 'cap' => 2000 } });
        }
        for (String k : new List<String>{ 'query_templates', 'slow_queries', 'problem_queries', 'top_queries' }) {
            if (!sections.containsKey(k)) {
                continue;
            }
            for (Map<String, Object> r : (List<Map<String, Object>>) sections.get(k)) {
                for (String f : new List<String>{ 'tpl', 'example', 'q', 'query_text' }) {
                    if (r.containsKey(f)) {
                        r.put(f, CoworkerInsightsDetail.sanitize(CoworkerInsightsDetail.cleanQuery(asString(r.get(f))), org));
                    }
                }
            }
        }
        if (sections.containsKey('search_hits')) {
            for (Map<String, Object> r : (List<Map<String, Object>>) sections.get('search_hits')) {
                String snip = asString(r.get('snippet'));
                r.put('snippet', content ? cleanSnippet(snip, org) : null);
            }
        }
    }

    /** Strips Coworker's message-wrapper and JSON syntax from a search snippet, leaving readable text. */
    @TestVisible
    private static String cleanSnippet(String s, String org) {
        if (s == null) {
            return null;
        }
        String t = CoworkerInsightsDetail.sanitize(s, org)
            .replace('\\n', ' ').replace('\\"', '"').replace('\n', ' ')
            .replaceAll('class [A-Za-z]*Message \\{', ' ')
            .replaceAll('[A-Za-z]*(propertyType|Type)/search__[A-Za-z]+', ' ')
            .replaceAll('[A-Za-z]*_agentMessage', ' ')
            .replaceAll('(type|property|schema|meta): [^ ]*', ' ')
            .replaceAll('value: \\{(content|tools)=', ' ')
            .replaceAll('id=tooluse_[A-Za-z0-9]+,?', ' ')
            .replaceAll('(count|status|category)=[^,}\\]]*,?', ' ')
            .replaceAll('description=', ' ')
            .replaceAll('"actionName": "[A-Za-z_]+",?', ' ')
            .replaceAll('"actionInput":', ' ')
            .replaceAll('"([A-Za-z_]+)": ', '$1: ')
            .replaceAll('[{}\\[\\]"]', ' ')
            .replaceAll('\\s*,\\s*(,\\s*)+', ', ')
            .replaceAll('\\s+', ' ').trim();
        t = t.replaceAll('^[,\\s]+', '').replaceAll('[,\\s]+$', '');
        return CoworkerInsightsDetail.clip(t, 260);
    }

    @TestVisible
    private static String normalizeKeyword(String value) {
        if (String.isBlank(value)) {
            return null;
        }
        String v = value.trim().toLowerCase();
        if (!Pattern.matches('[\\p{L}\\p{N} ._:@#-]{2,60}', v)) {
            throw new CoworkerInsightsException('Search terms may contain letters, numbers, spaces and . _ - : @ # only.');
        }
        return v;
    }

    public static String unwrapInputPublic(String inp) {
        return unwrapInput(inp == null ? '' : inp);
    }

    public static List<String> changedFieldsPublic(String action, String op, String inp, String outp) {
        return changedFields(action, op, clean(inp), clean(outp));
    }

    // ---------------------------------------------------------------------------------------------
    // Record changes: which fields were created / updated / deleted (parsed from write-action payloads)
    // ---------------------------------------------------------------------------------------------

    private static final Set<String> ID_KEYS = new Set<String>{
        'object_api_name', 'sobject', 'sobject_type', 'object_name', 'entity_name', 'objectapiname',
        'record_id', 'recordid', 'id', 'actionname', '_truncated', '_prefix', 'confirm', 'confirmed', 'dry_run'
    };
    private static final Set<String> FIELD_CONTAINERS = new Set<String>{ 'fields', 'field_values', 'values', 'record', 'data' };
    private static final Map<String, String> SKILL_FIELD_LABELS = new Map<String, String>{
        'developer_name' => 'DeveloperName', 'label' => 'MasterLabel', 'description' => 'Description', 'body' => 'Content'
    };

    /**
     * Turns the raw write-step rows into field-level aggregates and a change log, then drops the raw payloads
     * so no request or response text leaves the server.
     */
    @TestVisible
    private static void deriveChanges(Map<String, Object> sections) {
        List<Map<String, Object>> rows = (List<Map<String, Object>>) sections.remove('write_steps');
        Map<String, Map<String, Object>> fieldAgg = new Map<String, Map<String, Object>>();
        List<Map<String, Object>> log = new List<Map<String, Object>>();
        Integer parsed = 0;
        for (Map<String, Object> r : rows) {
            if (parsed >= MAX_PARSED_WRITES) {
                break;
            }
            parsed++;
            String op = asString(r.get('op'));
            String status = asString(r.get('status'));
            String obj = asString(r.get('object'));
            List<String> fields = new List<String>();
            log.add(changeLogRow(r, fields));
            for (String f : fields) {
                String k = obj + '|' + op + '|' + f;
                Map<String, Object> a = fieldAgg.get(k);
                if (a == null) {
                    a = new Map<String, Object>{ 'object' => obj, 'op' => op, 'field' => f,
                        'changes' => 0, 'completed' => 0, 'failed' => 0, 'proposed' => 0 };
                    fieldAgg.put(k, a);
                }
                a.put('changes', (Integer) a.get('changes') + 1);
                String bucket = status == 'Completed' ? 'completed' : status == 'Failed' ? 'failed' : 'proposed';
                a.put(bucket, (Integer) a.get(bucket) + 1);
            }
        }
        List<Map<String, Object>> fieldRows = new List<Map<String, Object>>(fieldAgg.values());
        sections.put('change_fields', fieldRows);
        sections.put('change_log', log);
        sections.put('change_meta', new List<Map<String, Object>>{
            new Map<String, Object>{ 'parsed' => parsed, 'available' => rows.size(), 'cap' => MAX_PARSED_WRITES }
        });
    }

    /** One audit-trail entry for a write step; the changed field names are also added to fieldsOut. */
    @TestVisible
    private static Map<String, Object> changeLogRow(Map<String, Object> r, List<String> fieldsOut) {
        String name = asString(r.get('name'));
        String op = asString(r.get('op'));
        String inp = clean(asString(r.get('inp')));
        String outp = clean(asString(r.get('outp')));
        String target = asString(r.get('target'));
        if (String.isBlank(target)) {
            target = firstMatch(unwrap(inp), '"developer_name": "([^"]+)"');
        }
        List<String> fields = op == 'Deleted' ? new List<String>() : changedFields(name, op, inp, outp);
        fieldsOut.addAll(fields);
        return new Map<String, Object>{
            't' => r.get('t'), 'uid' => r.get('uid'), 'sid' => r.get('sid'), 'action' => name, 'op' => op,
            'status' => asString(r.get('status')), 'object' => asString(r.get('object')), 'record_id' => r.get('record_id'),
            'target' => target, 'fields' => String.join(fields, ', '), 'field_count' => fields.size(),
            'link' => r.get('record_id') == null ? null : CoworkerInsightsDetail.orgUrl() + '/' + String.valueOf(r.get('record_id'))
        };
    }

    /** A validated page request. Without one, list sections return their first DEFAULT_PAGE_SIZE rows as before. */
    @TestVisible
    private class PageRequest {
        public Boolean active = false;
        public Boolean wantCount = false;
        public Integer pageOffset = 0;
        public Integer pageSize = DEFAULT_PAGE_SIZE;
        public String filter = null;
        public String sortCol = 'started';
        public String sortDir = 'DESC';
        public String op = null;
        public String status = null;
        public String scope = 'all';

        public PageRequest(Map<String, String> p) {
            if (p == null || (p.get('limit') == null && p.get('offset') == null)) {
                return;
            }
            active = true;
            pageOffset = boundedInt(p.get('offset'), 0, 0, MAX_OFFSET);
            pageSize = boundedInt(p.get('limit'), 50, 1, MAX_PAGE_SIZE);
            wantCount = p.get('count') == '1';
            String f = p.get('filter');
            if (f != null && SESSION_FILTERS.containsKey(f)) {
                filter = f;
            }
            String so = p.get('sort');
            if (so != null && SESSION_SORTS.contains(so)) {
                sortCol = so;
            }
            sortDir = p.get('dir') == 'asc' ? 'ASC' : 'DESC';
            if (p.get('op') != null && CHANGE_OPS.contains(p.get('op'))) {
                op = p.get('op');
            }
            if (p.get('status') != null && CHANGE_STATUSES.contains(p.get('status'))) {
                status = p.get('status');
            }
            if (p.get('scope') == 'data' || p.get('scope') == 'config') {
                scope = p.get('scope');
            }
        }

        public Map<String, String> sqlParams() {
            List<String> cw = new List<String>();
            if (op != null) {
                cw.add('op = \'' + op + '\'');
            }
            if (status != null) {
                cw.add('status = \'' + status + '\'');
            }
            if (scope == 'config') {
                cw.add('object = \'GenAiPromptTemplate\'');
            } else if (scope == 'data') {
                cw.add('object <> \'GenAiPromptTemplate\'');
            }
            return new Map<String, String>{
                // One extra row tells us whether another page exists without a second query.
                '{limit}' => String.valueOf(active ? pageSize + 1 : pageSize),
                '{offset}' => String.valueOf(pageOffset),
                '{sessionWhere}' => filter == null ? '' : 'WHERE ' + SESSION_FILTERS.get(filter),
                '{sessionOrder}' => sortCol + ' ' + sortDir + (sortCol == 'started' ? '' : ', started DESC'),
                '{changeWhere}' => cw.isEmpty() ? '' : 'WHERE ' + String.join(cw, ' AND ')
            };
        }

        /** Drops the look-ahead row and describes the page. */
        public Map<String, Object> trim(List<Map<String, Object>> rows) {
            Boolean more = rows.size() > pageSize;
            while (rows.size() > pageSize) {
                rows.remove(rows.size() - 1);
            }
            return new Map<String, Object>{ 'offset' => pageOffset, 'limit' => pageSize, 'hasMore' => more, 'rows' => rows.size() };
        }
    }

    private static Integer boundedInt(String value, Integer fallback, Integer lo, Integer hi) {
        if (String.isBlank(value) || !value.trim().isNumeric()) {
            return fallback;
        }
        String t = value.trim();
        if (t.length() > 9) {
            return hi;
        }
        Integer n = Integer.valueOf(t);
        return Math.max(lo, Math.min(hi, n));
    }

    @TestVisible
    private static List<String> changedFields(String action, String op, String inp, String outp) {
        Boolean isSkill = action != null && action.containsIgnoreCase('skill');
        String input = unwrapInput(inp);
        // 1. An explicit field map in the request (generic record create/update tools).
        for (String container : FIELD_CONTAINERS) {
            Integer at = objectStart(input, container);
            if (at >= 0) {
                List<String> keys = keysAt(input, at);
                if (!keys.isEmpty()) {
                    return dedupe(keys);
                }
            }
        }
        // 2. The field map Coworker echoes back in its confirmation response.
        String response = unwrap(outp);
        Integer fAt = objectStart(response, 'fields');
        if (fAt >= 0) {
            List<String> keys = keysAt(response, fAt);
            if (!keys.isEmpty()) {
                return dedupe(keys);
            }
        }
        // 3. Top-level request arguments, minus identifiers.
        Integer open = input.indexOf('{');
        List<String> out = new List<String>();
        if (open < 0) {
            return out;
        }
        for (String k : keysAt(input, open)) {
            String lk = k.toLowerCase();
            if (ID_KEYS.contains(lk) || (lk == 'developer_name' && op != 'Created')) {
                continue;
            }
            out.add(isSkill && SKILL_FIELD_LABELS.containsKey(lk) ? SKILL_FIELD_LABELS.get(lk) : k);
        }
        return dedupe(out);
    }

    private static List<String> dedupe(List<String> keys) {
        List<String> out = new List<String>();
        Set<String> seen = new Set<String>();
        for (String k : keys) {
            if (!seen.contains(k) && out.size() < 60) {
                seen.add(k);
                out.add(k);
            }
        }
        return out;
    }

    private static String clean(String s) {
        if (s == null) {
            return '';
        }
        return s.contains('&') ? s.replace('&quot;', '"').replace('&#39;', '\'').replace('&lt;', '<').replace('&gt;', '>').replace('&amp;', '&') : s;
    }

    /** The request arguments object: either the inline actionInput or its truncated, escaped prefix. */
    private static String unwrapInput(String inp) {
        if (inp.contains('"_prefix": "')) {
            return unwrap(inp);
        }
        Integer at = inp.indexOf('"actionInput": {');
        return at >= 0 ? inp.substring(at + '"actionInput": '.length()) : inp;
    }

    /** Payloads over the trace limit are stored as {"_truncated": true, "_prefix": "<escaped JSON>"}; unescape one level. */
    public static String unwrap(String s) {
        if (s == null) {
            return '';
        }
        Integer at = s.indexOf('"_prefix": "');
        if (at < 0) {
            return s;
        }
        String body = s.substring(at + '"_prefix": "'.length());
        String token = '~~BS~~';
        return body.replace('\\\\', token).replace('\\"', '"').replace(token, '\\');
    }

    /** Index of the "{" that opens the object stored under key, or -1. */
    private static Integer objectStart(String s, String key) {
        Integer at = s.indexOf('"' + key + '": {');
        if (at < 0) {
            return -1;
        }
        return s.indexOf('{', at);
    }

    /** Keys of the JSON object opening at index open. Tolerates truncated JSON. */
    @TestVisible
    private static List<String> keysAt(String s, Integer open) {
        List<String> keys = new List<String>();
        Integer depth = 0;
        Boolean inStr = false;
        Boolean esc = false;
        Boolean expectKey = false;
        Boolean keyCandidate = false;
        Integer strStart = -1;
        Integer n = Math.min(s.length(), open + 20000);
        for (Integer i = open; i < n; i++) {
            Integer c = s.charAt(i);
            if (inStr) {
                if (esc) {
                    esc = false;
                } else if (c == 92) {
                    esc = true;
                } else if (c == 34) {
                    inStr = false;
                    if (keyCandidate) {
                        String k = s.substring(strStart, i);
                        if (Pattern.matches('[A-Za-z_][A-Za-z0-9_.]{0,79}', k)) {
                            keys.add(k);
                        }
                        keyCandidate = false;
                        expectKey = false;
                    }
                }
                continue;
            }
            if (c == 34) {
                inStr = true;
                strStart = i + 1;
                keyCandidate = depth == 1 && expectKey;
            } else if (c == 123 || c == 91) {
                depth++;
                if (depth == 1 && c == 123) {
                    expectKey = true;
                }
            } else if (c == 125 || c == 93) {
                depth--;
                if (depth <= 0) {
                    break;
                }
            } else if (c == 44 && depth == 1) {
                expectKey = true;
            } else if (c == 58 && depth == 1) {
                expectKey = false;
            }
        }
        return keys;
    }

    private static String firstMatch(String s, String regex) {
        if (String.isBlank(s)) {
            return null;
        }
        Matcher m = Pattern.compile(regex).matcher(s);
        return m.find() ? m.group(1) : null;
    }

    private static String asString(Object o) {
        return o == null ? null : String.valueOf(o);
    }

    // ---------------------------------------------------------------------------------------------
    // User names
    // ---------------------------------------------------------------------------------------------

    private static void collectUserIds(List<Map<String, Object>> rows, Set<String> ids) {
        for (Map<String, Object> row : rows) {
            Object u = row.get('uid');
            if (u != null && String.valueOf(u).startsWith('005')) {
                ids.add(String.valueOf(u));
            }
        }
    }

    private static void collectActorIds(List<Map<String, Object>> rows, Set<String> ids) {
        for (Map<String, Object> row : rows) {
            Object u = row.get('actor');
            if (u != null && String.valueOf(u).startsWith('005')) {
                ids.add(String.valueOf(u));
            }
        }
    }

    /** Team attributes per user, for breakdowns by role, profile, department, division and title. */
    @TestVisible
    private static Map<String, Map<String, Object>> userInfo(Set<String> ids) {
        Map<String, Map<String, Object>> out = new Map<String, Map<String, Object>>();
        Set<Id> typed = new Set<Id>();
        for (String s : ids) {
            try { typed.add(Id.valueOf(s)); } catch (Exception e) { continue; }
        }
        if (typed.isEmpty()) {
            return out;
        }
        for (User u : [SELECT Id, Name, Department, Division, Title, UserRole.Name, Profile.Name, ManagerId, Manager.Name, IsActive
                       FROM User WHERE Id IN :typed]) {
            out.put(String.valueOf(u.Id), new Map<String, Object>{
                'name' => u.Name,
                'role' => u.UserRole == null ? null : u.UserRole.Name,
                'profile' => u.Profile == null ? null : u.Profile.Name,
                'department' => u.Department, 'division' => u.Division, 'title' => u.Title,
                'manager' => u.Manager == null ? null : u.Manager.Name,
                'managerId' => u.ManagerId == null ? null : String.valueOf(u.ManagerId),
                'active' => u.IsActive
            });
        }
        return out;
    }

    /** Agent label and kind (Employee agent, Service agent, Platform agent) keyed by API name. */
    @TestVisible
    private static Map<String, Map<String, Object>> agentInfo() {
        Map<String, Map<String, Object>> out = new Map<String, Map<String, Object>>();
        try {
            for (BotDefinition b : [SELECT DeveloperName, MasterLabel, Type, AgentType FROM BotDefinition LIMIT 500]) {
                String kind = b.Type == 'InternalCopilot' ? 'Employee agent' : b.Type == 'ExternalCopilot' ? 'Service agent' : 'Bot';
                out.put(b.DeveloperName, new Map<String, Object>{ 'label' => b.MasterLabel, 'kind' => kind, 'agentType' => b.AgentType });
            }
        } catch (Exception e) {
            // Agent metadata is optional; the UI then labels agents by API name and treats unknown ones as platform agents.
            return out;
        }
        return out;
    }

    /** Active standard users per team value, so adoption can be shown as a share of the team. */
    @TestVisible
    private static Map<String, Map<String, Integer>> teamSizes() {
        Map<String, Map<String, Integer>> out = new Map<String, Map<String, Integer>>();
        Map<String, String> dims = new Map<String, String>{
            'role' => 'UserRole.Name', 'profile' => 'Profile.Name', 'department' => 'Department',
            'division' => 'Division', 'title' => 'Title'
        };
        for (String dim : dims.keySet()) {
            Map<String, Integer> sizes = new Map<String, Integer>();
            try {
                String soql = 'SELECT ' + dims.get(dim) + ' k, COUNT(Id) c FROM User WHERE IsActive = true AND UserType = \'Standard\' GROUP BY '
                    + dims.get(dim) + ' LIMIT 2000';
                for (AggregateResult ar : Database.query(soql)) {
                    Object k = ar.get('k');
                    sizes.put(k == null ? '(not set)' : String.valueOf(k), (Integer) ar.get('c'));
                }
            } catch (Exception e) {
                continue;
            }
            out.put(dim, sizes);
        }
        return out;
    }

    private static Map<String, String> userNames(Set<String> ids) {
        Map<String, String> out = new Map<String, String>();
        if (ids.isEmpty()) {
            return out;
        }
        Set<Id> typed = new Set<Id>();
        for (String s : ids) {
            try { typed.add(Id.valueOf(s)); } catch (Exception e) { continue; }
        }
        for (User u : [SELECT Id, Name FROM User WHERE Id IN :typed]) {
            out.put(String.valueOf(u.Id), u.Name);
        }
        return out;
    }

    // ---------------------------------------------------------------------------------------------
    // Query runner (Data Cloud in the org, mock in unit tests)
    // ---------------------------------------------------------------------------------------------

    public interface QueryRunner {
        List<Map<String, Object>> run(String queryName, String sql, String dataSpace);
    }

    public class DataCloudQueryRunner implements QueryRunner {
        public List<Map<String, Object>> run(String queryName, String sql, String dataSpace) {
            ConnectApi.CdpQueryInput input = new ConnectApi.CdpQueryInput();
            input.sql = sql;
            ConnectApi.CdpQueryOutputV2 output = ConnectApi.CdpQuery.queryAnsiSqlV2(input, dataSpace);
            List<Map<String, Object>> rows = new List<Map<String, Object>>();
            List<String> columns = columnNames(output);
            appendRows(output, columns, rows);
            Integer batches = 0;
            while (output != null && String.isNotBlank(output.nextBatchId)) {
                if (batches >= MAX_NEXT_BATCHES) {
                    throw new CoworkerInsightsException('Data Cloud returned more rows than one request can read (' + queryName
                        + '). Narrow the date range.');
                }
                output = ConnectApi.CdpQuery.nextBatchAnsiSqlV2(output.nextBatchId, dataSpace);
                appendRows(output, columns, rows);
                batches++;
            }
            return rows;
        }

        private List<String> columnNames(ConnectApi.CdpQueryOutputV2 output) {
            List<String> names = new List<String>();
            if (output == null || output.metadata == null) {
                return names;
            }
            Map<Integer, String> byPosition = new Map<Integer, String>();
            for (String name : output.metadata.keySet()) {
                byPosition.put(output.metadata.get(name).placeInOrder, name);
            }
            List<Integer> positions = new List<Integer>(byPosition.keySet());
            positions.sort();
            for (Integer position : positions) {
                names.add(byPosition.get(position));
            }
            return names;
        }

        private void appendRows(ConnectApi.CdpQueryOutputV2 output, List<String> columns, List<Map<String, Object>> rows) {
            if (output == null || output.data == null) {
                return;
            }
            for (ConnectApi.CdpQueryV2Row row : output.data) {
                Map<String, Object> record = new Map<String, Object>();
                for (Integer i = 0; i < columns.size() && i < row.rowData.size(); i++) {
                    record.put(columns[i], row.rowData[i]);
                }
                rows.add(record);
            }
        }
    }
}