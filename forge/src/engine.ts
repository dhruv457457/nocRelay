import {
  type State,
  type Config,
  move,
  normalize,
  scopeChanged,
  triage,
  candidates,
} from "./domain";
export interface Ports {
  read(): Promise<{
    owner: string | null;
    closed: boolean;
    fields: Record<string, unknown>;
    project: string;
    issueType: string;
  }>;
  save(s: State): Promise<boolean>;
  eligible(account: string): Promise<boolean>;
  write(owner: string, priority?: string): Promise<void>;
  loads(): Promise<Record<string, number>>;
  now(): number;
}

export async function processIssue(
  s: State,
  c: Config,
  p: Ports,
): Promise<State | undefined> {
  const issue = await p.read(),
    now = p.now();
  const persist = async (next: State) =>
    (await p.save(next)) ? next : undefined;
  const release = { ...s, handoff: undefined, dispatch: undefined, retries: 0 };
  const stop = (phase: "manual" | "closed", why: string) =>
    persist(move(release, phase, issue.owner, null, why, now));
  if (
    issue.project !== s.project ||
    issue.issueType !== c.issueType ||
    !c.enabled
  )
    return stop("manual", "Routing disabled or outside configured scope");
  if (issue.closed)
    return s.phase === "closed" ? s : stop("closed", "Jira closed");
  const alarm = normalize(issue.fields, c);
  const priority = triage(alarm);
  const existing = (why: string) =>
    persist(
      move(
        { ...release, alarm },
        "waiting",
        issue.owner,
        now + c.ackMinutes * 60000,
        why,
        now,
      ),
    );
  if (s.phase === "closed") {
    const reset = {
      ...release,
      declined: [],
      resetAtVersion: s.version + 1,
      watch: undefined,
      investigation: undefined,
      alarm,
      priority: undefined,
      previous: undefined,
    };
    return persist(
      move(
        reset,
        issue.owner ? "waiting" : "pending",
        issue.owner,
        issue.owner ? now + c.ackMinutes * 60000 : now,
        "Reopened",
        now,
      ),
    );
  }
  // Invalidate evidence before handling a simultaneous change in owner.
  const overdue =
    s.phase === "waiting" && issue.owner === s.owner && (s.due ?? 0) <= now;
  if (scopeChanged(s.alarm, alarm) && !overdue) {
    const retain =
      !!issue.owner && issue.owner === s.owner && s.phase === "accepted";
    const phase = retain ? "accepted" : issue.owner ? "waiting" : "pending";
    const deadline = retain
      ? null
      : !issue.owner
        ? now
        : s.phase === "waiting" && issue.owner === s.owner
          ? (s.due ?? now)
          : now + c.ackMinutes * 60000;
    return persist(
      move(
        {
          ...release,
          alarm,
          investigation: undefined,
          resetAtVersion: s.version + 1,
          declined: [],
          previous: undefined,
          priority: undefined,
        },
        phase,
        issue.owner,
        deadline,
        "Ticket scope changed · verify sites again",
        now,
      ),
    );
  }
  if (s.phase === "assigning" || s.phase === "escalating") {
    const escalation = s.phase === "escalating";
    if (issue.owner !== s.owner) {
      if (issue.owner !== s.previous)
        return issue.owner
          ? existing("Manual reassignment during routing")
          : stop("manual", "Owner removed during routing");
      if (!s.owner) return stop("manual", "Invalid assignment");
      if (!escalation) {
        const stillValid =
          priority &&
          (s.dispatch === "handoff"
            ? s.alarm?.severity === alarm.severity
            : c.priorities[priority] === s.priority) &&
          s.alarm?.equipment === alarm.equipment &&
          s.alarm?.skill === alarm.skill &&
          candidates(
            c,
            alarm,
            {},
            now,
            s.dispatch === "handoff" ? [] : (s.declined ?? []),
          ).includes(s.owner);
        if (
          !stillValid ||
          (s.dispatch === "handoff" && (!s.handoff || now >= s.handoff.expires))
        ) {
          return s.dispatch === "handoff"
            ? persist(
                move(
                  release,
                  "accepted",
                  issue.owner,
                  null,
                  "Transfer expired or scope changed",
                  now,
                ),
              )
            : persist(
                move(
                  release,
                  "pending",
                  issue.owner,
                  now,
                  "Routing changed. Rechecking",
                  now,
                ),
              );
        }
      } else if (c.escalationLead !== s.owner)
        return stop("manual", "Escalation policy changed");
      if (!(await p.eligible(s.owner)))
        return s.dispatch === "handoff"
          ? persist(
              move(
                { ...release, owner: s.previous ?? null },
                "accepted",
                issue.owner,
                null,
                "Target unavailable. Owner retained",
                now,
              ),
            )
          : stop("manual", "Target cannot be assigned. Duty lead required");
      // A manual reassignment or closing the issue while checking permissions
      // must not be overwritten by a previously prepared dispatch.
      const latest = await p.read();
      if (
        latest.owner !== issue.owner ||
        latest.closed ||
        latest.project !== s.project ||
        latest.issueType !== c.issueType ||
        scopeChanged(alarm, normalize(latest.fields, c)) ||
        (s.dispatch === "handoff" && s.handoff && p.now() >= s.handoff.expires)
      ) {
        return processIssue(s, c, { ...p, read: async () => latest });
      }
      await p.write(
        s.owner,
        s.dispatch === "initial" || s.dispatch === "coverage"
          ? s.priority
          : undefined,
      );
    }
    const phase = escalation
      ? "escalated"
      : s.dispatch === "handoff"
        ? "accepted"
        : "waiting";
    return persist(
      move(
        release,
        phase,
        s.owner,
        phase === "waiting" ? p.now() + 60000 * c.ackMinutes : null,
        s.reason,
        p.now(),
      ),
    );
  }
  if (issue.owner !== s.owner) {
    return issue.owner
      ? existing("Existing Jira owner")
      : persist(move(release, "pending", null, now, "Jira unassigned", now));
  }
  if (s.phase === "accepted" && s.handoff && now >= s.handoff.expires)
    return persist(
      move(
        release,
        "accepted",
        s.owner,
        null,
        "Handoff expired. Current owner retained",
        now,
      ),
    );
  if (s.phase === "waiting" && now < (s.due ?? 0)) return s;
  if (s.phase !== "pending" && s.phase !== "waiting") {
    if (s.phase === "manual" && s.reason === "Missing mapping" && priority)
      return persist(
        move(release, "pending", issue.owner, now, "Mapping repaired", now),
      );
    return s;
  }
  const timeout = s.phase === "waiting";
  if (!priority && !timeout && s.reason !== "Declined")
    return stop("manual", "Missing mapping");
  let target: string | undefined;
  if (!timeout && priority) {
    for (const id of candidates(
      c,
      alarm,
      await p.loads(),
      now,
      s.declined ?? [],
    )) {
      if (await p.eligible(id)) {
        target = id;
        break;
      }
    }
  }
  const why = timeout
    ? "Acknowledgement overdue"
    : !target
      ? "No qualified cover"
      : priority + " · " + alarm.severity + " · " + alarm.skill;
  const desired = target ?? c.escalationLead;
  if (!target && issue.owner === desired)
    return stop("manual", "Duty lead intervention required");
  const next = move(
    {
      ...release,
      ...(scopeChanged(s.alarm, alarm)
        ? { investigation: undefined, resetAtVersion: s.version + 1 }
        : {}),
      previous: issue.owner,
      alarm,
      priority: priority ? c.priorities[priority] : undefined,
      dispatch: target ? "initial" : timeout ? "timeout" : "coverage",
    },
    target ? "assigning" : "escalating",
    desired,
    now + 60000,
    why,
    now,
  );
  if (!(await p.save(next))) return;
  return processIssue(next, c, p);
}
