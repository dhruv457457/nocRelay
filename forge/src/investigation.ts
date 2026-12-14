import { z } from "zod";
import type { DraftLocation } from "./confluence-draft";
import { collaborationLink } from "./collaboration";
import {
  approvedGuide,
  candidates,
  move,
  type Config,
  type State,
} from "./domain";

const text = z.string().trim().min(1).max(900);
const site = z.string().trim().min(1).max(100);
const scope = z
  .array(site)
  .min(1)
  .max(100)
  .refine((xs) => new Set(xs).size === xs.length);
const observation = z.enum(["failed", "restored"]);
export const command = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("scope"),
    sites: scope,
    started: z.iso.datetime(),
  }),
  z.object({
    kind: z.literal("evidence"),
    note: text,
    source: z.enum([
      "Monitoring",
      "Field team",
      "Service check",
      "Guide step",
      "Shift update",
    ]),
    reference: site,
  }),
  z.object({
    kind: z.literal("observe"),
    site,
    state: observation,
    reference: site,
    at: z.iso.datetime(),
  }),
  z.object({ kind: z.literal("cause"), note: text, confirmed: z.boolean() }),
  z.object({ kind: z.literal("reference"), link: collaborationLink }),
  z.object({
    kind: z.literal("collaborationFinding"),
    url: z.url().max(600),
    revision: z.string().regex(/^[a-f0-9]{64}$/),
    note: text,
  }),
  z.object({
    kind: z.literal("offer"),
    account: z.string().min(1).max(128),
    note: text,
  }),
  z.object({ kind: z.literal("take") }),
  z.object({ kind: z.literal("reject") }),
  z.object({ kind: z.literal("withdraw") }),
  z.object({ kind: z.literal("verify") }),
  z.object({
    kind: z.literal("guideStep"),
    pageId: z.string().regex(/^\d+$/),
    version: z.number().int().positive(),
    stepId: site,
    outcome: z.enum(["passed", "failed", "skipped", "blocked"]),
    reference: site,
  }),
  z.object({
    kind: z.literal("follow"),
    key: z.string().regex(/^[A-Z][A-Z0-9_]*-[1-9]\d*$/),
    note: text,
    by: z.iso.datetime(),
  }),
  z.object({ kind: z.literal("finishFollow"), reference: site }),
]);
export type Command = z.infer<typeof command>;
export type Investigation = {
  procedure?: {
    pageId: string;
    version: number;
    passed: string[];
    skipped?: string[];
    blocked?: Record<string, number>;
    failures: Record<string, number>;
  };
  follow?: { key: string; note: string; by: number };
  fieldRequest?: {
    label: string;
    note: string;
    by: number;
    at: number;
    issueType?: string;
  };
  sites: string[];
  started?: number;
  verifiedAt?: number;
  cause?: { note: string; confirmed: boolean };
  checks: {
    site: string;
    state: "failed" | "restored";
    since?: number;
    at: number;
    reference: string;
  }[];
  entries: { at: number; actor: string; description: string }[];
  sources?: {
    at: number;
    source: string;
    url: string;
    finding?: { note: string; at: number };
  }[];
  trainingReportSpace?: string;
  draft?: {
    at: number;
    status: "saving" | "created" | "uncertain";
    pageId?: string;
    location?: DraftLocation;
  };
};
export function investigation(): Investigation {
  return { sites: [], checks: [], entries: [] };
}
export function recovery(
  book: Investigation,
  now: number,
  minutes: number,
  stability = 0,
) {
  const checks = new Map(book.checks.map((check) => [check.site, check]));
  const pending: string[] = [];
  const expired: string[] = [];
  for (const site of book.sites) {
    const check = checks.get(site);
    if (check?.state === "restored" && now - check.at > minutes * 60000)
      expired.push(site);
    if (
      check?.state !== "restored" ||
      check.at > now ||
      check.at - (check.since ?? check.at) < stability * 60000 ||
      now - check.at > minutes * 60000
    ) {
      pending.push(site);
    }
  }
  return { pending, expired, ready: book.sites.length > 0 && !pending.length };
}
export function eligible(s: State, c: Config, now: number) {
  if (!s.alarm || !s.owner) return [];
  return candidates(c, s.alarm, {}, now, [s.owner]);
}
export function apply(
  s: State,
  c: Config,
  actor: string,
  cmd: Command,
  now: number,
  reconcileFieldRequest = false,
): State {
  const b = structuredClone(s.investigation ?? investigation());
  const h = s.handoff;
  const incoming = cmd.kind === "take" || cmd.kind === "reject";
  if (s.phase !== "accepted" || !s.owner)
    throw Error("Accept responsibility first");
  if (incoming) {
    if (!h || h.to !== actor || h.from !== s.owner || now >= h.expires)
      throw Error("Offer unavailable");
  } else if (actor !== s.owner)
    throw Error("Only the current owner may record evidence");
  if (b.draft?.status === "saving" && now - b.draft.at < 90000)
    throw Error("Report save in progress");
  if (b.draft?.status === "saving") b.draft.status = "uncertain";
  const entry = (description: string) => {
    if (b.entries.length >= 150)
      throw Error("Review log at capacity. Archive before continuing.");
    b.entries.push({ actor, at: now, description });
  };
  const record = (reason: string) =>
    move(
      { ...s, investigation: b, handoff: undefined },
      "accepted",
      s.owner,
      null,
      reason,
      now,
    );
  switch (cmd.kind) {
    case "scope": {
      const start = Date.parse(cmd.started);
      if (start > now) throw Error("Check incident start");
      b.started = start;
      b.sites = cmd.sites;
      b.checks = [];
      delete b.verifiedAt;
      delete b.cause;
      delete b.procedure;
      entry(
        "Confirmed scope from " +
          new Date(start).toISOString() +
          " · " +
          b.sites.join(", "),
      );
      break;
    }
    case "evidence":
      entry(cmd.source + " [" + cmd.reference + "] " + cmd.note);
      delete b.verifiedAt;
      break;
    case "reference": {
      const saved = b.sources ?? [];
      if (saved.some((source) => source.url === cmd.link.url))
        throw Error("Reference already saved");
      if (saved.length >= 20) throw Error("Reference limit reached");
      b.sources = [...saved, { ...cmd.link, at: now }];
      entry("Added a source reference · " + cmd.link.source);
      break;
    }
    case "collaborationFinding": {
      const source = b.sources?.find((item) => item.url === cmd.url);
      if (!source || source.finding)
        throw Error("This reference cannot receive a finding");
      source.finding = { note: cmd.note, at: now };
      entry("Reviewed " + source.source + " finding · " + cmd.note);
      break;
    }
    case "observe": {
      const at = Date.parse(cmd.at);
      if (
        !b.sites.includes(cmd.site) ||
        at > now ||
        at < (b.started ?? 0) ||
        b.checks.some((x) => x.site === cmd.site && x.at >= at)
      )
        throw Error("Site missing or observation out of order");
      const previous = b.checks.find((x) => x.site === cmd.site);
      const since =
        previous?.state === "restored" &&
        at - previous.at <= c.freshMinutes * 60000
          ? (previous.since ?? previous.at)
          : at;
      b.checks = b.checks.filter((x) => x.site !== cmd.site);
      b.checks.push({
        site: cmd.site,
        state: cmd.state,
        since: cmd.state === "restored" ? since : undefined,
        reference: cmd.reference,
        at,
      });
      delete b.verifiedAt;
      entry(
        cmd.site +
          " · " +
          cmd.state +
          " at " +
          cmd.at +
          " [" +
          cmd.reference +
          "]",
      );
      break;
    }
    case "cause":
      b.cause = { note: cmd.note, confirmed: cmd.confirmed };
      entry(
        (cmd.confirmed
          ? "Engineer-confirmed cause · "
          : "Cause unresolved · ") + cmd.note,
      );
      break;
    case "offer": {
      if (h || b.fieldRequest || !eligible(s, c, now).includes(cmd.account))
        throw Error("Offer unavailable or engineer off shift");
      entry("Transfer requested · " + cmd.note);
      return move(
        {
          ...s,
          investigation: b,
          handoff: {
            to: cmd.account,
            from: s.owner,
            expires: now + c.ackMinutes * 60000,
            note: cmd.note,
          },
        },
        "accepted",
        s.owner,
        now + c.ackMinutes * 60000,
        "Awaiting incoming analyst",
        now,
      );
    }
    case "reject":
    case "withdraw":
      if (!h) throw Error("Offer no longer active");
      entry(
        cmd.kind === "reject"
          ? "Incoming analyst declined"
          : "Owner withdrew transfer",
      );
      return record("Owner retained");
    case "take":
      if (!eligible(s, c, now).includes(actor))
        throw Error("Shift or qualification changed");
      entry("Incoming analyst accepted the transfer");
      return move(
        {
          ...s,
          investigation: b,
          previous: s.owner,
          dispatch: "handoff",
          priority: undefined,
        },
        "assigning",
        actor,
        now,
        "Transfer accepted",
        now,
      );
    case "follow": {
      const by = Date.parse(cmd.by);
      if (b.follow || b.fieldRequest || (by <= now && !reconcileFieldRequest))
        throw Error("Check the open request and due time");
      b.follow = { key: cmd.key, note: cmd.note, by };
      entry("Specialist verification due by " + cmd.by + " · " + cmd.note);
      delete b.verifiedAt;
      break;
    }
    case "finishFollow":
      if (!b.follow) throw Error("No pending specialist verification");
      delete b.follow;
      entry("Specialist response recorded · " + cmd.reference);
      break;
    case "guideStep": {
      const guide = approvedGuide(c, s.alarm);
      if (
        !guide?.stepIds ||
        guide.pageId !== cmd.pageId ||
        guide.version !== cmd.version ||
        guide.skill.toLowerCase() !== s.alarm?.skill
      )
        throw Error("Guide changed");
      const session =
        b.procedure?.pageId === guide.pageId &&
        b.procedure.version === guide.version
          ? b.procedure
          : {
              pageId: guide.pageId,
              version: guide.version,
              passed: [] as string[],
              failures: {} as Record<string, number>,
            };
      if (
        guide.stepIds.find(
          (id) =>
            !session.passed.includes(id) && !session.skipped?.includes(id),
        ) !== cmd.stepId
      )
        throw Error("Refresh the current guide step");
      const id = cmd.stepId;
      if (cmd.outcome === "passed") session.passed.push(id);
      else if (cmd.outcome === "skipped")
        session.skipped = [...(session.skipped ?? []), id];
      else if (cmd.outcome === "blocked")
        session.blocked = {
          ...session.blocked,
          ["step:" + id]: (session.blocked?.["step:" + id] ?? 0) + 1,
        };
      else if (cmd.outcome === "failed")
        session.failures["step:" + id] =
          (session.failures["step:" + id] ?? 0) + 1;
      b.procedure = session;
      delete b.verifiedAt;
      entry(
        "Guide v" +
          cmd.version +
          " · " +
          id +
          " " +
          cmd.outcome +
          " [" +
          cmd.reference +
          "]",
      );
      if (cmd.outcome === "failed" && session.failures["step:" + id] === 2)
        entry(
          "Repeated failed check · ask the procedure owner to review step " +
            id,
        );
      break;
    }
    case "verify":
      if (b.follow || b.fieldRequest)
        throw Error("Check the specialist response first");
      if (!recovery(b, now, c.freshMinutes, c.stabilityMinutes).ready)
        throw Error("Fresh confirmation required for every site");
      b.verifiedAt = now;
      entry("Recovery reviewed across all listed sites");
      break;
  }
  if (h) entry("Previous transfer cancelled after investigation changed");
  return record(
    h ? "Changed evidence · renew handoff" : "Investigation updated",
  );
}
export function drafts(s: State, issueKey: string, now: number, c: Config) {
  const b = s.investigation ?? investigation();
  const { pending, expired, ready } = recovery(
    b,
    now,
    c.freshMinutes,
    c.stabilityMinutes,
  );
  const confirmed = ready && !!b.verifiedAt && !b.follow && !b.fieldRequest;
  const previousVerificationAt = b.verifiedAt;
  const allPendingExpired =
    pending.length > 0 && expired.length === pending.length;
  const siteSummary =
    pending.slice(0, 4).join(", ") +
    (pending.length > 4 ? " and " + (pending.length - 4) + " more" : "");
  const outstanding = b.fieldRequest
    ? "Confirm linked specialist task"
    : b.follow
      ? (b.follow.by <= now ? "Overdue · " : "Follow up · ") +
        b.follow.note +
        " by " +
        new Date(b.follow.by).toISOString()
      : !b.sites.length
        ? "Confirm affected sites"
        : pending.length
          ? (allPendingExpired ? "Recheck " : "Verify ") + siteSummary
          : confirmed
            ? "Review follow-up monitoring"
            : "Review recovery evidence";
  const cause = b.cause
    ? (b.cause.confirmed ? "Confirmed by engineer · " : "Unresolved · ") +
      b.cause.note
    : "Unconfirmed";
  const timing = s.timing;
  const elapsed = (end?: number) =>
    end === undefined || !timing
      ? "Pending"
      : Math.max(0, end - timing.intake) + " ms";
  const progress = b.sites.length
    ? b.sites.length -
      pending.length +
      " of " +
      b.sites.length +
      " sites meet recovery checks"
    : "Impact unconfirmed";
  const handover = [
    issueKey + " · " + (s.alarm?.equipment || "Equipment unconfirmed"),
    "Owner · " +
      (c.roster.find((r) => r.account === s.owner)?.displayName ??
        s.owner ??
        "Unassigned"),
    progress,
    "Cause · " + cause,
    "Next action · " + outstanding,
    ...(s.handoff ? ["Outgoing analyst · " + s.handoff.note] : []),
    ...b.entries
      .slice(-3)
      .map((e) => new Date(e.at).toISOString() + " · " + e.description),
  ];
  const timeline = [
    ...s.history
      .filter((h) => h.reason !== "Investigation updated")
      .map((h) => ({
        at: h.at,
        description: [h.phase, h.owner ?? "Unassigned", h.reason].join(" · "),
      })),
    ...b.entries.map((e) => ({
      at: e.at,
      description: e.actor + " · " + e.description,
    })),
  ].sort((a, b) => a.at - b.at);
  const lines = [
    issueKey + " · Internal incident review",
    "Ownership · " + s.phase,
    "Equipment · " + (s.alarm?.equipment || "Unknown"),
    "Scope · " + (b.sites.join(", ") || "Pending"),
    "Recovery · " +
      (confirmed
        ? "Verified at " + new Date(b.verifiedAt!).toISOString()
        : previousVerificationAt
          ? "Previously verified at " +
            new Date(previousVerificationAt).toISOString() +
            " · recheck required"
          : "Verification required"),
    "Cause · " + cause,
    "Verification policy · latest check within " +
      c.freshMinutes +
      " min" +
      (c.stabilityMinutes
        ? " · restored observations spanning " + c.stabilityMinutes + " min"
        : " · one fresh observation per site"),
    "Next action · " + outstanding,
    "First assignment observed after intake · " + elapsed(timing?.assigned),
    "First acceptance after intake · " + elapsed(timing?.accepted),
    "Incident timeline (UTC)",
    ...timeline.map(
      (e) => new Date(e.at).toISOString() + " · " + e.description,
    ),
  ];
  const customer = confirmed
    ? "Our checks indicate that service has recovered. We are continuing to monitor it."
    : previousVerificationAt
      ? "Our team is rechecking service status. We will share an update when those checks are complete."
      : "Our team is investigating the service interruption. We will provide another update once we have verified service status.";
  return {
    handover,
    progress,
    cause,
    customerSubject: confirmed
      ? "Service update · Recovery verified"
      : previousVerificationAt
        ? "Service update · Verification in progress"
        : "Service update · Investigation in progress",
    internal: lines.join("\n"),
    customer,
    outstanding,
    confirmed,
    previousVerificationAt,
    expiredCount: expired.length,
    canVerify: ready && !confirmed && !b.follow && !b.fieldRequest,
  };
}
