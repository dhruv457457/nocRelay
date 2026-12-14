# How an operator would connect NOCRelay

[Product and demo](./README.md) · [Technical model](./RESEARCH.md) · [Example normalized input](./example.json)

**Design for an installable Forge app** • 14 December 2026. These are proposed implementation and administrator steps. The offline demo has no live Jira, Teamwork Graph, monitoring or identity connections. Validate tenant entitlements and actual scopes before rollout.

## 1. Install with the fewest dependencies

Start in one JSM service project. Keep its existing incident workflow, approval policy and on-call tooling. A Forge [Jira issue panel](https://developer.atlassian.com/platform/forge/manifest-reference/modules/jira-issue-panel/) displays the review on staff-facing work items. A configuration page maps the customer's fields and authorized reviewers. The current [build](./BUILD.md) uses native Forge UI Kit for both panels. Keep decisions, authorization checks and retry handling on the TypeScript backend. Use Forge KVS for settings. Use transactions or unique SQL keys for review revisions and write attempts.

**First-run design**

1. An organization administrator installs the Graph-enabled build on a test site. Atlassian requires this role for [Teamwork Graph scopes](https://developer.atlassian.com/platform/teamwork-graph/limitations-and-considerations/). Turning off Graph features after installation does not remove this requirement.
2. Choose a project and map incident, change, field work and review types, start and end, approval state, stable service ID, duty team and DGL source. Map actual field IDs. Validate access with a restricted user as well as an administrator.
3. Offer sample data and a dry-run import. Identify incomplete, duplicate, stale or unknown records by field. Require an explicit published inventory version and coverage statement per pool, class and direction. Never infer coverage from a user's search results.
4. For a test installation, let the installer approve creation of clearly marked disposable issues in a sandbox with the required links. Keep a second option to map existing issues. Prevent duplicated setup on retry. The offline preview creates nothing.
5. Open CHG-42. Reproduce the shortfall, move the proposed start, and repeat the check after B returns to primary. Review transfer must be performed by the eligible account. The judge path should work without Slack, email, a telecom provider login or a laptop-hosted API.

## 2. Bring operational records into the decision

| Source already in use | Integration choice | Required information and limits |
|---|---|---|
| Jira Service Management | Reuse incident, change, assignment and field tickets. Read current fields with Jira APIs after discovery. | Store the source key and revision, service ID, UTC start/end, approval state, owner and actual operational state. A closed Jira task alone cannot release capacity. |
| Zabbix | Configure the [native JSM integration](https://support.atlassian.com/jira-service-management-cloud/docs/integrate-with-zabbix/) for one operations team. Use a filtered [alert-to-incident rule](https://support.atlassian.com/jira/kb/automatically-create-incidents-from-alerts-in-jira-service-management-for-a-specific-team/) where appropriate. | Map event ID, circuit reference, first seen and recovery timestamp. Validate the mappings on an actual alert. Alarm recovery needs independent path verification. Avoid a second incident-creation path. |
| NetBox or an existing inventory | Start with an operator export. For automation read [NetBox circuits](https://netboxlabs.com/docs/netbox/integrations/rest-api/) through the operator’s existing inventory pipeline. | Use provider + circuit ID, or a stable external ID. [Commit rate](https://netboxlabs.com/docs/netbox/models/circuits/circuit/) is in kb/s. Confirm which contract it describes. Inventory alone cannot establish the backup guarantee or shared bottleneck. |
| JSM Assets or a customer service catalogue | Map circuit and resource objects to the same normalized schema. Use an existing supported import or an authorized export during the pilot. | Require an operator-controlled crosswalk from circuit to service, route, shared resources and service class. Do not assume a particular Assets schema or that every site has it. |
| Carrier or planning platform | Accept the validated directed path and assured capacity export that the operator already trusts. | If the topology is dynamic or traffic can be split, request the planner's scenario result. Mark an unsupported calculation for review. |
| Confluence | Map failure type and service class to a reviewed page ID, approved version, step and steward. | Check current viewer access and matching version. A new edit requires review. Never elevate an arbitrary search hit into the approved DGL. |

**Operational data journey** — An alarm identifies A. An authorized inventory snapshot maps A, B and C to R7. Use that reverse mapping to find the C and B change records even when no one linked them to the alarm. Include already active diversions plus every relevant planned window. Re-evaluate when a window, route, commitment, observation or DGL approval changes. A viewer with partial access must never see restricted identifiers, raw observations or derived customer details. Require a projection approved for that audience or return “verify coverage.”

### Minimal data contract

The [replay input](./example.json) is a normalized scenario. The adapter must verify each fact, resolve identifiers, account for all current users of the resource and convert units before invoking the evaluator.

| Normalized field | Example | Validation |
|---|---|---|
| Pool identity | R7-east-gold | Canonical shared resource, one direction, one service class. Resolve multiple carrier labels to this key. |
| Pool usableKbps | 100000 | Net assured capacity after other reservations and allowances. Exclude the represented A/B/C commitments from those deductions. |
| Service minimumKbps | 50000 | Approved backup minimum, independent of primary line speed or current traffic. |
| Service via | [R7-east-gold] | Each resource on the prequalified backup path. Verify physical independence from withdrawn links and common failure risks separately. |
| Planned event | CHG-42, service C, 02:40 to 03:10 | Normalize explicit zones to UTC, keep original zone for display and distinguish wall-clock ambiguity during DST. Check effective approval. |
| Observed event | NOC-17, A, on-backup at 02:19 | Use a source observation time. Reject clock skew and stale samples. An ETA is supplemental. |
| Coverage | complete, snapshotAt, asOf, until | The trusted server establishes completeness and age. Reject gaps in paging, unresolved event versions, stale capacity or missing relationships. The client cannot attest these in production. |

For the sample, 120 seconds is a **synthetic** maximum age. In production apply separate limits to route telemetry, inventory publication and work-item refresh. A scheduled window that has started must be replaced with observed routing data. A real adapter should keep the underlying incident and change IDs, source times, evidence references, snapshot version and actor for review.

### Where Go has a real job

Deploy a small optional read-only Go collector **inside the operator environment** only if the pilot needs one. It resolves vendor aliases against inventory, joins alarm state with actual path observations, handles duplicate and late events, and emits normalized service-to-resource snapshots. If a customer already supplies this feed, skip the collector.

Use the customer's approved import channel. A future hosted service via [Forge Remote](https://developer.atlassian.com/platform/forge/remote/) would require a separate deployment and access design. A server on a developer laptop cannot be the judging dependency. Keep Teamwork Graph records, work discussions, and email contents out of that pipeline. Keep one calculation implementation in Forge until a measured need justifies a migration.

## 3. Use the right graph for the right question

| Question | Authoritative evidence | What changes in the product |
|---|---|---|
| Who shares R7? | Verified network inventory, path observations and commitments | A, B, C are evaluated together even if the jobs have different Jira components. |
| Is another team already investigating? | Teamwork Graph work-item links, followed by a fresh Jira read | CHG-41 links to WO-8. Ask for B's release confirmation on that work. |
| Is there already a review? | CHG-42 links to OPS-91, the stored review ID, current status, exact resource, change and revision | Offer to continue the existing review. An ambiguous match requires reconciliation. |
| Who may take it? | Graph team membership plus explicit operator qualifications, on-call availability and Jira permissions | Suggest eligible responders with the fewest active accepted reviews. Resolve ties consistently. Let the eligible person accept. |
| Has capacity been released? | Verified routing state, service observation and reservation release | Recompute. Team membership, shift time, chat or a calendar entry cannot establish recovery. |

### First actual Graph call to implement

Invoke [Teamwork Graph in Forge](https://developer.atlassian.com/platform/teamwork-graph/call-the-teamwork-graph-api/) from the resolver using `api.asUser().requestTeamworkGraph`. The API is in Preview. Use the work item ARI from trusted context, not a Jira key supplied blindly by the client. The query below is an implementation sketch based on [curated queries](https://developer.atlassian.com/platform/teamwork-graph/curated-queries/). Validate in the target tenant before recording the video.

```graphql
query nocRelay_linkedWork($id: ID!, $after: String) {
  jiraWorkItemHierarchy(id: $id, first: 25, after: $after) {
    edges { node { ... on JiraWorkItem { id } } }
    pageInfo { hasNextPage endCursor }
  }
}
```

Start with `read:graph:issue:jira` for issue-only traversal. If using `atlassianTeamMembers`, include the required team and user scopes. If resolving the guide steward with `confluencePageOwners`, include page and user scopes. Check [all traversed object types](https://developer.atlassian.com/platform/teamwork-graph/scopes/). Product REST reads and writes need separate permissions.

Follow cursors with a bound and check GraphQL errors even on HTTP success. Query results are viewer-filtered. An empty response cannot prove that no other work exists. Read through the current user's permissions, never fall back to a privileged search to reveal hidden work, and keep Graph data on Atlassian. A timeout, permission mismatch or missing page leaves the current review owner accountable. Do not create a replacement task on uncertainty. The numerical warning can continue if the underlying operational snapshot is independently authorized and complete.

**Proof that Graph contributes** — In a test project, link an existing review to the same change and watch the action change from “Check for existing work” to “Continue OPS-91.” A restricted second viewer should see no private titles or task IDs. Only an explicit fresh acceptance changes responsibility. Demonstrate the actual API read on the installed app before claiming the Graph bonus.

## 4. Connect chat, meetings, files and email

These are optional organization-level integrations for finding context. Installing NOCRelay should never grant automatic access to every inbox or team. Atlassian's [connector management guide](https://support.atlassian.com/organization-administration/docs/manage-your-teamwork-graph-connectors/) distinguishes live search from synced content. The [Graph API object matrix](https://developer.atlassian.com/platform/teamwork-graph/querying-ingested-data/) describes specific supported objects and relationships. It does not promise a universal search API across all connected products.

An authorized administrator opens **Atlassian Administration → organization → Connectors → All connectors → select site → Add connector**. Follow the chosen provider's authorization steps. Start with a test organization, minimal scope, two personas and synthetic data. Check whether users must connect their accounts and recheck access after removal.

| Tool | Admin setup | How an analyst uses it |
|---|---|---|
| [Slack](https://support.atlassian.com/organization-administration/docs/connect-slack-to-teamwork-graph) | For new connections, authorize the direct Slack search connector. Confirm workspace approval and user access. | Use Rovo Search or Chat to find an accessible thread mentioning CHG-41. Record a permitted operational fact in Jira. No bulk Slack history in the app. |
| [Microsoft Teams](https://support.atlassian.com/organization-administration/docs/connect-microsoft-teams-to-teamwork-graph/) | Work with the Entra administrator. Review included conversations before indexing. Restrict to approved teams and channels and exclude DMs and private channels for the pilot. Meeting transcripts require separate policy setup. | Find a permitted discussion or enabled transcript. Test a non-member account and account for permission sync delays. |
| [Google Drive](https://support.atlassian.com/organization-administration/docs/connect-google-drive-to-teamwork-graph/) | Use Google Workspace administration to review domain-wide delegation, the supplied client ID and exact scopes. Restrict the pilot content and verify Drive ACLs. | Look up a circuit handoff document. Treat a report or unapproved copy as supplementary to the pinned DGL. |
| [Google Meet](https://support.google.com/meet/answer/12849897?hl=en) | Use a permitted transcript saved to the organizer's Drive and check its sharing. The Drive connector documents Meet transcript indexing. | Find the written record if it exists. If absent, request a signed field note on the Jira task. No meeting bot or live call capture. |
| [Gmail](https://support.atlassian.com/organization-administration/docs/connect-gmail-to-teamwork-graph/) | Google administrator authorizes the direct connector. Confirm organizational policy first. | Rovo Search only. The email body may contain an ETA. Attachments are unavailable. No Chat or agent access through this connector. |
| [Outlook Mail](https://support.atlassian.com/organization-administration/docs/connect-outlook-mail-to-teamwork-graph/) | Entra global administrator configures the direct connector and required consent. | Rovo Search only. The same email-body and attachment limitations apply. |

**Example** — A private carrier email estimates 02:50. The analyst may record an authorized “ETA 02:50, unverified” on a restricted ticket. Do not copy the email, sender, URL, customer names or private channel title into a wider report. Only approved structured observations can change the reservation. Test with a user who cannot see the underlying source. Exclude raw content from logs and shared caches.

## 5. Make the workflow safe to retry

- Give one review a durable identity per installation, canonical pool, targeted change and review purpose. Bind acceptance to an immutable revision of the schedule, capacity, paths, material observations and guide version. A repeated delivery must not create another review.
- Re-read current access, duty eligibility, expected owner and revision on the server before acceptance. Persist a conditional update. Retain prior acceptance history when inputs change, and keep a duty owner while a renewed decision is pending.
- Save an intent before a Jira or Confluence write. Store the returned work ID. On uncertain completion, reconcile by that identity before retrying. Display “draft saved, Jira update pending” until confirmed. Never declare completion on a timeout.
- Keep post-incident drafts internal until reviewed. Enforce the destination audience independently. Never automatically email, publish a customer update, change a circuit or override native approval controls.
- Test two simultaneous acceptances, duplicate deliveries, mid-review revocation, partial pagination, outages, aging evidence, and a double-click on report creation. These tests require a running integration and are separate from the local model checks.

