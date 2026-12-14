import { createHash } from "node:crypto";
import api, { route } from "@forge/api";
import { kvs } from "@forge/kvs";
import { z } from "zod";
import { access, admin, config, jira, JiraError } from "./atlassian";
import { type Config, move, reply } from "./domain";
import { apply, drafts, investigation, recovery } from "./investigation";
import { pageId } from "./confluence-draft";
import { snapshot } from "./snapshot";
import { preview } from "./imports";
import { send } from "./workers";
import * as db from "./store";

interface Target {
  project: string;
  title: string;
  issueType: string;
  kind: string;
}
interface Run {
  project: string;
  id: string;
  key: string;
}
type Context = {
  accountId?: string;
  environmentType?: string;
  moduleKey?: string;
};
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const sample = snapshot.Incidents.find((i) => i.Equipment === "R7")!;
async function targets() {
  const { values } = await jira(
    route`/rest/api/3/project/search?expand=issueTypes&maxResults=50&action=create`,
    true,
  );
  const result: Target[] = [];
  for (const p of values) {
    const types = (p.issueTypes ?? []).filter(
      (t: any) => !t.subtask && t.hierarchyLevel !== 1,
    );
    const it =
      types.find((t: any) => t.name === "Incident") ??
      types.find((t: any) => t.name === "Task") ??
      types[0];
    if (!it) continue;
    result.push({
      project: p.id,
      title: p.key + " · " + p.name,
      issueType: it.id,
      kind: it.name,
    });
  }
  return result
    .sort(
      (a, b) => Number(b.kind === "Incident") - Number(a.kind === "Incident"),
    )
    .slice(0, 10);
}
async function start(actor: string, key: string, project: string) {
  const target = (await targets()).find((t) => t.project === project);
  if (!target || (await config(project)))
    throw Error("Choose a project without existing routing");
  const now = Date.now();
  const priorities = await jira(route`/rest/api/3/priority`, true);
  const priority =
    priorities.find((p: any) => p.name === "High") ??
    priorities[1] ??
    priorities[0];
  const c: Config = {
    enabled: true,
    issueType: target.issueType,
    roster: [
      {
        account: actor,
        displayName: "Demo analyst",
        skills: ["transport"],
        available: true,
        start: new Date(now - 60000).toISOString(),
        end: new Date(now + 86400000).toISOString(),
      },
    ],
    ackMinutes: 60,
    freshMinutes: 60,
    stabilityMinutes: 0,
    escalationLead: actor,
    equipment: "labels",
    skill: "labels",
    severity: "labels",
    priorities: {
      P0: priorities[0].id,
      P1: priority.id,
      P2: priorities.at(-1).id,
    },
  };
  const row = preview(project, JSON.stringify(snapshot), c, now).rows.find(
    (r) => r.sites.length === 4,
  )!;
  row.id = hash(key + "-" + project);
  row.started = new Date(now - 60000).toISOString();
  c.demoLabel = "nocrelay-demo-" + row.id.slice(0, 18);
  await db.init();
  if (!(await db.reserve(row, project)))
    throw Error("Already requested. Check Jira before retrying");
  const fields = {
    project: { id: project },
    issuetype: { id: c.issueType },
    summary: "[SIMULATION] R7 · Four sites lost connectivity",
    labels: [c.demoLabel, "nocrelay-demo"],
    assignee: { accountId: actor },
    priority: { id: priority.id },
    description: {
      type: "doc",
      version: 1,
      content: [
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "Training incident. Five synthetic alarms share upstream router R7. Four sites and two organizations are potentially affected. Open NOCRelay ownership to verify each site. No customer notification.",
            },
          ],
        },
      ],
    },
  };
  let ticket;
  try {
    ticket = await jira(route`/rest/api/3/issue`, true, { fields }, "POST");
  } catch (e) {
    if (e instanceof JiraError && [400, 401, 403, 404, 422].includes(e.status))
      await db.rejectImport(row.id, project);
    throw e;
  }
  const run: Run = { project, id: String(ticket.id), key: ticket.key };
  await kvs.set("lab-issue-" + run.id, { project, config: c });
  await db.complete(row.id, run.id);
  await db.ensure(run.id, project);
  await kvs.set(key, run);
  await send(run.id);
  return run;
}
export async function lab(
  context: Context,
  payload: {
    action?: string;
    project?: string;
    version?: number;
    homePage?: string;
  },
) {
  const actor = context.accountId;
  if (
    !actor ||
    context.environmentType?.toLowerCase() !== "development" ||
    context.moduleKey !== "nocrelay-lab"
  )
    return { error: "Open the NOCRelay development app in Jira." };
  const key = "lab-run-" + hash(actor);
  const action = payload?.action ?? "view";
  try {
    let run = await kvs.get<Run>(key);
    if (!run && action === "create" && payload.project)
      run = await start(actor, key, payload.project);
    if (!run) return { targets: await targets() };
    const view = await access(run.id, actor);
    let { s, c, issue } = view;
    if (!c.demoLabel || view.owner !== actor || view.closed)
      return { error: "Check the demo issue's owner and status in Jira." };
    if (action !== "view" && action !== "create") {
      if (payload.version !== s.version || s.owner !== actor)
        throw Error("Refresh this incident");
      const now = Date.now();
      const commit = async (next: typeof s) => {
        if (!(await db.save(next))) throw Error("Incident changed");
        s = next;
      };
      if (action === "accept")
        await commit(reply(s, actor, s.version, true, now));
      else if (action === "reportSpace") {
        if (
          c.roster[0].account !== actor ||
          s.phase !== "accepted" ||
          s.handoff ||
          s.investigation?.draft
        )
          throw Error("Report space cannot be changed");
        await admin(run.project);
        const homePage = pageId.parse(payload.homePage);
        const response = await api
          .asUser()
          .requestConfluence(route`/wiki/api/v2/pages/${homePage}`);
        if (!response.ok)
          return {
            error: "Could not open that Confluence page with your account.",
          };
        const page = z
          .object({ status: z.literal("current"), spaceId: pageId })
          .parse(await response.json());
        if (page.spaceId !== s.investigation?.trainingReportSpace)
          await commit(
            move(
              {
                ...s,
                investigation: {
                  ...(s.investigation ?? investigation()),
                  trainingReportSpace: page.spaceId,
                },
              },
              "accepted",
              actor,
              null,
              "Test report space saved",
              Date.now(),
            ),
          );
      } else if (action === "first" || action === "last") {
        if (!s.investigation?.sites.length)
          await commit(
            apply(
              s,
              c,
              actor,
              {
                kind: "scope",
                sites: sample.Sites,
                started: new Date(now - 60000).toISOString(),
              },
              now,
            ),
          );
        if (
          action === "first" &&
          !s.investigation?.entries.some((e) =>
            e.description.includes("SIM-R7"),
          )
        ) {
          await commit(
            apply(
              s,
              c,
              actor,
              {
                kind: "evidence",
                note: "Upstream path restored. Confirm endpoint service separately.",
                reference: "SIM-R7",
                source: "Monitoring",
              },
              now,
            ),
          );
        }
        const sites =
          action === "first" ? sample.Sites.slice(0, 3) : sample.Sites.slice(3);
        for (const site of sites) {
          if (
            s.investigation?.checks.some(
              (x) =>
                x.site === site &&
                x.state === "restored" &&
                now - x.at < c.freshMinutes * 60000,
            )
          )
            continue;
          await commit(
            apply(
              s,
              c,
              actor,
              {
                kind: "observe",
                site,
                state: "restored",
                reference: "Simulated probe " + site,
                at: new Date(now).toISOString(),
              },
              now,
            ),
          );
        }
      } else if (action === "verify")
        await commit(apply(s, c, actor, { kind: "verify" }, now));
    }
    const book = s.investigation ?? investigation();
    const now = Date.now();
    // Reconstruct the recorded sequence without replaying any issue mutations.
    const frames = [
      ...(s.timing
        ? [
            {
              at: s.timing.intake,
              lines: [
                issue.key +
                  " · R7 training incident received. Five alarms point to the same router.",
              ],
            },
          ]
        : []),
      ...s.history
        .filter((h) => h.reason !== "Investigation updated")
        .map((h) => ({
          at: h.at,
          lines: [h.phase + " · " + h.reason],
        })),
    ];
    const evidence = new Map<number, string[]>();
    for (const { at, description } of book.entries) {
      const lines = evidence.get(at) ?? [];
      lines.push(description);
      evidence.set(at, lines);
    }
    for (const [at, lines] of evidence) frames.push({ at, lines });
    // Older training tickets keep observations in their audit entries. Use the
    // selected step's time so today's expiry cannot change the recorded result.
    const recorded = investigation();
    recorded.sites = [...sample.Sites];
    const replay = frames
      .sort((a, b) => a.at - b.at)
      .map((frame) => {
        for (const line of frame.lines) {
          if (line.startsWith("Confirmed scope from ")) {
            const sites = (line.split(" · ")[1] ?? "").split(", ");
            recorded.sites =
              sites.length === sample.Sites.length &&
              sample.Sites.every((site) => sites.includes(site))
                ? sites
                : [];
            recorded.checks = [];
          }
          const observation =
            /^(Site-[1-4]) · (failed|restored) at (\S+) \[(.*)\]$/u.exec(line);
          if (!observation) continue;
          const [, site, state, timestamp, reference] = observation;
          const at = Date.parse(timestamp);
          if (!recorded.sites.includes(site) || !Number.isFinite(at)) continue;
          recorded.checks = recorded.checks.filter(
            (check) => check.site !== site,
          );
          recorded.checks.push({
            site,
            state: state === "restored" ? "restored" : "failed",
            at,
            reference,
          });
        }
        if (!recorded.sites.length) return { ...frame, recovery: undefined };
        const { pending } = recovery(recorded, frame.at, c.freshMinutes);
        return {
          ...frame,
          recovery: {
            checked: recorded.sites.length - pending.length,
            total: recorded.sites.length,
            pending,
          },
        };
      });
    return {
      frames: replay,
      key: issue.key,
      phase: s.phase,
      version: s.version,
      reason: s.reason,
      reportSpace: book.trainingReportSpace,
      canSetReportSpace:
        c.roster[0].account === actor &&
        s.owner === actor &&
        s.phase === "accepted" &&
        !s.handoff &&
        !book.draft,
      checks: book.checks.map((check) => ({
        ...check,
        state:
          now - check.at > c.freshMinutes * 60000 ? "Expired" : check.state,
      })),
      report: drafts(s, issue.key, now, c),
    };
  } catch (e) {
    console.warn(
      "Demo step failed",
      action,
      e instanceof JiraError ? e.status : (e as Error).name,
    );
    return {
      error:
        e instanceof JiraError
          ? "Jira returned HTTP " +
            e.status +
            ". Check project access and issue creation fields."
          : "Unable to load this step. Refresh to check the saved incident.",
    };
  }
}

