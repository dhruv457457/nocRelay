import { createHash } from "node:crypto";
import { z } from "zod";
import type { Config } from "./domain";
const token = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[^\u0000-\u001f]+$/);
const item = z
  .object({
    RootEvent: token,
    Equipment: token,
    Skill: token.or(z.literal("")),
    Severity: z.enum(["CRITICAL", "MAJOR", "MINOR"]),
    Symptom: token,
    Sites: z.array(token).min(1).max(100),
    ObservedSites: z.array(token).nullable(),
    Customers: z.array(token),
    Events: z.array(token).min(1),
    Start: z.iso.datetime(),
  })
  .refine(
    (i) =>
      i.Events.includes(i.RootEvent) &&
      new Set(i.Sites).size === i.Sites.length &&
      i.ObservedSites?.every((s) => i.Sites.includes(s)) !== false,
    "Review inconsistent incident scope",
  );
const batch = z.object({
  Source: token,
  AsOf: z.iso.datetime(),
  Incidents: z.array(item).max(50),
  Review: z.array(z.object({ Event: z.string().max(100), Reason: token })),
  DuplicateEvents: z.number().int().min(0),
  ClearedDevices: z.number().int().min(0),
});
function hash(values: unknown[]) {
  return createHash("sha256").update(JSON.stringify(values)).digest("hex");
}
export function preview(project: string, raw: string, c: Config, now: number) {
  if (typeof raw !== "string" || Buffer.byteLength(raw) > 160000)
    throw Error("Use a smaller snapshot");
  const b = batch.parse(JSON.parse(raw));
  const age = now - Date.parse(b.AsOf);
  const events = new Set<string>();
  const rows = b.Incidents.map((i) => {
    for (const event of i.Events) {
      if (events.has(event)) throw Error("Conflicting alarm groups");
      events.add(event);
    }
    const id = hash([project, b.Source, i.RootEvent]);
    const simulated = b.Source.startsWith("synthetic-");
    const hold = !c.enabled
      ? "Routing disabled"
      : !i.Skill
        ? "Resolve mixed skills"
        : Date.parse(i.Start) > Date.parse(b.AsOf)
          ? "Invalid start"
          : !simulated && (age < 0 || age > c.freshMinutes * 60000)
            ? "Refresh the snapshot"
            : "";
    const level = ({ CRITICAL: "P0", MAJOR: "P1", MINOR: "P2" } as const)[
      i.Severity
    ];
    const summary = (
      (simulated ? "[SIMULATION] " : "") +
      i.Equipment +
      " · " +
      i.Symptom +
      " · " +
      i.Sites.length +
      " potential sites"
    ).slice(0, 245);
    const fields = {
      project: { id: project },
      issuetype: { id: c.issueType },
      summary,
      labels: ["nocrelay-" + id],
      priority: { id: c.priorities[level] },
      [c.equipment]: i.Equipment,
      [c.skill]: i.Skill,
      [c.severity]: i.Severity,
      ...(c.symptom ? { [c.symptom]: i.Symptom } : {}),
    };
    return {
      id,
      fields,
      hold,
      level,
      summary,
      eventIds: i.Events,
      source: b.Source,
      equipment: i.Equipment,
      symptom: i.Symptom,
      affectedCustomers: new Set(i.Customers).size,
      sites: i.Sites,
      observed: i.ObservedSites ?? [],
      events: i.Events.length,
      started: i.Start,
      simulated,
      revision: hash([b.AsOf, i, fields]),
    };
  });
  return {
    source: b.Source,
    asOf: b.AsOf,
    rows,
    review: b.Review,
    duplicates: b.DuplicateEvents,
  };
}
export type ImportRow = ReturnType<typeof preview>["rows"][number];
export type ImportPorts = {
  reserve: (id: string) => Promise<boolean>;
  create: (fields: ImportRow["fields"]) => Promise<string>;
  complete: (id: string, issue: string) => Promise<void>;
};
export async function importOne(row: ImportRow, p: ImportPorts) {
  if (row.hold) throw Error(row.hold);
  if (!(await p.reserve(row.id)))
    return { status: "reserved", label: "nocrelay-" + row.id };
  try {
    const issue = await p.create(row.fields);
    await p.complete(row.id, issue);
    return { status: "created", issue };
  } catch {
    // Jira may already have created the ticket. A second POST is unsafe.
    return { status: "uncertain", label: "nocrelay-" + row.id };
  }
}
