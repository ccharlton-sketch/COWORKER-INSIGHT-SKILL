# Coworker Insights

Business value and adoption analytics for **Agentforce Coworker (Search Agent)**, delivered as a Salesforce **UI Bundle** (React) Lightning app with an Apex REST back end. A companion **AI skill** is included, which builds the same dashboard as one offline HTML file.

Every figure is an exact aggregate computed live in **Data Cloud** from Agentforce Session Trace data. The app reads and reports; it never writes to session data.

**What you get:** 64 KPIs across 22 pages. These cover value and hours returned, the executive summary, use cases, credits and tokens, follow-through on surfaced Cases and Opportunities, comparisons, users and teams, request themes, skills, agent delegation, read queries, requests and actions, record changes, Ease Score and struggle hotspots, patterns and reliability, answer quality, a session explorer, and search.

---

## Repository layout

```
.
├── force-app/main/default/
│   ├── applications/        Coworker_Insights             Lightning app (hosts the UI Bundle)
│   ├── uiBundles/           Coworker_Insights             React + Vite + Tailwind source and prebuilt dist/
│   ├── classes/             CoworkerInsights*             Apex REST API, service, value, follow-up, digest and 4 test classes
│   ├── objects/             Coworker_Value_Baseline__c    Owner-approved time baselines
│   │                        Coworker_Use_Case__c          Business use cases and targets
│   │                        Coworker_Insights_Settings__c Hierarchy custom setting (rate card, digest)
│   ├── staticresources/     CoworkerInsightsSql           Data Cloud SQL used by the service
│   ├── customPermissions/   Coworker_Insights_Content, Coworker_Insights_Baselines
│   └── permissionsets/      Coworker_Insights, Coworker_Insights_Content, Coworker_Insights_Baselines
├── manifest/package.xml     Deploy manifest for everything above
├── skill/coworker-insights/ AI skill: offline HTML dashboard, data contract, 63 Data Cloud queries
├── .github/CODEOWNERS
├── LICENSE                  MIT
└── sfdx-project.json        API 68.0
```

## Components

| Type | Name | Purpose |
|---|---|---|
| UIBundle | `Coworker_Insights` | The React dashboard (`target = CustomApplication`) |
| CustomApplication | `Coworker_Insights` | Lightning app that opens the bundle |
| ApexClass | `CoworkerInsightsRest` | REST endpoint at `/services/apexrest/coworker-insights/v1/*` |
| ApexClass | `CoworkerInsightsService` | Runs Data Cloud SQL and builds each view |
| ApexClass | `CoworkerInsightsDetail` | Session detail and conversation content (gated) |
| ApexClass | `CoworkerInsightsValue` | Baselines, hours returned and value |
| ApexClass | `CoworkerInsightsFollowUp` | Follow-through on surfaced Cases and Opportunities |
| ApexClass | `CoworkerInsightsAdmin` | Settings, use cases, rate card and team attributes |
| ApexClass | `CoworkerInsightsDigest` | Optional scheduled email digest (Schedulable) |
| ApexClass | `CoworkerInsightsServiceTest`, `CoworkerInsightsDetailTest`, `CoworkerInsightsV6Test`, `CoworkerInsightsV7Test` | 44 tests, about 83% coverage |
| CustomObject | `Coworker_Value_Baseline__c`, `Coworker_Use_Case__c` | Value model data |
| Custom setting | `Coworker_Insights_Settings__c` | Credits, currency, digest recipients and schedule, eligible access |
| StaticResource | `CoworkerInsightsSql` | SQL templates (edit here, not in Apex) |
| CustomPermission | `Coworker_Insights_Content` | Allows viewing conversation text |
| CustomPermission | `Coworker_Insights_Baselines` | Allows editing and approving baselines and use cases |
| PermissionSet | `Coworker_Insights` | Base access: app, Apex and objects |
| PermissionSet | `Coworker_Insights_Content` | Adds the content permission |
| PermissionSet | `Coworker_Insights_Baselines` | Adds the value admin permission |

## Prerequisites (target org)