// Sandbox only. No Jira permissions are granted. The partner must independently
// be able to see and edit this issue on every subsequent request.
export async function trainingPartner(
  ctx: Context,
  payload: { account?: string; version?: number },
) {
  const actor = ctx.accountId;
  if (
    !actor ||
    ctx.moduleKey !== "nocrelay-lab" ||
    ctx.environmentType?.toLowerCase() !== "development"
  )
    throw Error("Development only");
  const run = await kvs.get<Run>("lab-run-" + hash(actor));
  if (!run) throw Error("Open training incident");
  const { c, s, closed, owner, issue } = await access(run.id, actor);
  if (
    !c.demoLabel ||
    c.roster[0].account !== actor ||
    closed ||
    owner !== actor ||
    s.owner !== owner ||
    s.phase !== "accepted" ||
    s.handoff ||
    s.version !== payload.version
  )
    throw Error("Reload the training incident");
  await admin(s.project);
  const current = c.roster[1];
  if (current)
    return { partner: current.displayName, until: current.end, choices: [] };
  const users: {
    accountId: string;
    accountType: string;
    displayName: string;
    active: boolean;
  }[] = await jira(
    route`/rest/api/3/user/assignable/search?issueKey=${issue.key}&maxResults=50`,
    true,
  );
  const choices = users
    .filter(
      (u) =>
        u.active &&
        u.accountType === "atlassian" &&
        u.accountId &&
        u.accountId !== actor,
    )
    .map((u) => ({
      account: u.accountId,
      name: u.displayName || "Jira analyst",
    }));
  if (payload.account === undefined) return { choices };
  const candidate = choices.find((x) => x.account === payload.account);
  if (!candidate) throw Error("Select an eligible person");
  const now = Date.now(),
    end = new Date(now + 86400000).toISOString();
  await kvs.set(
    "lab-partner-" + s.id,
    {
      account: candidate.account,
      displayName: candidate.name,
      skills: ["transport"],
      available: true,
      start: new Date(now).toISOString(),
      end,
    },
    { keyPolicy: "FAIL_IF_EXISTS", ttl: { value: 24, unit: "HOURS" } },
  );
  return { partner: candidate.name, until: end, choices: [] };
}
