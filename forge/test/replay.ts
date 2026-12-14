import assert from "node:assert/strict";
import {
  settings,
  initial,
  reply,
  normalize,
  triage,
  type State,
} from "../src/domain";
import { processIssue, type Ports } from "../src/engine";
const start = "2026-12-14T00:00:00Z",
  end = "2026-12-15T00:00:00Z";
const c = settings.parse({
  issueType: "1",
  equipment: "customfield_1",
  skill: "customfield_2",
  severity: "customfield_3",
  priorities: { P0: "10", P1: "20", P2: "30" },
  ackMinutes: 5,
  escalationLead: "lead",
  roster: ["sam", "maya", "off", "wrong"].map((account) => ({
    account,
    available: account !== "off",
    skills: [account === "wrong" ? "core" : "transport"],
    start,
    end,
  })),
});
const fields = {
  customfield_1: "OLT-07",
  customfield_2: "Transport",
  customfield_3: { value: "MAJOR" },
};
function fixture() {
  let state = initial("101", "42"),
    clock = Date.parse(start);
  const issue = {
    owner: null as string | null,
    closed: false,
    fields: { ...fields },
    project: "42",
    issueType: "1",
  };
  const writes: string[] = [];
  const p: Ports = {
    now: () => clock,
    read: async () => ({ ...issue }),
    save: async (s) => {
      if (s.version !== state.version + 1) return false;
      state = s;
      return true;
    },
    eligible: async () => true,
    loads: async () => ({ maya: 3, sam: 1 }),
    write: async (owner, priority) => {
      issue.owner = owner;
      writes.push(owner + " " + priority);
    },
  };
  return {
    issue,
    p,
    writes,
    s: () => state,
    advance: () => (clock += 300000),
    run: () => processIssue(state, c, p),
    respond: async (ack: boolean) =>
      p.save(reply(state, state.owner!, state.version, ack, clock)),
  };
}
async function run() {
  const a = fixture();
  await a.run();
  await a.run();
  assert.deepEqual(a.writes, ["sam 20"]);
  assert.throws(() => reply(a.s(), "maya", 2, true, a.p.now()));
  const stale = a.s();
  await a.respond(false);
  await a.run();
  assert.equal(a.s().owner, "maya");
  assert.equal(
    await a.p.save(reply(stale, "sam", stale.version, true, a.p.now())),
    false,
  );
  await a.respond(true);
  a.advance();
  await a.run();
  assert.equal(a.s().phase, "accepted");
  console.log(
    "Major alarm → Sam → declined → Maya accepted. Duplicate and stale claims handled.",
  );
  const b = fixture();
  await b.run();
  b.advance();
  await b.run();
  await b.run();
  assert.equal(b.s().phase, "escalated");
  assert.equal(b.issue.owner, "lead");
  assert.equal(b.writes.length, 2);
  const d = fixture();
  await d.run();
  d.advance();
  d.issue.owner = "other";
  await d.run();
  assert.equal(d.s().owner, "other");
  assert.equal(d.writes.length, 1);
  d.issue.closed = true;
  await d.run();
  assert.equal(d.s().phase, "closed");
  const e = fixture();
  e.issue.fields.customfield_1 = "";
  await e.run();
  assert.equal(e.s().phase, "manual");
  assert.equal(e.writes.length, 0);
  const f = fixture();
  f.p.eligible = async (id) => id === "lead";
  await f.run();
  assert.equal(f.issue.owner, "lead");
  const changed = fixture();
  let queries = 0;
  changed.p.eligible = async () => {
    if (++queries === 2) changed.issue.owner = "duty";
    return true;
  };
  await changed.run();
  assert.equal(changed.s().owner, "duty");
  assert.equal(changed.writes.length, 0);
  const g = fixture();
  const write = g.p.write;
  g.p.write = async (...args) => {
    await write(...args);
    throw Error("Interrupted after Jira write");
  };
  await assert.rejects(g.run());
  await g.run();
  assert.equal(g.writes.length, 1);
  assert.equal(g.s().phase, "waiting");
  console.log(
    "Timeout, manual reassignment, closure, incomplete input, no cover and interrupted write verified.",
  );
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
