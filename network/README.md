# Network intelligence · Module 2

The Go command takes one JSON inventory and event snapshot from standard input. It writes incident candidates and a manual review list to standard output. Docker packages the CLI and its HTTP service. The deployed Forge manifest has remote processing disabled until an authorized HTTPS host is available.

From this directory with Go 1.23 or later in PowerShell:

```powershell
Get-Content -Raw sample.json | go run .
go test ./...
```

Run `npm run pipeline` from the sibling forge directory to replay these candidates through the TypeScript routing engine with simulated Jira writes. The script also detects the user-local Go installation under nocrelay-tools.

Each service path runs from endpoint to upstream. Correlation requires a fresh DOWN observation on a shared upstream dependency, matching symptoms and timestamps within the configured tolerance of that dependency. A common region alone never groups alarms. Newer CLEAR events supersede older DOWN events for the same device and symptom. Replay duplicates count once. Unknown devices and stale readings go to review. Conflicting records can reject a batch.

Sites and Customers describe potential reach, deduplicated within each group. ObservedSites counts unique endpoint observations on unambiguous paths. They do not prove loss of service. Multiple impacted sites suggest MAJOR and a critical service suggests CRITICAL in the sample policy. Mixed skills leave the routing skill blank for review. The fixture includes four endpoints on R7, a fifth independent endpoint and an unmapped device.

This first version assumes one inventory snapshot and one source per batch. It has no cross-batch cursor, multi-path failover solver, direct vendor subscription or production write access. Validate operator inventory, severity policy and source event translations before live use.

## Local benchmark

Run `go test -bench=CorrelateCampus -benchmem -benchtime=5x -count=3` from this directory. Each iteration correlates 10,000 endpoint alarms and 100 upstream alarms. The benchmark checks that every group includes 101 events, 100 sites and 20 distinct customers. The clock starts after input generation. The result includes checking the output counts and excludes JSON parsing, Forge, Jira and operator response time.

On this Windows AMD Ryzen 5 7235HS laptop with Go 1.27.5, the three original runs took 33.71, 35.26 and 35.05 ms per batch. After indexing pointers to services, preallocating maps and skipping a device's self-comparison, the runs took 22.80, 24.98 and 25.25 ms. Allocated bytes fell from roughly 26.0 to 12.5 MB per batch. After adding a fan-out guard the final repeat measured 35.21, 33.04 and 29.84 ms with the same 12.5 MB allocation. Treat timing differences as exploratory. The original numbers were recorded during development. Only the current implementation is packaged. This synthetic workload does not predict production latency.

A later comparison used the archived CLI and current CLI in the same Windows environment with 70 iterations per run and `-cpu 1`. The archived runs measured 30.3, 28.5 and 38.9 ms per batch. The current runs measured 40.1, 33.5 and 35.4 ms per batch. Both allocated 12.5 MB and 14,161 allocations per batch. This run does not establish a speedup. The topology test verifies that conflicting dependency directions remain separate. These timings exclude HTTP, Forge and analyst response.

The Forge import is a separate, deliberately small administrator workflow. Its snapshot limits are 160,000 bytes, 50 incident groups and 100 sites per group. Keep a complete incident intact. The benchmark output is too large for this manual path.

To bound fan-out, the CLI rejects a batch when active device and symptom pairs collectively reference more than 500,000 service paths. Split oversized inputs only by independent fault domains or symptom. Splitting an upstream dependency from its endpoints can change correlation.
## Connect a Forge Remote

Run the Go service behind TLS on the approved host. Build the Docker image from this directory with `docker build -t nocrelay-network .`. The container listens on `PORT` (8080 by default) and verifies tokens against Atlassian's commercial-cloud signing keys. It processes request payloads in memory and does not log them. The deployment is pinned to one app and installation.

- `GET /health` returns the service and API version.
- `POST /v1/correlate` accepts the same schema as `sample.json`.
- `POST /v1/correlate/export` accepts the source, observation time, correlation windows and service inventory plus CSV, an explicit column map and a source-state map.
- `POST /v1/impact` and `POST /v1/topology` accept `Equipment` and `Services`. Topology includes directed endpoint-to-upstream edges.

1. Open **Jira project settings → NOCRelay routing → Import alarms → Check Go connection** on the development site. Set `NOCRELAY_APP_ID` and `NOCRELAY_INSTALLATION_ID` on the host to the full ARIs shown by the disabled check. Keep the service behind the approved HTTPS base URL.
2. From `forge`, run `node scripts/check-network-host.cjs <approved-https-base-url>`. It checks the API version and confirms the correlation endpoint rejects a request without a Forge token. Add the printed `nocrelay-network` entry to the top-level `remotes` list in `manifest.yml`. `compute` is the only operation needed.
3. Set the development flag with `npm.cmd run forge -- variables set -e development NOCRELAY_REMOTE_ENABLED true` and run `npm.cmd run forge -- deploy -e development`. If Atlassian requests installation approval for the new remote, review the destination and approve it for the development installation before testing. For rollback, set the flag to `false` and redeploy.
4. In the same Jira settings screen, select **Check Go connection** again. **Connection verified · Go correlated a test alarm** confirms a Forge-signed request reached the deployed Go service and returned the expected result. This check works before project routing is enabled and makes no Jira writes.
5. For a broader preview after configuring routing, choose **Network snapshot** and paste `sample.json`. The preview should show one R7 incident spanning four sites, a separate CPE-5 incident and one unrecognized alarm for review. Jira work is created only after a separate import confirmation.

See [Forge Remote essentials](https://developer.atlassian.com/platform/forge/remote/essentials/) and [remote manifest properties](https://developer.atlassian.com/platform/forge/manifest-reference/remotes/).

## Import a Nokia NSP alarm export

In **Jira project settings → NOCRelay routing → Import alarms → Nokia NSP CSV**, paste the CSV and select **Read column headers**. Map the alarm ID, device, symptom, state and observation-time columns. Enter the export's active and cleared labels, the snapshot time with its UTC offset, and the service inventory as a JSON array in the network snapshot's `Services` format. Enter the correlation window and maximum event age for the batch. CSV headings and labels can vary by export options and locale. [Nokia alarm exports](https://documentation.nokia.com/nsp/24-4/NSP_Network_and_Service_Assurance_Guide/How-do-I-export-alarms-to-a-file.html)

RFC 3339 event timestamps carry their own offset. For local timestamps, select the format and enter the time zone used by the export, such as `America/Toronto`. Use explicit offsets for rows that would be ambiguous at a daylight-saving change. Invalid, ambiguous and unmapped rows go to manual review. The output snapshot time is normalized to UTC.

If Forge Remote is connected, **Preview incidents** sends the prepared export to Go. To run locally, choose **Prepare for offline Go**, copy the JSON into a file and run this PowerShell command from `network`:

```powershell
Get-Content -Raw sample-export.json | go run . export | Set-Content -Encoding utf8 correlated-export.json
```

Use the prepared file in place of [sample-export.json](./sample-export.json) for a custom export. In Jira select **Correlated result**, paste the result and choose **Preview incidents**. The sample produces one R7 incident covering two sites and two rows for review. Review and confirm individual Jira issue creation separately. Direct NSP API access and customer export compatibility require a real NSP installation and representative export.
