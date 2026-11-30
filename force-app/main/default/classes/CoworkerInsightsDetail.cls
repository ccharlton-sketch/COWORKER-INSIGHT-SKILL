/**
 * Coworker Insights: server-side parsing of Coworker trace payloads into safe, display-ready detail.
 *
 *  - transcript():  turns Coworker's structured reply messages into text, tool-progress and output parts
 *  - stepDetail():  low-level detail per action (query text, rows, preview, errors, delegation, search, record, writes)
 *  - readFields():  which fields Coworker selects, filters, sorts and groups on, per object
 *  - sanitize():    rewrites proxy/egress links to the org's own domain so nothing internal is shown
 *
 * Content-bearing detail (reply text, delegation requests, search terms, row previews, written values) is only
 * returned when the caller holds the Coworker_Insights_Content custom permission.
 */
public with sharing class CoworkerInsightsDetail {

    public static final String CONTENT_PERMISSION = 'Coworker_Insights_Content';
    private static final Integer MAX_TEXT = 12000;
    private static final Integer MAX_VALUE = 160;
    private static final Integer PREVIEW_ROWS = 3;
    private static final Integer PREVIEW_FIELDS = 6;

    @TestVisible
    private static Boolean contentOverride;

    /** True when the running user may see conversation content. */
    public static Boolean canViewContent() {
        if (contentOverride != null) {
            return contentOverride;
        }
        return FeatureManagement.checkPermission(CONTENT_PERMISSION);
    }

    private static String orgUrlCache;

    /** The org's My Domain URL (never a proxy or request host). */
    public static String orgUrl() {
        if (orgUrlCache != null) {
            return orgUrlCache;
        }
        String host;
        try {
            host = DomainCreator.getOrgMyDomainHostname();
        } catch (Exception e) {
            host = null;
        }
        if (String.isBlank(host) || host.containsIgnoreCase('egress') || host.containsIgnoreCase('proxy')) {
            String fallback = URL.getOrgDomainUrl().getHost();
            host = fallback.containsIgnoreCase('egress') || fallback.containsIgnoreCase('proxy') ? '' : fallback;
        }
        orgUrlCache = String.isBlank(host) ? '' : 'https://' + host;
        return orgUrlCache;
    }

    /** Readable error text: unescaped, single line, without transport prefixes. */
    public static String cleanError(String e, String org) {
        if (e == null) {
            return null;
        }
        String t = sanitize(e, org).replace('\\n', ' ').replace('\n', ' ').replace('\\"', '"').replace('\"', '"')
            .replace('API request failed: ', '').replaceAll('\\s+', ' ').trim();
        return clip(t, 320);
    }

    // ---------------------------------------------------------------------------------------------
    // Sanitising
    // ---------------------------------------------------------------------------------------------

    /** Decodes HTML entities, rewrites proxy/egress links to the org domain and strips redaction tokens. */
    public static String sanitize(String s, String org) {
        if (s == null) {
            return null;
        }
        String out = s;
        if (out.contains('&')) {
            out = out.replace('&quot;', '"').replace('&#39;', '\'').replace('&lt;', '<').replace('&gt;', '>').replace('&amp;', '&');
        }
        out = out.replaceAll('https?://[^\\s/"\'()\\]]+/api/v1/worker/sf-proxy/[^/\\s"\'()]+', org);
        out = out.replaceAll('https?://[^\\s/"\'()\\]]*egress[^\\s/"\'()\\]]*', org);
        out = out.replace('[REDACTED_SF_PROXY_CAP]', '');
        return out;
    }

    /** Readable SOQL: unescape JSON escapes left in the extracted text. */
    public static String cleanQuery(String q) {
        if (q == null) {
            return null;
        }
        return q.replace('\\n', ' ').replace('\\t', ' ').replace('\\\'', '\'').replace('\\"', '"').replace('&#39;', '\'')
            .replace('&quot;', '"').replaceAll('\\s+', ' ').trim();
    }

    // ---------------------------------------------------------------------------------------------
    // Transcript
    // ---------------------------------------------------------------------------------------------

    /** Splits one Coworker reply message into ordered parts. */
    public static List<Map<String, Object>> transcriptParts(String content, String org) {
        List<Map<String, Object>> parts = new List<Map<String, Object>>();
        if (String.isBlank(content)) {
            return parts;
        }
        String text = content.length() > 60000 ? content.substring(0, 60000) : content;
        text = text.contains('&') ? text.replace('&quot;', '"').replace('&#39;', '\'').replace('&lt;', '<').replace('&gt;', '>').replace('&amp;', '&') : text;
        Pattern block = Pattern.compile('class [A-Za-z]*Message \\{');
        Matcher m = block.matcher(text);
        List<Integer> starts = new List<Integer>();
        while (m.find()) {
            starts.add(m.end());
        }
        if (starts.isEmpty()) {
            parts.add(new Map<String, Object>{ 'kind' => 'text', 'text' => clip(sanitize(text, org), MAX_TEXT) });
            return parts;
        }
        for (Integer i = 0; i < starts.size(); i++) {
            Integer endAt = i + 1 < starts.size() ? starts[i + 1] : text.length();
            String b = text.substring(starts[i], endAt);
            String type = between(b, 'type: ', '\n');
            Integer vAt = b.indexOf('\n    value: ');
            String value = '';
            if (vAt >= 0) {
                Integer sAt = b.lastIndexOf('\n    schema:');
                value = b.substring(vAt + '\n    value: '.length(), sAt > vAt ? sAt : b.length());
            }
            parts.add(part(type == null ? '' : type.trim(), value, org));
        }
        return parts;
    }

    private static Map<String, Object> part(String type, String value, String org) {
        if (type.endsWith('agentMessage')) {
            String v = value.trim();
            if (v.startsWith('{content=')) {
                v = v.substring('{content='.length());
            }
            if (v.endsWith('}')) {
                v = v.substring(0, v.length() - 1);
            }
            return new Map<String, Object>{ 'kind' => 'text', 'text' => clip(sanitize(v, org), MAX_TEXT) };
        }
        if (type.contains('toolBatch')) {
            List<Map<String, Object>> tools = new List<Map<String, Object>>();
            for (String t : value.split('\\}, \\{')) {
                String d = firstGroup(t, 'description=(.*?)(?:, (?:count|status|category|id)=|\\}\\]|$)');
                if (d == null) {
                    continue;
                }
                tools.add(new Map<String, Object>{
                    'description' => clip(sanitize(d, org), 240),
                    'status' => firstGroup(t, 'status=([A-Za-z_]+)'),
                    'category' => firstGroup(t, 'category=([A-Za-z_]+)'),
                    'count' => firstGroup(t, 'count=([0-9]+)')
                });
            }
            return new Map<String, Object>{ 'kind' => 'tools', 'tools' => tools };
        }
        if (type.contains('copilotActionOutput/') || type.contains('ActionOutput')) {
            String name = type.contains('/') ? type.substringAfterLast('/') : type;
            String clean = sanitize(value, org);
            List<String> links = new List<String>();
            Matcher lm = Pattern.compile('https?://[^\\s,}\\]]+').matcher(clean);
            while (lm.find() && links.size() < 5) {
                links.add(lm.group());
            }
            return new Map<String, Object>{ 'kind' => 'output', 'name' => name, 'links' => links, 'text' => clip(clean, 400) };
        }
        return new Map<String, Object>{ 'kind' => 'other', 'name' => type, 'text' => clip(sanitize(value, org), 400) };
    }

    // ---------------------------------------------------------------------------------------------
    // Step detail
    // ---------------------------------------------------------------------------------------------

    private static final Pattern WRITE_NAME = Pattern.compile('(?i).*(create|insert|update|upsert|edit|modify|patch|merge|delete|remove|destroy|dml|commit|clone).*');
    private static final Pattern READ_PREFIX = Pattern.compile('(?i)^(get|list|search|describe|read|query)_.*');

    public static Boolean isWrite(String name) {
        return name != null && WRITE_NAME.matcher(name).matches() && !READ_PREFIX.matcher(name).matches();
    }

    public static String writeOp(String name) {
        String n = name == null ? '' : name.toLowerCase();
        if (Pattern.matches('.*(delete|remove|destroy).*', n)) { return 'Deleted'; }
        if (Pattern.matches('.*(update|edit|upsert|modify|patch|merge).*', n)) { return 'Updated'; }
        if (Pattern.matches('.*(create|insert|add|clone|new).*', n)) { return 'Created'; }
        return 'Other change';
    }

    public static String writeStatus(String name, String outp) {
        String o = outp == null ? '' : outp;
        if (o.contains('ACTION_ERROR_RESPONSE') || Pattern.compile('has_error\\\\?": true').matcher(o).find()) { return 'Failed'; }
        if (Pattern.compile('needs_confirmation\\\\?": true').matcher(o).find()) { return 'Awaiting confirmation'; }
        if (Pattern.compile('"success\\\\?": true').matcher(o).find() || (name != null && name.containsIgnoreCase('commit'))) { return 'Completed'; }
        return 'Not confirmed';
    }

    /** Low-level, display-ready detail for one action step. */
    public static Map<String, Object> stepDetail(String name, String rawInp, String rawOutp, Boolean content, String org) {
        String inp = rawInp == null ? '' : rawInp.replace('&quot;', '"').replace('&#39;', '\'').replace('&amp;', '&');
        String outp = rawOutp == null ? '' : rawOutp.replace('&quot;', '"').replace('&#39;', '\'').replace('&amp;', '&');
        String input = CoworkerInsightsService.unwrapInputPublic(inp);
        String response = CoworkerInsightsService.unwrap(outp);
        Map<String, Object> d = new Map<String, Object>();

        String err = jsonString(outp, 'error');
        if (err != null) {
            d.put('error', cleanError(err, org));
        } else {
            String em = jsonString(response, 'error_message');
            if (String.isNotBlank(em)) {
                d.put('error', cleanError(em, org));
            }
        }
        String count = firstGroup(response, '"count": ([0-9]+)');

        if (name == 'soql') {
            d.put('query', cleanQuery(jsonString(input, 'query')));
            d.put('rows', count);
            if (content) {
                d.put('preview', preview(response));
            }
        } else if (name == 'use_skill') {
            d.put('skill', jsonString(input, 'developer_name'));
            d.put('label', jsonString(response, 'label'));
        } else if (name == 'delegate_to_agent') {
            String agent = jsonString(input, 'agent_name');
            d.put('agent', agent != null ? agent : jsonString(input, 'bot_definition_id'));
            d.put('sequence', firstGroup(input, '"sequence_id": ([0-9]+)'));
            if (content) {
                d.put('request', clip(sanitize(jsonString(input, 'query'), org), 1500));
            }
        } else if (name == 'enterprise_search') {
            d.put('results', count);
            if (content) {
                d.put('search', clip(jsonString(input, 'query'), 300));
                d.put('topResults', matches(response, '"(?:Name|Title|Subject)": "([^"\\\\]{1,80})"', 5));
            }
        } else if (name == 'get_salesforce_core_record_content') {
            d.put('object', jsonString(input, 'object_type'));
            String rid = jsonString(input, 'record_id');
            d.put('recordId', rid);
            if (rid != null) {
                d.put('link', org + '/' + rid);
            }
            if (content) {
                d.put('recordName', firstGroup(response, '"(?:Name|CaseNumber|Subject|Title)": "([^"\\\\]{1,80})"'));
            }
        } else if (isWrite(name)) {
            String op = writeOp(name);
            d.put('op', op);
            d.put('status', writeStatus(name, outp));
            String obj = jsonString(response, 'object_api_name');
            if (obj == null) { obj = jsonString(input, 'object_api_name'); }
            if (obj == null) { obj = jsonString(input, 'sobject'); }
            if (obj == null && name.containsIgnoreCase('skill')) { obj = 'GenAiPromptTemplate'; }
            d.put('object', obj);
            String rid = jsonString(response, 'record_id');
            if (String.isBlank(rid)) { rid = jsonString(input, 'record_id'); }
            if (String.isNotBlank(rid)) {
                d.put('recordId', rid);
                d.put('link', org + '/' + rid);
            }
            d.put('target', jsonString(input, 'developer_name'));
            String detailText = jsonString(response, 'details');
            if (detailText != null) {
                d.put('details', clip(sanitize(detailText, org), 300));
            }
            List<String> fields = op == 'Deleted' ? new List<String>() : CoworkerInsightsService.changedFieldsPublic(name, op, inp, outp);
            d.put('fields', fields);
            if (content && !fields.isEmpty()) {
                d.put('values', fieldValues(input, response, fields, name.containsIgnoreCase('skill')));
            }
        } else {
            d.put('args', args(input));
            if (count != null) {
                d.put('results', count);
            }
        }
        return d;
    }

    /** First rows of a read result (only when the payload was stored complete). */
    private static List<Map<String, Object>> preview(String response) {
        List<Map<String, Object>> out = new List<Map<String, Object>>();
        Integer at = response.indexOf('"records": [');
        if (at < 0) {
            return out;
        }
        String payload = response.trim();
        try {
            Object parsed = JSON.deserializeUntyped(payload);
            Map<String, Object> root = (Map<String, Object>) parsed;
            Map<String, Object> ar = root.containsKey('actionResponse') ? (Map<String, Object>) root.get('actionResponse') : root;
            List<Object> recs = (List<Object>) ar.get('records');
            for (Integer i = 0; recs != null && i < recs.size() && i < PREVIEW_ROWS; i++) {
                Map<String, Object> r = (Map<String, Object>) recs[i];
                Map<String, Object> row = new Map<String, Object>();
                for (String k : r.keySet()) {
                    if (k == 'attributes' || row.size() >= PREVIEW_FIELDS) {
                        continue;
                    }
                    Object v = r.get(k);
                    if (v instanceof Map<String, Object>) {
                        Map<String, Object> rel = (Map<String, Object>) v;
                        v = rel.containsKey('Name') ? rel.get('Name') : JSON.serialize(rel);
                    }
                    row.put(k, clip(v == null ? null : String.valueOf(v), 60));
                }
                out.add(row);
            }
        } catch (Exception e) {
            // Truncated payload: fall back to the first record's simple fields.
            String first = response.substring(at);
            Map<String, Object> row = new Map<String, Object>();
            Matcher fm = Pattern.compile('"([A-Za-z_][A-Za-z0-9_]*)": ("([^"\\\\]{0,60})"|[0-9.]+|true|false|null)').matcher(first);
            while (fm.find() && row.size() < PREVIEW_FIELDS) {
                String k = fm.group(1);
                if (k == 'type' || k == 'url' || row.containsKey(k)) {
                    continue;
                }
                row.put(k, fm.group(3) != null ? fm.group(3) : fm.group(2));
            }
            if (!row.isEmpty()) {
                row.put('_partial', 'true');
                out.add(row);
            }
        }
        return out;
    }

    private static Map<String, Object> fieldValues(String input, String response, List<String> fields, Boolean isSkill) {
        Map<String, String> inputKeyFor = new Map<String, String>{
            'DeveloperName' => 'developer_name', 'MasterLabel' => 'label', 'Description' => 'description', 'Content' => 'body'
        };
        Map<String, Object> out = new Map<String, Object>();
        for (String f : fields) {
            String v = jsonString(input, f);
            if (v == null) { v = jsonString(response, f); }
            if (v == null && isSkill && inputKeyFor.containsKey(f)) { v = jsonString(input, inputKeyFor.get(f)); }
            out.put(f, v == null ? null : clip(v.replace('\\n', ' ').replace('\n', ' '), MAX_VALUE));
        }
        return out;
    }

    private static List<String> args(String input) {
        List<String> out = new List<String>();
        Matcher m = Pattern.compile('"([a-z_]+)": ("([^"\\\\]{1,60})"|[0-9]+|true)').matcher(input);
        while (m.find() && out.size() < 4) {
            String k = m.group(1);
            if (k == 'actionName' || k == '_truncated') {
                continue;
            }
            out.add(k.replace('_', ' ') + ': ' + (m.group(3) != null ? m.group(3) : m.group(2)));
        }
        return out;
    }

    // ---------------------------------------------------------------------------------------------
    // Read fields
    // ---------------------------------------------------------------------------------------------

    private static final Set<String> SOQL_WORDS = new Set<String>{ 'AND', 'OR', 'NOT', 'NULL', 'TRUE', 'FALSE', 'IN', 'LIKE', 'TODAY' };

    /** Aggregates the fields used in each clause of the given read queries. */
    public static List<Map<String, Object>> readFields(List<Map<String, Object>> steps) {
        Map<String, Map<String, Object>> agg = new Map<String, Map<String, Object>>();
        for (Map<String, Object> st : steps) {
            String q = cleanQuery(st.get('q') == null ? null : String.valueOf(st.get('q')));
            if (String.isBlank(q)) {
                continue;
            }
            Boolean empty = String.valueOf(st.get('zero')) == '1';
            Boolean failed = String.valueOf(st.get('failed')) == '1';
            String upper = q.toUpperCase();
            Integer fromAt = topLevelFrom(upper);
            if (fromAt < 0) {
                continue;
            }
            String obj = firstGroup(q.substring(fromAt), '(?i)^FROM\\s+([A-Za-z0-9_]+)');
            if (obj == null) {
                continue;
            }
            Set<String> seen = new Set<String>();
            String selectList = q.substring(upper.indexOf('SELECT') + 6, fromAt);
            for (String item : splitTop(selectList)) {
                String it = item.trim();
                if (it.startsWith('(')) {
                    add(agg, seen, obj, 'Subquery', it.length() > 40 ? it.substring(0, 40) + '…' : it, empty, failed);
                } else if (it.contains('(')) {
                    add(agg, seen, obj, 'Aggregate', it.substringBefore(')') + ')', empty, failed);
                } else if (String.isNotBlank(it)) {
                    add(agg, seen, obj, 'Selected', it.split('\\s+')[0], empty, failed);
                }
            }
            String rest = q.substring(fromAt);
            String whereClause = clause(rest, 'WHERE', new List<String>{ 'GROUP BY', 'ORDER BY', 'LIMIT', 'OFFSET', 'WITH' });
            if (whereClause != null) {
                Matcher m = Pattern.compile('(?i)([A-Za-z_][A-Za-z0-9_.]*(?:\\([A-Za-z0-9_.]+\\))?)\\s*(=|!=|<>|<=|>=|<|>|\\s(?:NOT\\s+)?(?:LIKE|IN|INCLUDES|EXCLUDES)\\b)').matcher(whereClause);
                while (m.find()) {
                    String f = m.group(1);
                    if (!SOQL_WORDS.contains(f.toUpperCase())) {
                        add(agg, seen, obj, 'Filter', f, empty, failed);
                    }
                }
            }
            for (String key : new List<String>{ 'ORDER BY', 'GROUP BY' }) {
                String c = clause(rest, key, new List<String>{ 'ORDER BY', 'GROUP BY', 'LIMIT', 'OFFSET', 'HAVING' });
                if (c == null) {
                    continue;
                }
                for (String item : splitTop(c)) {
                    String f = item.trim().split('\\s+')[0];
                    if (String.isNotBlank(f)) {
                        add(agg, seen, obj, key == 'ORDER BY' ? 'Sort' : 'Group', f, empty, failed);
                    }
                }
            }
        }
        return agg.values();
    }

    private static void add(Map<String, Map<String, Object>> agg, Set<String> seen, String obj, String role, String field, Boolean empty, Boolean failed) {
        String k = obj + '|' + role + '|' + field;
        if (seen.contains(k)) {
            return;
        }
        seen.add(k);
        Map<String, Object> a = agg.get(k);
        if (a == null) {
            a = new Map<String, Object>{ 'object' => obj, 'clause' => role, 'field' => field, 'uses' => 0, 'empty' => 0, 'failed' => 0 };
            agg.put(k, a);
        }
        a.put('uses', (Integer) a.get('uses') + 1);
        if (empty) { a.put('empty', (Integer) a.get('empty') + 1); }
        if (failed) { a.put('failed', (Integer) a.get('failed') + 1); }
    }

    private static Integer topLevelFrom(String upper) {
        Integer depth = 0;
        for (Integer i = 0; i < upper.length() - 5; i++) {
            Integer c = upper.charAt(i);
            if (c == 40) { depth++; } else if (c == 41) { depth--; }
            if (depth == 0 && upper.substring(i, i + 6) == ' FROM ' ) {
                return i + 1;
            }
        }
        return -1;
    }

    private static List<String> splitTop(String s) {
        List<String> out = new List<String>();
        Integer depth = 0;
        Integer start = 0;
        for (Integer i = 0; i < s.length(); i++) {
            Integer c = s.charAt(i);
            if (c == 40) { depth++; } else if (c == 41) { depth--; } else if (c == 44 && depth == 0) {
                out.add(s.substring(start, i));
                start = i + 1;
            }
        }
        out.add(s.substring(start));
        return out;
    }

    private static String clause(String q, String keyword, List<String> enders) {
        String upper = q.toUpperCase();
        Integer at = upper.indexOf(' ' + keyword + ' ');
        if (at < 0) {
            return null;
        }
        Integer start = at + keyword.length() + 2;
        Integer endAt = q.length();
        for (String e : enders) {
            if (e == keyword) {
                continue;
            }
            Integer x = upper.indexOf(' ' + e + ' ', start);
            if (x < 0 && upper.endsWith(' ' + e)) { x = upper.length() - e.length() - 1; }
            if (x >= 0 && x < endAt) {
                endAt = x;
            }
        }
        return q.substring(start, endAt);
    }

    // ---------------------------------------------------------------------------------------------
    // Small helpers
    // ---------------------------------------------------------------------------------------------

    /** Value of "key": "<json string>" (unescaped), tolerant of truncated payloads. Scans characters (no regex recursion). */
    public static String jsonString(String s, String key) {
        if (String.isBlank(s) || !Pattern.matches('[A-Za-z_][A-Za-z0-9_]*', key)) {
            return null;
        }
        String marker = '"' + key + '": "';
        Integer at = s.indexOf(marker);
        if (at < 0) {
            return null;
        }
        Integer start = at + marker.length();
        Integer n = Math.min(s.length(), start + 20000);
        Integer i = start;
        Boolean esc = false;
        while (i < n) {
            Integer c = s.charAt(i);
            if (esc) {
                esc = false;
            } else if (c == 92) {
                esc = true;
            } else if (c == 34) {
                break;
            }
            i++;
        }
        String raw = s.substring(start, i);
        if (raw.endsWith('\\') && !raw.endsWith('\\\\')) {
            raw = raw.substring(0, raw.length() - 1);
        }
        try {
            return (String) JSON.deserializeUntyped('"' + raw + '"');
        } catch (Exception e) {
            return raw.replace('\\n', '\n').replace('\\"', '"').replace('\\\\', '\\');
        }
    }

    private static List<String> matches(String s, String regex, Integer max) {
        List<String> out = new List<String>();
        if (String.isBlank(s)) {
            return out;
        }
        Matcher m = Pattern.compile(regex).matcher(s);
        while (m.find() && out.size() < max) {
            out.add(m.group(1));
        }
        return out;
    }

    public static String firstGroup(String s, String regex) {
        if (String.isBlank(s)) {
            return null;
        }
        Matcher m = Pattern.compile(regex).matcher(s);
        return m.find() ? m.group(1) : null;
    }

    private static String between(String s, String a, String b) {
        Integer i = s.indexOf(a);
        if (i < 0) {
            return null;
        }
        Integer j = s.indexOf(b, i + a.length());
        return j < 0 ? s.substring(i + a.length()) : s.substring(i + a.length(), j);
    }

    public static String clip(String s, Integer n) {
        if (s == null) {
            return null;
        }
        return s.length() > n ? s.substring(0, n) + '…' : s;
    }
}