# CRM sources (Salesforce reads outside Data Cloud)

Most of the dashboard comes from Data Cloud (`assets/queries/`). A few pages also need ordinary Salesforce records: user names and team attributes, the agent catalog, Coworker access, the manager hierarchy, follow-through activity on the Cases and Opportunities Coworker surfaced, and the org's own Coworker Insights settings if the app is installed. This file lists every read, ported from the Coworker Insights Apex (`CoworkerInsightsService`, `CoworkerInsightsFollowUp`, `CoworkerInsightsAdmin`, `CoworkerInsightsValue`).

Run each query read-only through the Salesforce MCP (SOQL, or REST GET `/services/data/v65.0/query?q=…`). Every read is optional unless noted: if one fails or the object is missing, record the reason in the snapshot's `errors` under the key shown, and carry on. The page then shows that panel as unavailable. Never write a guessed value.

`IN (…)` lists: send at most 200 Ids per query (URL length), and repeat for the next chunk. Escape nothing: Ids are alphanumeric. Dates are UTC ISO 8601 (`2026-11-27T00:00:00Z`), unquoted in SOQL.

## Contents
- 1. People: `userNames`, `userInfo`
- 2. Agent catalog: `agentInfo`
- 3. Team sizes: `teamSizes`
- 4. Coworker access: `eligibility`
- 5. Manager hierarchy: `directory`
- 6. Follow-through: `crm.records`, `crm.events`, `crm.stages`, `crm.wonStages`
- 7. Coworker Insights app objects (optional): `baselines`, `useCases`, `settings`
- 8. Org URL

## 1. People — `userNames`, `userInfo` (error key `userInfo`)

Collect every distinct `uid` starting with `005` that appears in any section (`users`, `user_scorecard`, `theme_cube`, `agent_users`, `user_last_use`, `sessions`, `write_summary`, `confirm_rounds`, `usage_cube`, `quality_examples`, `surfaced`, …) and in `crm.events[].uid`. Then:

```sql
SELECT Id, Name, Department, Division, Title, UserRole.Name, Profile.Name, ManagerId, Manager.Name, IsActive
FROM User WHERE Id IN ('005…', '005…')
```

- `userNames`: `{ "<Id>": "<Name>" }` for every Id found.
- `userInfo`: `{ "<Id>": { name, role, profile, department, division, title, manager, managerId, active } }`. `role` = `UserRole.Name`, `profile` = `Profile.Name`, `manager` = `Manager.Name`; `null` when not set.

Use the 18-character Id exactly as Data Cloud returned it. If the trace holds 15-character Ids, convert them to 18 characters so they match `User.Id`. A uid that isn't a User (`0Ho…`, guest, API) stays out of both maps; the page shows "Unknown user".

## 2. Agent catalog — `agentInfo` (error key `agentInfo`)

```sql
SELECT DeveloperName, MasterLabel, Type, AgentType FROM BotDefinition LIMIT 500
```

`agentInfo`: `{ "<DeveloperName>": { label: MasterLabel, kind, agentType: AgentType } }` where `kind` = `Employee agent` when `Type = 'InternalCopilot'`, `Service agent` when `Type = 'ExternalCopilot'`, otherwise `Bot`. Agents in `agent_users` without a definition (Pages Creator and similar) are shown as platform agents.

## 3. Team sizes — `teamSizes` (error key `teamSizes`)

Active standard users per team value, used for adoption % by team (KPI 51). Run one aggregate per dimension:

```sql
SELECT UserRole.Name k, COUNT(Id) c FROM User WHERE IsActive = true AND UserType = 'Standard' GROUP BY UserRole.Name LIMIT 2000
SELECT Profile.Name k, COUNT(Id) c FROM User WHERE IsActive = true AND UserType = 'Standard' GROUP BY Profile.Name LIMIT 2000
SELECT Department k, COUNT(Id) c FROM User WHERE IsActive = true AND UserType = 'Standard' GROUP BY Department LIMIT 2000
SELECT Division k, COUNT(Id) c FROM User WHERE IsActive = true AND UserType = 'Standard' GROUP BY Division LIMIT 2000
SELECT Title k, COUNT(Id) c FROM User WHERE IsActive = true AND UserType = 'Standard' GROUP BY Title LIMIT 2000
```

`teamSizes`: `{ role: { "<value>": n }, profile: {…}, department: {…}, division: {…}, title: {…} }`. A `null` group key becomes `"(not set)"`.

## 4. Coworker access — `eligibility` (error key `eligibility`)

Who holds Coworker access (KPI 60). The access names are the org's configured list (`Coworker_Insights_Settings__c.Eligible_Access__c`, comma-separated) when the app is installed. Otherwise use the defaults `AISearchUser`, `Access_Ai_Search`, `AISearchUserPsl`, and confirm them with the user.

