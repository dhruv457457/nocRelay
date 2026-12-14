# NOCRelay

[Live Jira demo](./LIVE-DEMO.md) · [Build and walkthrough](./BUILD.md) · [Example shift handover and incident report](./SAMPLE-INCIDENT.md)

NOCRelay routes existing telecom incidents inside Jira, records who accepted responsibility, and keeps each site's recovery evidence with the ticket through handover and reporting.

[Module 1 · Forge intake and ownership](./forge/README.md) · [Module 2 · Go network correlation](./network/README.md)

The Forge development app is installed on a dedicated Jira and Confluence demo site. The Jira walkthrough uses a saved synthetic fixture from the local Go engine.

**[Current product plan · End-to-end NOC Copilot](./PRODUCT-PLAN.md)** — The capacity rehearsal below is now an advanced use case.
## Optional offline capacity rehearsal

**Backup capacity reviews for telecom change teams in Jira Service Management.** Working name and product proposal • 14 December 2026

[Try the offline replay](./NOCRelay.html) · [Installation and integration design](./INTEGRATIONS.md) · [Research and competitive decisions](./RESEARCH.md) · [157 project lessons](./157-LESSONS.md)

**Try this first.** Open the [guided demo](./NOCRelay.html). Choose **Capacity** for the shortage, **Reschedule** to move the slider from 02:49 to 02:50 and **Overrun** to see why the new slot still needs a field check. **Show state** explores exceptions. The [demo guide](./DEMO.md) covers all ten chapters and 29 alternate cases.

**Status** — The local replay runs a TypeScript capacity calculation and a handoff rule with synthetic inputs. The Jira records, Graph responses, names, network and times are fictional. The Forge source and local verification scripts are included. The capacity exercise remains local. The app has no Marketplace listing. No customer data, network access or external service is required for this replay.

### The 40-second pitch

> Two teams have permission to do maintenance tonight. Each job fits on the backup network. Then an unrelated circuit fails. At 02:30 the night shift hands over. Ten minutes later, three customers could need 120 megabits per second on a link that can deliver only 100.
>
> NOCRelay puts that ten-minute conflict on the Jira change itself. It shows which commitments compete, who can delay the second job and what evidence would let it start. The next shift accepts the review. When the first job runs late, the second team sees why it still needs to wait.
>
> The question for a network operator is simple. **Which promise are we about to break, and who can still prevent it?**

### The buyer and the first use case

Start with a managed WAN provider or regional ISP selling business circuits with explicit backup minimums. The NOC lead owns the pilot. The shift analyst checks the evidence. A change manager can move the window. A field engineer confirms the route. The initial buyer needs overlapping maintenance and reliable service-to-path records. A provider selling best-effort mobile backup with no stated reserve is a poor fit for this numerical check.

The working name comes from the original NOCRelay proposal. It still describes the responsibility passing from one shift to another if the number of sites or the cause of a fault changes. Use the descriptive subtitle on Marketplace. Brand availability needs separate clearance.

## The decision on CHG-42

On 17 December, circuit A fails over before 02:20 UTC. Service remains available. The NOC receives an incident while two approved jobs on different primary circuits are about to start. A, B and C use the same eastbound backup resource R7 in the same service class.

| Reservation | Assured minimum | When R7 is needed |
|---|---:|---|
| A · NOC-17 | 50 Mbps | Already on backup. Keep it counted until verified off. |
| B · CHG-41 | 40 Mbps | Planned 02:25–02:50 |
| C · CHG-42 | 30 Mbps | Planned 02:40–03:10 |

R7 has **100 Mbps usable after unrelated commitments and engineering allowances**. Without the outage, both jobs together require 70. During the outage A+B requires 90 and A+C requires 80. All three require 120 for the ten minutes from 02:40 to 02:50. All three pairs fit. A pairwise collision rule can miss the problem.

| Operator question | Decision |
|---|---|
| Is any customer down now? | The example establishes no current loss. All three minima cannot be met simultaneously in the overlap. Actual loss or which customer would suffer requires more evidence. |
| What changes the outcome? | Seek a ten-minute delay of CHG-42, preserving its 30-minute duration. Confirm the revised end at 03:20 is permitted and check every affected resource again. |
| Who needs to act? | Maya owns the review through handoff until Sam explicitly accepts the current plan. Ask the change manager for a decision by 02:35. The five-minute lead is a demo policy. |
| Does 02:50 mean go? | A carrier ETA or scheduled end releases nothing. Verify B is back on primary. If B is still on R7, C would still create a shortfall. If B is confirmed off R7, A+C needs 80. |
| What if the record is stale? | Display the last observation time and ask for a new reading. A prior clear assessment must expire. |

**The executive summary is one sentence.** “Request a delay on CHG-42 by 02:35 because backup demand exceeds R7 by 20 Mbps from 02:40 to 02:50. Recheck service B before starting.”

## What to build on Forge

