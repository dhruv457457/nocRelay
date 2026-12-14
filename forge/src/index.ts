import { drill } from "./drill";
import { myShift } from "./shift";
import { lab, trainingPartner } from "./lab";
import { preview, importOne } from "./imports";
import { checkNetworkRemote, correlatePreview } from "./network-remote";
import { feedSettings } from "./network-feed";
import {
  briefMessages,
  collaborationPreview,
  verifyCollaborationFinding,
} from "./collaboration-provider";
import { fieldRequest } from "./field-request";
import { guideReview } from "./guide-review";
import { guideProposal, guideProposalKey } from "./guide-proposal";
import { route } from "@forge/api";
import { kvs } from "@forge/kvs";
import Resolver from "@forge/resolver";
import { settings, reply, normalize, triage, move } from "./domain";
import * as db from "./store";
import { onIssue, send, schedule } from "./workers";
import {
  admin,
  issueConfig,
  config,
  jira,
  key,
  access,
  contextFor,
  guide,
  canEdit,
  assignable,
} from "./atlassian";
import {
  createDraft,
  DraftRejected,
  draftLocation,
  pageId,
  recoverDraft,
} from "./confluence-draft";
import {
  apply,
  command,
  drafts,
  eligible,
  investigation,
} from "./investigation";
import { issueKey } from "./context";
export { worker, onIssue, reconcile } from "./workers";
export { networkFeed } from "./network-feed";
const resolver = new Resolver();
resolver.define("shiftDrill", async ({ context, payload }) => {
  if (
    context.moduleKey !== "nocrelay-lab" ||
    !context.accountId ||
    context.environmentType?.toLowerCase() !== "development"
  )
    throw Error("Open the development app");
  return drill(payload.steps);
});
resolver.define("myShift", async ({ context, payload }) => {
  if (context.moduleKey !== "nocrelay-lab" || !context.accountId)
    throw Error("Open NOCRelay in Jira");
  return myShift(context.accountId, payload);
});
resolver.define("trainingPartner", async ({ context, payload }) =>
  trainingPartner(context, payload),
);
resolver.define("lab", async ({ context, payload }) => lab(context, payload));
for (const method of ["getSettings", "validateMapping", "saveSettings"]) {
  resolver.define(method, async ({ context, payload }) => {
    const project = context.extension.project.id;
    await admin(project);
    if (method === "getSettings") return config(project);
    const c = settings.parse(payload.config);
    if (method === "validateMapping") {
      if (payload.exampleKey) {
        const sample = issueKey.parse(payload.exampleKey);
        const fields = [
          "project",
          "issuetype",
          "assignee",
          "status",
          c.equipment,
          c.skill,
          c.severity,
          c.symptom,
        ]
          .filter(Boolean)
          .join(",");
        const { fields: f } = await jira(
          route`/rest/api/3/issue/${sample}?fields=${fields}`,
          true,
        );
        if (f.project.id !== project || f.issuetype.id !== c.issueType)
          throw Error("Use a ticket in this project and incident type");
        const alarm = normalize(f, c);
        return {
          alarm,
          priority: triage(alarm),
          assigned: !!f.assignee,
          closed: f.status.statusCategory.key === "done",
        };
      }
      const alarm = normalize(payload.fields, c);
      return { alarm, priority: triage(alarm) };
    }
    await db.init();
    await kvs.set(key(project), c);
    return true;
  });
}
resolver.define("intakePreview", async ({ context, payload }) => {
  const project = context.extension.project.id;
  await admin(project);
  const c = await config(project);
  if (!c?.enabled) throw Error("Enable routing first");
  return preview(project, payload.raw, c, Date.now());
});
resolver.define("networkFeedSettings", async ({ context, payload }) =>
  feedSettings(context.extension.project.id, payload?.action),
);
resolver.define("guideReview", async ({ context }) => {
  const project = context.extension.project.id;
  await admin(project);
  const result = await guideReview(project, context.accountId!);
  return {
    ...result,
    recommendations: result.recommendations.map((row) => ({
      ...row,
      proposal: guideProposalKey(row),
    })),
  };
});
resolver.define("guideProposal", async ({ context, payload }) => {
  const project = context.extension.project.id;
  await admin(project);
  return guideProposal(project, context.accountId!, payload);
});
resolver.define("checkNetworkRemote", async ({ context }) => {
  if (context.moduleKey !== "routing-settings")
    throw Error("Open NOCRelay project settings");
  await admin(context.extension.project.id);
  return checkNetworkRemote();
});
resolver.define("correlatePreview", async ({ context, payload }) => {
  const project = context.extension.project.id;
  await admin(project);
  const c = await config(project);
  if (!c?.enabled) throw Error("Enable routing first");
  return correlatePreview(project, c, payload);
});
resolver.define("importAlarm", async ({ context, payload }) => {
  const project = context.extension.project.id;
  await admin(project);
  const c = await config(project);
  if (!c?.enabled) throw Error("Enable routing first");
  const row = preview(project, payload.raw, c, Date.now()).rows.find(
    (r) => r.revision === payload.revision,
  );
  if (!row || row.hold) throw Error("Refresh the preview");
  return importOne(row, {
    reserve: () => db.reserve(row, project),
    create: async (fields) => {
      const { id } = await jira(
        route`/rest/api/3/issue`,
        true,
        { fields },
        "POST",
      );
      if (!/^\d+$/.test(id)) throw Error("Missing issue ID");
      return String(id);
    },
    complete: async (id, issue) => {
      await db.complete(id, issue);
      await db.ensure(issue, project);
      await send(issue);
    },
  });
});
resolver.define("reconcileImport", async ({ context, payload }) => {
  const project = context.extension.project.id;
  await admin(project);
  const c = await config(project);
  if (!c?.enabled) throw Error("Enable routing first");
  const row = preview(project, payload.raw, c, Date.now()).rows.find(
    (r) => r.revision === payload.revision,
  );
  if (!row) throw Error("Use original snapshot");
  const issue = issueKey.parse(payload.key);
  const fields = [
    "project",
    "issuetype",
    "labels",
    c.equipment,
    c.skill,
    c.severity,
    c.symptom,
  ]
    .filter(Boolean)
    .join(",");
  const { id, fields: f } = await jira(
    route`/rest/api/3/issue/${issue}?fields=${fields}`,
    true,
  );
  const expected = normalize(row.fields, c),
    actual = normalize(f, c);
  if (
    !/^\d+$/.test(id) ||
    f.project.id !== project ||
    f.issuetype.id !== c.issueType ||
    !Array.isArray(f.labels) ||
    !f.labels.includes("nocrelay-" + row.id) ||
    expected.equipment !== actual.equipment ||
    expected.severity !== actual.severity ||
    expected.skill !== actual.skill ||
    expected.symptom !== actual.symptom
  )
    throw Error("Check the original issue and its alarm label");
  await db.verifyClaim(row, project, id);
  await db.ensure(id, project);
  await send(id);
  return issue;
});
resolver.define("startIntake", async ({ context }) => {
  const id = context.extension.issue.id;
  const perms = await jira(
    route`/rest/api/3/mypermissions?issueId=${id}&permissions=ASSIGN_ISSUES`,
    true,
  );
  if (!perms.permissions.ASSIGN_ISSUES?.havePermission)
    throw Error("Assign permission required");
  const issue = await jira(
    route`/rest/api/3/issue/${id}?fields=project,issuetype`,
    true,
  );
  await onIssue({ issue });
  return true;
});
for (const method of ["getOwnership", "acknowledge", "decline"]) {
  resolver.define(method, async ({ context, payload }) => {
    const id = context.extension.issue.id,
      user = context.accountId;
    if (!user) throw Error("Sign in required");
    const { fields: f } = await jira(
      route`/rest/api/3/issue/${id}?fields=project,issuetype,assignee,status`,
      true,
    );
    const project = f.project.id,
      c = await issueConfig(project, id);
    if (!c?.enabled || c.issueType !== f.issuetype.id) return null;
    const s = await db.load(id);
    if (!s) {
      if (method !== "getOwnership" || f.status.statusCategory.key === "done")
        return null;
      const perms = await jira(
        route`/rest/api/3/mypermissions?issueId=${id}&permissions=ASSIGN_ISSUES`,
        true,
      );
      return perms.permissions.ASSIGN_ISSUES?.havePermission
        ? { phase: "untracked", reason: "This incident predates routing." }
        : null;
    }
    if (s.project !== project) return null;
    const mine =
      f.assignee?.accountId === user &&
      s.owner === user &&
      f.status.statusCategory.key !== "done";
    if (method === "getOwnership")
      return {
        phase: s.phase,
        reason: s.reason,
        watch: s.watch?.status,
        due: s.due,
        version: s.version,
        mine,
      };
    if (!mine || !(await canEdit(id)))
      throw Error("Only current assignee can respond");
    const next = reply(
      s,
      user,
      payload.version,
      method === "acknowledge",
      Date.now(),
    );
    if (!(await db.save(next))) throw Error("Refresh and retry");
    if (next.phase === "pending") await send(id);
    return true;
  });
}

