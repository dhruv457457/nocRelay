import type { Investigation } from "./investigation";
import type { RecoveryWatch } from "./recovery-watch";
import { z } from "zod";
const id = z.string().trim().min(1).max(128);
const field = z.string().regex(/^customfield_[0-9]+$/);
const guideRule = z.object({
  pageId: z.string().regex(/^\d+$/),
  version: z.number().int().positive(),
  stepIds: z
    .array(z.string().regex(/^[A-Za-z0-9_.-]{1,32}$/))
    .min(1)
    .max(30)
    .refine((ids) => new Set(ids).size === ids.length)
    .optional(),
  skill: id,
  equipment: id.optional(),
  symptom: id.optional(),
});
export const settings = z
  .object({
    stabilityMinutes: z.number().int().min(0).max(1440).default(0),
    freshMinutes: z.number().int().min(1).max(1440).default(15),
    monitorMinutes: z.number().int().min(0).max(1440).optional(),
    feedSource: id.optional(),
    collaboration: z
      .object({
        slack: z
          .array(
            z.object({
              host: z.string().regex(/^[a-z0-9-]+\.slack\.com$/i),
              channel: z.string().regex(/^C[A-Z0-9]{4,30}$/),
            }),
          )
          .max(20)
          .optional(),
        teams: z
          .array(
            z.object({
              team: z.uuid(),
              channel: z.string().regex(/^19:[a-z0-9_@.:-]{10,200}$/i),
            }),
          )
          .max(20)
          .optional(),
      })
      .optional(),
    reportSpace: z.string().regex(/^\d+$/).optional(),
    fieldRequest: z
      .object({
        issueType: z.string().regex(/^\d+$/),
        linkType: z.string().regex(/^\d+$/),
      })
      .optional(),
    enabled: z.boolean().default(true),
    guide: guideRule.optional(),
    guides: z.array(guideRule).max(40).optional(),
    symptom: field.optional(),
    changeType: id.optional(),
    changeTime: field.optional(),
    rollbackField: field.optional(),
    issueType: id,
    equipment: field,
    skill: field,
    severity: field,
    priorities: z.object({ P0: id, P1: id, P2: id }),
    ackMinutes: z.number().int().min(1).max(1440),
    roster: z
      .array(
        z
          .object({
            account: id,
            displayName: id.optional(),
            skills: z.array(id).min(1).max(32),
            available: z.boolean(),
            start: z.iso.datetime(),
            end: z.iso.datetime(),
          })
          .refine((r) => Date.parse(r.end) > Date.parse(r.start)),
      )
      .min(1)
      .max(100),
    escalationLead: id,
  })
  .refine(
    (c) =>
      c.stabilityMinutes <= c.freshMinutes &&
      (!c.fieldRequest || c.fieldRequest.issueType !== c.issueType) &&
      !c.escalationLead.startsWith("replace-") &&
      !c.roster.some((r) => r.account.startsWith("replace-")) &&
      new Set(Object.values(c.priorities)).size === 3 &&
      new Set(c.roster.map((r) => r.account)).size === c.roster.length &&
      new Set([c.equipment, c.skill, c.severity, c.symptom]).size === 4,
    "Duplicate account or field",
  );
