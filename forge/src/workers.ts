import { route } from "@forge/api";
import { Queue, type AsyncEvent } from "@forge/events";
import { type State, move } from "./domain";
import { processIssue } from "./engine";
import { checkRecoveryWatch } from "./recovery-watch";
import * as db from "./store";
import { jira, issueConfig, JiraError, assignable } from "./atlassian";
import { z } from "zod";
const intake = new Queue({ key: "intake" }),
  deadlines = new Queue({ key: "deadlines" });
export const send = (id: string, delay = 0, deadline?: number) =>
  (delay ? deadlines : intake).push({
    body: { id, ...(deadline !== undefined ? { deadline } : {}) },
    delayInSeconds: delay,
    concurrency: { key: "issue-" + id, limit: 1 },
  });
export async function schedule(s: State) {
  if (s.due !== null)
    await send(
      s.id,
      Math.max(1, Math.min(900, Math.ceil((s.due - Date.now()) / 1000))),
      s.due,
    );
}
const incoming = z.object({
  id: z.coerce.string().regex(/^\d+$/),
  fields: z.object({
    project: z.object({ id: z.coerce.string() }),
    issuetype: z.object({ id: z.coerce.string() }),
  }),
});
export async function onIssue(event: { issue?: unknown }) {
  const result = incoming.safeParse(event.issue);
  if (!result.success) return;
  const issue = result.data,
    project = issue.fields.project.id,
    id = issue.id;
  const c = await issueConfig(project, id);
  if (!c?.enabled || issue.fields.issuetype.id !== c.issueType) return;
  await db.ensure(id, project);
  await send(id);
}
export async function reconcile() {
  await db.init();
  await db
    .pruneFeed(Date.now())
    .catch(() => console.warn("Telemetry retention check failed"));
  const rows = await db.overdue();
  for (let i = 0; i < rows.length; i += 50)
    await deadlines.push(
      rows.slice(i, i + 50).map(({ issue_id: id }) => ({
        body: { id },
        concurrency: { key: "issue-" + id, limit: 1 },
      })),
    );
}
export async function worker(
  event: AsyncEvent<{ id: string; deadline?: number }>,
) {
  const id = event.body.id,
    s = await db.load(id);
  if (!s) return;
  const c = await issueConfig(s.project, id);
  if (!c?.enabled) {
    if (s.due !== null)
      await db.save(
        move(
          { ...s, handoff: undefined },
          "manual",
          s.owner,
          null,
          "Routing suspended",
          Date.now(),
        ),
      );
    return;
  }
  if (event.body.deadline !== undefined && event.body.deadline !== s.due)
    return;
  try {
    let issueKey = "";
    let result = await processIssue(s, c, {
      now: Date.now,
      save: db.save,
      loads: () => db.loads(s.project),
      read: async () => {
        const fields = [
          "assignee",
          "labels",
          "status",
          "project",
          "issuetype",
          c.skill,
          c.equipment,
          c.severity,
          c.symptom,
        ]
          .filter(Boolean)
          .join(",");
        const { fields: f, key: currentKey } = await jira(
          route`/rest/api/3/issue/${id}?fields=${fields}`,
        );
        issueKey = currentKey;
        return {
          fields: f,
          owner: f.assignee?.accountId ?? null,
          closed: f.status.statusCategory.key === "done",
          project: f.project.id,
          issueType: f.issuetype.id,
        };
      },
      eligible: (account) => assignable(issueKey, account),
      write: async (owner, priority) => {
        await jira(route`/rest/api/3/issue/${id}`, false, {
          fields: {
            assignee: { accountId: owner },
            ...(priority ? { priority: { id: priority } } : {}),
          },
        });
      },
    });
    if (result?.phase === "closed")
      result = await checkRecoveryWatch(result, c, Date.now());
    if (
      result &&
      (result.version !== s.version || event.body.deadline !== undefined)
    )
      await schedule(result);
  } catch (error) {
    const current = await db.load(id);
    if (!current || current.version !== s.version) throw error;
    const attempts = (s.retries ?? 0) + 1;
    const stop =
      attempts >= 5 ||
      (error instanceof JiraError &&
        [400, 401, 403, 404].includes(error.status));
    const retry = move(
      {
        ...s,
        retries: attempts,
        ...(stop ? { handoff: undefined, dispatch: undefined } : {}),
      },
      stop ? "manual" : s.phase,
      stop && (s.phase === "assigning" || s.phase === "escalating")
        ? (s.previous ?? null)
        : s.owner,
      stop ? null : Date.now() + 30000 * 2 ** attempts,
      stop
        ? "Jira unavailable. Check permissions or issue history."
        : "Retrying Jira operation",
      Date.now(),
    );
    // Keep acknowledgement and handoff deadlines fixed. Only change the next attempt for a pending operation.
    if (
      !stop &&
      s.phase !== "pending" &&
      s.phase !== "assigning" &&
      s.phase !== "escalating"
    )
      retry.due = s.due;
    if ((await db.save(retry)) && !stop)
      await send(id, Math.min(900, 30 * 2 ** attempts));
    console.warn("Routing failure", {
      attempts,
      stop,
      code: error instanceof JiraError ? error.status : "transient",
    });
  }
}
