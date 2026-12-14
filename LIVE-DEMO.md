# NOCRelay in Jira

[Open NOCRelay](https://one-atlas-azjb.atlassian.net/jira/apps/4f3ca552-4e46-47ea-bd30-ee38cd2150b4/11df2e11-41a6-4aef-85dd-7277aa48755b) · [Open Jira Task ITO-9642](https://one-atlas-azjb.atlassian.net/browse/ITO-9642)

The Forge development site is scheduled to expire on 14 March 2027. Use the account that created the training incident. The walkthrough remembers one issue per user. Starting it from another account can create another real Jira work item if you confirm creation.

## Run a shift change with one account

On the development app, choose **Open training → Shift drill**. It runs the assignment, deadline, handover and recovery rules with a simulated clock, two fictional analysts and one duty lead.

1. Sam has one active ticket and Maya has three. Choose **Accept as Sam** → **Check first three sites** → **Offer to Maya**. Sam still owns the ticket.
2. Choose **Accept as Maya**. Three observations transfer with the incident. Choose **Check Site-4** → **Verify recovery** to generate the customer draft.
3. For exception paths, restart and choose **Skip five minutes**. The unanswered assignment escalates to Lee. In a separate run decline as Sam to reroute to Maya. Let an offer expire to see the outgoing analyst retain responsibility.

## Use My shift with two Jira accounts

**My shift** lists open work for the signed-in analyst and incoming offers. Each page checks up to six candidate issues against Jira as the viewer. A missing permission or stale assignment suppresses the card. Check the timestamp and shift note before confirming an action. Open the issue link to investigate. Refresh after the worker changes the assignee.

For an existing configured project use two on-duty, qualified analysts with Jira browse and edit access. The incoming analyst must also be assignable. Both accounts need access to this development installation.

For the isolated R7 example, the project admin who created and still owns the accepted incident can use **Open training → Recorded incident → Two-person handover setup → Check available analysts**. This lists candidates from the first 50 Jira results. Select an authorized test partner to add them to this ticket's training roster for 24 hours. Transfer back before the roster expires. If the second account still owns the ticket after expiry, the project admin can reassign it in Jira.

- Outgoing analyst opens the Jira issue → **NOCRelay ownership** → **Open investigation** → **Handover**, adds a note and offers the transfer.
- Incoming analyst opens **My shift**, reviews the remaining checks and chooses **Accept handover** or **Decline handover**, then confirms. The outgoing owner can withdraw while waiting.
- Refresh both views and confirm the Jira assignee. Changed evidence cancels a pending offer. A stale response must be refreshed. A rejected or expired offer retains the existing owner.

## Give a two-minute demo

Open **Open training → Recorded incident**. Choose **Replay recorded steps**, then **Next**. **Exit replay** returns to the current state.

| Scene | What to point out |
|---|---|
| Intake | Five synthetic events point to router R7, covering four sites and two potentially affected organizations. The Go sample keeps CPE-5 separate and leaves the unmapped EV-6 for review. The demo imports only R7. |
| Ownership | The work item was created with the signed-in analyst assigned. The worker observed the existing owner. The analyst explicitly accepted responsibility. Assignment and acknowledgement are separate events. |
| Partial restoration | Monitoring reports the upstream path is back. The first three simulated probes pass. Site-4 still has no evidence, so the live app disabled **Verify recovery**. |
| Final check | Site-4 returns a successful probe. The analyst reviews all four sites and verifies recovery. The cause stays unconfirmed. |
| Reporting | Exit replay. Review the handover, customer draft and **View incident timeline**. Open the ticket, choose **NOCRelay ownership** → **Open investigation** → **Reports** to see the internal report and separate customer text. The email is never sent by the demo. |

**Closing line**  
“The router came back before we knew every site was working. NOCRelay showed exactly which site was missing, who owned that check, and what we could safely tell customers.”

## Live observations on 14 December 2026

The IT Operations demo project offered a Task for this walkthrough. The app used High priority for the P1 example. It created one labelled synthetic ticket and persisted its investigation in Forge. The initial assignment observation came 2.849 seconds after intake. Acceptance came 24.159 seconds after intake during the guided interaction. These are observations from one run, not a performance benchmark.

| UTC | Event |
|---|---|
| 13:17:23 | Existing Jira owner observed |
| 13:17:44 | Responsibility accepted |
| 13:17:51 | First three sites checked |
| 13:18:01 | Fourth site checked |
| 13:18:09 | Recovery verified and reporting reviewed |

**After 60 minutes** the demo treats observations as expired. My shift says **Recheck** for expired restored observations and shows when recovery was previously verified. To renew the checks on the same Jira ticket, open **Training → Recorded incident** and run the three simulated checks, then **Check Site-4** and **Verify recovery**. The recorded replay remains available. Verification inside the app does not transition the Jira work item to Done.

## Scope of the deployment

- The live path used a synthetic network snapshot, one account, a real Jira work item, Forge storage, acknowledgements, simulated checks and in-app reports. The network engine runs locally for this scenario.
- Confluence is connected. The live run did not create a Confluence page. Guide retrieval, two-person handover, Rovo reads, draft creation and permission cases were exercised against local substitutes. Real telemetry, chat sources and Teamwork Graph responses remain unverified.
- This demonstration leaves project-wide routing alone. For a pilot, map a real incident type and roster in [project settings](./forge/README.md). No Marketplace listing or production installation was made.
- Reproduce the broader offline journey with `npm.cmd run verify` in the configured `forge` directory. [Build guide](./BUILD.md) · [Offline example report](./SAMPLE-INCIDENT.md)

## Verify the current release in the development site

1. Open My shift and select `ITO-9642`. If the old recovery evidence is expired, confirm **Recheck**, the previous verification time and the neutral, disabled **Verify recovery** button before recording any new checks. Open **Training → Recorded incident → Replay recorded steps** and advance to **3 of 4 sites meet recovery checks · Verify Site-4**. The replay shows the evidence as of that step. Use **Shift drill** to exercise timeout and alternate ownership paths without changing Jira.
2. In a test project with two authorized analysts, validate the routing fields and priority map before enabling rotation. Create a test incident, let one analyst decline, then record a completed check. Offer transfer from that issue and accept in the second analyst's **My shift**. Confirm Jira's assignee and the next outstanding check.
3. Use a dedicated [Confluence test space](https://support.atlassian.com/confluence-cloud/docs/create-a-space/) where the test analyst can view and create pages. On ITO-9642, open **Training → Recorded incident → Test Confluence report space**. Enter the numeric page ID from a published page in that space, then choose **Use this space**. The original training-ticket creator must own the incident and have Jira project-admin access. The setting applies only to this training ticket. Finish and verify recovery, then open **My shift → R7 → Reports → Review Confluence draft**. Review the destination and report, save the draft, and open its link. Inspect the separate customer draft in Jira. Check guide revision handling on a separately configured test incident.
4. Open **Related work → Refresh context**. **Teamwork Graph and Jira links** confirms the Graph response passed validation. **Jira links only · Teamwork Graph unavailable** means the fallback ran. If it falls back, check the development Forge logs for the failure category. Open **Ask NOCRelay** and confirm the selected agent is **NOCRelay**. Ask “For ITO-9642, which sites were verified, and is the cause confirmed? Cite the incident evidence.” A reply from the general Rovo sidebar about the deployment version does not exercise the incident brief.
5. In a signed-feed test project, generate a key and send a small normalized Go correlation result with the current observation time. Confirm **Preview latest signed feed** updates without creating a Jira ticket. Repeat the request, then rotate the key and verify the old signer is rejected. The field and recovery workflow can use the same preview after the project administrator selects **Confirm Jira issue creation**.

The live telemetry rejection checks passed on v2.10.0. The endpoint returned **403** for unsigned JSON, **400** for unsupported media type and **413** above the body limit. The test removed its temporary trigger URL. The signed delivery and key rotation steps above remain open.

Local Playwright first-content results use a local bridge fixture. Record actual Jira first content, related work and acknowledgement latencies separately over multiple cold and warm runs.
