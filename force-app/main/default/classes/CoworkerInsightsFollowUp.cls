/**
 * Coworker Insights: what happened after Coworker answered.
 *
 * For every Case and Opportunity Coworker surfaced in a request (record Ids returned by its read queries and record
 * opens, from Data Cloud section "surfaced"), checks whether the record saw activity within a window after the
 * answer: tracked field changes, comments, outbound emails, logged activities, feed posts or a save (last-modified).
 * The same window BEFORE the answer is measured as a control, so the uplift is visible next to the raw rate.
 *
 * Coworker is an employee agent and runs as the signed-in person, so a later change by that person cannot be proven
 * to come from the answer. These numbers are a follow-through signal (correlation), never attribution.
 * All CRM reads run in user mode: records the viewer cannot see are excluded and counted.
 */
public with sharing class CoworkerInsightsFollowUp {

    public static final Set<Integer> WINDOWS = new Set<Integer>{ 1, 4, 24, 72, 168 };
    public static final Integer DEFAULT_WINDOW = 24;
    private static final Integer CHUNK = 500;
    private static final Integer MAX_EVENTS_PER_SOURCE = 10000;
    private static final Integer MAX_EXAMPLES = 60;
    private static final Integer MAX_RECORDS_TABLE = 50;

    public class Instance {
        public String rid;
        public String sid;
        public String iid;
        public Datetime t;
        public String uid;
        public String theme;
        public String skill;
    }

    public class Event implements Comparable {
        public String rid;
        public Datetime t;
        public String uid;
        public String kind;
        public String detail;
        public Event(String rid, Datetime t, String uid, String kind, String detail) {
            this.rid = rid; this.t = t; this.uid = uid; this.kind = kind; this.detail = detail;
        }
        public Integer compareTo(Object o) {
            Event e = (Event) o;
            if (t == e.t) {
                return 0;
            }
            return t < e.t ? -1 : 1;
        }
    }

    public class Rec {
        public String id;
        public String obj;
        public String label;
        public String status;
        public Boolean closed;
        public Datetime lastModified;
        public String lastModifiedBy;
        public Decimal amount;
        public Datetime closedAt;
        public Boolean won;
    }

    /** One Opportunity stage history row (for stage advancement and wins). */
    public class StageRow implements Comparable {
        public String rid;
        public Datetime t;
        public Decimal prob;
        public String stage;
        public StageRow(String rid, Datetime t, Decimal prob, String stage) {
            this.rid = rid; this.t = t; this.prob = prob; this.stage = stage;
        }
        public Integer compareTo(Object o) {
            StageRow e = (StageRow) o;
            if (t == e.t) {
                return 0;
            }
            return t < e.t ? -1 : 1;
        }
    }

    // ---------------------------------------------------------------------------------------------
    // Entry point
    // ---------------------------------------------------------------------------------------------

    public static Integer normalizeWindow(String value) {
        if (String.isBlank(value)) {
            return DEFAULT_WINDOW;
        }
        Integer w;
        try {
            w = Integer.valueOf(value.trim());
        } catch (Exception e) {
            w = null;
        }
        if (w == null || !WINDOWS.contains(w)) {
            throw new CoworkerInsightsService.CoworkerInsightsException('The follow-up window must be 1, 4, 24, 72 or 168 hours.');
        }
        return w;
    }

    /** Builds the follow-through result from the Data Cloud "surfaced" rows. */
    public static Map<String, Object> build(List<Map<String, Object>> surfacedRows, Integer windowHours, String org) {
        List<Instance> inst = parseInstances(surfacedRows);
        Set<String> ids = new Set<String>();
        Datetime lo;
        Datetime hi;
        for (Instance i : inst) {
            ids.add(i.rid);
            lo = lo == null || i.t < lo ? i.t : lo;
            hi = hi == null || i.t > hi ? i.t : hi;
        }
        Map<String, Rec> records = new Map<String, Rec>();
        List<Event> events = new List<Event>();
        List<String> unavailable = new List<String>();
        List<String> capped = new List<String>();
        if (!ids.isEmpty()) {
            Datetime from0 = lo.addHours(-windowHours);
            Datetime to0 = hi.addHours(windowHours);
            loadRecords(ids, records, unavailable);
            loadEvents(records, from0, to0, events, unavailable, capped);
        }
        Map<String, Object> out = compute(inst, records, events, windowHours, System.now(), org);
        List<StageRow> stages = new List<StageRow>();
        Set<String> wonStages = new Set<String>();
        if (!records.isEmpty()) {
            loadStages(records, hi.addHours(windowHours), stages, wonStages, unavailable);
        }
        out.put('outcomes', outcomes(inst, records, stages, wonStages, events, windowHours, System.now()));
        out.put('unavailableSources', unavailable);
        out.put('cappedSources', capped);
        return out;
    }

    @TestVisible
    private static List<Instance> parseInstances(List<Map<String, Object>> rows) {
        List<Instance> out = new List<Instance>();
        if (rows == null) {
            return out;
        }
        for (Map<String, Object> r : rows) {
            String rid = asString(r.get('rid'));
            Datetime t = parseTs(asString(r.get('t')));
            if (rid == null || t == null || !Pattern.matches('(500|006)[A-Za-z0-9]{12}([A-Za-z0-9]{3})?', rid)) {
                continue;
            }
            Instance i = new Instance();
            i.rid = String.valueOf(Id.valueOf(rid));
            i.sid = asString(r.get('sid'));
            i.iid = asString(r.get('iid'));
            i.t = t;
            i.uid = asString(r.get('uid'));
            i.theme = asString(r.get('theme'));
            i.skill = asString(r.get('skill'));
            out.add(i);
        }
        return out;
    }

    // ---------------------------------------------------------------------------------------------
    // CRM reads (user mode)
    // ---------------------------------------------------------------------------------------------

    private static void loadRecords(Set<String> ids, Map<String, Rec> records, List<String> unavailable) {
        List<Id> caseIds = new List<Id>();
        List<Id> oppIds = new List<Id>();
        for (String s : ids) {
            if (s.startsWith('500')) {
                caseIds.add(Id.valueOf(s));
            } else if (s.startsWith('006')) {
                oppIds.add(Id.valueOf(s));
            }
        }
        try {
            for (List<Id> chunk : chunks(caseIds)) {
                for (Case c : [SELECT Id, CaseNumber, Subject, Status, IsClosed, ClosedDate, LastModifiedDate, LastModifiedById
                               FROM Case WHERE Id IN :chunk WITH USER_MODE]) {
                    Rec r = new Rec();
                    r.id = c.Id; r.obj = 'Case'; r.status = c.Status; r.closed = c.IsClosed;
                    r.closedAt = c.IsClosed ? c.ClosedDate : null;
                    r.label = c.CaseNumber + (String.isBlank(c.Subject) ? '' : ' · ' + c.Subject.abbreviate(70));
                    r.lastModified = c.LastModifiedDate; r.lastModifiedBy = c.LastModifiedById;
                    records.put(r.id, r);
                }
            }
        } catch (Exception e) {
            unavailable.add('Case records: ' + e.getMessage());
        }
        try {
            for (List<Id> chunk : chunks(oppIds)) {
                for (Opportunity o : [SELECT Id, Name, StageName, IsClosed, IsWon, Amount, LastModifiedDate, LastModifiedById
                                      FROM Opportunity WHERE Id IN :chunk WITH USER_MODE]) {
                    Rec r = new Rec();
                    r.id = o.Id; r.obj = 'Opportunity'; r.status = o.StageName; r.closed = o.IsClosed;
                    r.amount = o.Amount; r.won = o.IsWon;
                    r.label = o.Name == null ? String.valueOf(o.Id) : o.Name.abbreviate(80);
                    r.lastModified = o.LastModifiedDate; r.lastModifiedBy = o.LastModifiedById;
                    records.put(r.id, r);
                }
            }
        } catch (Exception e) {
            unavailable.add('Opportunity records: ' + e.getMessage());
        }
    }

    private static void loadEvents(Map<String, Rec> records, Datetime lo, Datetime hi, List<Event> events,
                                   List<String> unavailable, List<String> capped) {
        List<Id> caseIds = new List<Id>();
        List<Id> oppIds = new List<Id>();
        List<Id> allIds = new List<Id>();
        for (Rec r : records.values()) {
            Id i = Id.valueOf(r.id);
            allIds.add(i);
            if (r.obj == 'Case') {
                caseIds.add(i);
            } else {
                oppIds.add(i);
            }
        }
        Integer lim = MAX_EVENTS_PER_SOURCE;
        // Case field history
        try {
            Integer n = 0;
            for (List<Id> chunk : chunks(caseIds)) {
                for (CaseHistory h : [SELECT CaseId, Field, CreatedById, CreatedDate FROM CaseHistory
                                      WHERE CaseId IN :chunk AND CreatedDate >= :lo AND CreatedDate <= :hi
                                      WITH USER_MODE ORDER BY CreatedDate LIMIT :lim]) {
                    if (h.Field == 'created') {
                        continue;
                    }
                    events.add(new Event(h.CaseId, h.CreatedDate, h.CreatedById, 'Field changed', fieldLabel(h.Field)));
                    n++;
                }
            }
            if (n >= lim) { capped.add('Case history'); }
        } catch (Exception e) {
            unavailable.add('Case history');
        }
        try {
            for (List<Id> chunk : chunks(caseIds)) {
                for (CaseComment c : [SELECT ParentId, CreatedById, CreatedDate FROM CaseComment
                                      WHERE ParentId IN :chunk AND CreatedDate >= :lo AND CreatedDate <= :hi
                                      WITH USER_MODE LIMIT :lim]) {
                    events.add(new Event(c.ParentId, c.CreatedDate, c.CreatedById, 'Comment added', null));
                }
            }
        } catch (Exception e) {
            unavailable.add('Case comments');
        }
        try {
            for (List<Id> chunk : chunks(caseIds)) {
                for (EmailMessage m : [SELECT ParentId, CreatedById, CreatedDate FROM EmailMessage
                                       WHERE ParentId IN :chunk AND Incoming = false AND CreatedDate >= :lo AND CreatedDate <= :hi
                                       WITH USER_MODE LIMIT :lim]) {
                    events.add(new Event(m.ParentId, m.CreatedDate, m.CreatedById, 'Email sent', null));
                }
            }
        } catch (Exception e) {
            unavailable.add('Case emails');
        }
        // Opportunity field and stage history
        try {
            Integer n = 0;
            for (List<Id> chunk : chunks(oppIds)) {
                for (OpportunityFieldHistory h : [SELECT OpportunityId, Field, CreatedById, CreatedDate FROM OpportunityFieldHistory
                                                  WHERE OpportunityId IN :chunk AND CreatedDate >= :lo AND CreatedDate <= :hi
                                                  WITH USER_MODE ORDER BY CreatedDate LIMIT :lim]) {
                    if (h.Field == 'created') {
                        continue;
                    }
                    events.add(new Event(h.OpportunityId, h.CreatedDate, h.CreatedById, 'Field changed', fieldLabel(h.Field)));
                    n++;
                }
            }
            if (n >= lim) { capped.add('Opportunity field history'); }
        } catch (Exception e) {
            unavailable.add('Opportunity field history');
        }
        try {
            for (List<Id> chunk : chunks(oppIds)) {
                for (OpportunityHistory h : [SELECT OpportunityId, StageName, CreatedById, CreatedDate FROM OpportunityHistory
                                             WHERE OpportunityId IN :chunk AND CreatedDate >= :lo AND CreatedDate <= :hi
                                             WITH USER_MODE LIMIT :lim]) {
                    events.add(new Event(h.OpportunityId, h.CreatedDate, h.CreatedById, 'Stage, amount or close date updated', 'Stage'));
                }
            }
        } catch (Exception e) {
            unavailable.add('Opportunity stage history');
        }
        // Activities and feed posts on either object
        try {
            for (List<Id> chunk : chunks(allIds)) {
                for (Task t : [SELECT WhatId, CreatedById, CreatedDate FROM Task
                               WHERE WhatId IN :chunk AND CreatedDate >= :lo AND CreatedDate <= :hi
                               WITH USER_MODE LIMIT :lim]) {
                    events.add(new Event(t.WhatId, t.CreatedDate, t.CreatedById, 'Activity logged', null));
                }
            }
        } catch (Exception e) {
            unavailable.add('Activities');
        }
        try {
            for (List<Id> chunk : chunks(allIds)) {
                for (Schema.Event ev : [SELECT WhatId, CreatedById, CreatedDate FROM Event
                                 WHERE WhatId IN :chunk AND CreatedDate >= :lo AND CreatedDate <= :hi
                                 WITH USER_MODE LIMIT :lim]) {
                    events.add(new Event(ev.WhatId, ev.CreatedDate, ev.CreatedById, 'Meeting logged', null));
                }
            }
        } catch (Exception e) {
            unavailable.add('Meetings');
        }
        try {
            for (List<Id> chunk : chunks(allIds)) {
                for (FeedItem f : [SELECT ParentId, CreatedById, CreatedDate, Type FROM FeedItem
                                   WHERE ParentId IN :chunk AND CreatedDate >= :lo AND CreatedDate <= :hi
                                   WITH USER_MODE LIMIT :lim]) {
                    if (f.Type == 'TrackedChange') {
                        continue;
                    }
                    events.add(new Event(f.ParentId, f.CreatedDate, f.CreatedById, 'Feed post', null));
                }
            }
        } catch (Exception e) {
            unavailable.add('Feed posts');
        }
        addLastModified(records, events, lo, hi);
    }

    /** A save without tracked history still counts: the record's last-modified time, unless another event explains it. */
    @TestVisible
    private static void addLastModified(Map<String, Rec> records, List<Event> events, Datetime lo, Datetime hi) {
        Map<String, List<Event>> byRec = groupByRecord(events);
        for (Rec r : records.values()) {
            if (r.lastModified == null || r.lastModified < lo || r.lastModified > hi) {
                continue;
            }
            Boolean explained = false;
            for (Event e : byRec.containsKey(r.id) ? byRec.get(r.id) : new List<Event>()) {
                Long gap = Math.abs(e.t.getTime() - r.lastModified.getTime());
                if (gap <= 5000) {
                    explained = true;
                    break;
                }
            }
            if (!explained) {
                events.add(new Event(r.id, r.lastModified, r.lastModifiedBy, 'Record saved', null));
            }
        }
    }

    /** All stage history up to the end of the last window for surfaced Opportunities, plus the org's won stages. */
    private static void loadStages(Map<String, Rec> records, Datetime hi, List<StageRow> stages, Set<String> wonStages,
                                   List<String> unavailable) {
        List<Id> oppIds = new List<Id>();
        for (Rec r : records.values()) {
            if (r.obj == 'Opportunity') {
                oppIds.add(Id.valueOf(r.id));
            }
        }
        if (oppIds.isEmpty()) {
            return;
        }
        try {
            for (OpportunityStage st : [SELECT ApiName, MasterLabel FROM OpportunityStage WHERE IsWon = true AND IsActive = true LIMIT 200]) {
                wonStages.add(st.ApiName);
                wonStages.add(st.MasterLabel);
            }
        } catch (Exception e) {
            unavailable.add('Opportunity stages');
        }
        try {
            Integer lim = MAX_EVENTS_PER_SOURCE;
            for (List<Id> chunk : chunks(oppIds)) {
                for (OpportunityHistory h : [SELECT OpportunityId, StageName, Probability, CreatedDate FROM OpportunityHistory
                                             WHERE OpportunityId IN :chunk AND CreatedDate <= :hi
                                             WITH USER_MODE ORDER BY CreatedDate LIMIT :lim]) {
                    stages.add(new StageRow(h.OpportunityId, h.CreatedDate, h.Probability, h.StageName));
                }
            }
        } catch (Exception e) {
            unavailable.add('Opportunity stage history (outcomes)');
        }
    }

    private class OutcomeAgg {
        Set<String> opps = new Set<String>();
        Set<String> cases = new Set<String>();
        Set<String> advanced = new Set<String>();
        Set<String> advancedBefore = new Set<String>();
        Set<String> wonAfter = new Set<String>();
        Set<String> closed = new Set<String>();
        Set<String> closedBefore = new Set<String>();
        Set<String> meetings = new Set<String>();
        Set<String> meetingsBefore = new Set<String>();

        Map<String, Object> toMap(Map<String, Rec> records) {
            return new Map<String, Object>{
                'opps' => opps.size(), 'pipeline' => sumAmount(opps, records),
                'opps_advanced' => advanced.size(), 'advanced_amount' => sumAmount(advanced, records),
                'opps_advanced_before' => advancedBefore.size(),
                'opps_won' => wonAfter.size(), 'won_amount' => sumAmount(wonAfter, records),
                'cases' => cases.size(), 'cases_closed' => closed.size(), 'cases_closed_before' => closedBefore.size(),
                'meeting_records' => meetings.size(), 'meeting_records_before' => meetingsBefore.size()
            };
        }
    }

    private static Decimal sumAmount(Set<String> ids, Map<String, Rec> records) {
        Decimal t = 0;
        for (String i : ids) {
            Rec r = records.get(i);
            if (r != null && r.amount != null) {
                t += r.amount;
            }
        }
        return t;
    }

    /**
     * Business outcomes on surfaced records, per closed window (distinct records):
     * Opportunities whose stage probability rose after the answer (and the same window before, as control), wins,
     * Cases closed after the answer, and records with a meeting (Event) logged after the answer.
     * Amounts are the Opportunity's current amount. Correlation, not attribution.
     */
    @TestVisible
    private static Map<String, Object> outcomes(List<Instance> inst, Map<String, Rec> records, List<StageRow> stages,
                                                Set<String> wonStages, List<Event> events, Integer w, Datetime now) {
        Map<String, List<StageRow>> byOpp = new Map<String, List<StageRow>>();
        for (StageRow r : stages) {
            String k = String.valueOf(r.rid);
            if (!byOpp.containsKey(k)) {
                byOpp.put(k, new List<StageRow>());
            }
            byOpp.get(k).add(r);
        }
        for (List<StageRow> l : byOpp.values()) {
            l.sort();
        }
        Map<String, List<Event>> meetingsByRec = new Map<String, List<Event>>();
        for (Event e : events) {
            if (e.kind == 'Meeting logged') {
                String k = String.valueOf(e.rid);
                if (!meetingsByRec.containsKey(k)) {
                    meetingsByRec.put(k, new List<Event>());
                }
                meetingsByRec.get(k).add(e);
            }
        }
        OutcomeAgg total = new OutcomeAgg();
        Map<String, OutcomeAgg> byTheme = new Map<String, OutcomeAgg>();
        for (Instance i : inst) {
            Rec r = records.get(i.rid);
            if (r == null) {
                continue;
            }
            Datetime end0 = i.t.addHours(w);
            if (end0 > now) {
                continue;
            }
            Datetime start0 = i.t.addHours(-w);
            String theme = i.theme == null ? 'Unclassified' : i.theme;
            if (!byTheme.containsKey(theme)) {
                byTheme.put(theme, new OutcomeAgg());
            }
            for (OutcomeAgg a : new List<OutcomeAgg>{ total, byTheme.get(theme) }) {
                if (r.obj == 'Opportunity') {
                    a.opps.add(r.id);
                    List<StageRow> hist = byOpp.containsKey(r.id) ? byOpp.get(r.id) : new List<StageRow>();
                    if (rose(hist, i.t, end0)) {
                        a.advanced.add(r.id);
                    }
                    if (rose(hist, start0, i.t)) {
                        a.advancedBefore.add(r.id);
                    }
                    for (StageRow h : hist) {
                        if (h.t > i.t && h.t <= end0 && wonStages.contains(h.stage)) {
                            a.wonAfter.add(r.id);
                        }
                    }
                } else if (r.obj == 'Case') {
                    if (r.closedAt == null || r.closedAt > i.t) {
                        a.cases.add(r.id);
                    }
                    if (r.closedAt != null && r.closedAt > i.t && r.closedAt <= end0) {
                        a.closed.add(r.id);
                    }
                    if (r.closedAt != null && r.closedAt >= start0 && r.closedAt < i.t) {
                        a.closedBefore.add(r.id);
                    }
                }
                for (Event e : meetingsByRec.containsKey(r.id) ? meetingsByRec.get(r.id) : new List<Event>()) {
                    if (e.t > i.t && e.t <= end0) {
                        a.meetings.add(r.id);
                    } else if (e.t >= start0 && e.t < i.t) {
                        a.meetingsBefore.add(r.id);
                    }
                }
            }
        }
        List<Map<String, Object>> themes = new List<Map<String, Object>>();
        for (String k : byTheme.keySet()) {
            Map<String, Object> m = byTheme.get(k).toMap(records);
            m.put('theme', k);
            themes.add(m);
        }
        Map<String, Object> out = total.toMap(records);
        out.put('by_theme', themes);
        out.put('stage_history_rows', stages.size());
        return out;
    }

    /** True when the stage probability at some point in (t0, t1] is higher than it was at t0. */
    @TestVisible
    private static Boolean rose(List<StageRow> hist, Datetime t0, Datetime t1) {
        Decimal at0;
        for (StageRow h : hist) {
            if (h.t <= t0) {
                at0 = h.prob;
            } else if (h.t <= t1) {
                if (at0 != null && h.prob != null && h.prob > at0) {
                    return true;
                }
            } else {
                break;
            }
        }
        return false;
    }

    // ---------------------------------------------------------------------------------------------
    // Pure computation (unit-tested with injected records and events)
    // ---------------------------------------------------------------------------------------------

    private class Agg {
        Integer instances = 0;
        Integer actioned = 0;
        Integer byUser = 0;
        Integer byOthers = 0;
        Integer prior = 0;
        Set<String> recs = new Set<String>();
        Set<String> recsActioned = new Set<String>();
        Set<String> recsByUser = new Set<String>();
        Set<String> recsPrior = new Set<String>();
        List<Long> minutes = new List<Long>();

        Map<String, Object> toMap(String keyName, String key) {
            Map<String, Object> m = new Map<String, Object>{
                'answers' => instances, 'actioned' => actioned, 'by_user' => byUser, 'by_others' => byOthers,
                'prior' => prior, 'records' => recs.size(), 'records_actioned' => recsActioned.size(),
                'records_by_user' => recsByUser.size(), 'records_prior' => recsPrior.size(),
                'median_minutes' => median(minutes)
            };
            if (keyName != null) {
                m.put(keyName, key);
            }
            return m;
        }
    }

    @TestVisible
    private static Map<String, Object> compute(List<Instance> inst, Map<String, Rec> records, List<Event> events,
                                               Integer w, Datetime now, String org) {
        Map<String, List<Event>> byRec = groupByRecord(events);
        for (List<Event> l : byRec.values()) {
            l.sort();
        }
        Agg total = new Agg();
        Map<String, Agg> byObject = new Map<String, Agg>();
        Map<String, Agg> byTheme = new Map<String, Agg>();
        Map<String, Agg> bySkill = new Map<String, Agg>();
        Map<String, Agg> byUid = new Map<String, Agg>();
        Map<String, Integer> kinds = new Map<String, Integer>();
        Map<String, Integer> fields = new Map<String, Integer>();
        Map<String, Integer> buckets = new Map<String, Integer>{ 'Under 15 min' => 0, '15–60 min' => 0, '1–4 h' => 0, '4–24 h' => 0, '1–7 days' => 0 };
        Map<String, Map<String, Object>> recTable = new Map<String, Map<String, Object>>();
        List<Map<String, Object>> examples = new List<Map<String, Object>>();
        Integer notVisible = 0;
        Integer openWindows = 0;
        Set<String> allRecs = new Set<String>();

        for (Instance i : inst) {
            Rec r = records.get(i.rid);
            if (r == null) {
                notVisible++;
                continue;
            }
            allRecs.add(i.rid);
            Datetime end0 = i.t.addHours(w);
            if (end0 > now) {
                openWindows++;
                continue;
            }
            Datetime start0 = i.t.addHours(-w);
            Event firstAfter;
            Boolean userAfter = false;
            Boolean otherAfter = false;
            Boolean before = false;
            Set<String> changed = new Set<String>();
            for (Event e : byRec.containsKey(i.rid) ? byRec.get(i.rid) : new List<Event>()) {
                if (e.t >= start0 && e.t < i.t) {
                    before = true;
                } else if (e.t > i.t && e.t <= end0) {
                    if (firstAfter == null) {
                        firstAfter = e;
                    }
                    if (i.uid != null && e.uid == i.uid) {
                        userAfter = true;
                    } else {
                        otherAfter = true;
                    }
                    if (e.detail != null) {
                        changed.add(e.detail);
                    }
                }
            }
            Long mins = firstAfter == null ? null : (firstAfter.t.getTime() - i.t.getTime()) / 60000;
            List<Agg> targets = new List<Agg>{
                total,
                agg(byObject, r.obj),
                agg(byTheme, i.theme == null ? 'Unclassified' : i.theme),
                agg(bySkill, String.isBlank(i.skill) ? '(no skill)' : i.skill),
                agg(byUid, i.uid == null ? '(unknown user)' : i.uid)
            };
            for (Agg a : targets) {
                a.instances++;
                a.recs.add(i.rid);
                if (before) {
                    a.prior++;
                    a.recsPrior.add(i.rid);
                }
                if (firstAfter != null) {
                    a.actioned++;
                    a.recsActioned.add(i.rid);
                    a.minutes.add(mins);
                    if (userAfter) {
                        a.byUser++;
                        a.recsByUser.add(i.rid);
                    }
                    if (otherAfter && !userAfter) {
                        a.byOthers++;
                    }
                }
            }
            Map<String, Object> rt = recTable.get(i.rid);
            if (rt == null) {
                rt = new Map<String, Object>{ 'rid' => i.rid, 'object' => r.obj, 'label' => r.label, 'status' => r.status,
                    'closed' => r.closed, 'answers' => 0, 'actioned' => 0, 'last_surfaced' => i.t, 'link' => link(org, i.rid) };
                recTable.put(i.rid, rt);
            }
            rt.put('answers', (Integer) rt.get('answers') + 1);
            if (i.t > (Datetime) rt.get('last_surfaced')) {
                rt.put('last_surfaced', i.t);
            }
            if (firstAfter != null) {
                rt.put('actioned', (Integer) rt.get('actioned') + 1);
                inc(kinds, firstAfter.kind);
                for (String f : changed) {
                    inc(fields, r.obj + '.' + f);
                }
                inc(buckets, bucket(mins));
                if (examples.size() < 5000) {
                    examples.add(new Map<String, Object>{
                        'rid' => i.rid, 'object' => r.obj, 'label' => r.label, 'status' => r.status, 'sid' => i.sid,
                        'uid' => i.uid, 'theme' => i.theme, 'skill' => i.skill, 'surfaced' => fmt(i.t),
                        'acted' => fmt(firstAfter.t), 'minutes' => mins, 'kind' => firstAfter.kind,
                        'fields' => String.join(new List<String>(changed), ', '),
                        'by' => userAfter ? 'same' : 'other', 'actor' => firstAfter.uid, 'link' => link(org, i.rid)
                    });
                }
            }
        }

        examples.sort(new ExampleOrder());
        List<Map<String, Object>> ex = new List<Map<String, Object>>();
        for (Integer k = 0; k < examples.size() && k < MAX_EXAMPLES; k++) {
            ex.add(examples[k]);
        }
        List<Map<String, Object>> recRows = new List<Map<String, Object>>(recTable.values());
        recRows.sort(new RecordOrder());
        List<Map<String, Object>> recOut = new List<Map<String, Object>>();
        for (Integer k = 0; k < recRows.size() && k < MAX_RECORDS_TABLE; k++) {
            Map<String, Object> m = recRows[k];
            m.put('last_surfaced', fmt((Datetime) m.get('last_surfaced')));
            recOut.add(m);
        }

        Map<String, Object> totals = total.toMap(null, null);
        totals.put('surfaced', inst.size());
        totals.put('not_visible', notVisible);
        totals.put('open_window', openWindows);
        totals.put('distinct_records', allRecs.size());
        return new Map<String, Object>{
            'window' => w,
            'totals' => totals,
            'by_object' => rows(byObject, 'object'),
            'by_theme' => rows(byTheme, 'theme'),
            'by_skill' => rows(bySkill, 'skill'),
            'by_user' => rows(byUid, 'uid'),
            'kinds' => counts(kinds, 'kind'),
            'fields' => counts(fields, 'field'),
            'time_to_action' => orderedCounts(buckets),
            'examples' => ex,
            'records' => recOut
        };
    }

    private class ExampleOrder implements System.Comparator<Map<String, Object>> {
        public Integer compare(Map<String, Object> a, Map<String, Object> b) {
            return ((String) b.get('surfaced')).compareTo((String) a.get('surfaced'));
        }
    }

    private class RecordOrder implements System.Comparator<Map<String, Object>> {
        public Integer compare(Map<String, Object> a, Map<String, Object> b) {
            Integer d = (Integer) b.get('answers') - (Integer) a.get('answers');
            return d != 0 ? d : ((String) a.get('rid')).compareTo((String) b.get('rid'));
        }
    }

    // ---------------------------------------------------------------------------------------------
    // Helpers
    // ---------------------------------------------------------------------------------------------

    private static Agg agg(Map<String, Agg> m, String k) {
        if (!m.containsKey(k)) {
            m.put(k, new Agg());
        }
        return m.get(k);
    }

    private static List<Map<String, Object>> rows(Map<String, Agg> m, String keyName) {
        List<Map<String, Object>> out = new List<Map<String, Object>>();
        for (String k : m.keySet()) {
            out.add(m.get(k).toMap(keyName, k));
        }
        return out;
    }

    private static List<Map<String, Object>> counts(Map<String, Integer> m, String keyName) {
        List<Map<String, Object>> out = new List<Map<String, Object>>();
        for (String k : m.keySet()) {
            out.add(new Map<String, Object>{ keyName => k, 'count' => m.get(k) });
        }
        return out;
    }

    private static List<Map<String, Object>> orderedCounts(Map<String, Integer> m) {
        List<Map<String, Object>> out = new List<Map<String, Object>>();
        for (String k : new List<String>{ 'Under 15 min', '15–60 min', '1–4 h', '4–24 h', '1–7 days' }) {
            out.add(new Map<String, Object>{ 'bucket' => k, 'count' => m.get(k) });
        }
        return out;
    }

    private static void inc(Map<String, Integer> m, String k) {
        m.put(k, (m.containsKey(k) ? m.get(k) : 0) + 1);
    }

    @TestVisible
    private static String bucket(Long mins) {
        if (mins < 15) { return 'Under 15 min'; }
        if (mins < 60) { return '15–60 min'; }
        if (mins < 240) { return '1–4 h'; }
        if (mins < 1440) { return '4–24 h'; }
        return '1–7 days';
    }

    @TestVisible
    private static Long median(List<Long> values) {
        if (values.isEmpty()) {
            return null;
        }
        List<Long> v = values.clone();
        v.sort();
        Integer n = v.size();
        return Math.mod(n, 2) == 1 ? v[n / 2] : (v[n / 2 - 1] + v[n / 2]) / 2;
    }

    private static Map<String, List<Event>> groupByRecord(List<Event> events) {
        Map<String, List<Event>> m = new Map<String, List<Event>>();
        for (Event e : events) {
            String k = String.valueOf(e.rid);
            if (!m.containsKey(k)) {
                m.put(k, new List<Event>());
            }
            m.get(k).add(e);
        }
        return m;
    }

    private static List<List<Id>> chunks(List<Id> ids) {
        List<List<Id>> out = new List<List<Id>>();
        List<Id> cur = new List<Id>();
        for (Id i : ids) {
            cur.add(i);
            if (cur.size() == CHUNK) {
                out.add(cur);
                cur = new List<Id>();
            }
        }
        if (!cur.isEmpty()) {
            out.add(cur);
        }
        return out;
    }

    private static String fieldLabel(String f) {
        if (f == null) {
            return null;
        }
        return f.removeEnd('__c').replace('_', ' ');
    }

    private static String link(String org, String rid) {
        return String.isBlank(org) ? null : org + '/' + rid;
    }

    private static String fmt(Datetime d) {
        return d == null ? null : d.formatGmt('yyyy-MM-dd\'T\'HH:mm:ss\'Z\'');
    }

    /** Parses Data Cloud timestamps such as "2026-11-26 07:01:50.361 UTC" or ISO "2026-11-26T07:01:50.361Z". */
    @TestVisible
    private static Datetime parseTs(String s) {
        if (String.isBlank(s)) {
            return null;
        }
        Matcher m = Pattern.compile('^(\\d{4})-(\\d{2})-(\\d{2})[ T](\\d{2}):(\\d{2}):(\\d{2})(\\.(\\d{1,6}))?').matcher(s.trim());
        if (!m.find()) {
            return null;
        }
        Datetime d = Datetime.newInstanceGmt(Integer.valueOf(m.group(1)), Integer.valueOf(m.group(2)), Integer.valueOf(m.group(3)),
            Integer.valueOf(m.group(4)), Integer.valueOf(m.group(5)), Integer.valueOf(m.group(6)));
        if (m.group(8) != null) {
            String frac = (m.group(8) + '000').left(3);
            d = Datetime.newInstance(d.getTime() + Integer.valueOf(frac));
        }
        return d;
    }

    private static String asString(Object o) {
        return o == null ? null : String.valueOf(o);
    }
}