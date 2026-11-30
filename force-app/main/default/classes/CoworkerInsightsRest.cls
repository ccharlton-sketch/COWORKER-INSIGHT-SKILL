/**
 * REST endpoint for the Coworker Insights UI bundle.
 * GET /services/apexrest/coworker-insights/v1?view=overview&from=yyyy-MM-dd&to=yyyy-MM-dd&user=005...&session=<id>
 * Views: overview, skills, delegation, reads, requests, sessions, compare, changes, patterns, session, search (&q=),
 *        themes, value, followup (&window=1|4|24|72|168 hours), teams.
 *        usage (credits & tokens), quality (answer quality & feedback).
 * Paging (views sessions, change_page): &offset=&limit=&count=1, sessions: &filter=&sort=&dir=, change_page: &op=&status=&scope=.
 * POST {"action":"saveBaselines","baselines":[{kind,target,without,with,source,status,note,remove}]} saves value baselines.
 * POST {"action":"saveUseCases","useCases":[{id,name,theme,skill,ownerId,measure,baseline,target,targetDate,status,notes,remove}]}
 * POST {"action":"saveSettings","settings":{creditsPerUnit,costPerCredit,currency,digestRecipients,digestFrequency,digestHour,eligibleAccess}}
 * POST {"action":"sendDigest","toMe":true|false} sends the digest now (to the caller only, or to all recipients).
 */
@RestResource(urlMapping='/coworker-insights/v1/*')
global with sharing class CoworkerInsightsRest {

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        RestResponse res = RestContext.response;
        res.addHeader('Content-Type', 'application/json');
        res.addHeader('Cache-Control', 'no-store');
        try {
            Map<String, Object> body = CoworkerInsightsService.load(
                req.params.get('view'), req.params.get('from'), req.params.get('to'), req.params.get('user'),
                req.params.get('session'), req.params.get('q'), req.params.get('window'), pageParams(req.params));
            res.statusCode = 200;
            res.responseBody = Blob.valueOf(JSON.serialize(body));
        } catch (CoworkerInsightsService.CoworkerInsightsException e) {
            res.statusCode = 400;
            res.responseBody = Blob.valueOf(JSON.serialize(new Map<String, String>{ 'error' => e.getMessage() }));
        } catch (Exception e) {
            res.statusCode = 500;
            res.responseBody = Blob.valueOf(JSON.serialize(new Map<String, String>{ 'error' => e.getMessage() }));
        }
    }

    /** Page request for record-level lists: offset, limit, count, filter, sort, dir, op, status, scope. */
    private static Map<String, String> pageParams(Map<String, String> p) {
        Map<String, String> out = new Map<String, String>();
        for (String k : new List<String>{ 'offset', 'limit', 'count', 'filter', 'sort', 'dir', 'op', 'status', 'scope' }) {
            if (p.containsKey(k)) {
                out.put(k, p.get(k));
            }
        }
        return out;
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        RestResponse res = RestContext.response;
        res.addHeader('Content-Type', 'application/json');
        res.addHeader('Cache-Control', 'no-store');
        try {
            Object parsed = req.requestBody == null ? null : JSON.deserializeUntyped(req.requestBody.toString());
            if (!(parsed instanceof Map<String, Object>)) {
                throw new CoworkerInsightsValue.BaselineException('Send a JSON object.');
            }
            Map<String, Object> body = (Map<String, Object>) parsed;
            Object action = body.get('action');
            Map<String, Object> out;
            if (action == 'saveBaselines') {
                Object items = body.get('baselines');
                out = new Map<String, Object>{ 'baselines' => CoworkerInsightsValue.save(items instanceof List<Object> ? (List<Object>) items : null) };
            } else if (action == 'saveUseCases') {
                Object items = body.get('useCases');
                out = new Map<String, Object>{ 'useCases' => CoworkerInsightsAdmin.saveUseCases(items instanceof List<Object> ? (List<Object>) items : null) };
            } else if (action == 'saveSettings') {
                Object st = body.get('settings');
                out = new Map<String, Object>{ 'settings' => CoworkerInsightsAdmin.saveSettings(st instanceof Map<String, Object> ? (Map<String, Object>) st : null) };
            } else if (action == 'sendDigest') {
                if (!CoworkerInsightsValue.canEdit()) {
                    throw new CoworkerInsightsAdmin.AdminException('You need the "Coworker Insights - Value Admin" permission set to send the digest.');
                }
                List<String> to = body.get('toMe') == true ? new List<String>{ UserInfo.getUserEmail() } : null;
                Map<String, Object> sent = CoworkerInsightsDigest.send(to);
                out = new Map<String, Object>{ 'sent' => sent.get('sent'), 'subject' => sent.get('subject') };
            } else {
                throw new CoworkerInsightsValue.BaselineException('Unknown action.');
            }
            res.statusCode = 200;
            res.responseBody = Blob.valueOf(JSON.serialize(out));
        } catch (CoworkerInsightsValue.BaselineException e) {
            res.statusCode = 400;
            res.responseBody = Blob.valueOf(JSON.serialize(new Map<String, String>{ 'error' => e.getMessage() }));
        } catch (CoworkerInsightsAdmin.AdminException e) {
            res.statusCode = 400;
            res.responseBody = Blob.valueOf(JSON.serialize(new Map<String, String>{ 'error' => e.getMessage() }));
        } catch (Exception e) {
            res.statusCode = 400;
            res.responseBody = Blob.valueOf(JSON.serialize(new Map<String, String>{ 'error' => e.getMessage() }));
        }
    }
}