export type Config = z.infer<typeof settings> & { demoLabel?: string };
export type Alarm = {
  equipment: string;
  skill: string;
  severity: string;
  symptom?: string;
};
export function approvedGuide(c: Config, a?: Alarm) {
  if (!a) return;
  const normalize = (value?: string) => value?.trim().toLowerCase();
  const matches = (c.guides ?? []).filter(
    (rule) =>
      normalize(rule.skill) === normalize(a.skill) &&
      (!rule.equipment ||
        normalize(rule.equipment) === normalize(a.equipment)) &&
      (!rule.symptom || normalize(rule.symptom) === normalize(a.symptom)),
  );
  const score = (rule: z.infer<typeof guideRule>) =>
    Number(!!rule.equipment) + Number(!!rule.symptom);
  if (!matches.length) {
    return c.guide &&
      normalize(c.guide.skill) === normalize(a.skill) &&
      (!c.guide.equipment ||
        normalize(c.guide.equipment) === normalize(a.equipment)) &&
      (!c.guide.symptom || normalize(c.guide.symptom) === normalize(a.symptom))
      ? c.guide
      : undefined;
  }
  matches.sort((a, b) => score(b) - score(a));
  return matches[1] && score(matches[0]) === score(matches[1])
    ? undefined
    : matches[0];
}
export function normalize(f: Record<string, unknown>, c: Config): Alarm {
  if (c.demoLabel) {
    if (Array.isArray(f.labels) && f.labels.includes(c.demoLabel))
      return { equipment: "R7", skill: "transport", severity: "MAJOR" };
    return { equipment: "", skill: "", severity: "" };
  }
  const get = (key: string) => {
    const raw = f[key];
    const value = typeof raw === "string" ? raw : (raw as any)?.value;
    return typeof value === "string" ? value.trim() : "";
  };
  return {
    equipment: get(c.equipment),
    skill: get(c.skill).toLowerCase(),
    severity: get(c.severity).toUpperCase(),
    ...(c.symptom ? { symptom: get(c.symptom).toLowerCase() } : {}),
  };
}
export function scopeChanged(previous: Alarm | undefined, current: Alarm) {
  return (
    !!previous &&
    (previous.equipment !== current.equipment ||
      previous.skill !== current.skill ||
      previous.severity !== current.severity ||
      (previous.symptom || "") !== (current.symptom || ""))
  );
}
export function triage(a: Alarm) {
  if (!a.equipment || !a.skill) return null;
  return (
    ({ CRITICAL: "P0", MAJOR: "P1", MINOR: "P2" } as const)[
      a.severity as "CRITICAL" | "MAJOR" | "MINOR"
    ] ?? null
  );
}
export function candidates(
  c: Config,
  a: Alarm,
  loads: Record<string, number>,
  now: number,
  excluded: string[],
) {
  return c.roster
    .filter(
      (r) =>
        r.available &&
        Date.parse(r.start) <= now &&
        now < Date.parse(r.end) &&
        r.skills.some((s) => s.toLowerCase() === a.skill) &&
        !excluded.includes(r.account),
    )
    .map((r) => r.account)
    .sort((x, y) => (loads[x] ?? 0) - (loads[y] ?? 0) || x.localeCompare(y));
}
export type Phase =
  | "pending"
  | "assigning"
  | "waiting"
  | "accepted"
  | "escalating"
  | "escalated"
  | "manual"
  | "closed";
export interface State {
  id: string;
  project: string;
  version: number;
  phase: Phase;
  owner: string | null;
  due: number | null;
  reason: string;
  history: { at: number; phase: Phase; reason: string; owner: string | null }[];
  alarm?: Alarm;
  declined?: string[];
  investigation?: Investigation;
  watch?: RecoveryWatch;
  resetAtVersion?: number;
  timing?: { intake: number; assigned?: number; accepted?: number };
  handoff?: { from: string; to: string; expires: number; note: string };
  dispatch?: "handoff" | "initial" | "timeout" | "coverage";
  retries?: number;
  priority?: string;
  previous?: string | null;
}
export function initial(id: string, project: string): State {
  return {
    id,
    project,
    version: 0,
    timing: { intake: Date.now() },
    phase: "pending",
    owner: null,
    due: 0,
    reason: "New",
    history: [],
  };
}
export function move(
  s: State,
  phase: Phase,
  owner: string | null,
  due: number | null,
  reason: string,
  at: number,
): State {
  const reset = s.resetAtVersion === s.version + 1;
  const timing: NonNullable<State["timing"]> = reset
    ? { intake: at }
    : { ...s.timing, intake: Math.min(s.timing?.intake ?? at, at) };
  if (
    owner &&
    (phase === "waiting" || phase === "escalated" || phase === "accepted")
  )
    timing.assigned ??= at;
  if (owner && phase === "accepted") timing.accepted ??= at;
  return {
    ...s,
    timing,
    phase,
    owner,
    due,
    reason,
    version: s.version + 1,
    history: [...(reset ? [] : s.history), { at, phase, owner, reason }].slice(
      -50,
    ),
  };
}
export function reply(
  s: State,
  user: string,
  version: number,
  ack: boolean,
  now: number,
) {
  if (
    (s.phase !== "waiting" && !(s.phase === "escalated" && ack)) ||
    s.owner !== user ||
    s.version !== version ||
    (s.phase === "waiting" && now >= (s.due ?? 0))
  )
    throw Error("Assignment changed or expired. Refresh.");
  return move(
    ack ? s : { ...s, declined: [...new Set([...(s.declined ?? []), user])] },
    ack ? "accepted" : "pending",
    user,
    ack ? null : now,
    ack ? "Acknowledged" : "Declined",
    now,
  );
}
