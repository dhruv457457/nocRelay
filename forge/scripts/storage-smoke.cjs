const local = require("./local-sql.cjs");
const assert = require("node:assert/strict");
const store = require("../dist/src/store");
const { move } = require("../dist/src/domain");
const { checkRecoveryWatch } = require("../dist/src/recovery-watch");
async function run() {
  await store.init();
  const row = {
    id: "example-id",
    sites: ["north"],
    started: "2026-12-14T00:00:00Z",
    simulated: true,
  };
  assert(await store.reserve(row, "2"));
  assert(!(await store.reserve(row, "2")));
  await store.complete(row.id, "100");
  assert((await store.scopeFor("100", "2")).simulated);
  assert(!(await store.scopeFor("100", "3")));
  await store.ensure("100", "2");
  const s = await store.load("100");
  const waiting = move(
    s,
    "waiting",
    "sam",
    Date.now() - 1,
    "Sample",
    Date.now(),
  );
  assert(await store.save(waiting));
  local.reopen();
  await store.ensure("100", "2");
  assert.deepEqual(await store.load("100"), waiting);
  assert.equal((await store.overdue())[0].issue_id, "100");
  assert.equal((await store.loads("2")).sam, 1);
  const accept = move(
    waiting,
    "accepted",
    "sam",
    null,
    "Acknowledged",
    Date.now(),
  );
  assert(await store.save(accept));
  assert.equal(await store.save(accept), false);
  assert.equal((await store.overdue()).length, 0);
  for (const bad of [-1, 2.5, "0 OR 1", 100001, NaN])
    await assert.rejects(store.shiftIds("sam", bad));
  for (let i = 101; i <= 107; i++) {
    const id = String(i);
    await store.ensure(id, "2");
    const seed = await store.load(id);
    assert(
      await store.save(
        move(seed, "accepted", "sam", null, "Acknowledged", Date.now()),
      ),
    );
  }
  assert.deepEqual(await store.shiftIds("sam", 0), [
    "100",
    "101",
    "102",
    "103",
    "104",
    "105",
    "106",
  ]);
  assert.deepEqual(await store.shiftIds("sam", 6), ["106", "107"]);
  assert.deepEqual(await store.shiftIds("someone-else", 0), []);
  const now = Date.now();
  await store.ensure("501", "2");
  await store.reserve(
    {
      id: "first-signal",
      source: "nms",
      equipment: "R7",
      site: [],
      started: new Date(now - 15000).toISOString(),
      simulated: false,
    },
    "2",
  );
  await store.complete("first-signal", "501");
  const closed = move(
    {
      ...(await store.load("501")),
      alarm: {
        equipment: "R7",
        skill: "transport",
        severity: "MAJOR",
        symptom: "loss",
      },
      investigation: {
        sites: ["north"],
        checks: [
          {
            at: now - 12000,
            state: "restored",
            site: "north",
            reference: "Probe",
          },
        ],
        entries: [],
        verifiedAt: now - 10000,
      },
    },
    "closed",
    "sam",
    null,
    "Jira closed",
    now - 5000,
  );
  assert(await store.save(closed));
  const watch = await checkRecoveryWatch(
    closed,
    { monitorMinutes: 15, freshMinutes: 15, stabilityMinutes: 0 },
    now,
  );
  assert.equal(watch.watch.status, "observing");
  await store.reserve(
    {
      id: "next-signal",
      source: "nms",
      equipment: "R7",
      symptom: "loss",
      started: new Date(now).toISOString(),
      simulated: false,
    },
    "2",
  );
  await store.complete("next-signal", "502");
  const relapse = await checkRecoveryWatch(
    watch,
    { monitorMinutes: 15, freshMinutes: 15, stabilityMinutes: 0 },
    now + 300001,
  );
  assert.equal(relapse.phase, "closed");
  assert.equal(relapse.watch.status, "recurrence");
  assert.equal(relapse.watch.candidate, "502");
  assert.equal(relapse.due, null);
  console.log("Shift pagination, isolation and numeric bounds passed");
  console.log(
    "Local SQL adapter: reopen, duplicate intake, load count, deadline and revision checks passed",
  );
}
run().finally(local.close);
