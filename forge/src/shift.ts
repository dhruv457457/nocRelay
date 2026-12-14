import { z } from "zod";
import { access, assignable } from "./atlassian";
import { reply, triage } from "./domain";
import { apply, drafts, eligible } from "./investigation";
import { save, shiftIds } from "./store";
import { send } from "./workers";

const request = z.object({
  offset: z.number().int().min(0).max(100000).default(0),
  response: z
    .object({
      id: z.string().regex(/^\d+$/),
      version: z.number().int().min(0),
      action: z.enum(["acknowledge", "decline", "take", "reject", "withdraw"]),
    })
    .optional(),
});
type View = Awaited<ReturnType<typeof access>>;
type Response = NonNullable<z.infer<typeof request>["response"]>;
type Action = Response["action"];

function describe(
  { s, owner, c, closed, issue }: View,
  actor: string,
  now: number,
) {
  if (closed || !owner || owner !== s.owner) return;
  const mine = owner === actor;
  const h = s.handoff;
  const active =
    !!h && h.expires > now && h.from === owner && s.phase === "accepted";
  const incoming = active && h.to === actor;
  if (!mine && !incoming) return;
  const actions: Action[] = [];
  const report = drafts(s, issue.key, now, c);
  const name = (id: string) =>
    c.roster.find((r) => r.account === id)?.displayName ?? "Analyst";
  let status: string;
  if (incoming) {
    status = "Handover from " + name(owner);
    if (eligible(s, c, now).includes(actor)) actions.push("take");
    actions.push("reject");
  } else if (s.phase === "waiting") {
    const onTime = (s.due ?? 0) > now;
    status = onTime
      ? "Awaiting your acknowledgement"
      : "Acknowledgement expired · escalation pending";
    if (onTime) actions.push("acknowledge", "decline");
  } else if (s.phase === "escalated") {
    status = "Escalated to you";
    actions.push("acknowledge");
  } else if (s.phase === "accepted") {
    status = active
      ? "Offered to " + name(h.to) + " · you remain responsible"
      : "Owned by you";
    if (active) actions.push("withdraw");
  } else return;
  return {
    id: s.id,
    key: issue.key,
    version: s.version,
    status,
    actions,
    equipment: s.alarm?.equipment,
    priority: s.alarm && triage(s.alarm),
    simulation: !!c.demoLabel,
    due: s.phase === "waiting" ? s.due : active ? h.expires : null,
    note: active ? h.note : undefined,
    pending:
      s.phase === "waiting"
        ? actions.length
          ? "Accept or decline responsibility"
          : "Awaiting escalation"
        : s.phase === "escalated"
          ? "Acknowledge the escalation"
          : report.outstanding,
    previousVerificationAt: report.previousVerificationAt,
    expiredCount: report.expiredCount,
    recoveryConfirmed: report.confirmed,
    progress: report.progress,
    cause: "Cause · " + report.cause,
  };
}

export async function myShift(actor: string, input: unknown) {
  if (!actor) throw Error("Sign in required");
  const { offset, response } = request.parse(input ?? {});
  if (response) {
    const { id, action, version } = response;
    const view = await access(id, actor);
    const { s, c, issue } = view;
    if (
      version !== s.version ||
      !describe(view, actor, Date.now())?.actions.includes(action)
    )
      throw Error("Stale response");
    if (action === "take" && !(await assignable(issue.key, actor)))
      throw Error("Cannot assign");
    const next =
      action === "acknowledge" || action === "decline"
        ? reply(s, actor, version, action === "acknowledge", Date.now())
        : apply(s, c, actor, { kind: action }, Date.now());
    if (!(await save(next))) throw Error("Refresh required");
    if (next.phase === "assigning" || next.phase === "pending") await send(id);
  }
  const ids = await shiftIds(actor, offset);
  const rows = await Promise.allSettled(
    ids
      .slice(0, 6)
      .map(async (id) => describe(await access(id, actor), actor, Date.now())),
  );
  return {
    rows: rows.flatMap((r) =>
      r.status === "fulfilled" && r.value ? [r.value] : [],
    ),
    incomplete: rows.some((r) => r.status === "rejected"),
    more: ids.length > 6,
    offset,
  };
}
export type ShiftPage = Awaited<ReturnType<typeof myShift>>;
export type ShiftResponse = Response;
