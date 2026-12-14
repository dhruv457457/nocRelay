import type { Config, State } from "./domain";
import { move } from "./domain";
import { recovery } from "./investigation";
import * as db from "./store";

export type RecoveryWatch = {
  status: "observing" | "recurrence" | "noObservation";
  source: string;
  closedAt: number;
  until: number;
  candidate?: string;
  signalAt?: number;
};
const interval = 5 * 60_000;

export async function checkRecoveryWatch(s: State, c: Config, now: number) {
  if (s.phase !== "closed" || !s.alarm) return s;
  if (!c.monitorMinutes) {
    if (s.watch?.status !== "observing" || s.due === null) return s;
    const stopped = move(
      { ...s, watch: undefined },
      "closed",
      s.owner,
      null,
      "Monitoring disabled",
      now,
    );
    return (await db.save(stopped)) ? stopped : undefined;
  }
  const book = s.investigation;
  let watch = s.watch;
  if (!watch) {
    const closedAt = s.history.at(-1)?.at ?? now;
    if (
      !book?.verifiedAt ||
      book.follow ||
      book.fieldRequest ||
      !recovery(book, closedAt, c.freshMinutes, c.stabilityMinutes).ready
    )
      return s;
    const scope = await db.scopeFor(s.id, s.project);
    if (!scope?.source || scope.simulated) return s;
    watch = {
      status: "observing",
      source: scope.source,
      closedAt,
      until: closedAt + c.monitorMinutes * 60_000,
    };
  }
  if (watch.status !== "observing" || (s.due !== null && s.due > now)) return s;
  const by = Math.min(now, watch.until);
  const candidate = await db.recurrence(
    s.project,
    s.id,
    watch.source,
    s.alarm.equipment,
    watch.closedAt,
    by,
    s.alarm.symptom,
  );
  const signalAt =
    c.feedSource === watch.source
      ? await db.feedRecurrence(
          s.project,
          watch.source,
          s.alarm.equipment,
          watch.closedAt,
          by,
          s.alarm.symptom,
        )
      : undefined;
  const nextStatus =
    candidate || signalAt
      ? "recurrence"
      : now >= watch.until
        ? "noObservation"
        : "observing";
  const next: State = move(
    { ...s, watch: { ...watch, status: nextStatus, candidate, signalAt } },
    "closed",
    s.owner,
    nextStatus === "observing" ? Math.min(now + interval, watch.until) : null,
    nextStatus === "recurrence"
      ? "New matching alarm · review reopening"
      : nextStatus === "noObservation"
        ? "Monitoring window ended · recovery requires independent telemetry"
        : "Monitoring matching alarm observations",
    now,
  );
  return (await db.save(next)) ? next : undefined;
}
