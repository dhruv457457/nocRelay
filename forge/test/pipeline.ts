import { snapshot } from "../src/snapshot";
import { preview, importOne } from "../src/imports";
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import { initial, settings } from "../src/domain";
import { processIssue } from "../src/engine";
const local = join(
  process.env.LOCALAPPDATA ?? "",
  "nocrelay-tools",
  "go",
  "bin",
  "go.exe",
);
const go = existsSync(local) ? local : "go";
const input = readFileSync("../network/sample.json");
const result = JSON.parse(
  execFileSync(go, ["run", "."], {
    cwd: "../network",
    input,
    encoding: "utf8",
  }),
);
assert.deepEqual(
  result,
  JSON.parse(
    readFileSync("../network/example-result.json", "utf8").replace(
      /^\uFEFF/,
      "",
    ),
  ),
  "Refresh the Go example after changing the fixture",
);
assert.deepEqual(result, snapshot);
const start = "2026-12-14T00:00:00Z",
  end = "2026-12-15T00:00:00Z";
const config = settings.parse({
  issueType: "10",
  equipment: "customfield_1",
  skill: "customfield_2",
  severity: "customfield_3",
  priorities: { P0: "1", P1: "2", P2: "3" },
  ackMinutes: 5,
  escalationLead: "lead",
  roster: ["maya", "sam"].map((account) => ({
    account,
    available: true,
    skills: ["transport"],
    start,
    end,
  })),
});
async function replay() {
  const loads: Record<string, number> = {};
  const outputs = [];
  const batch = preview("test", JSON.stringify(result), config, Date.now());
  const reserved = new Set<string>();
  let writes = 0;
  for (const row of batch.rows) {
    const { id, fields } = row;
    const mock = {
      reserve: async (id: string) =>
        reserved.has(id) ? false : !!reserved.add(id),
      create: async () => String(++writes),
      complete: async () => {},
    };
    assert.equal((await importOne(row, mock)).status, "created");
    assert.equal((await importOne(row, mock)).status, "reserved");
    let state = initial(id, "test");
    const routed = await processIssue(state, config, {
      read: async () => ({
        owner: null,
        closed: false,
        project: "test",
        issueType: "10",
        fields,
      }),
      now: () => Date.parse(JSON.parse(input.toString()).AsOf),
      eligible: async () => true,
      loads: async () => loads,
      save: async (next) => {
        if (next.version !== state.version + 1) return false;
        state = next;
        return true;
      },
      write: async (account) => {
        loads[account] = (loads[account] ?? 0) + 1;
      },
    });
    assert.equal(routed?.phase, "waiting");
    outputs.push([
      fields[config.equipment],
      row.sites.length,
      routed?.priority,
      routed?.owner,
    ]);
  }
  assert.deepEqual(outputs, [
    ["CPE-5", 1, "3", "maya"],
    ["R7", 4, "2", "sam"],
  ]);
  assert.equal(writes, 2);
  assert.equal(batch.review.length, 1);
  const old = preview(
    "test",
    JSON.stringify({ ...result, Source: "production" }),
    config,
    Date.parse(result.AsOf) + 3600000,
  );
  assert(old.rows.every((r) => r.hold));
  const interrupted = await importOne(batch.rows[0], {
    reserve: async () => true,
    create: async () => {
      throw Error("timeout");
    },
    complete: async () => {},
  });
  assert.equal(interrupted.status, "uncertain");
  console.table(
    outputs.map(([equipment, sites, priorityID, owner]) => ({
      equipment,
      sites,
      priorityID,
      owner,
    })),
  );
  console.log(
    "Unmapped event retained for manual review. Jira writes simulated.",
  );
}
replay().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