1. **Open the existing incident or change.** A Jira issue panel shows the first conflicting interval, minimum relief required and action deadline. Preserve native JSM incident ownership and paging. A timeline and table let the analyst inspect the result.
2. **Identify the competing work.** Normalize the equipment alarms, map services to backup resources and find work by resource and time. Gather all jobs on the shared resource, including incidents with no direct Jira link. Treat geography as a way to orient the user.
3. **Follow the existing response.** Use the Teamwork Graph API to traverse linked work from both changes. CHG-41 leads to WO-8, the field verification task. CHG-42 leads to OPS-91, an existing review. Refresh the records in Jira. Ask Sam to accept OPS-91 if eligible. Limited visibility keeps the current owner in place and requires manual verification.
4. **Test a later start.** Recompute the entire interval using the proposed times and the same capacity assumptions. The analyst can request deferral. A human change authority must approve it.
5. **Verify and document.** Show the approved Confluence diagnostic guide (DGL), its version, the precise check required, and links to similar reviewed incidents. Generate the shift note and internal report from recorded facts. The analyst approves any customer communication separately.

### Keep the original NOC goals focused

| Original problem | First release decision |
|---|---|
| Idle tickets | Preserve current responsibility until acceptance. Escalate outstanding reviews through the duty route. |
| Related faults | Count one reservation per affected service per resource. Keep all source alarm IDs visible to authorized users. |
| Poor prioritization | Order by missed or nearest decision deadline, contracted class, then magnitude of shortfall. Show current outage separately. |
| Missing DGLs | Configure the approved guide per service class and failure type. Link to its owner when the guide changes or cannot be verified. |
| Investigation | Ask one answerable question, such as “Has B stopped using R7?” Offer comparable cases by resource and event type. |
| Manual reports and email | Derive a private draft and a separate customer-safe draft from structured fields. Require review. |
| Handover and escalation | Keep the original clock running across a shift. Record who accepted which revision and when. |

### Example guide excerpt and outputs

**Synthetic guide DGL-07, v3 • Verify release of a shared backup.** Confirm the service and direction against inventory. Check a fresh routing observation showing B on its primary and a successful service check after the cutback. Confirm the R7 reservation was released. If the signals disagree, keep the review open and request field verification. The real operator supplies and approves its own procedure.

**Private draft for the incoming shift** — “Maya → Sam, acceptance pending on OPS-91. CHG-42 needs a decision by 02:35 UTC. R7 would be 20 Mbps short. CHG-41’s field check WO-8 is pending. Request 02:50–03:20 and repeat DGL-07 v3 before starting.”

**Customer draft after an approved deferral** — “We’ve postponed the scheduled maintenance while we verify backup capacity. We’ll confirm the revised window before work begins.” Use only if the change authority has actually deferred the work. No customer names, carrier details or private correspondence belong in shared drafts.

## Demo plan

Use the [four-minute recording plan, narration and state checklist](./DEMO.md). The recording should show the working Forge app. The local rehearsal supplies the story and the interactive capacity calculation. Every chapter is individually selectable. The responses from external systems and any write actions are simulated.

### Build order

**P0** — A real installable Forge issue panel, editable synthetic import, the pure TypeScript engine, a real Teamwork Graph read, linked review acceptance with authorization and concurrency checks, a DGL link and an internal draft. Prove installation on a second site first. Include an explicit sample mode with no corporate credentials.

**P1** — One customer-style source path through JSM alerts and an inventory export. Add approved Confluence report creation, changed-input invalidation, and operational escalation. Try a read-only pilot.

**P2** — Operator-side Go collector if the pilot needs it, a live lab, additional adapters and optional conversational help. Pursue Marketplace review only once the judge install and support material are ready.

### What to measure in a pilot

Run in observation mode. Ask operators to label historical changes with known backup mappings, including jobs that safely overlapped. Compare against a calendar-only check and the team’s actual process. Track missed confirmed conflicts, false alarms per reviewed change, share of cases with sufficient inventory, time from first warning to accepted review, and decisions made before the requested cutoff. Record unknowns separately. Do not convert synthetic results into downtime or cost savings.

## Local verification

Open **NOCRelay.html** directly in a modern browser. Use **Capacity replay** to switch from the guided demo to the calculator. Try limited access, then accept the review. Each scenario reconstructs a separate example with initial ownership reset. No writes leave the page. The six calculator scenarios run the same [model](./capacity.ts) on [synthetic inputs](./example.json). The [chapter data](./chapters.json) supplies the separate guided demo.

```powershell
node --experimental-strip-types --test checks.mjs
node forge/node_modules/typescript/bin/tsc --noEmit --skipLibCheck --strict --target es2022 --module esnext --allowImportingTsExtensions capacity.ts
node build.mjs
```

The last command regenerates the standalone preview from [its template](./view.html.in), the input and the model. It is a local demo. The Jira issue panel uses the same calculation in Forge UI Kit.


