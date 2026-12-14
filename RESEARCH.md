# Why focus on shared backup capacity?

[Product brief](./README.md) · [Integration design](./INTEGRATIONS.md) · [Project-by-project review prompts](./157-LESSONS.md)

Research date • 14 December 2026. Product claims and examples below are attributed to the organizations that published them. All results for NOCRelay are from local synthetic tests.

## What Atlassian already does for telecom

Atlassian’s [telecommunications page](https://www.atlassian.com/industries/telecom) emphasizes agile delivery, IT service management, DevOps and project coordination. The most relevant evidence comes from the customer workflows linked from that page.

| Customer | Reported workflow or outcome | Decision for NOCRelay |
|---|---|---|
| [DISH Wireless, pp. 3 and 7](https://wac-cdn.atlassian.com/dam/jcr%3Acac6b36d-828a-4286-8bb3-8fb665da6b59/Customer%20Case%20Study_DISH.pdf?cdnVersion=1881) | Almost 3,000 partners across 70 vendors. Jira automation enriched testing tickets, and the team used structured defect information for root-cause work. | A carrier reference alone is ambiguous. Map provider and circuit, preserve source IDs, and separate field evidence from discussion. |
| [Nextiva](https://www.atlassian.com/customers/nextiva) | The case describes scheduled on-call alerts, escalation, and Slack notifications for changes that exceed their allotted time. It attributes at least 100 hours and $50,000–100,000 in annual software savings to the broader cloud consolidation. | Reuse native routing. Ask what an overrun means for the next crew's backup capacity. These figures cannot be attributed to this app. |
| [Belong](https://www.atlassian.com/customers/belong) | Distributed product teams retained operational ownership. Consolidated service workflows reduced switching, and the company reported that its JSM move paid for itself in about a year. | Keep the decision on the existing change issue. Preserve local service ownership rather than introducing a new central queue. |

**Other links checked.** The [ITSM template](https://www.atlassian.com/software/jira/templates/it-service-management) supplies a natural incident and change workflow. Use the [Confluence project templates](https://www.atlassian.com/software/confluence/templates/collections/project-management) for reviewed documentation. The [DevOps template](https://www.atlassian.com/software/jira/templates/devops), [software template destination](https://www.atlassian.com/software/jira/templates/lumen) and [Open DevOps](https://www.atlassian.com/solutions/devops) describe delivery patterns. The Lumen link resolved to a broader template collection in this review. [Automation](https://www.atlassian.com/platform/automation) and [collaboration](https://www.atlassian.com/platform/collaboration) support existing handoff channels. The [predictive metrics article](https://www.atlassian.com/blog/jira-align/predictive-metrics-to-measure-agile-transformation) informed the choice of early pilot indicators. The [ITSM economic impact material](https://www.atlassian.com/jira/service-management/total-economic-impact-hub) does not establish an ROI for this use case.

## Competitors and existing capabilities

| Existing approach | Evidence | Implication |
|---|---|---|
| Native JSM | [Prevention Center](https://support.atlassian.com/jira-service-management-cloud/docs/incident-prevention-centre-in-service-collection/) already describes service dependencies, change calendar collisions and mitigations on qualifying plans. [Ops Expert](https://support.atlassian.com/jira-service-management-cloud/docs/assess-potential-risks-to-your-changes-with-rovo-ops) assesses change risks. | A generic collision warning or AI risk summary is weak positioning. Show a quantified shortage across different primary assets and the specific release evidence required. |
| Telecom network planning | [Cisco Crosswork Planning](https://www.cisco.com/c/en/us/td/docs/cloud-systems-management/crosswork-planning/7-2/design-guide/cisco-crosswork-planning-design-user-guide-7-2/simulation-overview/network-simulations.html) describes network simulation and capacity planning. | An operator may already have a sophisticated solver. Reuse its results and give change teams an accountable decision inside JSM. |
| [Light House](https://github.com/FRANKD-UX/light-house/tree/cc82f5044288f9a35894b06c9d8b08efa228b13f) | Its stated ISP workflow covers Zabbix, customer impact, ownership, handoffs and restoration. Its README distinguishes ambition from the implemented foundation. | Closest overlap with the original NOCRelay pitch. Lead with the three-way reservation conflict. |
| [Outage RCA Investigator](https://github.com/pratapdalai/outage-rca-investigator/tree/eecdcd8c9d81e35594cbdeafb8af8bfedc0806fe) | Ranks earlier network changes against a reported outage. | Ask which future job becomes infeasible because circumstances changed after approval. |
| [ShiftBaton](https://github.com/poong016-wq/shiftbaton/tree/303436f3c6575454a0e3e186a9c028b32bbdf902) and [Relay](https://github.com/timmyspurs12/relay/tree/cdfcb6dcfa0add1e1332c0cb1f6f763743eda565) | Shift continuity and outstanding commitments. | Give the handoff a measurable obligation, a deadline and a defined release condition. |
| [SafeGate SIMOPS](https://github.com/Patricio1981/safegate-simops/tree/5faeeb3feec98687a8635a46f5416dc8bbf1ef18) | Simultaneous work is also a coordination issue in other industries. | Explain why a conflict can emerge only at three or more concurrent reservations, even when all pairs fit. |

The differentiator is the combination of cross-ticket capacity arithmetic, recovery verification and explicit responsibility for the next change. This review cannot establish that no vendor already offers such a workflow.

**Follow-up source inspection.** Light House’s [Sprint 5 branch](https://github.com/FRANKD-UX/light-house/blob/c790cb14f0b2ebcac47de0367b825bb3ebacf320/static/app/src/NocBoard.tsx) contains a NOC board, handoffs and restoration screens beyond the main branch health check. In three separate simulated calls to [its impact function](https://github.com/FRANKD-UX/light-house/blob/c790cb14f0b2ebcac47de0367b825bb3ebacf320/src/domain/incidents/impact.ts#L153-L168), a fresh 100 Mbps backup qualified individually for 50, 40 and 30 Mbps links. NOCRelay checks the simultaneous service commitments over time. The two checks use different inputs and answer different questions. Outage RCA’s [issue panel](https://github.com/pratapdalai/outage-rca-investigator/blob/eecdcd8c9d81e35594cbdeafb8af8bfedc0806fe/src/frontend/panel.jsx) offers a useful model for showing the reasons for a recommendation before asking for confirmation.

## How the calculation works

Work in integer kb/s for a single direction and service class on prequalified, fixed backup paths. Let each service i have a contracted backup minimum mᵢ, a set of resources Pᵢ, and an indicator xᵢ(t) equal to one if it needs the backup at time t. Cᵦ is net capacity available to the modeled services at resource b. Hold it constant across the sample horizon. Any external reduction during the interval requires a separate snapshot or explicit extension to time-dependent capacity.

```text
required(b,t)  = Σ mᵢ × xᵢ(t)    for distinct services i whose path contains b
shortfall(b,t) = max(0, required(b,t) − Cᵦ)
headroom(b,t)  = Cᵦ − required(b,t)
```

1. Validate inventory, coverage, availability, freshness, units and routing observations. Output **verify** on ambiguity. A missing capacity may not be replaced by interface speed.
2. Split at every job boundary using half-open intervals [start, end). A planned stop exactly coinciding with a planned start creates no modeled overlap. Actual release must be verified separately.
3. For each interval and directed resource, count each active service once across alarms. Count the service on every actual bottleneck it uses. Summing the same flow across serial resources would double-count customer impact.
4. Report each deficit window, contributor and minimum local relief. An aggregate deficit does not identify which customer loses packets or determine actual throughput. “Fits plan” only tests the stated constraints. It cannot authorize execution.
5. For a proposed deferral, preserve duration, rebuild all boundaries and recheck all resources. In the example, the earliest **modeled** later start for C is 02:50 if B releases its 40 Mbps. Check the permitted window and a current operational snapshot before acting. If the only choices are whole jobs, a 20 Mbps gap does not imply that a 20 Mbps step is possible.

**Counterexample to simplistic approaches.** A+B = 90, A+C = 80, B+C = 70. Each pair is within 100. A+B+C = 120. An algorithm that only tests conflict pairs returns a false negative. A second scenario moves C to an independent R8, where no conflict exists even in the same city and minute. An algorithm using time and geography alone can return a false positive.

**Boundaries.** Failure independence and bandwidth are separate properties. Two routes may share physical failure risk even when capacity is adequate. See [RFC 4202 §2.3](https://www.rfc-editor.org/rfc/rfc4202.html#section-2.3) and [RFC 4090](https://www.rfc-editor.org/rfc/rfc4090.html) for related networking terminology. The model does not implement either protocol. It assumes verified surviving paths. It cannot simulate dynamic routing, best-effort cellular throughput, competing QoS policies, statistical multiplexing or live carrier behavior.

The [reference code](./capacity.ts) favors inspection over speed. With E event spans, B pools and K distinct boundaries, it checks up to O(K × B × E) span memberships plus sorting. For production, index by resource and update per-service active counts at sorted boundaries. Recompute affected pools only. Validate the optimized version against the simple evaluator before claiming a speed advantage.

**Local checks.** [32 tests](./checks.mjs) cover joint demand, disjoint routes, unit boundaries, duplicated alarms, stale or contradictory observations, overrun, authorization and acceptance. One check compares 81 schedules across 70 one-minute observations each against an independent minute-by-minute calculation. These are 5,670 synthetic comparisons. UI fixtures exercise six example states. No performance benchmark or carrier deployment was conducted.

## Engineering lessons applied

The original public GitHub search produced 157 repositories mentioning the industry track, including three matching multiple tracks. Scope included 150 archives and seven supplemented by file trees or selected metadata. Of 152 projects with usable manifests, 136 declared `rovo:agent` and 109 declared `rovo:mcp`. That is a signal about implementation choices among visible repositories. It does not measure user demand, actual entries or prize odds. The earlier deep review covered 59 files from 16 projects and 65 public images from 56. [All 157 prompts and revision links](./157-LESSONS.md) distinguish a lesson for us from a verified capability of another product.

| Study | Specific lesson | Status here |
|---|---|---|
| [The Advocate](https://github.com/PRIEST099/the-advocate/blob/8b8741a297561d074cdb8b4a5a0aa40bf0675844/apps/advocate/src/core/ports.ts) | Separate rules from platform adapters. | The model has no Forge, DOM or network dependency. |
| [DELTA](https://github.com/commit-to-Noma/DELTA/blob/0b36dcb72dacb2c3df0b940df1d500c763ee29c2/tests/hydraulicSolver.test.ts) and [RecallDrill](https://github.com/princejain756/recalldrill/tree/77eb9d34a0bdfdfec0319397463d8f8ee3d369e5) | Check a conservation property and use explicit units. | The engine counts distinct reservations and tests integer precision. |
| [Detour Check](https://github.com/djbrl/detour-check/blob/332376091d0913c798023b67a22a4d91f74ac6fb/app/test/model.test.mjs) | Demonstrate a time-bound contradiction and invalidate stale reviews. | The demo tests both the end boundary and an overrun. |
| [Machine Witness](https://github.com/lee2017-bit/machine-witness/blob/85e5e57fbdd49385acbd9bd5f1a67e576b8740da/tools/robot_bridge/nmr_core.py) | A second runtime should translate a real external signal. | Go is reserved for vendor normalization when a pilot requires it. |
| [Nightround](https://github.com/duongnq2798/nightround) and [Clockwork](https://github.com/rogerjeasy/clockwork) | Serialize dependent updates and handle partial failure. | Planned for the real review and report writes. |
| [Four Hours](https://github.com/Marc-Dvci/four-hours/blob/81e7e5fa5347ef889175fee0a56b8c291161613f/docs/images/incident-desk.png) and [Tracewright](https://github.com/vj-io/tracewright) | Prioritize the next deadline and support alternatives to a diagram. | The preview includes a named action, a timeline and a service table. |

## Which bonus to pursue

**Apps for Specialized Industries first. Teamwork Graph as the primary bonus.** A genuine graph read or ingestion is required by the [official rules](https://codegeist2026.devpost.com/rules). Show how the presence of existing linked work changes the action. A diagram of network links is insufficient. If the app only reproduces the offline fixture, it has no valid Graph claim.

**Defer a custom Rovo agent.** The user has one urgent decision with structured inputs. A chat turn slows it down. Rovo Search can help a human locate permitted context separately. If interviews show an unmet need, a later read-only capability could answer “What evidence is still missing?” from the same reviewed records. Keep calculations and decision authority outside the agent.

**Marketplace second, if ready.** The rules accept a published listing or a submitted listing with its review-ticket link. [Forge distribution guidance](https://developer.atlassian.com/platform/forge/distribute-your-apps/) says Marketplace-submitted or licensed apps cannot be shared with a regular installation link. Keep a separate unlicensed app identity for judging, built from the same revision and verified on a second tenant. Preserve working access for the judging period. A standalone website is unnecessary. [Marketplace onboarding](https://developer.atlassian.com/platform/marketplace/onboarding-hub/launch/create-your-marketplace-listing-and-link-your-forge-app/) still needs public policy, terms, support and documentation links. An accessible documentation host can supply them.

**Submission cutoff** — 22 December 2026 at noon Pacific, equivalent to **23 December at 01:30 IST**. Aim for an earlier internal freeze. Provide the Forge installation link, all setup steps and an English public YouTube demo under five minutes. The [rules](https://codegeist2026.devpost.com/rules) weight implementation, design, impact, originality and presentation equally. Show a working app with an editable input, a visible human decision, a measurable operational problem and a scenario that changes when the evidence changes. The offline prototype alone does not meet the competition requirements.

