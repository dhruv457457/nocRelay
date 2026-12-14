# NOCRelay implementation plan

NOCRelay gives telecom analysts an incident workflow inside Jira Service Management, from alarm intake to an evidence-backed recovery and a reviewed report. Keep the current Forge application and Jira installation. Use a polished Custom UI for My shift and investigation, with a compact native issue panel. Prioritize real integrations where access exists.

| Turn | Work | Acceptance |
| --- | --- | --- |
| 01 | Stabilize development v2.4.0 and capture baseline | My shift loads ITO-9642 with its evidence. Check queue and permissions. |
| 02 | Embedded React design system and routes | My shift, investigation and training fit narrow and wide Jira layouts, support both themes and work with keyboard navigation. |
| 03 | Skill-based assignment and escalation | Preserve existing owners. Route by shift, skill, Jira assignability and active load. Acknowledge, decline and escalate a live test issue, with current-owner checks. |
| 04 | Multi-analyst handover | Two authorized accounts transfer ownership while preserving diagnostics and deadlines. Rejection, expiry or changed evidence retain the outgoing owner. |
| 05 | Confluence troubleshooting guides | Resolve equipment, symptom and skill to a version-pinned guide. Open it using the analyst's permissions. Persist checklist evidence and handle revised or inaccessible content. |
| 06 | Confluence reports | Generate the internal report, handover and customer draft from incident evidence. Create a single reviewed Confluence draft, retain a link and reconcile uncertain writes. |
| 07 | Teamwork Graph | Verify the tenant schema and scopes. Cite linked work with fresh Jira permission checks, source and timestamp. Show gaps and preserve Jira links as fallback. |
| 08 | Rovo Copilot | Verify an authorized conversation. Give the agent structured incident, guide, cause, recovery, handover and report context. Ground responses in sources. |
| 09 | Root cause and reverse impact | Re-rank hypotheses after contrary timing or diagnostic evidence. Show related incidents and affected paths. Confirm causes explicitly. |
| 10 | Field verification | Link or create a reviewed specialist request, track the due time and source the response. Keep recovery pending until required field evidence arrives. |
| 11 | Live Go service through Forge Remote | Keep the CLI and add Docker HTTP endpoints for correlation, impact and topology. Verify FIT, isolate the installation and send only needed telemetry. Deploy only to an existing authorized HTTPS host. |
| 12 | Monitoring adapters and Nokia | Use a common alarm contract for existing Jira, generic feed and configured Nokia NSP CSV mappings. Preview stale or unknown items and replay duplicates safely. Real NSP verification needs equipment and version access. |
| 13 | Slack | Use the approved Atlassian connection where supported. Resolve authorized message references and let analysts capture a reviewed incident finding. |
| 14 | Microsoft Teams | Start with approved incident channels. Resolve authorized references and preserve source and timestamp. |
| 15 | Advanced contextual Copilot | Combine approved guides, topology, Jira history, Graph and allowed collaboration updates. Explain contradictions and the next check. Keep generated material separate from verified facts. |
| 16 | Post-resolution monitoring | Schedule connector checks for a defined window. Distinguish missing telemetry from restored service. Flag a recurrence for review. |
| 17 | Improve guides across incidents | Aggregate step outcomes by version and equipment class, show the denominator and evidence, and prepare a revision for the guide owner. |
| 18 | Integration, performance and demo | Measure median and p95 by cold and warm run. Verify the end-to-end lifecycle, replay protection, keyboard use, both themes and failure states. |

## Architecture and verification

- Forge TypeScript owns authorization, workflows, Jira writes and Confluence drafts. Forge SQL records incidents and evidence, KVS stores configuration, and Async Events handles deadlines and retries. Go processes network input. Rovo reads permission-filtered context.
- The main screen shows owner, impact, remaining checks and the next action first. Use concise labels, progressive disclosure, inline validation and explicit loading, empty, error and stale states. Use text alongside severity and recovery colors.
- Automatic routing and draft preparation are allowed. External communication, publishing and closure require review. Use synthetic data pending real-source access. Keep each installation's data isolated.
- Test assignment races, two-person transfer, access revocation, source staleness, post-symptom changes, partial recovery, unclear Confluence writes, remote failures and recurrence. Benchmark targets are 2.5 seconds for warm initial content, 150 ms for visible feedback and 5 seconds for warm ownership processing. Report the conditions and measured results.
- Check `PROGRESS.md` for local tests, live verification, blockers and the exact next check. Continue independent work when a live dependency is unavailable.
