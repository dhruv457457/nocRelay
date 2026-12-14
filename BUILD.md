# NOCRelay build guide

**14 December 2026 · [Jira development deployment](./LIVE-DEMO.md)**

The primary user is a telecom NOC analyst working in Jira Service Management. The critical question at shift change is whether service has actually returned for every affected site. The app keeps a named owner and records the evidence needed to answer that question.

[Read the generated incident replay](./SAMPLE-INCIDENT.md) · [Set up Forge](./forge/README.md) · [Run the network engine](./network/README.md) · [Review the product plan](./PRODUCT-PLAN.md)

## Run locally

Use Node 22.17+, npm and Go 1.23 or later. Start in the directory containing this file. No tenant credentials are used in these commands.

```powershell
Set-Location forge
npm.cmd ci --ignore-scripts --no-audit --no-fund
npm.cmd run demo
npm.cmd run verify
Set-Location ../network
go test ./...
go vet ./...
Set-Location ..
node --experimental-strip-types --test checks.mjs
```

The demo runs the Go fixture, checks the JSON consumed by Forge, simulates assignment and generates `forge/dist/SAMPLE-INCIDENT.md` from the compiled resolver code. The two exercises use separate test rosters. The demo clock is scripted. It makes no remote writes. The verification command adds an offline manifest check, routing and investigation assertions, a SQLite compatibility check and native UI Kit bundles for the shift page, issue panel and project settings. [NOCRelay.html](./NOCRelay.html) is a separate offline replay of the optional capacity calculation only.

## Demonstrate the workflow

| Scene | Action | Expected outcome |
|---|---|---|
| Intake | Preview [the example batch](./network/example-result.json) under project settings, or use an existing mapped Jira incident. | Five related events on R7 cover four sites and two potential customer organizations. CPE-5 remains separate. An unknown device goes to the review list. |
| Ownership | Open the issue panel and accept responsibility. | Priority follows mapped severity. The first eligible analyst is selected by local workload. A decline tries another analyst. Expiry escalates to the duty lead. |
| Investigation | Confirm the symptom time and affected sites. Load related work. | The fixture's firmware change happened after the first symptom. The app marks that explanation as contradicted. The reader can inspect earlier cases and incidents linked to the same change. |
| Guide | Open the administrator-approved Confluence version and record a check result with an evidence reference. | The checklist advances after a pass. A second failure suggests a procedure review. A different page version blocks new results against the old guide. |
| Field verification | Choose an existing visible task, enter a question and track a due time. | An open request blocks verification. The owner records the specialist response reference. Contact is made separately through the existing task. |
| Handover | Record three restored sites, request a transfer, and accept as the next analyst. | The outgoing analyst retains ownership until acceptance. A changed investigation cancels the offer. The shift summary names the remaining site. |
| Recovery | Try to verify with only three restored sites, then record the fourth. | Incomplete, failed or stale observations keep the app's verification pending. An optional stability interval requires repeat checks. A new failure resets that site's interval. |
| Reporting | Inspect the internal report, then review the proposed Confluence space and confirm draft creation. | An edited or stale request fails. The sample creates one simulated draft and keeps the cause unresolved. The separate customer email omits private notes. |
| Capacity | Compare the synthetic maintenance plan with a 9-minute and 10-minute delay. | The shared TypeScript calculation shows a residual shortfall at nine minutes. A ten-minute deferral fits the forecast. This does not authorize a network change. |

## How it is organized

- [Go batch engine](./network/main.go) correlates alarm snapshots with service paths, symptom, event order and time windows. Repeated source IDs are deduplicated. Potential impact and directly observed endpoints remain distinct.
- [Forge manifest](./forge/manifest.yml) declares native Jira settings and issue panels, one issue event handler for create and update, two queues sharing one consumer, a five-minute reconciliation sweep and one read-only Rovo action. No standalone UI server or Redis instance is required.
- [Resolver](./forge/src/index.ts) handles settings, imports, ownership, shift responses, investigation and development training. [Atlassian access](./forge/src/atlassian.ts) checks the viewer before returning permitted context. [Workers](./forge/src/workers.ts) perform background Jira assignment in app context.
- [Ownership engine](./forge/src/engine.ts) and [investigation rules](./forge/src/investigation.ts) separate workflow decisions from Jira requests. [Storage](./forge/src/store.ts) uses KVS-backed settings via the Atlassian adapter and three Forge SQL tables for current ownership, superseded snapshots and alarm import claims. Conditional revisions reject stale responses. Delayed event IDs are checked against current deadlines.
- [Context retrieval](./forge/src/context.ts) limits concurrent Jira reads, tolerates unavailable Graph data and explains change rankings. The Rovo action exposes permitted facts and unresolved checks. No network command or agent-initiated write is supported.

## Before a pilot

The registered development app ran a synthetic incident on Jira. See the [live walkthrough and verification boundaries](./LIVE-DEMO.md). Keep the existing app ID when redeploying. Configure a project roster, ticket fields, procedures and a Confluence destination separately before attempting a multi-user pilot. See the [Forge instructions](./forge/README.md).

Use a test project for synthetic imports. Confirming creation in a deployed app **writes a real Jira ticket**, even for sample data. If interrupted, search Jira by the returned label and enter the exact matching ticket key to reconcile the claim. A missing issue after an uncertain write requires manual review. This path deliberately avoids an automatic second create.

The Go engine produces normalized snapshots for manual import or the signed Forge feed. It can also read mapped alarm CSV exports. Post-resolution watches compare incoming alarms and recommend reopening for review. The work graph uses authorized Jira relationships with a Jira-link fallback. Slack and Teams reference lookups are implemented, with OAuth disabled in the current development deployment. Live Nokia NSP compatibility, a hosted Forge Remote service and Marketplace publication remain unverified.

The app records observations supplied by an analyst. It has no independent network probe. Its verification rules apply to the app workflow and do not block a person from closing an issue through other Jira controls. Confluence creation is draft-only. Customer messages require human review and manual delivery.

The [network benchmark notes](./network/README.md) cover one synthetic Go workload. Run `npm.cmd run test:ui -- --measure` from `forge` for local median and p95 timings from 25 fresh browser contexts and 25 navigations in one reused tab. The console is bundled with a local Forge bridge fixture and HTTP caching is disabled. The measurements exclude Atlassian requests and app iframe startup. The reporting timestamps distinguish first observed assignment from acceptance. Production response-time and downtime savings remain unmeasured.
