import { whatIf, example } from "../src/what-if";
import assert from "node:assert/strict";
import { initial, move, settings, reply, type State } from "../src/domain";
import { apply, drafts, command } from "../src/investigation";
import { processIssue } from "../src/engine";
import {
  hypotheses,
  linked,
  escapeStorage,
  type Related,
} from "../src/context";
const start = "2026-12-14T00:00:00Z",
  end = "2026-12-15T00:00:00Z",
  now = Date.parse(start) + 3600000;
const c = settings.parse({
  issueType: "1",
  equipment: "customfield_1",
  skill: "customfield_2",
  severity: "customfield_3",
  priorities: { P0: "1", P1: "2", P2: "3" },
  ackMinutes: 2,
  escalationLead: "lead",
  roster: ["outgoing", "incoming"].map((account) => ({
    account,
    available: true,
    skills: ["transport"],
    start,
    end,
  })),
});
const alarm = { equipment: "R7", skill: "transport", severity: "MAJOR" };
function action(s: State, user: string, kind: unknown, at = now) {
  return apply(s, c, user, command.parse(kind), at);
}
async function run() {
  const snapshot = JSON.stringify(example);
  assert.equal(whatIf(snapshot, "CHG-42", 0).status, "shortfall");
  assert.equal(
    whatIf(snapshot, "CHG-42", 9).rows.find((r) => r.gapKbps > 0)?.start,
    "2026-12-17T02:49:00Z",
  );
  assert.equal(whatIf(snapshot, "CHG-42", 10).status, "fits plan");
  assert.throws(() => whatIf(snapshot, "CHG-42", 21));

  let s = move(
    { ...initial("21", "1"), alarm },
    "accepted",
    "outgoing",
    null,
    "Accepted",
    now,
  );
  s = action(s, "outgoing", {
    kind: "scope",
    started: start,
    sites: ["A", "B", "C", "D"],
  });
  const offer = { kind: "offer", account: "incoming", note: "Check D" };
  const h = action(s, "outgoing", offer);
  assert.equal(h.owner, "outgoing");
  assert.throws(() => action(h, "stranger", { kind: "take" }));
  assert.throws(() => action(h, "incoming", { kind: "take" }, now + 120000));
  assert.equal(action(h, "incoming", { kind: "reject" }).owner, "outgoing");
  const changed = action(h, "outgoing", {
    kind: "evidence",
    note: "Three back online",
    reference: "Task 7",
    source: "Field team",
  });
  assert.throws(() => action(changed, "incoming", { kind: "take" }));
  let owner: string | null = "outgoing";
  const fields: Record<string, string> = {
    customfield_1: "R7",
    customfield_2: "transport",
    customfield_3: "MAJOR",
  };
  const runWorker = async (saved: State, closed = false) =>
    (await processIssue(saved, c, {
      read: async () => ({
        owner,
        closed,
        fields,
        project: "1",
        issueType: "1",
      }),
      now: () => now,
      loads: async () => ({}),
      eligible: async () => true,
      save: async () => true,
      write: async (id, priority) => {
        assert.equal(priority, undefined);
        owner = id;
      },
    }))!;
  const taken = action(action(changed, "outgoing", offer), "incoming", {
    kind: "take",
  });
  s = await runWorker(taken);
  assert.equal(s.phase, "accepted");
  assert.equal(s.owner, "incoming");
  assert.equal(owner, "incoming");
  const observe = (site: string, state = "restored", ms = 0) => ({
    kind: "observe",
    reference: "private-field-reference",
    site,
    state,
    at: new Date(now + ms).toISOString(),
  });
  for (const site of ["A", "B", "C"]) s = action(s, "incoming", observe(site));
  assert.equal(drafts(s, "NOC-1", now, c).outstanding, "Verify D");
  assert.throws(() => action(s, "incoming", { kind: "verify" }));
  s = action(s, "incoming", observe("D"));
  const stable = { ...c, stabilityMinutes: 3 };
  assert.throws(() =>
    apply(s, stable, "incoming", { kind: "verify" }, now + 180000),
  );
  let second = s;
  for (const site of ["A", "B", "C", "D"])
    second = apply(
      second,
      stable,
      "incoming",
      command.parse(observe(site, "restored", 180000)),
      now + 180000,
    );
  assert(
    apply(second, stable, "incoming", { kind: "verify" }, now + 180000)
      .investigation?.verifiedAt,
  );
  const relapsed = apply(
    second,
    stable,
    "incoming",
    command.parse(observe("B", "failed", 181000)),
    now + 181000,
  );
  const again = apply(
    relapsed,
    stable,
    "incoming",
    command.parse(observe("B", "restored", 182000)),
    now + 182000,
  );
  assert.throws(() =>
    apply(again, stable, "incoming", { kind: "verify" }, now + 182000),
  );
  const blocked = action(s, "incoming", {
    kind: "follow",
    key: "OPS-2",
    by: new Date(now + 60000).toISOString(),
    note: "Verify route",
  });
  assert.throws(() => action(blocked, "incoming", { kind: "verify" }));
  s = action(blocked, "incoming", {
    kind: "finishFollow",
    reference: "Engineer note 8",
  });
  s = action(s, "incoming", { kind: "verify" });
  const d = drafts(s, "NOC-1", now, c);
  assert(
    d.confirmed &&
      d.internal.includes("private-field-reference") &&
      !d.customer.includes("private"),
  );
  const expired = drafts(s, "NOC-1", now + 16 * 60000, c);
  assert(!expired.confirmed);
  assert(!expired.canVerify);
  assert.equal(expired.previousVerificationAt, now);
  assert.equal(expired.expiredCount, 4);
  assert.equal(expired.outstanding, "Recheck A, B, C, D");
  assert.match(expired.internal, /Previously verified at/);
  assert.match(expired.customer, /rechecking service status/);
  assert.throws(() => action(s, "incoming", observe("A", "failed", -1)));
  s = action(s, "incoming", observe("A", "failed", 1), now + 1);
  const failed = drafts(s, "NOC-1", now + 1, c);
  assert(!failed.confirmed);
  assert.equal(failed.previousVerificationAt, undefined);
  assert.equal(failed.expiredCount, 0);
  assert.equal(failed.outstanding, "Verify A");
  const closed = await runWorker({ ...s, declined: ["outgoing"] }, true);
  const reopened = await runWorker(closed);
  assert.equal(reopened.phase, "waiting");
  assert.deepEqual(reopened.declined, []);
  fields.customfield_1 = "";
  s = await runWorker({ ...reopened, due: now });
  assert.equal(s.phase, "escalated");
  assert.equal(reply(s, "lead", s.version, true, now).phase, "accepted");
  const record = (key: string): Related => ({
    key,
    title: "Allowed",
    status: "Open",
    owner: "Maya",
    url: "",
    equipment: "R7",
    change: true,
    changedAt: new Date(now).toISOString(),
  });
  const work = await linked(
    {
      graph: async () => ({
        data: {
          jiraWorkItemHierarchy: {
            edges: [
              { node: { key: "CHG-1" } },
              { node: { key: "SEC-2" } },
              null,
              { node: { key: null } },
            ],
            pageInfo: { hasNextPage: false, endCursor: null },
          },
        },
      }),
      read: async (key) => {
        if (key === "SEC-2") throw Error("Access denied");
        return record(key);
      },
    },
    ["CHG-1"],
  );
  assert(
    work.graph &&
      work.partial &&
      work.items.length === 1 &&
      !JSON.stringify(work).includes("SEC-2"),
  );
  assert.equal(
    hypotheses(work.items, "R7", now - 1000)[0].classification,
    "Contradicted",
  );
  const degraded = await linked(
    { graph: async () => ({ errors: [{}] }), read: async (key) => record(key) },
    ["OPS-1"],
  );
  assert(
    !degraded.graph && degraded.partial && degraded.items[0].key === "OPS-1",
  );
  assert(!escapeStorage("<script>").includes("<script>"));
  console.log(
    "Pass · handover, evidence, partial recovery, relapse, reopening, escalation, permission filtering and RCA",
  );
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
