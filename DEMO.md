# NOCRelay demo guide

[Open the guided demo](./NOCRelay.html) · [Read the pitch](./README.md) · [Integration plan](./INTEGRATIONS.md)

**Opening line** — “All three services are online. Can the next crew safely start work?”

The four-minute plan below uses a fictional network. The elapsed video times are targets. The UTC clock jumps between operational events. Select any chapter to load its starting example. **Show state** opens a variation. **Return to main story** restores the chapter. **Capacity replay** opens the separate calculator with six scenarios.

The calculator runs locally, as does the acceptance rule. Jira, Confluence, user identity, field observations, Graph relationships and side effects are simulated. Some alternate states are explanatory cards. They specify expected handling for the build. Chapter navigation can jump past actions for rehearsal. A production app must authorize every change on the server.

## Recording plan

| Elapsed | Component and actor | Show on screen | Action |
|---|---|---|---|
| 0:00–0:12 | **Setup** · Project settings<br>NOC admin · 02:15 UTC | Point to the three mappings and the usable 100 Mbps limit. In a finished app, start on CHG-42 and show this settings view as a short inset. | Validate sample |
| 0:12–0:30 | **Alarm intake** · JSM incident · NOC-17<br>Maya · NOC · 02:20 UTC | Point to the two source IDs, the single 50 Mbps reservation and Maya’s existing incident. The count stays at one. | Check the next changes |
| 0:30–1:00 | **Capacity** · Jira change · CHG-42<br>Maya · NOC · 02:20 UTC | Trace the three rows against the limit. Point out the ten-minute interval and the 20 Mbps shortfall. A service guarantee at risk is different from an observed loss. | Find linked work |
| 1:00–1:25 | **Linked work** · Teamwork Graph · Simulated<br>Maya · NOC · 02:22 UTC | Follow WO-8 to the field team and OPS-91 to the current owner. The historical case is context. DGL-07 v3 defines the check. | Compare start times |
| 1:25–1:55 | **Reschedule** · Change preview · CHG-42<br>Maya · NOC · 02:24 UTC | Leave the slider at nine minutes for a beat. One minute of conflict remains and the button is disabled. Move to ten minutes. The preview now assumes B leaves as scheduled. | Request deferral |
| 1:55–2:20 | **Shift handoff** · Review · OPS-91<br>Sam · Incoming analyst · 02:30 UTC | Show the active owner and the unchanged decision deadline of 02:35. Accept the review. Sam takes the review while Maya’s team keeps the original incident. | Accept as Sam |
| 2:20–2:45 | **Overrun** · Field update · WO-8<br>Sam · NOC · 02:50 UTC | Show the time jump. The change manager has already deferred the original start in this example. Point to B’s active reservation and the renewed 20 Mbps shortfall. | Request a release check |
| 2:45–3:10 | **Verify release** · Guide · DGL-07 v3<br>Field engineer · 02:55 UTC | Tick routing and health. Pause on 2 of 3 with the action disabled. Check the ledger last. The three samples are within the fictional 120-second freshness limit. | Record evidence |
| 3:10–3:35 | **Approval** · Change authority · CHG-42<br>Change manager · 02:55 UTC | Confirm A and C require 80 Mbps, leaving 20 Mbps free. Point at the revised 02:55–03:25 slot before approving as the manager. | Approve revised slot |
| 3:35–4:00 | **Report** · Confluence draft · OPS-91<br>Sam · NOC · 03:30 UTC | Compare the completed review with the open incident. Edit the private note, save it in memory and finish on NOC-17. For questions, select Customer preview to compare audiences. | Save draft locally |

## Voiceover

**0:00–0:12 · Setup**  
Two crews have maintenance approval. Their primary circuits are different. The backup beneath them is the same.

**0:12–0:30 · Alarm intake**  
The second notification belongs to the same service. Counting it twice would invent an outage. The real risk is in two upcoming changes.

**0:30–1:00 · Capacity**  
Every pair fits. From 02:40 to 02:50 all three need 120 Mbps on a 100 Mbps resource. We can prove a shortfall without claiming a particular customer is down.

**1:00–1:25 · Linked work**  
The network inventory found the competing work. Jira relationships now show who can verify release and where the decision already lives.

**1:25–1:55 · Reschedule**  
Move the start from 02:49 to 02:50. The last minute of overlap disappears. We can propose a slot, but we still need to verify that B leaves R7.

**1:55–2:20 · Shift handoff**  
The shift changes, but the deadline stays fixed. Maya remains responsible until Sam accepts this exact version.

**2:20–2:45 · Overrun**  
The calendar says the earlier work ended. The observation says B is still on backup. Starting C now would recreate the shortage.