```sql
SELECT AssigneeId, PermissionSet.Name, PermissionSetGroup.DeveloperName
FROM PermissionSetAssignment
WHERE (PermissionSet.Name IN ('AISearchUser','Access_Ai_Search','AISearchUserPsl')
       OR PermissionSetGroup.DeveloperName IN ('AISearchUser','Access_Ai_Search','AISearchUserPsl'))
  AND Assignee.IsActive = true AND Assignee.UserType = 'Standard'
LIMIT 10000

SELECT AssigneeId, PermissionSetLicense.DeveloperName
FROM PermissionSetLicenseAssign
WHERE PermissionSetLicense.DeveloperName IN ('AISearchUser','Access_Ai_Search','AISearchUserPsl')
  AND Assignee.IsActive = true AND Assignee.UserType = 'Standard'
LIMIT 10000

SELECT Id, Name, Department, Division, Title, UserRole.Name, Profile.Name, ManagerId, Manager.Name, LastLoginDate
FROM User WHERE Id IN (<assignee ids>) ORDER BY Name LIMIT 2000
```

`via` for a user is the list of access names that matched: the permission set group's DeveloperName when it is in the list, else the permission set's Name, plus any licence DeveloperName.

```
eligibility: { access: [names], unmatched: [names with no assignment], total: <distinct assignees>,
               capped: total > 2000, errors: [messages],
               users: [{ id, name, role, profile, department, division, title, managerId, manager,
                         lastLogin: "YYYY-MM-DDTHH:MM:SSZ" | null, via: [names] }] }
```

## 5. Manager hierarchy — `directory` (error key `hierarchy`)

The page builds manager chains and roll-ups (KPI 61) from a compact user directory:

```sql
SELECT Id, Name, ManagerId, IsActive FROM User WHERE UserType = 'Standard' ORDER BY IsActive DESC, Id LIMIT 20000
```

`directory`: `{ capped: <true when 20,000 rows came back>, users: [[Id, Name, ManagerId|null, 1|0], …] }`. Each row is a four-item array to keep the file small. If the org is very large, keep the active users plus every user and manager that appears on a chain from a Coworker user or an access holder, and set `capped: true`.

## 6. Follow-through — `crm` block (error keys `followup`, plus per-source names in `crm.unavailable`)

Inputs are the `surfaced` section rows (Case `500…` and Opportunity `006…` Ids that Coworker returned or opened). Let `lo` = earliest `surfaced[].t` minus 168 hours and `hi` = latest `surfaced[].t` plus 168 hours. The page lets the viewer pick a 1, 4, 24, 72 or 168-hour window, so events must cover the widest window.

