# NOCRelay · Forge app

[Live Jira walkthrough](../LIVE-DEMO.md) · [Build status and walkthrough](../BUILD.md) · [Example report](../SAMPLE-INCIDENT.md)

Existing Jira Service Management incidents enter through Jira created and updated events. The app uses a native issue panel and a native project settings page. It does not create external webhooks or run a separate server.

## Local run

Run `npm.cmd run test:ui` for the Playwright smoke test. It uses a local Forge bridge fixture and an isolated browser session. On Windows it uses installed Microsoft Edge by default. Set `NOCRELAY_TEST_BROWSER=chrome` to use installed Chrome. The fixture exercises desktop light mode, a 390 px dark-mode view, keyboard focus, partial and final recovery, the report and the Rovo entry point. Live Jira rendering requires a separate signed-in check.

Use Node 22.17 or newer in the 22.x line, npm and Go 1.23+. Run from this folder. The project-local Atlassian command avoids a collision with the Foundry executable named forge.

```powershell
npm.cmd ci --ignore-scripts --no-audit --no-fund
npm.cmd run demo
npm.cmd run verify
npm.cmd run forge -- --version
```

The storage check uses Node 22 SQLite with a dialect adapter. The pipeline uses the sibling Go project and simulated Jira writes. Build compiles TypeScript and validates the manifest offline. Test replays a synthetic alarm through the same engine with in-memory Jira and persistence substitutes. No site or credentials are required for the replay. A local build cannot verify tenant permissions, SQL provisioning, trigger delivery or UI rendering in Jira.

## Connect only to an authorized development site