1. **Agentforce** with the **Coworker / Search Agent** in use.
2. **Data Cloud** provisioned, with **Agentforce Session Tracing** enabled, so the `ssot__AiAgentSession__dlm` and related Session Trace DMOs hold data. Without trace data the app deploys but shows empty pages.
3. **UI Bundle** support (API **68.0** or later).
4. Salesforce CLI (`sf`) v2, and **Node.js 22+** if you rebuild the UI.

## Deploy

Authenticate the CLI to your target org first (alias `target-org` below). See the Salesforce CLI docs for the login options.

```bash
# 1. (Optional) Rebuild the UI. A ready-built dist/ is already committed.
cd force-app/main/default/uiBundles/Coworker_Insights
npm install && npm run build
cd -

# 2. Validate first (check-only, runs the Insights tests)
sf project deploy validate --manifest manifest/package.xml --target-org target-org \
  --test-level RunSpecifiedTests \
  --tests CoworkerInsightsServiceTest --tests CoworkerInsightsDetailTest \
  --tests CoworkerInsightsV6Test --tests CoworkerInsightsV7Test

# 3. Deploy
sf project deploy start --manifest manifest/package.xml --target-org target-org \
  --test-level RunSpecifiedTests \
  --tests CoworkerInsightsServiceTest --tests CoworkerInsightsDetailTest \
  --tests CoworkerInsightsV6Test --tests CoworkerInsightsV7Test
```

On a sandbox or scratch org you can drop the `--test-level` and `--tests` flags.

## Post-deploy setup

```bash
# Everyone who uses the dashboard
sf org assign permset --name Coworker_Insights --target-org target-org

# Optional: people allowed to read conversation text
sf org assign permset --name Coworker_Insights_Content --target-org target-org

# Optional: program owners who approve baselines and use cases
sf org assign permset --name Coworker_Insights_Baselines --target-org target-org
```

1. Open the App Launcher and choose **Coworker Insights**.
2. In **Settings** (inside the app), set the rate card (credits per unit, cost per credit, currency) and the eligible access.
3. Optional: set **digest recipients** and the frequency and hour. Saving schedules the `CoworkerInsightsDigest` job automatically.
4. Optional: add **baselines** and **use cases** (this needs `Coworker_Insights_Baselines`).

## Develop the UI locally

```bash
cd force-app/main/default/uiBundles/Coworker_Insights
npm install      # also applies patches/ through patch-package
npm run dev      # Vite dev server
npm test         # Vitest
npm run lint
npm run build    # writes dist/, which is what Salesforce serves
```

Commit the rebuilt `dist/` along with any change to `src/`.

## The AI skill (`skill/coworker-insights`)

This is a portable skill that produces the same 64-KPI dashboard as **one offline HTML file**, without deploying anything. It needs a Salesforce connection with read access to Data Cloud SQL and standard objects.

To install it, copy `skill/coworker-insights/` into your assistant's skills folder, or upload it as a skill, then ask:

> "Build my Coworker Insights dashboard for the last 90 days."

See `skill/coworker-insights/SKILL.md` for the workflow, and the `references/` folder for the data contract, KPI catalogue and query guide. Sample data in the skill is fictional.

## Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| The app loads but every page is empty | There is no Session Trace data. Confirm Data Cloud and Agentforce Session Tracing are enabled and that the Coworker agent has sessions. |
| `Insufficient privileges` or 403 from the API | The user is missing the `Coworker_Insights` permission set. |
| Conversation text is hidden or "restricted" | Expected behaviour. Assign `Coworker_Insights_Content`. |
| Baselines are read-only | Assign `Coworker_Insights_Baselines`. |
| Deploy fails on `UIBundle` | The target org doesn't support UI Bundles yet, or the API version is below 68.0. |
| Code coverage error in production | Run the four `CoworkerInsights*Test` classes as shown above. |

## Contributing

Open an issue or a pull request. Reviewers are assigned from [`.github/CODEOWNERS`](.github/CODEOWNERS); replace the placeholder handle there before your first push.

## License

[MIT](LICENSE)