Run all reads as the user (the MCP's own permissions). Records the user cannot see are simply absent; the page counts them as "not visible".

**Records** (`crm.records`):

```sql
SELECT Id, CaseNumber, Subject, Status, IsClosed, ClosedDate, LastModifiedDate, LastModifiedById
FROM Case WHERE Id IN (<case ids>)

SELECT Id, Name, StageName, IsClosed, IsWon, Amount, LastModifiedDate, LastModifiedById
FROM Opportunity WHERE Id IN (<opportunity ids>)
```

Row shape: `{ id, obj: "Case"|"Opportunity", label, status, closed, closedAt, lastModified, lastModifiedBy, amount, won }`.
- Case: `label` = `CaseNumber` + (` · ` + first 70 chars of `Subject` when present); `status` = `Status`; `closedAt` = `ClosedDate` only when `IsClosed`; `amount` and `won` = `null`.
- Opportunity: `label` = first 80 chars of `Name`; `status` = `StageName`; `amount` = `Amount`; `won` = `IsWon`; `closedAt` = `null`.

**Events** (`crm.events`): one row per activity, `{ rid, t, uid, kind, detail }`, with `t` in UTC ISO 8601. Each query filters `CreatedDate >= lo AND CreatedDate <= hi` and is limited to 10,000 rows. If a source hits the limit, add its name to `crm.capped`. If a source fails, add its name to `crm.unavailable` and continue.

| Source (name for unavailable/capped) | SOQL | kind | detail |
|---|---|---|---|
| Case history | `SELECT CaseId, Field, CreatedById, CreatedDate FROM CaseHistory WHERE CaseId IN (…) AND CreatedDate >= lo AND CreatedDate <= hi ORDER BY CreatedDate LIMIT 10000` (skip `Field = 'created'`) | `Field changed` | field name without `__c`, `_` → space |
| Case comments | `SELECT ParentId, CreatedById, CreatedDate FROM CaseComment WHERE ParentId IN (…) AND CreatedDate >= lo AND CreatedDate <= hi LIMIT 10000` | `Comment added` | `null` |
| Case emails | `SELECT ParentId, CreatedById, CreatedDate FROM EmailMessage WHERE ParentId IN (…) AND Incoming = false AND CreatedDate >= lo AND CreatedDate <= hi LIMIT 10000` | `Email sent` | `null` |
| Opportunity field history | `SELECT OpportunityId, Field, CreatedById, CreatedDate FROM OpportunityFieldHistory WHERE OpportunityId IN (…) AND CreatedDate >= lo AND CreatedDate <= hi ORDER BY CreatedDate LIMIT 10000` (skip `created`) | `Field changed` | field label as above |
| Opportunity stage history | `SELECT OpportunityId, StageName, CreatedById, CreatedDate FROM OpportunityHistory WHERE OpportunityId IN (…) AND CreatedDate >= lo AND CreatedDate <= hi LIMIT 10000` | `Stage, amount or close date updated` | `Stage` |
| Activities | `SELECT WhatId, CreatedById, CreatedDate FROM Task WHERE WhatId IN (<all ids>) AND CreatedDate >= lo AND CreatedDate <= hi LIMIT 10000` | `Activity logged` | `null` |
| Meetings | `SELECT WhatId, CreatedById, CreatedDate FROM Event WHERE WhatId IN (<all ids>) AND CreatedDate >= lo AND CreatedDate <= hi LIMIT 10000` | `Meeting logged` | `null` |
| Feed posts | `SELECT ParentId, CreatedById, CreatedDate, Type FROM FeedItem WHERE ParentId IN (<all ids>) AND CreatedDate >= lo AND CreatedDate <= hi LIMIT 10000` (skip `Type = 'TrackedChange'`) | `Feed post` | `null` |

The page adds a "Record saved" event from `lastModified` itself (when no other event for that record falls within 5 seconds of it), exactly as the Apex does. Do not add it yourself.

**Stage history for outcomes** (`crm.stages`, KPI 62): all stage rows for the surfaced Opportunities up to `hi`:

```sql
SELECT OpportunityId, StageName, Probability, CreatedDate FROM OpportunityHistory
WHERE OpportunityId IN (…) AND CreatedDate <= hi ORDER BY CreatedDate LIMIT 10000
```

Row shape `{ rid, t, prob, stage }`. On failure add `Opportunity stage history (outcomes)` to `crm.unavailable`.

**Won stages** (`crm.wonStages`):

```sql
SELECT ApiName, MasterLabel FROM OpportunityStage WHERE IsWon = true AND IsActive = true LIMIT 200
```

List every ApiName and MasterLabel. On failure add `Opportunity stages` to `crm.unavailable`.

When `surfaced` is empty, write `crm: { records: [], events: [], stages: [], wonStages: [], unavailable: [], capped: [] }`.

## 7. Coworker Insights app objects (optional)

These exist only in orgs where the Coworker Insights app is installed. Check that each object exists before querying it. If it doesn't, follow the fallback.

**Baselines** — `baselines` (KPIs 15, 47, 48, 54):

```sql
SELECT Kind__c, Target__c, Minutes_Without__c, Minutes_With__c, Source__c, Status__c,
       Approved_By__r.Name, Approved_On__c, Note__c
FROM Coworker_Value_Baseline__c ORDER BY Kind__c, Target__c LIMIT 2000
```

Row: `{ kind: "Skill"|"Object"|"Default", target, without, with, source, status: "Draft"|"Approved", approvedBy, approvedOn, note }`. For `Default`, `target` is `skill` (requests that ran a skill) or `request` (other requests).

*Fallback:* ask the user for baseline minutes per skill or object, or for the two defaults. Write them with `source: "Owner estimate"` and `status: "Draft"` (the page marks the hours provisional). If the user gives none, write `baselines: []`; hours then show as "No baselines yet". Never invent minutes.

**Use cases** — `useCases` (KPI 63):

```sql
SELECT Name, Theme__c, Skill__c, Business_Owner__r.Name, Measure__c, Baseline_Value__c, Target_Value__c,
       Target_Date__c, Status__c, Agreed_By__r.Name, Agreed_On__c, Notes__c
FROM Coworker_Use_Case__c ORDER BY Status__c, Name LIMIT 500
```

Row: `{ name, theme, skill, owner, measure, baseline, target, targetDate, status: "Proposed"|"Agreed"|"Retired", agreedBy, agreedOn, notes }`. `measure` is one of `Hours returned`, `Requests`, `Active users`, `Follow-through rate`, `Opportunities advanced`, `Pipeline advanced`, `Cases closed`, `Meetings logged`, `Struggle rate`.

*Fallback:* `useCases: []` unless the user supplies charters.

**Settings / rate card** — `settings` (KPIs 53–55, Executive):

```sql
SELECT Credits_Per_Unit__c, Cost_Per_Credit__c, Currency_Code__c, Eligible_Access__c FROM Coworker_Insights_Settings__c LIMIT 1
```

`settings`: `{ creditsPerUnit: number|null, costPerCredit: number|null, currency: "USD" }`. *Fallback:* ask the user for the Flex Credits per metered unit and the price per credit, or leave both `null`. Credits then show as metered units only.

## 8. Org URL

`org.url` is the org's My Domain URL (`https://<domain>.my.salesforce.com`), used for record links. Take it from the MCP connection's instance URL. If that URL is a proxy or contains `egress` or `proxy`, ask the user for their My Domain URL, or leave it empty (links are then hidden).
