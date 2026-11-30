/**
 * Coworker Insights: org-wide, owner-approved time baselines (Coworker_Value_Baseline__c).
 *
 * A baseline says how many active minutes one request takes without Coworker and with Coworker (reading, checking
 * and correcting the answer), per skill, per business object, or as a default. Hours returned are estimated in the
 * UI from exact per-request counts × the net minutes of the baseline that applies (skill > object > default).
 * Baselines are business decisions: anything still in Draft makes the estimate provisional.
 */
public with sharing class CoworkerInsightsValue {

    public static final String EDIT_PERMISSION = 'Coworker_Insights_Baselines';
    private static final Set<String> KINDS = new Set<String>{ 'Skill', 'Object', 'Default' };
    private static final Set<String> DEFAULT_TARGETS = new Set<String>{ 'skill', 'request' };
    private static final Set<String> SOURCES = new Set<String>{ 'Measured work records', 'Control group', 'Time study', 'Owner estimate' };
    private static final Set<String> STATUSES = new Set<String>{ 'Draft', 'Approved' };
    private static final Decimal MAX_MINUTES = 1440;

    @TestVisible
    private static Boolean editOverride;

    public class BaselineException extends Exception {}

    public static Boolean canEdit() {
        if (editOverride != null) {
            return editOverride;
        }
        return FeatureManagement.checkPermission(EDIT_PERMISSION);
    }

    /** All baselines the running user can read. Returns an empty list when the user has no object access. */
    public static List<Map<String, Object>> load() {
        List<Map<String, Object>> out = new List<Map<String, Object>>();
        if (!Schema.sObjectType.Coworker_Value_Baseline__c.isAccessible()) {
            return out;
        }
        for (Coworker_Value_Baseline__c b : [
            SELECT Id, Kind__c, Target__c, Minutes_Without__c, Minutes_With__c, Net_Minutes__c, Source__c, Status__c,
                   Approved_By__r.Name, Approved_On__c, Note__c, LastModifiedDate, LastModifiedBy.Name
            FROM Coworker_Value_Baseline__c
            WITH USER_MODE
            ORDER BY Kind__c, Target__c
            LIMIT 2000
        ]) {
            out.add(new Map<String, Object>{
                'id' => b.Id, 'kind' => b.Kind__c, 'target' => b.Target__c,
                'without' => b.Minutes_Without__c, 'with' => b.Minutes_With__c, 'net' => b.Net_Minutes__c,
                'source' => b.Source__c, 'status' => b.Status__c,
                'approvedBy' => b.Approved_By__r == null ? null : b.Approved_By__r.Name,
                'approvedOn' => b.Approved_On__c == null ? null : String.valueOf(b.Approved_On__c),
                'note' => b.Note__c,
                'updated' => b.LastModifiedDate == null ? null : b.LastModifiedDate.formatGmt('yyyy-MM-dd\'T\'HH:mm:ss\'Z\''),
                'updatedBy' => b.LastModifiedBy == null ? null : b.LastModifiedBy.Name
            });
        }
        return out;
    }

    /**
     * Upserts or removes baselines. Each item: {kind, target, without, with, source, status, note, remove}.
     * Requires the Coworker_Insights_Baselines custom permission; DML runs in user mode.
     */
    public static List<Map<String, Object>> save(List<Object> items) {
        if (!canEdit()) {
            throw new BaselineException('You need the "Coworker Insights - Value Admin" permission set to change baselines.');
        }
        if (items == null || items.isEmpty()) {
            return load();
        }
        if (items.size() > 500) {
            throw new BaselineException('Save at most 500 baselines at a time.');
        }
        Map<String, Coworker_Value_Baseline__c> existing = new Map<String, Coworker_Value_Baseline__c>();
        for (Coworker_Value_Baseline__c b : [
            SELECT Id, Key__c, Minutes_Without__c, Minutes_With__c, Status__c, Approved_By__c, Approved_On__c
            FROM Coworker_Value_Baseline__c WITH USER_MODE LIMIT 2000
        ]) {
            existing.put(b.Key__c.toLowerCase(), b);
        }
        List<Coworker_Value_Baseline__c> upserts = new List<Coworker_Value_Baseline__c>();
        List<Coworker_Value_Baseline__c> deletes = new List<Coworker_Value_Baseline__c>();
        Set<String> seen = new Set<String>();
        for (Object o : items) {
            if (!(o instanceof Map<String, Object>)) {
                throw new BaselineException('Each baseline must be an object.');
            }
            Map<String, Object> m = (Map<String, Object>) o;
            String kind = text(m.get('kind'));
            String target = text(m.get('target'));
            validateKey(kind, target);
            String key = kind + ':' + target;
            if (seen.contains(key.toLowerCase())) {
                throw new BaselineException('Duplicate baseline: ' + key.escapeHtml4());
            }
            seen.add(key.toLowerCase());
            Coworker_Value_Baseline__c prior = existing.get(key.toLowerCase());
            if (m.get('remove') == true) {
                if (prior != null) {
                    deletes.add(new Coworker_Value_Baseline__c(Id = prior.Id));
                }
                continue;
            }
            Decimal without = minutes(m.get('without'), 'Minutes without Coworker');
            Decimal withCw = minutes(m.get('with'), 'Minutes with Coworker');
            if (without == null) {
                throw new BaselineException('Enter the minutes without Coworker for ' + key.escapeHtml4() + '.');
            }
            String source = String.isBlank(text(m.get('source'))) ? 'Owner estimate' : text(m.get('source'));
            String status = String.isBlank(text(m.get('status'))) ? 'Draft' : text(m.get('status'));
            if (!SOURCES.contains(source)) {
                throw new BaselineException('Unknown baseline source.');
            }
            if (!STATUSES.contains(status)) {
                throw new BaselineException('Status must be Draft or Approved.');
            }
            String note = text(m.get('note'));
            if (note != null && note.length() > 255) {
                note = note.left(255);
            }
            Coworker_Value_Baseline__c rec = new Coworker_Value_Baseline__c(
                Key__c = key, Kind__c = kind, Target__c = target, Minutes_Without__c = without,
                Minutes_With__c = withCw == null ? 0 : withCw, Source__c = source, Status__c = status, Note__c = note);
            if (status == 'Approved') {
                Boolean unchanged = prior != null && prior.Status__c == 'Approved' && prior.Minutes_Without__c == without
                    && prior.Minutes_With__c == rec.Minutes_With__c;
                rec.Approved_By__c = unchanged ? prior.Approved_By__c : UserInfo.getUserId();
                rec.Approved_On__c = unchanged ? prior.Approved_On__c : Date.today();
            } else {
                rec.Approved_By__c = null;
                rec.Approved_On__c = null;
            }
            upserts.add(rec);
        }
        if (!upserts.isEmpty()) {
            Database.upsert(upserts, Coworker_Value_Baseline__c.Key__c, true, AccessLevel.USER_MODE);
        }
        if (!deletes.isEmpty()) {
            Database.delete(deletes, true, AccessLevel.USER_MODE);
        }
        return load();
    }

    @TestVisible
    private static void validateKey(String kind, String target) {
        if (kind == null || !KINDS.contains(kind)) {
            throw new BaselineException('Kind must be Skill, Object or Default.');
        }
        if (target == null || !Pattern.matches('[A-Za-z0-9_]{1,200}', target)) {
            throw new BaselineException('Target must be an API name (letters, digits and underscores).');
        }
        if (kind == 'Default' && !DEFAULT_TARGETS.contains(target)) {
            throw new BaselineException('Default baselines are "skill" or "request".');
        }
    }

    @TestVisible
    private static Decimal minutes(Object v, String label) {
        if (v == null || (v instanceof String && String.isBlank((String) v))) {
            return null;
        }
        Decimal d;
        try {
            d = Decimal.valueOf(String.valueOf(v));
        } catch (Exception e) {
            throw new BaselineException(label + ' must be a number.');
        }
        if (d < 0 || d > MAX_MINUTES) {
            throw new BaselineException(label + ' must be between 0 and 1440.');
        }
        return d.setScale(1);
    }

    /**
     * Hours returned from per-request counts (Data Cloud section theme_cube) and baselines. Mirrors the dashboard:
     * skill baseline > object baseline > default for skill requests / other requests; conversation-only and
     * unanswered requests count 0; any Draft baseline in use makes the result provisional.
     * Returns {hours (null when no baselines), provisional, valued, answered, requests}.
     */
    public static Map<String, Object> hours(List<Map<String, Object>> cube, List<Map<String, Object>> baselines) {
        Map<String, Map<String, Object>> skill = new Map<String, Map<String, Object>>();
        Map<String, Map<String, Object>> obj = new Map<String, Map<String, Object>>();
        Map<String, Object> defSkill;
        Map<String, Object> defRequest;
        for (Map<String, Object> b : baselines == null ? new List<Map<String, Object>>() : baselines) {
            String kind = (String) b.get('kind');
            String target = b.get('target') == null ? '' : String.valueOf(b.get('target')).toLowerCase();
            if (kind == 'Skill') { skill.put(target, b); }
            else if (kind == 'Object') { obj.put(target, b); }
            else if (kind == 'Default' && target == 'skill') { defSkill = b; }
            else if (kind == 'Default' && target == 'request') { defRequest = b; }
        }
        Decimal minutes = 0;
        Boolean provisional = false;
        Integer valued = 0;
        Integer answered = 0;
        Integer requests = 0;
        for (Map<String, Object> r : cube == null ? new List<Map<String, Object>>() : cube) {
            Integer turns = toInt(r.get('turns'));
            requests += turns;
            String theme = r.get('theme') == null ? '' : String.valueOf(r.get('theme'));
            Boolean ans = String.valueOf(r.get('answered')) == '1' || r.get('answered') == true;
            if (theme == 'Conversation only' || !ans) {
                continue;
            }
            answered += turns;
            String sk = r.get('skill') == null || String.valueOf(r.get('skill')) == 'null' ? '' : String.valueOf(r.get('skill')).toLowerCase();
            String ob = r.get('object') == null || String.valueOf(r.get('object')) == 'null' ? '' : String.valueOf(r.get('object')).toLowerCase();
            Map<String, Object> b = String.isNotBlank(sk) && skill.containsKey(sk) ? skill.get(sk)
                : String.isNotBlank(ob) && obj.containsKey(ob) ? obj.get(ob)
                : String.isNotBlank(sk) ? defSkill : defRequest;
            if (b == null || b.get('without') == null) {
                continue;
            }
            Decimal net = (Decimal) b.get('without') - (b.get('with') == null ? 0 : (Decimal) b.get('with'));
            minutes += net * turns;
            valued += turns;
            provisional = provisional || b.get('status') != 'Approved';
        }
        Boolean hasBaselines = baselines != null && !baselines.isEmpty();
        return new Map<String, Object>{
            'hours' => hasBaselines ? (minutes / 60).setScale(1) : null, 'provisional' => provisional,
            'valued' => valued, 'answered' => answered, 'requests' => requests
        };
    }

    private static Integer toInt(Object v) {
        if (v == null) {
            return 0;
        }
        try {
            return Decimal.valueOf(String.valueOf(v)).intValue();
        } catch (Exception e) {
            return 0;
        }
    }

    private static String text(Object v) {
        return v == null ? null : String.valueOf(v).trim();
    }
}