**2:45–3:10 · Verify release**  
Confirm the route, the end-to-end check and the released reservation. A green interface alone cannot answer all three questions.

**3:10–3:35 · Approval**  
The engineer verifies the evidence. The change manager decides whether to proceed. No button here operates a network device.

**3:35–4:00 · Report**  
The report separates this completed change review from the ongoing outage. The next shift sees exactly what is still open.

**Close** — “The backup can carry the revised plan. One incident is still open, and the next shift knows who owns it.”

## The other 29 states

Use these for questions or tests. Keep the recording focused on the one connected story. If time permits, show the changed observation at approval to demonstrate that a new fact can revoke an earlier result.

| Chapter | Show state | Expected response |
|---|---|---|
| Setup | No inventory | Load a verified inventory before calculating. A missing export does not mean zero demand. |
| Setup | Unmapped circuit | C has no canonical backup ID. Map the carrier and circuit together. |
| Setup | Best effort | R7 has no assured rate. Ask the capacity planner to verify the service class. |
| Alarm intake | No active fault | With only B and C scheduled, peak commitments reach 70 Mbps. |
| Alarm intake | Unmapped alarm | The circuit identity is missing. Route to manual triage. Do not merge by region. |
| Alarm intake | Late event | An older event arrived after a newer observation. Preserve the history and reconcile source order. |
| Capacity | Only CHG-42 | Remove the earlier job. A and C require 80 Mbps. |
| Capacity | Independent route | Move C to R8. R7 peaks at 90 Mbps, and C needs 30 Mbps on R8. |
| Capacity | Stale inventory | The capacity snapshot is out of date. Refresh it before giving advice. |
| Linked work | Limited access | Some linked work is unavailable. Retain the duty owner and request manual verification. Do not infer there is no review. |
| Linked work | No visible review | Reconcile the internal review ID and current Jira records before requesting a new review. |
| Linked work | Multiple reviews | Two open records claim the same review. Reconcile them with the duty lead before transfer. |
| Reschedule | Window too short | The approved end is fixed at 03:10. Obtain a new window for the full 30 minutes. |
| Reschedule | Concurrent edit | Another user changed the duration. Refresh the plan and invalidate the old request. |
| Shift handoff | Declined | Maya remains responsible. Page the next qualified responder and record the decline. |
| Shift handoff | No qualified cover | Keep Maya as owner and escalate to the duty lead before the original cutoff. |
| Shift handoff | Revision changed | The accepted scope is out of date. Keep an accountable owner and request renewed acceptance. |
| Shift handoff | Deadline missed | Escalate the unacknowledged decision. Do not begin CHG-42 on the prior plan. |
| Overrun | Field ETA only | A private message is an estimate. Request a current observation from the authorized field task. |
| Overrun | Evidence expired | The latest routing record is five minutes old. The demo limit is two minutes. Keep the change on hold. |
| Verify release | Guide changed | The approved guide is v3 but the page is now v4. Ask its steward to confirm the new procedure. |
| Verify release | Conflicting signals | B is reachable on primary, but its reservation is still active. Keep the hold and reconcile the ledger. |
| Verify release | Guide unavailable | The authorized guide could not be retrieved. Request a manual verification from the procedure owner. |
| Approval | Approval denied | Record the reason, keep the change deferred and ask for another slot. |
| Approval | Observation changed | B returned to R7 after verification. The old decision expires. Repeat the capacity and release checks. |
| Approval | Permission denied | Only the designated change authority may approve the new slot. Leave it pending. |
| Report | Partial save | The Jira decision is recorded. Confluence has not acknowledged the draft. Reconcile its page ID before retrying. |
| Report | Customer preview | Maintenance is complete. We are continuing to monitor service. This draft excludes private team and infrastructure details. No message was sent. |
| Report | Missing final check | The work window ended with no return observation for C. Keep both reviews open and request verification. |

## Before recording a submission

- Install on a fresh test site. Use the [Codegeist rules](https://codegeist2026.devpost.com/rules) to check eligibility, the installation link, access instructions and the public video requirements. The proposed four-minute cut leaves room within the five-minute limit.
- Capture the real change issue, an actual authorized Graph traversal, a second account accepting the review, the change authority’s decision, and a reviewable Confluence page. Use synthetic telemetry and identify it on screen.
- Demonstrate one action refused because evidence is incomplete. Confirm the change stays deferred and the original owner or escalation route is visible when data is unavailable.
- Show loading, an empty result and a recoverable API error in the actual Forge panel during testing. Preserve the last reviewed revision, expire stale results and reconcile partial writes before retrying. These live integration cases still need implementation.
- Do not use competitor footage or mock integrations as evidence of NOCRelay running on Forge.