function investigationIssue(context: Record<string, unknown>, input: unknown) {
  const extension = context.extension as
    { issue?: { id?: string } } | undefined;
  const issue =
    extension?.issue?.id ??
    (context.moduleKey === "nocrelay-lab" ? input : undefined);
  if (typeof issue !== "string" || !/^\d+$/.test(issue))
    throw Error("An incident is required");
  return issue;
}
resolver.define("workspace", async ({ context, payload }) => {
  const actor = context.accountId!;
  const view = await access(
    investigationIssue(context, payload?.issueId),
    actor,
  );
  const { s, issue, c, owner, closed } = view;
  const now = Date.now(),
    book = s.investigation ?? investigation();
  const writable = !closed && s.phase === "accepted" && owner === s.owner;
  const mine = writable && s.owner === actor;
  return {
    book: {
      ...book,
      draft: book.draft && {
        at: book.draft.at,
        status: book.draft.status,
        pageId: book.draft.pageId,
      },
      follow: book.follow
        ? { by: book.follow.by, note: book.follow.note }
        : undefined,
    },
    names: mine
      ? Object.fromEntries(
          c.roster.map((r) => [r.account, r.displayName ?? r.account]),
        )
      : {},
    suggested: s.resetAtVersion
      ? undefined
      : await db.scopeFor(s.id, s.project),
    version: s.version,
    key: issue.key,
    asset: s.alarm?.equipment,
    ownerName:
      c.roster.find((entry) => entry.account === s.owner)?.displayName ??
      (s.owner ? "Assigned analyst" : "Unassigned"),
    phase: s.phase,
    mine,
    offer: s.handoff,
    incoming:
      writable &&
      !!s.handoff &&
      actor === s.handoff.to &&
      now < s.handoff.expires,
    targets: mine ? eligible(s, c, now) : [],
    minutes: c.freshMinutes,
    stability: c.stabilityMinutes,
    reportSpace: mine ? c.reportSpace : undefined,
    draftRecovery:
      mine &&
      book.draft?.location &&
      book.draft.location.author === actor &&
      book.draft.status !== "created"
        ? {
            title: book.draft.location.title,
            availableAt:
              book.draft.status === "saving" ? book.draft.at + 90000 : 0,
          }
        : undefined,
    watch: s.watch && { status: s.watch.status, until: s.watch.until },
    canCreateFieldRequest:
      mine && !!c.fieldRequest && !s.handoff && !book.follow,
    drafts: drafts(s, issue.key, now, c),
  };
});
resolver.define("related", async ({ context, payload }) => {
  const view = await access(
    investigationIssue(context, payload?.issueId),
    context.accountId!,
  );
  const work = await contextFor(view, context.cloudId);
  return {
    ...work,
    items: work.items.map((item) => ({
      ...item,
      following: item.key === view.s.investigation?.follow?.key,
    })),
  };
});
resolver.define("collaborationPreview", async ({ context, payload }) => {
  return collaborationPreview(
    investigationIssue(context, payload?.issueId),
    context.accountId!,
    payload,
  );
});
resolver.define("fieldRequest", async ({ context, payload }) =>
  fieldRequest(
    investigationIssue(context, payload?.issueId),
    context.accountId!,
    payload,
  ),
);
resolver.define("record", async ({ context, payload }) => {
  const actor = context.accountId!;
  const { s, c, closed, owner, issue } = await access(
    investigationIssue(context, payload?.issueId),
    actor,
  );
  if (closed || owner !== s.owner || s.version !== payload.version)
    throw Error("Refresh the issue");
  const cmd = command.parse(payload.command);
  if (cmd.kind === "collaborationFinding") {
    if (actor !== owner || s.phase !== "accepted")
      throw Error("Only the incident owner can save a finding");
    if (!(await verifyCollaborationFinding(c, s, cmd.url, cmd.revision)))
      throw Error("Preview the message again before sharing a finding");
  }
  if (cmd.kind === "guideStep") {
    const approved = await guide(c, s);
    if (
      !approved.step ||
      approved.step.stepId !== cmd.stepId ||
      approved.step.version !== cmd.version ||
      approved.step.pageId !== cmd.pageId
    )
      throw Error("Refresh the approved guide");
  }
  if (cmd.kind === "follow") {
    const view = await access(s.id, actor);
    const permitted = await contextFor(view, context.cloudId);
    if (!permitted.items.some((item) => item.key === cmd.key && !item.change))
      throw Error("Choose a visible related task");
  }
  if (
    cmd.kind === "offer" &&
    (actor !== owner ||
      !eligible(s, c, Date.now()).includes(cmd.account) ||
      !(await assignable(issue.key, cmd.account)))
  )
    throw Error("Cannot offer to this analyst");
  if (cmd.kind === "take" && !(await assignable(issue.key, actor)))
    throw Error("Cannot assign");
  const next = apply(s, c, actor, cmd, Date.now());
  if (!(await db.save(next))) throw Error("Refresh the issue");
  if (next.phase === "assigning") await send(s.id);
  else if (next.handoff) await schedule(next);
  return true;
});
resolver.define("draft", async ({ context, payload }) => {
  const actor = context.accountId!;
  const { s, issue, c, closed, owner } = await access(
    investigationIssue(context, payload?.issueId),
    actor,
  );
  const b = s.investigation;
  if (
    !c.reportSpace ||
    closed ||
    actor !== owner ||
    owner !== s.owner ||
    s.phase !== "accepted" ||
    !b ||
    b.draft ||
    s.handoff ||
    s.version !== payload.version ||
    payload.space !== c.reportSpace
  )
    throw Error("Draft unavailable");
  const now = Date.now(),
    review = drafts(s, issue.key, now, c);
  if (!review.confirmed || review.internal !== payload.reviewed)
    throw Error("Review the latest recovery evidence");
  const location = draftLocation(
    "Internal incident review · " + issue.key,
    c.reportSpace,
    actor,
  );
  b.draft = { status: "saving", at: now, location };
  const claim = move(
    { ...s, investigation: b },
    "accepted",
    owner,
    null,
    "Saving draft",
    now,
  );
  if (!(await db.save(claim))) throw Error("Already saving");
  try {
    const id = await createDraft(location, review.internal);
    b.draft = { status: "created", at: now, pageId: id };
  } catch (error) {
    b.draft =
      error instanceof DraftRejected
        ? undefined
        : { status: "uncertain", at: now, location };
  }
  const outcome = b.draft?.status ?? "rejected";
  if (
    !(await db.save(
      move(claim, "accepted", owner, null, "Draft " + outcome, Date.now()),
    ))
  )
    throw Error("Check Confluence before retrying");
  return outcome;
});
resolver.define("reconcileDraft", async ({ context, payload }) => {
  const actor = context.accountId!;
  const { s, c, owner, closed } = await access(
    investigationIssue(context, payload?.issueId),
    actor,
  );
  const book = s.investigation;
  const draft = book?.draft;
  if (
    !book ||
    !draft?.location ||
    draft.status === "created" ||
    owner !== actor ||
    s.owner !== owner ||
    closed ||
    s.phase !== "accepted" ||
    s.handoff ||
    s.version !== payload.version ||
    draft.location.author !== actor ||
    draft.location.space !== c.reportSpace ||
    (draft.status === "saving" && Date.now() - draft.at < 90000)
  )
    throw Error("Draft reconciliation unavailable");
  const result = await recoverDraft(
    draft.location,
    pageId.parse(payload.pageId),
  );
  const next = move(
    {
      ...s,
      investigation: {
        ...book,
        draft: { at: draft.at, status: "created", pageId: result.id },
      },
    },
    "accepted",
    owner,
    null,
    "Existing Confluence report linked",
    Date.now(),
  );
  if (!(await db.save(next))) throw Error("Refresh before linking");
  return result;
});
export async function brief(
  payload: { issueKey: string },
  context: { cloudId?: string },
) {
  try {
    const actor = (await jira(route`/rest/api/3/myself`, true)).accountId;
    const view = await access(issueKey.parse(payload.issueKey), actor);
    const { s, c, issue } = view;
    const b = s.investigation ?? investigation();
    const [related, messages] = await Promise.all([
      contextFor(view, context.cloudId),
      briefMessages(
        c,
        (b.sources ?? []).map((source) => source.url),
      ),
    ]);
    // Keep this agent read-only and exclude rollback instructions and raw guide bodies.
    const contextSummary = {
      graph: related.graph,
      partial: related.partial,
      items: related.items
        .slice(0, 5)
        .map(({ key, status, owner }) => ({ key, status, owner })),
      previous: related.history.items.map((item) => item.key),
      historyPartial: related.history.partial,
      impacts: related.impacts.map((group) => ({
        change: group.change,
        partial: group.partial,
        incidents: group.items.map((item) => item.key),
      })),
      hypotheses: related.hypotheses.slice(0, 4),
      guide: {
        title: related.guide.title,
        nextStep: related.guide.step?.stepId,
        failedAttempts: related.guide.step?.failed,
        url: related.guide.url,
        status: related.guide.status,
      },
    };
    const now = Date.now();
    const current = drafts(s, issue.key, now, c);
    console.info("NOCRelay incident brief served");
    return {
      issue: issue.key,
      observedAt: new Date(now).toISOString(),
      equipment: s.alarm?.equipment,
      phase: s.phase,
      reason: s.reason,
      deadline: s.due,
      scope: b.sites,
      cause: b.cause,
      fieldVerification: b.follow
        ? { key: b.follow.key, due: b.follow.by }
        : undefined,
      recovery: {
        confirmed: current.confirmed,
        previousVerificationAt:
          current.previousVerificationAt === undefined
            ? undefined
            : new Date(current.previousVerificationAt).toISOString(),
        expiredCount: current.expiredCount,
        summary: current.progress,
        freshnessMinutes: c.freshMinutes,
        observations: b.checks.slice(0, 30).map((check) => ({
          site: check.site,
          at: new Date(check.at).toISOString(),
          state: check.state,
          fresh: check.at <= now && now - check.at <= c.freshMinutes * 60000,
          reference: check.reference,
        })),
        truncated: b.checks.length > 30,
      },
      latest: b.entries
        .slice(-8)
        .map(({ at, description }) => ({ at, description })),
      // A URL is a pointer. The source platform controls who can open it.
      references: (b.sources ?? []).slice(-5),
      collaborationExcerpts: messages,
      next: current.outstanding,
      related: contextSummary,
    };
  } catch {
    console.warn("NOCRelay incident brief unavailable");
    return { unavailable: true };
  }
}
export const handler = resolver.getDefinitions();
