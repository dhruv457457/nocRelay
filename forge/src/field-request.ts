import { createHash } from "node:crypto";
import { route } from "@forge/api";
import { z } from "zod";
import { access, jira, JiraError } from "./atlassian";
import { issueKey } from "./context";
import { move } from "./domain";
import { apply, investigation } from "./investigation";
import { save } from "./store";

const request = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create"),
    version: z.number().int(),
    note: z.string().trim().min(1).max(900),
    by: z.iso.datetime(),
  }),
  z.object({
    action: z.literal("reconcile"),
    version: z.number().int(),
    key: issueKey,
  }),
]);

export async function fieldRequest(id: string, actor: string, input: unknown) {
  const intent = request.parse(input);
  const view = await access(id, actor);
  const { s, c, issue, owner, closed } = view;
  const policy = c.fieldRequest;
  if (
    !policy ||
    closed ||
    actor !== owner ||
    owner !== s.owner ||
    s.phase !== "accepted" ||
    s.version !== intent.version ||
    s.handoff
  ) {
    throw Error("Refresh the incident and confirm field request access");
  }
  const now = Date.now();
  const book = structuredClone(s.investigation ?? investigation());
  if (
    book.follow ||
    book.draft?.status === "saving" ||
    book.entries.length > 147
  )
    throw Error("Finish pending work before requesting another check");
  const current = book.fieldRequest;
  async function confirmTask(key: string, label: string, type: string) {
    const task = await jira(
      route`/rest/api/3/issue/${key}?fields=project,issuetype,labels,issuelinks`,
      true,
    );
    const fields = task.fields;
    return (
      fields.project.id === s.project &&
      fields.issuetype.id === type &&
      Array.isArray(fields.labels) &&
      fields.labels.includes(label) &&
      fields.issuelinks?.some(
        (link: {
          inwardIssue?: { key?: string };
          outwardIssue?: { key?: string };
        }) =>
          link.inwardIssue?.key === issue.key ||
          link.outwardIssue?.key === issue.key,
      )
    );
  }
  if (intent.action === "reconcile") {
    if (!current) throw Error("No pending task creation");
    if (
      !(await confirmTask(
        intent.key,
        current.label,
        current.issueType ?? policy.issueType,
      ))
    ) {
      throw Error(
        "Select the linked specialist task with the original request label",
      );
    }
    const restored = {
      ...s,
      investigation: { ...book, fieldRequest: undefined },
    };
    const next = apply(
      restored,
      c,
      actor,
      {
        kind: "follow",
        key: intent.key,
        note: current.note,
        by: new Date(current.by).toISOString(),
      },
      now,
      true,
    );
    if (!(await save(next))) throw Error("Refresh the incident");
    return { status: "created" as const, key: intent.key };
  }
  if (current || Date.parse(intent.by) <= now)
    throw Error("Review the pending request or choose a future deadline");
  const marker =
    "nocrelay-field-" +
    createHash("sha256")
      .update(s.id + ":" + s.version)
      .digest("hex")
      .slice(0, 24);
  const tracking = {
    label: marker,
    note: intent.note,
    by: Date.parse(intent.by),
    at: now,
    issueType: policy.issueType,
  };
  book.fieldRequest = tracking;
  delete book.verifiedAt;
  const claim = move(
    { ...s, investigation: book },
    "accepted",
    owner,
    null,
    "Creating linked specialist task",
    now,
  );
  if (!(await save(claim))) throw Error("Request already changed");
  let result: unknown;
  try {
    const paragraphs = [
      "Incident: " + issue.key,
      "Equipment: " + (s.alarm?.equipment ?? "Unconfirmed"),
      "Sites: " + (book.sites.join(", ") || "Unconfirmed"),
      "Question: " + intent.note,
      "Response due: " + intent.by,
    ];
    result = await jira(
      route`/rest/api/3/issue`,
      true,
      {
        fields: {
          project: { id: s.project },
          issuetype: { id: policy.issueType },
          labels: [marker],
          summary: ("Verify service · " + issue.key).slice(0, 255),
          description: {
            type: "doc",
            version: 1,
            content: paragraphs.map((text) => ({
              type: "paragraph",
              content: [{ type: "text", text }],
            })),
          },
        },
        update: {
          issuelinks: [
            {
              add: {
                type: { id: policy.linkType },
                outwardIssue: { key: issue.key },
              },
            },
          ],
        },
      },
      "POST",
    );
  } catch (error) {
    if (
      error instanceof JiraError &&
      [400, 401, 403, 404, 422].includes(error.status)
    ) {
      delete book.fieldRequest;
      if (
        await save(
          move(
            { ...claim, investigation: book },
            "accepted",
            owner,
            null,
            "Specialist task rejected by Jira",
            Date.now(),
          ),
        )
      ) {
        return { status: "rejected" as const };
      }
    }
    return { status: "uncertain" as const, label: marker };
  }
  const created = z.object({ key: issueKey }).safeParse(result);
  if (
    created.success &&
    (await confirmTask(created.data.key, marker, policy.issueType).catch(
      () => false,
    ))
  ) {
    const next = apply(
      { ...claim, investigation: { ...book, fieldRequest: undefined } },
      c,
      actor,
      {
        kind: "follow",
        key: created.data.key,
        note: intent.note,
        by: intent.by,
      },
      Date.now(),
      true,
    );
    if (await save(next))
      return { status: "created" as const, key: created.data.key };
  }
  return { status: "uncertain" as const, label: marker };
}