1. The replay uses an install with lifecycle scripts disabled. Before interactive Forge login on Windows, run `npm.cmd rebuild keytar --ignore-scripts=false` in this directory so the CLI can use Windows Credential Manager. Sign in locally with the Atlassian account that owns the app. Follow [Forge setup](https://developer.atlassian.com/platform/forge/getting-started/) for CLI authentication. Keep API tokens out of chat, source files and Git.
2. This checkout already contains the registered NOCRelay app ID. For the existing app, skip registration. In an independent copy only, run `npm.cmd run forge -- register` once to get a separate app ID. Use a test project with assignable users and an administrator able to install apps and grant app scopes.
3. Run authenticated lint before deployment. Select only the authorized Jira development site when prompted.

```powershell
npm.cmd run forge -- login
npm.cmd run forge -- lint
npm.cmd run forge -- deploy -e development
# Only for the first installation on a new development site
npm.cmd run forge -- install -e development -p Jira
```

4. Install in Jira first. For guide retrieval and report drafts, connect Confluence on the same development site using [Forge app compatibility](https://developer.atlassian.com/platform/forge/app-compatibility/). Give the app access to browse, edit and assign test incidents, view the mapped fields and find assignable users. Enable assignee and priority editing on the test issue type. Use Jira project settings → NOCRelay routing. The form is an administrator JSON editor. Enter real project-specific issue type and priority IDs, custom field keys, duty lead and agent account IDs. Use UTC start/end timestamps and explicit skill names. Refresh shifts before they expire. Only the configured issue type is routed. The synthetic preview checks the mapping shape. Enter an existing issue key for a read-only check of the configured fields in this project. Preview does not test assignment or create permissions.
5. Use three text or single-select fields. For a sample test incident, enter equipment OLT-07, skill transport and severity MAJOR. CRITICAL, MAJOR and MINOR map to the configured P0, P1 and P2 Jira priority IDs. This is a severity mapping for the first module. Customer impact scoring requires inventory in a later module.
6. Save and enable only with test data. Create or update a test incident or open an older one and choose Start routing with Jira assign permission. In NOCRelay ownership, refresh after the worker runs. The current assignee can accept or decline. Check the native Jira assignee and priority after routing. A decline tries another eligible person. Expiry or no qualified cover routes to the duty lead. Existing assignments are preserved on intake with a new acknowledgement deadline. A human reassignment takes precedence when observed.
7. Use Jira notifications or configure a JSM rule to alert the duty lead on assignment. This module assigns in Jira, it does not send pages, email or Slack messages. Unmapped issues show manual review in the panel. To stop the test installation, uninstall the development app from the test site.

## Operations and tradeoffs

### Signed monitoring feed

Set **Signed feed source** in the project routing form to the exact `Source` name the Go correlator emits. Save the routing settings and open **Import alarms → Signed feed setup**. Generate the project key and copy it once to the monitoring sender's secret store. **Disconnect feed** revokes the key. **Rotate signing key** replaces it immediately.

The sender supplies `NOCRELAY_FEED_URL`, `NOCRELAY_FEED_PROJECT` and `NOCRELAY_FEED_KEY` as process environment values and runs `node scripts/send-feed.cjs <correlated-result.json>`. The payload is the same JSON the Go CLI produces. Keep snapshots below 160 KB and use a UTC observation time within the project's freshness window. The sender authenticates the project, millisecond timestamp and exact body. Keep the signer clock within two minutes of Jira. The URL is specific to the installation and environment.

In **Import alarms → Preview latest signed feed**, confirm the snapshot time and proposed incidents before creating a Jira issue. Old or repeated submissions cannot replace a newer preview. A signed new alarm can trigger a recurrence recommendation even while the corresponding candidate awaits Jira import. Feed observations expire after 48 hours. The service never treats silence or an empty batch as independent proof of recovery.

- KVS stores one roster and mapping per project. Forge SQL stores an issue snapshot, absolute deadline, revision and the most recent 50 state changes together. Counts cover tracked open assignments in that project only. Available agents must be inside their configured shift, have the skill and pass Jira's assignability check. Ties use account ID for deterministic ordering.
- Two managed queues invoke one worker with per-issue concurrency limits. Pending routing is persisted before the Jira write. A retry checks the current owner first. Conditional SQL writes reject competing responses. SQL and Jira cannot share one transaction. An external edit in the gap between the final read and update is a residual race. Review action history during the pilot.
- The scheduled sweep checks up to 100 due rows every five minutes. It also initializes SQL. Delayed checks use at most 15 minutes per hop. Queue delays are approximate. Do not treat this as guaranteed paging. Monitor Forge errors, especially persistent permissions or deleted issues.
- Routing is opt-in by project. No external monitoring credentials are needed. Preserve Jira's native SLA policies and notifications. A changed ticket scope or reopen archives the previous SQL snapshot. Configure a retention and deletion policy before production.

## Optional investigation settings

Add these keys inside the project JSON. Replace fixture IDs and remove any unavailable integrations. The checklist references are maintained by the administrator and must correspond to the specified version of the approved page. The app never executes a guide or a rollback.

```json
{
  "freshMinutes": 15,
  "stabilityMinutes": 3,
  "changeType": "10007",
  "changeTime": "customfield_10104",
  "rollbackField": "customfield_10105",
  "reportSpace": "77",
  "guide": {
    "skill": "transport",
    "pageId": "223",
    "version": 3,
    "stepIds": ["D1", "D2"]
  }
}
```

- Use a change implementation datetime field and a plain text rollback field. A link and time overlap provide leads. An analyst records the cause separately. Search uses the [Jira issue search API](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issue-search/) with the current user's access. It samples up to 30 closed records and checks up to three changes for other linked incidents.
- Keep the existing `guide` as a default or configure `guides` in the routing form. A rule can match a skill, equipment and symptom. The most specific match wins. Equal matches require configuration review. The reader needs Confluence access to the configured page and exact approved version. Pass, fail, skipped and blocked outcomes require an evidence reference.
- The Guide improvement panel samples recent incidents visible to the project administrator. It shows denominators, step outcomes and Jira references for repeated trouble by version and equipment. **Review proposal** prepares a revision suggestion. After review, create a separate Confluence draft in the guide's space. A version check and a saved claim protect the approved guide and prevent duplicate proposals.
- If a Confluence report or guide proposal times out, find the uniquely named draft in Confluence and enter its page ID in NOCRelay. The app verifies its title, space and author before linking it. A recovered page may have been published separately by its author. Requests created before this recovery flow have no unique marker and require manual reconciliation.
- For linked specialist task creation, configure `fieldRequest.issueType` and `fieldRequest.linkType`. Choose a separate work type from the monitored incident type, then review the new task in the investigation workspace. An uncertain create keeps recovery blocked until the labelled task and its link are reconciled.
- Add Slack and Teams channel links in the Evidence tab. The app stores links, with access to message bodies controlled by the source platform. Teamwork Graph and Rovo connectors require their own tenant configuration.
- For imported incidents, optionally set `monitorMinutes` to watch after verified closure. The existing Forge reconciliation schedule looks for newer imported events from the same source and equipment. A match recommends reopening for review. No matching import leaves the outcome inconclusive. This job does not independently probe devices.
- A stability value of zero requires one fresh result per site. A positive value requires observations spanning at least that many minutes. Failures reset that site's interval. It cannot exceed the freshness window.
- Only roster members or the duty lead with Jira edit rights can open investigations. An existing owner outside that list can acknowledge an assignment. Add them to the authorized roster for evidence capture. Evidence references and notes are shared with the incident team. Avoid private transcripts, secrets and customer identifiers. The Confluence space must be approved for that audience. Saving the draft requires a reviewed body and a live write as the user.
- The app stores the latest 50 workflow changes and up to 150 investigation entries in a versioned SQL record. Archive history is stored separately upon scope reset. There is no archive browser or automatic deletion job yet. A long or very large incident can hit write limits. Confluence draft uncertainty requires checking Confluence directly before taking further action.
- The sample CLI commands require an authorized development site and registration. Confirm the Graph installation permissions and the Jira and Confluence connections before running a tenant test. Use [Atlassian's Graph limitations](https://developer.atlassian.com/platform/teamwork-graph/limitations-and-considerations/) to plan the admin handoff.

