# NOCRelay | Telecom incident copilot for Jira Service Management

**Product decision · 14 December 2026 · Proposed build**

Give every urgent incident an accountable responder. Give each new shift the next verified step. Write the report as the investigation happens.

The buyer is a network operations lead at a telecom operator or managed service provider. The daily user is the analyst responsible for the queue. Field engineers supply evidence, specialists investigate escalations, and the incident lead approves communications. The pain is repeated work between monitoring, ticket assignment, troubleshooting guides, conversations and reporting. A ticket can sit untouched, or a new shift can repeat work that another team already completed.

**Scope reset.** This plan supersedes the earlier capacity-first pitch. The [existing local rehearsal](./NOCRelay.html) demonstrates the optional capacity use case and handoff rules using synthetic data. See the [current build checklist](./BUILD.md) for implemented features and outstanding tenant checks. This document describes the broader target.

## A single incident from alarm to email

| Surface | What happens | What prevents a bad decision |
|---|---|---|
| Project settings | Map source equipment IDs, network paths, service contracts, approved guide versions, priority rules, duty roster and escalation contacts. Validate sample alarms before activation. | Flag stale or missing mappings. Keep a source timestamp and owner for each import. |
| NOC queue | Ingest alarms, deduplicate retries and group events sharing a dependency, compatible symptoms and a time window. Preserve each source ID. | Keep unrelated faults separate. Route unmapped alarms to a visible queue. Allow manual split and merge with reasons. |
| Jira incident | Show affected services, distinct sites, confirmed loss, degraded protection and unknown status separately. Suggest P0, P1 or P2 using the operator’s policy. | Never count repeated notifications as customers. Show which rule fired. Use native JSM SLA clocks and preserve the applicable policy reference during handoff. |
| Assignment | Filter by duty, skills, permissions and availability. Choose the least loaded eligible analyst, rotating ties. Start an acknowledgement timer. | Assignment and acceptance are separate. Escalate timeout or no cover to the duty lead. Prevent two concurrent claims. |
| Investigation panel | Present ranked explanations, contradictory evidence, linked incidents and the next approved diagnostic guide step. Record result, operator, time and source once. | Guide missing or changed means review. A human confirms cause or records it as unresolved. |
| Specialist task | Reuse an existing field or software task or prepare one with symptoms, completed checks, requested evidence and due time. | Check permissions and existing links before writing. Reconcile a partial save before retrying. |
| Shift handover | Summarize verified facts, rejected theories, open checks, responsible people and deadlines. Incoming analyst accepts a specific revision. | Outgoing owner remains accountable until acceptance. Decline, timeout or changed scope requires renewed review. |
| Recovery | Compare fresh monitoring and service checks against every affected site over a configured stability period. | Show partial recovery explicitly. Missing or contradictory observations require verification. A relapse triggers recheck and escalation. |
| Review and delivery | Prepare an internal Confluence report, a shift note and an audience-specific email. Record author, reviewer, revision and delivery status. | Human review before publication, sending or closure. Retry only the failed destination. Track cause separately from restored service. |

## Copilot engine

**Network context** connects equipment, links, paths, services and sites using operator inventory. **Work context** uses supported Teamwork Graph relationships and Jira reads to find changes, work items, people and follow-ups. Match the two through canonical service and equipment IDs. Geography alone is insufficient.

**Retrieval and generation.** Start with approved Confluence pages and reviewed Jira cases. Retrieve by equipment model, software version, symptom and service type. Give Rovo the relevant permitted excerpts and current observations. Every recommendation should name a source, version and timestamp. Separate observations, hypotheses and missing evidence. If nothing matches, ask a specialist. Use connected search where available before evaluating a separate vector database.

**Cross-team context.** Pilot with approved Slack and Microsoft Teams channels. Use Drive or meeting notes only when separately enabled. Search availability in Rovo does not guarantee direct access from Forge. Validate each connector in the tenant. Respect viewer permissions, include source links and never copy private threads into broader reports. If a receiving shift lacks access, request a shareable update from the source owner. See [connector design and official references](./INTEGRATIONS.md).

