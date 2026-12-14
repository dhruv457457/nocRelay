# NOCRelay · R7 incident replay

Synthetic incident NOC-7 · 14 December 2026 · UTC

This output uses the compiled Forge handlers and a scripted clock. Jira, SQL, Graph, queues and Confluence run as local test doubles. All timings are illustrative.

## Alarm intake

5 alarms grouped under R7 · 4 potential sites · P1. The unrelated CPE-5 incident remains separate. The unmapped alarm goes to review.

## Shift handover

    NOC-7 · R7
    Owner · alex
    3 of 4 sites meet recovery checks
    Cause · Unresolved · The firmware change followed the first symptom. Awaiting transport team analysis.
    Next action · Verify Site-4
    Outgoing analyst · Verify the fourth site
    2026-12-14T02:23:36.000Z · Site-2 · restored at 2026-12-14T02:23:36.000Z [Field check Site-2]
    2026-12-14T02:23:51.000Z · Site-3 · restored at 2026-12-14T02:23:51.000Z [Field check Site-3]
    2026-12-14T02:23:56.000Z · Transfer requested · Verify the fourth site

## Customer email before the last check

**Service update · Investigation in progress**

Our team is investigating the service interruption. We will provide another update once we have verified service status.

## Internal draft after the last check

    NOC-7 · Internal incident review
    Ownership · accepted
    Equipment · R7
    Scope · Site-1, Site-2, Site-3, Site-4
    Recovery · Verified at 2026-12-14T02:24:39.000Z
    Cause · Unresolved · The firmware change followed the first symptom. Awaiting transport team analysis.
    Verification policy · latest check within 15 min · one fresh observation per site
    Next action · Review follow-up monitoring
    First assignment observed after intake · 2000 ms
    First acceptance after intake · 36000 ms
    Incident timeline (UTC)
    2026-12-14T02:21:02.000Z · assigning · alex · P1 · MAJOR · transport
    2026-12-14T02:21:02.000Z · waiting · alex · P1 · MAJOR · transport
    2026-12-14T02:21:36.000Z · accepted · alex · Acknowledged
    2026-12-14T02:21:36.000Z · alex · Confirmed scope from 2026-12-14T02:20:00.000Z · Site-1, Site-2, Site-3, Site-4
    2026-12-14T02:21:56.000Z · alex · Guide v3 · D1 failed [OBS-2]
    2026-12-14T02:22:21.000Z · alex · Guide v3 · D1 failed [OBS-3]
    2026-12-14T02:22:21.000Z · alex · Repeated failed check · ask the procedure owner to review step D1
    2026-12-14T02:23:06.000Z · alex · Guide v3 · D1 passed [OBS-4]
    2026-12-14T02:23:06.000Z · alex · Guide v3 · D2 passed [OBS-5]
    2026-12-14T02:23:06.000Z · alex · Cause unresolved · The firmware change followed the first symptom. Awaiting transport team analysis.
    2026-12-14T02:23:21.000Z · alex · Site-1 · restored at 2026-12-14T02:23:21.000Z [Field check Site-1]
    2026-12-14T02:23:36.000Z · alex · Site-2 · restored at 2026-12-14T02:23:36.000Z [Field check Site-2]
    2026-12-14T02:23:51.000Z · alex · Site-3 · restored at 2026-12-14T02:23:51.000Z [Field check Site-3]
    2026-12-14T02:23:56.000Z · accepted · alex · Awaiting incoming analyst
    2026-12-14T02:23:56.000Z · alex · Transfer requested · Verify the fourth site
    2026-12-14T02:24:16.000Z · assigning · sam · Transfer accepted
    2026-12-14T02:24:16.000Z · accepted · sam · Transfer accepted
    2026-12-14T02:24:16.000Z · sam · Incoming analyst accepted the transfer
    2026-12-14T02:24:31.000Z · sam · Site-4 · restored at 2026-12-14T02:24:31.000Z [Field check Site-4]
    2026-12-14T02:24:39.000Z · sam · Recovery reviewed across all listed sites

## Customer email after review

**Service update · Recovery verified**

Our checks indicate that service has recovered. We are continuing to monitor it.

The replay blocked early verification, rejected an edited draft, created one simulated Confluence draft and left the cause unresolved. No email was sent.
