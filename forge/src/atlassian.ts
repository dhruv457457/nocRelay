import api, { route } from "@forge/api";
import { kvs } from "@forge/kvs";
import { z } from "zod";
import {
  settings,
  normalize,
  scopeChanged,
  approvedGuide,
  type Config,
  type State,
} from "./domain";
import { GraphRequestError, linked, hypotheses, issueKey } from "./context";
import { load } from "./store";
export function key(project: string) {
  return "routing-" + project;
}
export async function config(project: string) {
  const x = await kvs.get(key(project));
  return x ? settings.parse(x) : null;
}
export async function issueConfig(
  project: string,
  id: string,
): Promise<Config | null> {
  const demo = await kvs.get<{ project: string; config: Config }>(
    "lab-issue-" + id,
  );
  if (demo?.project !== project) return config(project);
  const partner = await kvs.get<Config["roster"][number]>("lab-partner-" + id);
  if (!partner || Date.parse(partner.end) <= Date.now()) return demo.config;
  return {
    ...demo.config,
    roster: [
      { ...demo.config.roster[0], start: partner.start, end: partner.end },
      partner,
    ],
  };
}
export class JiraError extends Error {
  constructor(readonly status: number) {
    super("Jira request failed (" + status + ")");
  }
}
export async function jira(
  path: Parameters<ReturnType<typeof api.asApp>["requestJira"]>[0],
  user = false,
  body?: unknown,
  method = "PUT",
) {
  const r = await (user ? api.asUser() : api.asApp()).requestJira(
    path,
    body
      ? {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {},
  );
  if (!r.ok) throw new JiraError(r.status);
  return r.status === 204 ? null : r.json();
}
export async function canEdit(id: string) {
  const p = await jira(
    route`/rest/api/3/mypermissions?issueId=${id}&permissions=EDIT_ISSUES`,
    true,
  );
  return p.permissions?.EDIT_ISSUES?.havePermission === true;
}
export async function admin(project: string) {
  if (!/^\d+$/.test(project)) throw Error("Project context required");
  const perm = await jira(
    route`/rest/api/3/mypermissions?projectId=${project}&permissions=ADMINISTER_PROJECTS`,
    true,
  );
  if (!perm.permissions.ADMINISTER_PROJECTS?.havePermission)
    throw Error("Project admin required");
}
const link = z.object({ key: issueKey }).optional();
const ticket = z.object({
  key: issueKey,
  id: z.string(),
  fields: z.object({
    project: z.object({ id: z.string() }),
    issuetype: z.object({ id: z.string() }),
    status: z.object({ statusCategory: z.object({ key: z.string() }) }),
    assignee: z.object({ accountId: z.string() }).nullish(),
    issuelinks: z
      .array(z.object({ inwardIssue: link, outwardIssue: link }))
      .optional(),
  }),
});
export async function access(id: string, user: string) {
  if (!user || !id) throw Error("Sign in required");
  // Resolve a key in the viewer's context before loading a local record.
  const numeric = /^\d+$/.test(id)
    ? id
    : String(
        (await jira(route`/rest/api/3/issue/${id}?fields=project`, true)).id,
      );
  const s = await load(numeric);
  if (!s) throw Error("No active record");
  const policy = await issueConfig(s.project, s.id);
  if (!policy?.enabled) throw Error("Routing disabled");
  const c =
    policy.demoLabel && s.investigation?.trainingReportSpace
      ? { ...policy, reportSpace: s.investigation.trainingReportSpace }
      : policy;
  const fields = [
    "project",
    "issuetype",
    "assignee",
    "status",
    "issuelinks",
    "labels",
    c.equipment,
    c.severity,
    c.skill,
    c.symptom,
  ]
    .filter(Boolean)
    .join(",");
  const raw = await jira(route`/rest/api/3/issue/${id}?fields=${fields}`, true);
  const issue = ticket.parse(raw);
  const f = issue.fields;
  if (
    s.id !== issue.id ||
    s.project !== f.project.id ||
    c.issueType !== f.issuetype.id ||
    (!c.roster.some((r) => r.account === user) && user !== c.escalationLead) ||
    !(await canEdit(issue.id))
  )
    throw Error("Agent access required");
  if (scopeChanged(s.alarm, normalize(raw.fields, c)))
    throw Error("Routing needs to refresh the ticket scope");
  const owner = f.assignee?.accountId ?? null;
  return {
    issue,
    c,
    s,
    owner,
    closed: f.status.statusCategory.key === "done",
    links: (f.issuelinks ?? []).flatMap((l) =>
      [l.inwardIssue?.key, l.outwardIssue?.key].filter((v): v is string => !!v),
    ),
  };
}
export async function guide(c: Config, s: State) {
  const g = approvedGuide(c, s.alarm);
  if (!g)
    return { status: "No unambiguous approved guide matches this incident" };
  try {
    const r = await api
      .asUser()
      .requestConfluence(
        route`/wiki/api/v2/pages/${g.pageId}?body-format=storage`,
      );
    if (!r.ok) throw Error();
    const page = await r.json();
    if (page.status !== "current" || page.version?.number !== g.version)
      return { status: "Guide changed. Request steward review." };
    const procedure = s.investigation?.procedure;
    const progress =
      procedure?.pageId === g.pageId && procedure.version === g.version
        ? procedure
        : undefined;
    const next = g.stepIds?.find(
      (id) =>
        !progress?.passed.includes(id) && !progress?.skipped?.includes(id),
    );
    const excerpt = String(page.body?.storage?.value ?? "")
      .replace(/<[^>]*>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 1300);
    return {
      status: "Approved version " + g.version,
      title: String(page.title),
      step: next
        ? {
            stepId: next,
            version: g.version,
            pageId: g.pageId,
            failed: progress?.failures["step:" + next] ?? 0,
          }
        : undefined,
      completed: !!g.stepIds && !next,
      excerpt,
      url: "/wiki/pages/viewpage.action?pageId=" + g.pageId,
    };
  } catch {
    return { status: "Guide unavailable. Verify with the procedure owner." };
  }
}
const graphOperation = "nocrelay_linkedWork";
const query = `query ${graphOperation}($id: ID!, $after: String) {
 jiraWorkItemHierarchy(id:$id,first:12,after:$after){
  edges {node {... on JiraWorkItem {key}}}
  pageInfo {hasNextPage endCursor}
 }
}`;
type SearchResult = { key: string; summary: string; url: string };
async function visibleIncidents(
  c: Config,
  s: State,
  clause: string,
  historical: boolean,
) {
  const items: SearchResult[] = [];
  try {
    if (!/^\d+$/.test(s.project) || !/^\d+$/.test(c.issueType)) throw Error();
    const jql =
      "project = " +
      s.project +
      " AND issuetype = " +
      c.issueType +
      " AND " +
      clause +
      " ORDER BY updated DESC";
    const fields = [
      "summary",
      "project",
      "issuetype",
      c.equipment,
      c.skill,
      "status",
    ].join(",");
    const data = await jira(
      route`/rest/api/3/search/jql?jql=${jql}&fields=${fields}&maxResults=30`,
      true,
    );
    for (const result of data.issues.slice(0, 30)) {
      const f = result.fields;
      if (
        String(result.id) === s.id ||
        !issueKey.safeParse(result.key).success ||
        f.project?.id !== s.project ||
        f.issuetype?.id !== c.issueType
      )
        continue;
      const alarm = normalize(f, c);
      if (
        historical &&
        (!alarm.equipment ||
          !alarm.skill ||
          f.status?.statusCategory?.key !== "done" ||
          alarm.equipment !== s.alarm?.equipment ||
          alarm.skill !== s.alarm?.skill)
      )
        continue;
      items.push({
        key: result.key,
        summary: String(f.summary ?? "").slice(0, 250),
        url: "/browse/" + result.key,
      });
    }
    return {
      items: items.slice(0, 5),
      partial:
        !!data.nextPageToken || items.length > 5 || data.isLast === false,
    };
  } catch {
    return { items: [], partial: true };
  }
}
export async function contextFor(
  view: Awaited<ReturnType<typeof access>>,
  cloudId?: string,
) {
  const { s, c, issue, links } = view;
  const [history, approved, work] = await Promise.all([
    visibleIncidents(c, s, "statusCategory = Done", true),
    guide(c, s),
    linked(
      {
        graph: async (cursor) => {
          if (!cloudId) throw Error();
          const response = await api.asUser().requestTeamworkGraph(
            query,
            {
              id: "ari:cloud:jira:" + cloudId + ":issue/" + issue.id,
              after: cursor,
            },
            graphOperation,
          );
          if (!response.ok) throw new GraphRequestError(response.status);
          return response.json();
        },
        read: async (key) => {
          const fields = [
            "summary",
            "issuetype",
            "status",
            "assignee",
            c.equipment,
            c.changeTime,
            c.rollbackField,
          ]
            .filter(Boolean)
            .join(",");
          const { fields: f } = await jira(
            route`/rest/api/3/issue/${key}?fields=${fields}`,
            true,
          );
          return {
            key,
            title: String(f.summary ?? ""),
            status: String(f.status.name),
            owner: String(f.assignee?.displayName ?? "Unassigned"),
            equipment: normalize(f, c).equipment,
            changedAt: c.changeTime ? f[c.changeTime] : undefined,
            rollback:
              c.rollbackField &&
              c.changeType === f.issuetype.id &&
              typeof f[c.rollbackField] === "string"
                ? f[c.rollbackField].slice(0, 600)
                : undefined,
            change: !!c.changeType && f.issuetype.id === c.changeType,
            url: "/browse/" + key,
          };
        },
      },
      links,
    ),
  ]);
  const ranked = hypotheses(
    work.items,
    s.alarm?.equipment,
    s.investigation?.started,
  );
  const impacts = await Promise.all(
    ranked.slice(0, 3).map(async (candidate) => ({
      change: candidate.key,
      ...(await visibleIncidents(
        c,
        s,
        'issue in linkedIssues("' + issueKey.parse(candidate.key) + '")',
        false,
      )),
    })),
  );
  return {
    ...work,
    history,
    impacts,
    hypotheses: ranked,
    guide: approved,
  };
}
export async function assignable(issue: string, account: string) {
  const users = await jira(
    route`/rest/api/3/user/assignable/search?issueKey=${issue}&accountId=${account}`,
  );
  return users.some(
    (u: { accountId: string; active: boolean }) =>
      u.accountId === account && u.active === true,
  );
}
