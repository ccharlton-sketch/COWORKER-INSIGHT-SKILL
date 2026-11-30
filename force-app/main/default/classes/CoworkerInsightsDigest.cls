/**
 * Coworker Insights email digest: a short weekly or monthly summary of Coworker adoption, value, credits, answer
 * quality and follow-through, sent to the recipients configured on the dashboard Settings page.
 *
 * Scheduling: CoworkerInsightsAdmin.saveSettings() calls reschedule(); the scheduled job enqueues a Queueable that
 * runs the Data Cloud queries (as the user who scheduled it) and sends one email. "Send now" runs synchronously.
 */
public with sharing class CoworkerInsightsDigest implements Schedulable {

    public static final String JOB_NAME = 'Coworker Insights digest';

    public void execute(SchedulableContext ctx) {
        System.enqueueJob(new Job());
    }

    public class Job implements Queueable, Database.AllowsCallouts {
        public void execute(QueueableContext ctx) {
            try {
                send(null);
            } catch (Exception e) {
                // A failed digest must not break the schedule; the next run tries again.
                System.debug(LoggingLevel.ERROR, 'Coworker Insights digest failed: ' + e.getMessage());
            }
        }
    }

    // ---------------------------------------------------------------------------------------------
    // Scheduling
    // ---------------------------------------------------------------------------------------------

    public static String cronFor(String frequency, Integer hour) {
        Integer h = hour == null || hour < 0 || hour > 23 ? 7 : hour;
        if (frequency == 'Weekly') {
            return '0 0 ' + h + ' ? * MON';
        }
        if (frequency == 'Monthly') {
            return '0 0 ' + h + ' 1 * ?';
        }
        return null;
    }

    /** Replaces any existing digest job with one for the given frequency (or none when Off). */
    public static void reschedule(String frequency, Integer hour) {
        for (CronTrigger ct : [SELECT Id FROM CronTrigger WHERE CronJobDetail.Name = :JOB_NAME LIMIT 10]) {
            System.abortJob(ct.Id);
        }
        String cron = cronFor(frequency, hour);
        if (cron != null) {
            System.schedule(JOB_NAME, cron, new CoworkerInsightsDigest());
        }
    }

    public static Datetime nextRun() {
        try {
            for (CronTrigger ct : [SELECT NextFireTime FROM CronTrigger WHERE CronJobDetail.Name = :JOB_NAME
                                   AND State IN ('WAITING', 'ACQUIRED', 'EXECUTING') LIMIT 1]) {
                return ct.NextFireTime;
            }
        } catch (Exception e) {
            return null;
        }
        return null;
    }

    // ---------------------------------------------------------------------------------------------
    // Sending
    // ---------------------------------------------------------------------------------------------

    /**
     * Builds and sends the digest. @param overrideTo send only to these addresses (for "send me a test");
     * null = the configured recipients.
     */
    public static Map<String, Object> send(List<String> overrideTo) {
        List<String> to = overrideTo != null && !overrideTo.isEmpty() ? overrideTo : CoworkerInsightsAdmin.recipients();
        if (to.isEmpty()) {
            throw new CoworkerInsightsAdmin.AdminException('No digest recipients are set.');
        }
        Coworker_Insights_Settings__c s = CoworkerInsightsAdmin.current();
        Integer days = s.Digest_Frequency__c == 'Monthly' ? 30 : 7;
        Date d2 = Date.today();
        Date d1 = d2.addDays(-(days - 1));
        Map<String, Object> cur = summarize(d1, d2, true);
        Map<String, Object> prev = summarize(d1.addDays(-days), d1.addDays(-1), false);
        String label = days == 7 ? 'last 7 days' : 'last 30 days';
        String subject = 'Coworker Insights: ' + label + ' (' + String.valueOf(d1) + ' to ' + String.valueOf(d2) + ')';

        Messaging.SingleEmailMessage mail = new Messaging.SingleEmailMessage();
        mail.setToAddresses(to);
        mail.setSubject(subject);
        mail.setHtmlBody(html(cur, prev, label, CoworkerInsightsDetail.orgUrl()));
        mail.setPlainTextBody(plain(cur, prev, label));
        mail.setSaveAsActivity(false);
        mail.setUseSignature(false);
        if (!Test.isRunningTest()) {
            Messaging.sendEmail(new List<Messaging.SingleEmailMessage>{ mail });
        }
        return new Map<String, Object>{ 'sent' => to.size(), 'subject' => subject, 'summary' => cur };
    }

    /** Headline numbers for one period. */
    @TestVisible
    private static Map<String, Object> summarize(Date d1, Date d2, Boolean withFollowUp) {
        Map<String, Object> res = CoworkerInsightsService.load('digest', String.valueOf(d1), String.valueOf(d2), null);
        Map<String, Object> sections = (Map<String, Object>) res.get('sections');
        Map<String, Object> summary = firstRow(sections, 'summary');
        Map<String, Object> turns = firstRow(sections, 'turns');
        Map<String, Object> ease = firstRow(sections, 'ease');
        List<Map<String, Object>> cube = rows(sections, 'theme_cube');
        List<Map<String, Object>> usage = rows(sections, 'usage_cube');
        List<Map<String, Object>> quality = rows(sections, 'quality_cube');

        Decimal sessions = dec(summary.get('sessions'));
        Decimal struggled = dec(ease.get('struggled'));
        Map<String, Object> value = CoworkerInsightsValue.hours(cube, (List<Map<String, Object>>) res.get('baselines'));

        Decimal units = 0;
        Decimal metered = 0;
        Decimal tokens = 0;
        for (Map<String, Object> u : usage) {
            units += dec(u.get('units'));
            tokens += dec(u.get('tokens'));
            if (String.valueOf(u.get('metered')) == '1') {
                metered += dec(u.get('units'));
            }
        }
        Coworker_Insights_Settings__c st = CoworkerInsightsAdmin.current();
        Decimal credits = st.Credits_Per_Unit__c == null ? null : metered * st.Credits_Per_Unit__c;
        Decimal cost = credits == null || st.Cost_Per_Credit__c == null ? null : credits * st.Cost_Per_Credit__c;

        Decimal qTurns = 0;
        Decimal partial = 0;
        Decimal ids = 0;
        for (Map<String, Object> q : quality) {
            qTurns += dec(q.get('turns'));
            partial += dec(q.get('partial_turns'));
            ids += dec(q.get('id_turns'));
        }
        Map<String, Decimal> themes = new Map<String, Decimal>();
        for (Map<String, Object> r : cube) {
            String t = r.get('theme') == null ? 'Unclassified' : String.valueOf(r.get('theme'));
            if (t == 'Conversation only') {
                continue;
            }
            themes.put(t, (themes.containsKey(t) ? themes.get(t) : 0) + dec(r.get('turns')));
        }
        List<String> top = new List<String>();
        List<String> keys = new List<String>(themes.keySet());
        for (Integer k = 0; k < 3 && !keys.isEmpty(); k++) {
            String best = keys[0];
            for (String x : keys) {
                if (themes.get(x) > themes.get(best)) {
                    best = x;
                }
            }
            top.add(best + ' (' + themes.get(best).intValue() + ')');
            keys.remove(keys.indexOf(best));
        }

        Map<String, Object> out = new Map<String, Object>{
            'users' => dec(summary.get('users')), 'sessions' => sessions, 'requests' => dec(turns.get('turns')),
            'ease' => sessions > 0 ? (sessions - struggled) / sessions : null,
            'hours' => value.get('hours'), 'provisional' => value.get('provisional'),
            'units' => units, 'meteredUnits' => metered, 'tokens' => tokens, 'credits' => credits, 'cost' => cost,
            'currency' => String.isBlank(st.Currency_Code__c) ? 'USD' : st.Currency_Code__c,
            'partialRate' => qTurns > 0 ? partial / qTurns : null, 'idRate' => qTurns > 0 ? ids / qTurns : null,
            'topThemes' => top, 'errors' => res.get('errors')
        };
        if (withFollowUp) {
            try {
                Map<String, Object> fu = (Map<String, Object>) CoworkerInsightsService.load('followup', String.valueOf(d1),
                    String.valueOf(d2), null, null, null, '24').get('followUp');
                Map<String, Object> t = fu == null ? null : (Map<String, Object>) fu.get('totals');
                if (t != null && dec(t.get('records')) > 0) {
                    out.put('followThrough', dec(t.get('records_actioned')) / dec(t.get('records')));
                    out.put('followRecords', dec(t.get('records')));
                }
            } catch (Exception e) {
                out.put('followError', e.getMessage());
            }
        }
        return out;
    }

    // ---------------------------------------------------------------------------------------------
    // Rendering (inline styles only: email clients strip <style>)
    // ---------------------------------------------------------------------------------------------

    @TestVisible
    private static String html(Map<String, Object> c, Map<String, Object> p, String label, String org) {
        List<List<String>> rows = metricRows(c, p);
        String trs = '';
        for (List<String> r : rows) {
            trs += '<tr><td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;color:#334155;">' + r[0].escapeHtml4() + '</td>'
                + '<td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;text-align:right;font-weight:600;color:#0f172a;">' + r[1].escapeHtml4() + '</td>'
                + '<td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;text-align:right;color:#64748b;">' + r[2].escapeHtml4() + '</td></tr>';
        }
        List<String> themes = (List<String>) c.get('topThemes');
        String app = appUrl(org);
        String link = String.isBlank(app) ? '' : '<p style="margin:20px 0 0;"><a href="' + app.escapeHtml4()
            + '" style="background:#0176d3;color:#ffffff;text-decoration:none;padding:10px 16px;border-radius:6px;display:inline-block;font-weight:600;">Open Coworker Insights</a></p>';
        return '<div style="font-family:Helvetica,Arial,sans-serif;max-width:600px;margin:0 auto;color:#0f172a;">'
            + '<div style="background:#032d60;color:#ffffff;padding:20px 24px;border-radius:8px 8px 0 0;">'
            + '<div style="font-size:13px;opacity:.8;">Coworker Insights digest</div>'
            + '<div style="font-size:20px;font-weight:700;margin-top:4px;">Coworker, ' + label.escapeHtml4() + '</div></div>'
            + '<div style="background:#ffffff;border:1px solid #e5e7eb;border-top:0;padding:20px 24px;border-radius:0 0 8px 8px;">'
            + '<p style="margin:0 0 12px;font-size:15px;line-height:1.5;">' + narrative(c, p).escapeHtml4() + '</p>'
            + '<table style="width:100%;border-collapse:collapse;font-size:14px;"><tr>'
            + '<th style="text-align:left;padding:8px 12px;color:#64748b;font-weight:500;border-bottom:2px solid #e5e7eb;">Metric</th>'
            + '<th style="text-align:right;padding:8px 12px;color:#64748b;font-weight:500;border-bottom:2px solid #e5e7eb;">This period</th>'
            + '<th style="text-align:right;padding:8px 12px;color:#64748b;font-weight:500;border-bottom:2px solid #e5e7eb;">Previous</th></tr>'
            + trs + '</table>'
            + (themes == null || themes.isEmpty() ? '' : '<p style="margin:16px 0 0;font-size:14px;"><b>Top request themes:</b> ' + String.join(themes, ', ').escapeHtml4() + '</p>')
            + link
            + '<p style="margin:20px 0 0;font-size:12px;color:#64748b;line-height:1.5;">Exact aggregates from Agentforce session traces in Data Cloud. '
            + 'Hours use org-wide baselines; credits use the rate card on the Settings page. Follow-through is a correlation signal, not attribution.</p>'
            + '</div></div>';
    }

    @TestVisible
    private static String plain(Map<String, Object> c, Map<String, Object> p, String label) {
        String out = 'Coworker Insights digest, ' + label + '\n\n' + narrative(c, p) + '\n\n';
        for (List<String> r : metricRows(c, p)) {
            out += r[0] + ': ' + r[1] + ' (previous ' + r[2] + ')\n';
        }
        return out;
    }

    private static List<List<String>> metricRows(Map<String, Object> c, Map<String, Object> p) {
        List<List<String>> rows = new List<List<String>>{
            new List<String>{ 'Active users', fmtInt(c.get('users')), fmtInt(p.get('users')) },
            new List<String>{ 'Sessions', fmtInt(c.get('sessions')), fmtInt(p.get('sessions')) },
            new List<String>{ 'Requests', fmtInt(c.get('requests')), fmtInt(p.get('requests')) },
            new List<String>{ 'Ease Score', fmtPct(c.get('ease')), fmtPct(p.get('ease')) },
            new List<String>{ 'Hours returned' + (c.get('provisional') == true ? ' (provisional)' : ''),
                c.get('hours') == null ? 'No baselines' : fmtDec(c.get('hours')) + ' h', p.get('hours') == null ? '—' : fmtDec(p.get('hours')) + ' h' },
            new List<String>{ 'Metered usage units', fmtInt(c.get('meteredUnits')), fmtInt(p.get('meteredUnits')) },
            new List<String>{ 'Tokens', fmtInt(c.get('tokens')), fmtInt(p.get('tokens')) },
            new List<String>{ 'Partial answers on large data', fmtPct(c.get('partialRate')), fmtPct(p.get('partialRate')) },
            new List<String>{ 'Replies showing raw record IDs', fmtPct(c.get('idRate')), fmtPct(p.get('idRate')) }
        };
        if (c.get('credits') != null) {
            rows.add(5, new List<String>{ 'Flex Credits (est.)', fmtDec(c.get('credits')), p.get('credits') == null ? '—' : fmtDec(p.get('credits')) });
        }
        if (c.get('cost') != null) {
            rows.add(6, new List<String>{ 'Cost (est., ' + c.get('currency') + ')', fmtDec(c.get('cost')), p.get('cost') == null ? '—' : fmtDec(p.get('cost')) });
        }
        if (c.containsKey('followThrough')) {
            rows.add(new List<String>{ 'Follow-through within 24 h', fmtPct(c.get('followThrough')), '—' });
        }
        return rows;
    }

    @TestVisible
    private static String narrative(Map<String, Object> c, Map<String, Object> p) {
        Decimal u = dec(c.get('users'));
        Decimal s = dec(c.get('sessions'));
        Decimal ps = dec(p.get('sessions'));
        String trend = ps == 0 ? (s > 0 ? 'new this period' : 'no change')
            : (s >= ps ? 'up ' : 'down ') + Math.abs(((s - ps) / ps * 100).setScale(0)).intValue() + '% on the previous period';
        String out = u.intValue() + (u == 1 ? ' person' : ' people') + ' used Coworker in ' + s.intValue() + ' sessions (' + trend + ').';
        if (c.get('hours') != null) {
            out += ' Estimated time returned: ' + fmtDec(c.get('hours')) + ' h' + (c.get('provisional') == true ? ' (provisional, Draft baselines)' : '') + '.';
        }
        if (c.get('credits') != null) {
            out += ' About ' + fmtDec(c.get('credits')) + ' Flex Credits were used.';
        } else {
            out += ' ' + fmtInt(c.get('meteredUnits')) + ' metered usage units were recorded.';
        }
        return out;
    }

    // ---------------------------------------------------------------------------------------------
    // Helpers
    // ---------------------------------------------------------------------------------------------

    /** The dashboard's own address: https://<domain>--c.my.salesforce.app/app/c__Coworker_Insights. */
    @TestVisible
    private static String appUrl(String org) {
        if (String.isBlank(org)) {
            return null;
        }
        Matcher m = Pattern.compile('^(https://[^/]+?)\\.my\\.salesforce\\.com/?$').matcher(org);
        if (m.find()) {
            return m.group(1) + '--c.my.salesforce.app/app/c__Coworker_Insights';
        }
        return org;
    }

    private static Map<String, Object> firstRow(Map<String, Object> sections, String name) {
        List<Map<String, Object>> r = rows(sections, name);
        return r.isEmpty() ? new Map<String, Object>() : r[0];
    }

    private static List<Map<String, Object>> rows(Map<String, Object> sections, String name) {
        Object v = sections == null ? null : sections.get(name);
        return v == null ? new List<Map<String, Object>>() : (List<Map<String, Object>>) v;
    }

    @TestVisible
    private static Decimal dec(Object v) {
        if (v == null) {
            return 0;
        }
        if (v instanceof Decimal) {
            return (Decimal) v;
        }
        try {
            return Decimal.valueOf(String.valueOf(v));
        } catch (Exception e) {
            return 0;
        }
    }

    private static String fmtInt(Object v) {
        return v == null ? '—' : dec(v).setScale(0).format();
    }

    private static String fmtDec(Object v) {
        return v == null ? '—' : dec(v).setScale(1).format();
    }

    private static String fmtPct(Object v) {
        return v == null ? '—' : (dec(v) * 100).setScale(0).format() + '%';
    }
}