**Agent responsibilities.** One Rovo agent can explain a hypothesis, assemble a handover, propose a specialist request or prepare a report. Forge handles deterministic event processing, timers, deduplication, authorization, approvals and retries even when nobody opens chat. Keep network changes and rollback execution outside the app.

## Advanced engineering

1. Rank possible causes using asset overlap, event order, independent matching symptoms and comparable incidents. Show supporting and conflicting observations. Prefer direct evidence over wording similarity. If symptoms predate a change, downgrade it as the initiating cause. Do not display uncalibrated probability scores.
2. Reverse the lookup from a suspected change to affected sites and other incidents. Separate suspected associations from engineer-confirmed links. Retrieve the approved rollback plan only for relevant changes.
3. Recheck restored sites after closure. Track repeat faults and suggest guide updates when the same step repeatedly fails on comparable equipment. A guide owner reviews revisions.
4. Add a capacity check when verified backup commitments exist. Sum distinct simultaneous reservations by path, direction and class. In the sample, 120 Mbps exceeds 100 by 20 for ten minutes. Simulate deferral and verify release before recommending a new window.

## Stack and ownership

| Layer | Technology | Responsibility |
|---|---|---|
| Embedded UI | TypeScript and Forge UI Kit with React | Queue, Jira issue panel, evidence timeline, handover and report preview |
| Workflow | TypeScript on Forge, Jira and JSM APIs, asynchronous events and scheduled checks | Intake, policy, assignment, acknowledgement, escalation, write reconciliation |
| Network analysis | Go CLI and Docker batch worker, future Forge Remote adapter | Normalize multi-vendor events, traverse topology, correlate alarms and compute impact. Start with synthetic events and compare results with known fixtures. Keep tenant documents out of this service. |
| Storage | Forge SQL and KVS | SQL for evidence, event IDs, assignments and delivery history. KVS for small configuration and mappings. Jira remains the incident record. |
| AI and work context | Rovo agent, TypeScript actions, Teamwork Graph, Confluence | Permission-aware retrieval, grounded suggestions and drafts |
| Tests | Node assertions, Go testing, synthetic JSON, optional Containerlab | Rule tests, topology fixtures, browser journeys and integration failures |

The first install should offer a sample mode without customer credentials. No standalone website is needed for the Jira UI. A live Go remote needs separate hosting and approved data transfer. Begin with a single monitoring adapter. Add read-only MCP access only for a demonstrated external agent use case.

## Four-minute demonstration target

- **0:00–0:40** Inject five site alarms. Four share an upstream dependency. Keep the fifth separate. Show priority reasoning and an unanswered assignment escalating.
- **0:40–1:30** Accept the incident. Show a recent firmware change, its reverse impact and the approved guide. Reveal an earlier fault timestamp and show the hypothesis ranking change.
- **1:30–2:20** Record a diagnostic result and prepare a field request. Transfer to the incoming analyst within the same company with the existing deadline and no repeated checks.
- **2:20–3:10** A team update says restored. Only three of four sites have recovered. Keep the fourth visible and request its missing check.
- **3:10–4:00** Verify the fourth site. Open the populated report and customer email side by side. Keep internal identifiers out of the email. Identify simulated integrations explicitly.

**Example internal note** — Three of four sites recovered. The first alarm predates the firmware change. Field verification for the fourth site is pending. The incoming analyst accepted ownership. Root cause remains unconfirmed.

**Customer draft for the affected fourth site** — We are still investigating the service interruption at your location. Our field team is checking connectivity. We will share the next update at the agreed time.

## Delivery and proof

First ship one working Jira journey with sample telemetry, a real linked-work read, guide retrieval, acknowledgement, evidence capture, handover and reviewed drafts. Next connect one monitoring source and one permitted collaboration channel, test restricted access, then add the second channel and advanced analysis.

Replay identical labelled incidents with and without assistance. Measure time to accepted owner, time to first relevant check, incorrect merges, repeated diagnostics after handover, premature closure and report editing time. Track missing inputs separately. No performance advantage has been measured yet.
