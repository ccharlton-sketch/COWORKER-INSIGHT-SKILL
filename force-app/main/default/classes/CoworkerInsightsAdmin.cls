/**
 * Coworker Insights: org-wide settings, use-case charters, Coworker access (eligible population) and the manager
 * hierarchy used for roll-ups.
 *
 * Settings (Coworker_Insights_Settings__c, org default): credit rate card, email digest, and which permission sets,
 * permission set groups or permission set licenses give a user Coworker access.
 * Use cases (Coworker_Use_Case__c): theme (+ optional skill), outcome measure, baseline, target, owner, status.
 * Changing settings or use cases requires the Coworker_Insights_Baselines custom permission (Value Admin).
 */
public with sharing class CoworkerInsightsAdmin {

    public static final List<String> DEFAULT_ACCESS = new List<String>{ 'AISearchUser', 'Access_Ai_Search', 'AISearchUserPsl' };
    public static final Set<String> MEASURES = new Set<String>{
        'Hours returned', 'Requests', 'Active users', 'Follow-through rate', 'Opportunities advanced', 'Pipeline advanced',
        'Cases closed', 'Meetings logged', 'Struggle rate'
    };
    private static final Set<String> USE_CASE_STATUSES = new Set<String>{ 'Proposed', 'Agreed', 'Retired' };
    public static final Set<String> FREQUENCIES = new Set<String>{ 'Off', 'Weekly', 'Monthly' };
    private static final Integer MAX_ELIGIBLE = 2000;
    private static final Integer MAX_HIERARCHY_USERS = 20000;
    private static final Integer MAX_DEPTH = 10;
    private static final String EMAIL_PATTERN = '[A-Za-z0-9._%+\'-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}';

    public class AdminException extends Exception {}

    // ---------------------------------------------------------------------------------------------
    // Settings
    // ---------------------------------------------------------------------------------------------

    public static Coworker_Insights_Settings__c current() {
        Coworker_Insights_Settings__c s = Coworker_Insights_Settings__c.getOrgDefaults();
        return s == null ? new Coworker_Insights_Settings__c() : s;
    }

    /** The configured Coworker access API names (or the defaults). */
    public static List<String> accessNames() {
        String raw = current().Eligible_Access__c;
        List<String> out = new List<String>();
        if (String.isNotBlank(raw)) {
            for (String p : raw.split(',')) {
                if (String.isNotBlank(p)) {
                    out.add(p.trim());
                }
            }
        }
        return out.isEmpty() ? DEFAULT_ACCESS.clone() : out;
    }

    public static List<String> recipients() {
        List<String> out = new List<String>();
        String raw = current().Digest_Recipients__c;
        if (String.isNotBlank(raw)) {
            for (String p : raw.split('[,;\\s]+')) {
                if (String.isNotBlank(p)) {
                    out.add(p.trim());
                }
            }
        }
        return out;
    }

    public static Map<String, Object> settings() {
        Coworker_Insights_Settings__c s = current();
        Boolean canEdit = CoworkerInsightsValue.canEdit();
        Datetime next = CoworkerInsightsDigest.nextRun();
        return new Map<String, Object>{
            'creditsPerUnit' => s.Credits_Per_Unit__c,
            'costPerCredit' => s.Cost_Per_Credit__c,
            'currency' => String.isBlank(s.Currency_Code__c) ? 'USD' : s.Currency_Code__c,
            'digestFrequency' => String.isBlank(s.Digest_Frequency__c) ? 'Off' : s.Digest_Frequency__c,
            'digestHour' => s.Digest_Hour__c == null ? 7 : s.Digest_Hour__c.intValue(),
            // Recipient addresses are only shown to people who can change them.
            'digestRecipients' => canEdit ? recipients() : new List<String>(),
            'digestRecipientCount' => recipients().size(),
            'digestNextRun' => next == null ? null : next.formatGmt('yyyy-MM-dd\'T\'HH:mm:ss\'Z\''),
            'eligibleAccess' => accessNames(),
            'eligibleAccessDefault' => String.isBlank(s.Eligible_Access__c),
            'canEdit' => canEdit,
            'myEmail' => UserInfo.getUserEmail()
        };
    }

    /** Validates and saves the org-default settings, then (re)schedules the digest. */
    public static Map<String, Object> saveSettings(Map<String, Object> m) {
        requireEdit();
        if (m == null) {
            throw new AdminException('Send the settings to save.');
        }
        Coworker_Insights_Settings__c s = current();
        if (m.containsKey('creditsPerUnit')) {
            s.Credits_Per_Unit__c = decimalOrNull(m.get('creditsPerUnit'), 'Flex Credits per unit', 100000);
        }
        if (m.containsKey('costPerCredit')) {
            s.Cost_Per_Credit__c = decimalOrNull(m.get('costPerCredit'), 'Cost per credit', 100000);
        }
        if (m.containsKey('currency')) {
            String c = text(m.get('currency'));
            if (String.isNotBlank(c) && !Pattern.matches('[A-Za-z]{3}', c)) {
                throw new AdminException('Currency must be a 3-letter code such as USD or EUR.');
            }
            s.Currency_Code__c = String.isBlank(c) ? null : c.toUpperCase();
        }
        if (m.containsKey('digestRecipients')) {
            List<String> list0 = new List<String>();
            Object raw = m.get('digestRecipients');
            List<Object> items = raw instanceof List<Object> ? (List<Object>) raw
                : (raw == null ? new List<Object>() : (List<Object>) String.valueOf(raw).split('[,;\\s]+'));
            for (Object o : items) {
                String e = text(o);
                if (String.isBlank(e)) {
                    continue;
                }
                if (!Pattern.matches(EMAIL_PATTERN, e)) {
                    throw new AdminException('Not a valid email address: ' + e.escapeHtml4());
                }
                if (!list0.contains(e.toLowerCase())) {
                    list0.add(e.toLowerCase());
                }
            }
            if (list0.size() > 10) {
                throw new AdminException('Send the digest to at most 10 addresses.');
            }
            String joined = String.join(list0, ',');
            if (joined.length() > 255) {
                throw new AdminException('The recipient list is too long (255 characters max).');
            }
            s.Digest_Recipients__c = String.isBlank(joined) ? null : joined;
        }
        if (m.containsKey('digestFrequency')) {
            String f = text(m.get('digestFrequency'));
            if (!FREQUENCIES.contains(f)) {
                throw new AdminException('Digest frequency must be Off, Weekly or Monthly.');
            }
            s.Digest_Frequency__c = f;
        }
        if (m.containsKey('digestHour')) {
            Decimal h = decimalOrNull(m.get('digestHour'), 'Digest hour', 23);
            s.Digest_Hour__c = h == null ? 7 : h.intValue();
        }
        if (m.containsKey('eligibleAccess')) {
            List<String> names = new List<String>();
            Object raw = m.get('eligibleAccess');
            List<Object> items = raw instanceof List<Object> ? (List<Object>) raw
                : (raw == null ? new List<Object>() : (List<Object>) String.valueOf(raw).split('[,;\\s]+'));
            for (Object o : items) {
                String n = text(o);
                if (String.isBlank(n)) {
                    continue;
                }
                if (!Pattern.matches('[A-Za-z][A-Za-z0-9_]{0,79}', n)) {
                    throw new AdminException('Access names must be API names: ' + n.escapeHtml4());
                }
                names.add(n);
            }
            String joined = String.join(names, ',');
            if (joined.length() > 255) {
                throw new AdminException('The access list is too long (255 characters max).');
            }
            s.Eligible_Access__c = String.isBlank(joined) ? null : joined;
        }
        String freq = String.isBlank(s.Digest_Frequency__c) ? 'Off' : s.Digest_Frequency__c;
        if (freq != 'Off' && String.isBlank(s.Digest_Recipients__c)) {
            throw new AdminException('Add at least one recipient before turning the digest on.');
        }
        // Save a clean record: the cached org default carries read-only system fields.
        Coworker_Insights_Settings__c rec = s.Id == null
            ? new Coworker_Insights_Settings__c(SetupOwnerId = UserInfo.getOrganizationId())
            : new Coworker_Insights_Settings__c(Id = s.Id);
        rec.Credits_Per_Unit__c = s.Credits_Per_Unit__c;
        rec.Cost_Per_Credit__c = s.Cost_Per_Credit__c;
        rec.Currency_Code__c = s.Currency_Code__c;
        rec.Digest_Recipients__c = s.Digest_Recipients__c;
        rec.Digest_Frequency__c = s.Digest_Frequency__c;
        rec.Digest_Hour__c = s.Digest_Hour__c;
        rec.Eligible_Access__c = s.Eligible_Access__c;
        upsert rec;
        CoworkerInsightsDigest.reschedule(freq, s.Digest_Hour__c == null ? 7 : s.Digest_Hour__c.intValue());
        return settings();
    }

    // ---------------------------------------------------------------------------------------------
    // Use cases
    // ---------------------------------------------------------------------------------------------

    public static List<Map<String, Object>> useCases() {
        List<Map<String, Object>> out = new List<Map<String, Object>>();
        if (!Schema.sObjectType.Coworker_Use_Case__c.isAccessible()) {
            return out;
        }
        for (Coworker_Use_Case__c u : [
            SELECT Id, Name, Theme__c, Skill__c, Business_Owner__c, Business_Owner__r.Name, Measure__c, Baseline_Value__c,
                   Target_Value__c, Target_Date__c, Status__c, Agreed_By__r.Name, Agreed_On__c, Notes__c,
                   LastModifiedDate, LastModifiedBy.Name
            FROM Coworker_Use_Case__c
            WITH USER_MODE
            ORDER BY Status__c, Name
            LIMIT 500
        ]) {
            out.add(new Map<String, Object>{
                'id' => u.Id, 'name' => u.Name, 'theme' => u.Theme__c, 'skill' => u.Skill__c,
                'ownerId' => u.Business_Owner__c, 'owner' => u.Business_Owner__r == null ? null : u.Business_Owner__r.Name,
                'measure' => u.Measure__c, 'baseline' => u.Baseline_Value__c, 'target' => u.Target_Value__c,
                'targetDate' => u.Target_Date__c == null ? null : String.valueOf(u.Target_Date__c),
                'status' => u.Status__c, 'agreedBy' => u.Agreed_By__r == null ? null : u.Agreed_By__r.Name,
                'agreedOn' => u.Agreed_On__c == null ? null : u.Agreed_On__c.formatGmt('yyyy-MM-dd'),
                'notes' => u.Notes__c,
                'updated' => u.LastModifiedDate == null ? null : u.LastModifiedDate.formatGmt('yyyy-MM-dd\'T\'HH:mm:ss\'Z\''),
                'updatedBy' => u.LastModifiedBy == null ? null : u.LastModifiedBy.Name
            });
        }
        return out;
    }

    /** Upserts or removes use cases. Each item: {id, name, theme, skill, ownerId, measure, baseline, target, targetDate, status, notes, remove}. */
    public static List<Map<String, Object>> saveUseCases(List<Object> items) {
        requireEdit();
        if (items == null || items.isEmpty()) {
            return useCases();
        }
        if (items.size() > 200) {
            throw new AdminException('Save at most 200 use cases at a time.');
        }
        Map<Id, Coworker_Use_Case__c> existing = new Map<Id, Coworker_Use_Case__c>(
            [SELECT Id, Status__c, Agreed_By__c, Agreed_On__c FROM Coworker_Use_Case__c WITH USER_MODE LIMIT 500]);
        List<Coworker_Use_Case__c> upserts = new List<Coworker_Use_Case__c>();
        List<Coworker_Use_Case__c> deletes = new List<Coworker_Use_Case__c>();
        for (Object o : items) {
            if (!(o instanceof Map<String, Object>)) {
                throw new AdminException('Each use case must be an object.');
            }
            Map<String, Object> m = (Map<String, Object>) o;
            Id recId = idOrNull(m.get('id'), 'Coworker_Use_Case__c');
            if (recId != null && !existing.containsKey(recId)) {
                throw new AdminException('Use case not found or not accessible.');
            }
            if (m.get('remove') == true) {
                if (recId != null) {
                    deletes.add(new Coworker_Use_Case__c(Id = recId));
                }
                continue;
            }
            String name = text(m.get('name'));
            if (String.isBlank(name)) {
                throw new AdminException('Give the use case a name.');
            }
            String theme = text(m.get('theme'));
            if (String.isBlank(theme)) {
                throw new AdminException('Choose the request theme the use case covers.');
            }
            String measure = text(m.get('measure'));
            if (!MEASURES.contains(measure)) {
                throw new AdminException('Unknown outcome measure.');
            }
            String status = String.isBlank(text(m.get('status'))) ? 'Proposed' : text(m.get('status'));
            if (!USE_CASE_STATUSES.contains(status)) {
                throw new AdminException('Status must be Proposed, Agreed or Retired.');
            }
            String skill = text(m.get('skill'));
            if (String.isNotBlank(skill) && !Pattern.matches('[A-Za-z0-9_]{1,80}', skill)) {
                throw new AdminException('Skill must be a developer name.');
            }
            Coworker_Use_Case__c rec = new Coworker_Use_Case__c(
                Id = recId, Name = name.left(80), Theme__c = theme.left(80), Skill__c = String.isBlank(skill) ? null : skill,
                Business_Owner__c = idOrNull(m.get('ownerId'), 'User'), Measure__c = measure,
                Baseline_Value__c = decimalOrNull(m.get('baseline'), 'Baseline', 100000000),
                Target_Value__c = decimalOrNull(m.get('target'), 'Target', 100000000),
                Target_Date__c = dateOrNull(m.get('targetDate')), Status__c = status,
                Notes__c = text(m.get('notes')) == null ? null : text(m.get('notes')).left(255));
            if (status == 'Agreed' && rec.Target_Value__c == null) {
                throw new AdminException('Set a target before marking "' + name.escapeHtml4() + '" Agreed.');
            }
            Coworker_Use_Case__c prior = recId == null ? null : existing.get(recId);
            if (status == 'Agreed') {
                Boolean wasAgreed = prior != null && prior.Status__c == 'Agreed';
                rec.Agreed_By__c = wasAgreed ? prior.Agreed_By__c : UserInfo.getUserId();
                rec.Agreed_On__c = wasAgreed ? prior.Agreed_On__c : System.now();
            } else if (status == 'Proposed') {
                rec.Agreed_By__c = null;
                rec.Agreed_On__c = null;
            }
            upserts.add(rec);
        }
        if (!upserts.isEmpty()) {
            Database.upsert(upserts, true, AccessLevel.USER_MODE);
        }
        if (!deletes.isEmpty()) {
            Database.delete(deletes, true, AccessLevel.USER_MODE);
        }
        return useCases();
    }

    // ---------------------------------------------------------------------------------------------
    // Coworker access (eligible population)
    // ---------------------------------------------------------------------------------------------

    /** Active standard users holding any configured Coworker access, with team attributes. */
    public static Map<String, Object> eligibility() {
        List<String> names = accessNames();
        Map<Id, Set<String>> via = new Map<Id, Set<String>>();
        Set<String> matched = new Set<String>();
        List<String> errors = new List<String>();
        try {
            for (PermissionSetAssignment a : [
                SELECT AssigneeId, PermissionSet.Name, PermissionSetGroup.DeveloperName
                FROM PermissionSetAssignment
                WHERE (PermissionSet.Name IN :names OR PermissionSetGroup.DeveloperName IN :names)
                  AND Assignee.IsActive = true AND Assignee.UserType = 'Standard'
                LIMIT 10000
            ]) {
                String n = a.PermissionSetGroup != null && names.contains(a.PermissionSetGroup.DeveloperName)
                    ? a.PermissionSetGroup.DeveloperName : a.PermissionSet.Name;
                addVia(via, a.AssigneeId, n);
                matched.add(n);
            }
        } catch (Exception e) {
            errors.add('Permission set assignments: ' + e.getMessage());
        }
        try {
            for (PermissionSetLicenseAssign a : [
                SELECT AssigneeId, PermissionSetLicense.DeveloperName
                FROM PermissionSetLicenseAssign
                WHERE PermissionSetLicense.DeveloperName IN :names AND Assignee.IsActive = true AND Assignee.UserType = 'Standard'
                LIMIT 10000
            ]) {
                addVia(via, a.AssigneeId, a.PermissionSetLicense.DeveloperName);
                matched.add(a.PermissionSetLicense.DeveloperName);
            }
        } catch (Exception e) {
            errors.add('Permission set licence assignments: ' + e.getMessage());
        }
        List<Map<String, Object>> users = new List<Map<String, Object>>();
        Set<Id> ids = via.keySet();
        for (User u : [
            SELECT Id, Name, Department, Division, Title, UserRole.Name, Profile.Name, ManagerId, Manager.Name, LastLoginDate
            FROM User WHERE Id IN :ids ORDER BY Name LIMIT :MAX_ELIGIBLE
        ]) {
            users.add(new Map<String, Object>{
                'id' => String.valueOf(u.Id), 'name' => u.Name,
                'role' => u.UserRole == null ? null : u.UserRole.Name, 'profile' => u.Profile == null ? null : u.Profile.Name,
                'department' => u.Department, 'division' => u.Division, 'title' => u.Title,
                'managerId' => u.ManagerId == null ? null : String.valueOf(u.ManagerId),
                'manager' => u.Manager == null ? null : u.Manager.Name,
                'lastLogin' => u.LastLoginDate == null ? null : u.LastLoginDate.formatGmt('yyyy-MM-dd\'T\'HH:mm:ss\'Z\''),
                'via' => new List<String>(via.get(u.Id))
            });
        }
        List<String> unmatched = new List<String>();
        for (String n : names) {
            if (!matched.contains(n)) {
                unmatched.add(n);
            }
        }
        return new Map<String, Object>{
            'access' => names, 'unmatched' => unmatched, 'users' => users, 'total' => ids.size(),
            'capped' => ids.size() > MAX_ELIGIBLE, 'errors' => errors
        };
    }

    private static void addVia(Map<Id, Set<String>> via, Id uid, String name) {
        if (!via.containsKey(uid)) {
            via.put(uid, new Set<String>());
        }
        via.get(uid).add(name);
    }

    // ---------------------------------------------------------------------------------------------
    // Manager hierarchy
    // ---------------------------------------------------------------------------------------------

    /**
     * Manager chains (direct manager first) for the given users, plus for every manager on those chains the number
     * of active standard users reporting directly and in total (all levels below).
     */
    public static Map<String, Object> hierarchy(Set<String> userIds) {
        Map<Id, Id> managerOf = new Map<Id, Id>();
        Map<Id, String> nameOf = new Map<Id, String>();
        Set<Id> active = new Set<Id>();
        Integer loaded = 0;
        for (User u : [SELECT Id, Name, ManagerId, IsActive FROM User WHERE UserType = 'Standard'
                       ORDER BY IsActive DESC, Id LIMIT :MAX_HIERARCHY_USERS]) {
            managerOf.put(u.Id, u.ManagerId);
            nameOf.put(u.Id, u.Name);
            if (u.IsActive) {
                active.add(u.Id);
            }
            loaded++;
        }
        Set<Id> typed = new Set<Id>();
        for (String s : userIds) {
            try { typed.add(Id.valueOf(s)); } catch (Exception e) { continue; }
        }
        Set<Id> missing = new Set<Id>();
        for (Id i : typed) {
            if (!managerOf.containsKey(i)) {
                missing.add(i);
            }
        }
        if (!missing.isEmpty()) {
            for (User u : [SELECT Id, Name, ManagerId FROM User WHERE Id IN :missing]) {
                managerOf.put(u.Id, u.ManagerId);
                nameOf.put(u.Id, u.Name);
            }
        }
        Map<String, List<String>> chains = new Map<String, List<String>>();
        Set<Id> onChains = new Set<Id>();
        for (Id i : typed) {
            List<String> chain = new List<String>();
            Set<Id> seen = new Set<Id>{ i };
            Id cur = managerOf.get(i);
            Integer depth = 0;
            while (cur != null && depth < MAX_DEPTH && !seen.contains(cur)) {
                chain.add(String.valueOf(cur));
                onChains.add(cur);
                seen.add(cur);
                cur = managerOf.get(cur);
                depth++;
            }
            chains.put(String.valueOf(i), chain);
        }
        Map<Id, Integer> directs = new Map<Id, Integer>();
        Map<Id, Integer> totals = new Map<Id, Integer>();
        for (Id u : active) {
            Id m = managerOf.get(u);
            if (m != null && onChains.contains(m)) {
                directs.put(m, (directs.containsKey(m) ? directs.get(m) : 0) + 1);
            }
            Set<Id> seen = new Set<Id>{ u };
            Integer depth = 0;
            while (m != null && depth < MAX_DEPTH && !seen.contains(m)) {
                if (onChains.contains(m)) {
                    totals.put(m, (totals.containsKey(m) ? totals.get(m) : 0) + 1);
                }
                seen.add(m);
                m = managerOf.get(m);
                depth++;
            }
        }
        Map<String, Map<String, Object>> managers = new Map<String, Map<String, Object>>();
        for (Id m : onChains) {
            managers.put(String.valueOf(m), new Map<String, Object>{
                'name' => nameOf.containsKey(m) ? nameOf.get(m) : String.valueOf(m),
                'managerId' => managerOf.get(m) == null ? null : String.valueOf(managerOf.get(m)),
                'directs' => directs.containsKey(m) ? directs.get(m) : 0,
                'total' => totals.containsKey(m) ? totals.get(m) : 0,
                'active' => active.contains(m)
            });
        }
        return new Map<String, Object>{ 'chains' => chains, 'managers' => managers, 'capped' => loaded >= MAX_HIERARCHY_USERS };
    }

    // ---------------------------------------------------------------------------------------------
    // Helpers
    // ---------------------------------------------------------------------------------------------

    private static void requireEdit() {
        if (!CoworkerInsightsValue.canEdit()) {
            throw new AdminException('You need the "Coworker Insights - Value Admin" permission set to change this.');
        }
    }

    @TestVisible
    private static Decimal decimalOrNull(Object v, String label, Decimal max) {
        if (v == null || (v instanceof String && String.isBlank((String) v))) {
            return null;
        }
        Decimal d;
        try {
            d = Decimal.valueOf(String.valueOf(v));
        } catch (Exception e) {
            throw new AdminException(label + ' must be a number.');
        }
        if (d < 0 || d > max) {
            throw new AdminException(label + ' must be between 0 and ' + max.format() + '.');
        }
        return d;
    }

    private static Date dateOrNull(Object v) {
        String s = text(v);
        if (String.isBlank(s)) {
            return null;
        }
        if (!Pattern.matches('\\d{4}-\\d{2}-\\d{2}', s)) {
            throw new AdminException('Dates must be yyyy-MM-dd.');
        }
        return Date.valueOf(s);
    }

    private static Id idOrNull(Object v, String sobjectName) {
        String s = text(v);
        if (String.isBlank(s)) {
            return null;
        }
        Id i;
        try {
            i = Id.valueOf(s);
        } catch (Exception e) {
            throw new AdminException('Invalid record id.');
        }
        if (i.getSobjectType().getDescribe().getName() != sobjectName) {
            throw new AdminException('Invalid record id.');
        }
        return i;
    }

    private static String text(Object v) {
        return v == null ? null : String.valueOf(v).trim();
    }
}