// Runs real Forge resolver callbacks against local service doubles. No credentials or HTTP.
const sql = require("./local-sql.cjs");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { createHmac } = require("node:crypto");
const mock = (name, exports) => {
  require.cache[require.resolve(name)] = { loaded: true, exports };
};
const kv = new Map(),
  secrets = new Map(),
  queue = [];
mock("@forge/kvs", {
  kvs: {
    get: async (k) => kv.get(k),
    set: async (k, v, options) => {
      if (options?.keyPolicy === "FAIL_IF_EXISTS" && kv.has(k))
        throw Error("Duplicate claim");
      return kv.set(k, v);
    },
    delete: async (k) => kv.delete(k),
    getSecret: async (k) => secrets.get(k),
    setSecret: async (k, v) => secrets.set(k, v),
    deleteSecret: async (k) => secrets.delete(k),
  },
});
mock("@forge/events", {
  Queue: class {
    async push(events) {
      queue.push(...[events].flat());
    }
  },
});
let actor = "admin",
  issue,
  specialist,
  peerIncident,
  specialistCreates = 0,
  writes = 0,
  drafts = 0,
  guideDrafts = 0,
  guideVersion = 3,
  issueCreates = 0;
let remoteCalls = 0;
let slackText = "Fixture-only Slack excerpt";
let slackVisible = true;
// A scripted clock keeps the sample readable. These intervals are not benchmarks.
const now = Date.parse("2026-12-14T02:21:00Z");
let clock = now;
Date.now = () => clock;
const tick = (seconds) => {
  clock += seconds * 1000;
};
const confluenceDrafts = new Map();
const json = (data, status = 200) => ({
  ok: status < 400,
  status,
  json: async () => data,
});
const jira = async (path, options = {}) => {
  const uri = new URL(path, "https://fixture.invalid");
  const body = options.body && JSON.parse(options.body);
  if (uri.pathname.endsWith("/project/search"))
    return json({
      values: [
        {
          id: "20",
          key: "SIM",
          name: "Sandbox",
          issueTypes: [{ id: "8", name: "Incident" }],
        },
      ],
    });
  if (uri.pathname.endsWith("/priority"))
    return json([
      { id: "1", name: "Highest" },
      { id: "2", name: "High" },
      { id: "3", name: "Medium" },
    ]);
  if (uri.pathname.endsWith("mypermissions")) {
    const key = uri.searchParams.get("permissions");
    return json({
      permissions: {
        [key]: {
          havePermission:
            key === "ADMINISTER_PROJECTS"
              ? actor === "admin" || actor === "trainer"
              : actor !== "blocked",
        },
      },
    });
  }
  if (path.endsWith("myself")) return json({ accountId: actor });
  if (path.includes("/user/assignable") && !uri.searchParams.has("accountId"))
    return json(
      ["trainer", "sam", "bot"].map((accountId) => ({
        accountId,
        active: true,
        accountType: accountId === "bot" ? "app" : "atlassian",
        displayName: accountId,
      })),
    );
  if (path.includes("/user/assignable"))
    return json([
      { accountId: uri.searchParams.get("accountId"), active: true },
    ]);
  if (uri.pathname.endsWith("/search/jql")) {
    const reverse = uri.searchParams
      .get("jql")
      .includes('linkedIssues("CHG-2")');
    const hit = (id, asset) => ({
      id: String(id),
      key: "NOC-" + id,
      fields: {
        ...issue.fields,
        customfield_1: asset,
        status: { statusCategory: { key: "done" } },
      },
    });
    return json({
      issues: [
        issue,
        ...(reverse
          ? [hit(9, "R8")]
          : [hit(8, issue.fields.customfield_1), hit(11, "WRONG")]),
      ],
      isLast: true,
    });
  }
  if (options.method === "POST") {
    if (body.update?.issuelinks) {
      specialistCreates++;
      specialist = {
        key: "NOC-14",
        id: "14",
        fields: {
          ...body.fields,
          issuelinks: [{ outwardIssue: { key: issue.key } }],
        },
      };
      return json({}, 503);
    }
    issueCreates++;
    issue = {
      key: "NOC-7",
      id: body.fields.project.id === "20" ? "17" : "7",
      fields: {
        ...body.fields,
        assignee: body.fields.assignee ?? null,
        status: { statusCategory: { key: "new" } },
        issuelinks: [],
      },
    };
    return json({ id: issue.id, key: issue.key }, 201);
  }
  if (options.method === "PUT") {
    writes++;
    Object.assign(issue.fields, body.fields);
    return json(null, 204);
  }
  if (uri.pathname.endsWith("CHG-2"))
    return json({
      fields: {
        issuetype: { id: "9" },
        summary: "Firmware",
        status: { name: "Done" },
        customfield_1: "R7",
        customfield_4: new Date(now).toISOString(),
      },
    });
  if (uri.pathname.endsWith("NOC-14")) return json(specialist);
  if (uri.pathname.endsWith("/23")) return json(peerIncident);
  if (uri.pathname.endsWith("7")) return json(issue);
  throw Error("Unexpected Jira path");
};
const asUser = () => ({
  requestJira: jira,
  withProvider: (provider, remote) => {
    assert.equal(provider, "nocrelay-slack");
    assert.equal(remote, "nocrelay-slack-api");
    return {
      hasCredentials: async () => true,
      fetch: async (path) =>
        path === "/api/auth.test"
          ? json({ ok: true, url: "https://network-demo.slack.com/" })
          : slackVisible
            ? json({
                ok: true,
                messages: [{ ts: "1740456789.123456", text: slackText }],
              })
            : json({ ok: false, error: "not_in_channel" }),
    };
  },
  requestTeamworkGraph: async (query, { id }, operationName) => {
    assert.match(
      operationName,
      /^[a-zA-Z][a-zA-Z0-9]{2,}_[a-zA-Z][a-zA-Z0-9]{3,}$/,
    );
    assert(query.startsWith("query " + operationName + "("));
    assert.equal(id, "ari:cloud:jira:test:issue/7");
    return json({
      data: {
        jiraWorkItemHierarchy: {
          edges: [{ node: { key: "CHG-2" } }],
          pageInfo: { hasNextPage: false, endCursor: null },
        },
      },
    });
  },
  requestConfluence: async (path, opt) => {
    if (path === "/wiki/api/v2/pages/404") return json({}, 404);
    if (path === "/wiki/api/v2/pages/88")
      return json({ status: "current", spaceId: "89" });
    if (opt?.method === "POST") {
      const page = JSON.parse(opt.body);
      assert.equal(page.status, "draft");
      if (actor === "trainer") {
        assert.equal(page.spaceId, "89");
        assert(page.body.value.includes("Recovery"));
        drafts++;
        return json({ status: "draft", id: "103" });
      }
      assert.equal(page.spaceId, "77");
      if (page.parentId === "223") {
        guideDrafts++;
        assert(page.body.value.includes("2 visible incidents assessed"));
        assert(page.body.value.includes("NOC-23"));
        confluenceDrafts.set("102", { ...page, id: "102", authorId: actor });
        return json({ status: "draft", id: "102" });
      }
      assert(page.body.value.includes("Recovery"));
      drafts++;
      confluenceDrafts.set("101", { ...page, id: "101", authorId: actor });
      return json({}, 503);
    }
    const draftId = path.match(/\/pages\/(\d+)\?get-draft=true$/)?.[1];
    if (draftId)
      return confluenceDrafts.has(draftId)
        ? json(confluenceDrafts.get(draftId))
        : json({}, 404);
    return json({
      title: "Transport checks",
      spaceId: "77",
      status: "current",
      version: { number: guideVersion },
      body: { storage: { value: "<p>Verify observations</p>" } },
    });
  },
});
mock("@forge/api", {
  __esModule: true,
  default: { asUser, asApp: () => ({ requestJira: jira }) },
  route: (s, ...vars) => String.raw(s, ...vars),
  getAppContext: () => ({
    appAri: "ari:cloud:ecosystem::app/test",
    installationAri: "ari:cloud:ecosystem::installation/test",
  }),
  invokeRemote: async (remote, options) => {
    assert.equal(remote, "nocrelay-network");
    assert.equal(options.path, "/v1/correlate");
    assert.equal(options.method, "POST");
    const sample = JSON.parse(options.body);
    assert.equal(sample.Source, "synthetic-remote-check");
    assert.equal(sample.Services.length, 1);
    assert.equal(sample.Alarms.length, 1);
    assert.equal(sample.Alarms[0].Device, "Test-CPE");
    assert.equal(sample.Services[0].Site, "Test-Site");
    remoteCalls++;
    return json({
      Source: sample.Source,
      AsOf: sample.AsOf,
      Incidents: [
        {
          Equipment: "Test-CPE",
          RootEvent: "Test-Event",
          Sites: ["Test-Site"],
        },
      ],
    });
  },
  webTrigger: {
    getUrl: async () =>
      "https://example.webtrigger.atlassian.app/public/example",
  },
});
const app = require("../dist/src/index");
const {
  allowedMessage,
  readMessage,
} = require("../dist/src/collaboration-provider");
const invoke = (
  functionKey,
  payload = {},
  id = "7",
  moduleKey = "nocrelay-lab",
) =>
  app.handler(
    {
      call: { functionKey, payload },
      context: {
        cloudId: "test",
        moduleKey,
        environmentType: "DEVELOPMENT",
        extension: { project: { id: "10" }, issue: { id } },
      },
    },
    { principal: { accountId: actor } },
  );
const read = () => invoke("workspace");
async function record(command) {
  const { version } = await read();
  await invoke("record", { command, version });
}
async function run() {
  const remoteEnabled = process.env.NOCRELAY_REMOTE_ENABLED;
  const checkRemote = () =>
    invoke("checkNetworkRemote", {}, "7", "routing-settings");
  try {
    delete process.env.NOCRELAY_REMOTE_ENABLED;
    assert.equal((await checkRemote()).status, "disabled");
    assert.equal(remoteCalls, 0);
    await assert.rejects(invoke("checkNetworkRemote"));
    process.env.NOCRELAY_REMOTE_ENABLED = "true";
    actor = "sam";
    await assert.rejects(checkRemote());
    assert.equal(remoteCalls, 0);
    actor = "admin";
    assert.equal((await checkRemote()).status, "verified");
    assert.equal(remoteCalls, 1);
  } finally {
    if (remoteEnabled === undefined) delete process.env.NOCRELAY_REMOTE_ENABLED;
    else process.env.NOCRELAY_REMOTE_ENABLED = remoteEnabled;
  }
  const channel = "19:demo-channel-123456789@thread.tacv2";
  const team = "11111111-2222-4333-8444-555555555555";
  const connected = {
    collaboration: {
      slack: [{ host: "network-demo.slack.com", channel: "C12345" }],
      teams: [{ team, channel }],
    },
  };
  const permittedSlack = allowedMessage(
    connected,
    "https://network-demo.slack.com/archives/C12345/p1740456789123456",
  );
  assert.equal(permittedSlack.message, "1740456789.123456");
  assert.equal(
    allowedMessage(
      connected,
      "https://elsewhere.slack.com/archives/C12345/p1740456789123456",
    ),
    undefined,
  );
  const slack = await readMessage(permittedSlack, {
    fetch: async (path) => {
      if (path === "/api/auth.test")
        return json({ ok: true, url: "https://network-demo.slack.com/" });
      assert(path.includes("latest=1740456789.123456"));
      return json({
        ok: true,
        messages: [{ ts: "1740456789.123456", text: "Field check underway." }],
      });
    },
  });
  assert.equal(slack.excerpt, "Field check underway.");
  const slackReply = allowedMessage(
    connected,
    permittedSlack.url + "?cid=C12345&thread_ts=1740456786.123456&other=omit",
  );
  assert.equal(
    slackReply.url,
    permittedSlack.url + "?thread_ts=1740456786.123456",
  );
  assert.equal(
    allowedMessage(connected, slackReply.url + "&cid=COTHER"),
    undefined,
  );
  assert.equal(
    allowedMessage(connected, slackReply.url + "&thread_ts=1740456787.123456"),
    undefined,
  );
  const replyMessage = (parent) =>
    readMessage(slackReply, {
      fetch: async (path) => {
        if (path === "/api/auth.test")
          return json({ ok: true, url: "https://network-demo.slack.com/" });
        const url = new URL(path, "https://slack.com");
        assert.equal(url.pathname, "/api/conversations.replies");
        assert.equal(url.searchParams.get("ts"), slackReply.parent);
        assert.equal(url.searchParams.get("oldest"), slackReply.message);
        assert.equal(url.searchParams.has("latest"), false);
        return json({
          ok: true,
          messages: [
            { ts: slackReply.parent, text: "Thread parent" },
            {
              ts: slackReply.message,
              thread_ts: parent,
              text: "Specific update",
            },
          ],
        });
      },
    });
  assert.equal(
    (await replyMessage(slackReply.parent)).excerpt,
    "Specific update",
  );
  await assert.rejects(replyMessage("1740456788.123456"));
  await assert.rejects(
    readMessage(permittedSlack, {
      fetch: async () => json({ ok: true, url: "https://other.slack.com/" }),
    }),
  );
  await assert.rejects(
    readMessage(permittedSlack, {
      fetch: async (path) =>
        path === "/api/auth.test"
          ? json({ ok: true, url: "https://network-demo.slack.com/" })
          : json({
              ok: true,
              messages: [
                { ts: "1740456786.123456", text: "Unrelated message" },
              ],
            }),
    }),
  );
  const teams = allowedMessage(
    connected,
    "https://teams.microsoft.com/l/message/" +
      encodeURIComponent(channel) +
      "/456?parentMessageId=123",
  );
  const thread = await readMessage(teams, {
    fetch: async (path) => {
      assert.equal(
        path,
        "/v1.0/teams/" +
          team +
          "/channels/" +
          encodeURIComponent(channel) +
          "/messages/123/replies/456",
      );
      return json({
        id: "456",
        createdDateTime: "2026-12-14T09:00:00Z",
        body: {
          contentType: "html",
          content: "<p>Restored.</p><p>Fourth site pending.</p>",
        },
      });
    },
  });
  assert.equal(thread.excerpt, "Restored. Fourth site pending.");
  await assert.rejects(
    readMessage(teams, { fetch: async () => json({}, 403) }),
  );
  const config = {
    issueType: "1",
    equipment: "customfield_1",
    skill: "customfield_2",
    severity: "customfield_3",
    changeTime: "customfield_4",
    changeType: "9",
    guide: {
      pageId: "223",
      version: 3,
      skill: "transport",
      stepIds: ["D1", "D2"],
    },
    reportSpace: "77",
    collaboration: connected.collaboration,
    feedSource: "fixture-nms",
    fieldRequest: { issueType: "11", linkType: "88" },
    priorities: { P0: "1", P1: "2", P2: "3" },
    ackMinutes: 5,
    escalationLead: "lead",
    roster: ["alex", "sam", "admin"].map((account) => ({
      account,
      available: account !== "admin",
      skills: ["transport"],
      start: new Date(now - 3600000).toISOString(),
      end: new Date(now + 3600000).toISOString(),
    })),
  };
  await invoke("saveSettings", { config });
  assert.equal(
    (await invoke("networkFeedSettings", { action: "status" })).status,
    "disconnected",
  );
  const feed = await invoke("networkFeedSettings", { action: "rotate" });
  const feedSnapshot = JSON.parse(
    fs.readFileSync("../network/example-result.json", "utf8"),
  );
  feedSnapshot.Source = "fixture-nms";
  function signedFeed(
    key = feed.secret,
    snapshot = feedSnapshot,
    signedAt = clock,
    project = "10",
  ) {
    const body = JSON.stringify(snapshot);
    const signature = createHmac("sha256", Buffer.from(key, "base64url"))
      .update(project + "\n" + signedAt + "\n")
      .update(body)
      .digest("hex");
    return {
      method: "POST",
      headers: {
        "Content-Type": ["application/json"],
        "X-NocRelay-Project": [project],
        "X-NocRelay-Timestamp": [String(signedAt)],
        "X-NocRelay-Signature": [signature],
      },
      body,
    };
  }
  feedSnapshot.AsOf = new Date(clock).toISOString();
  for (const row of feedSnapshot.Incidents)
    row.Start = new Date(clock - 1000).toISOString();
  assert.equal(
    (
      await app.networkFeed(
        signedFeed(feed.secret, feedSnapshot, clock - 130000),
      )
    ).outputKey,
    "forbidden",
  );
  assert.equal(
    (await app.networkFeed(signedFeed(feed.secret, feedSnapshot, clock, "11")))
      .outputKey,
    "forbidden",
  );
  const tampered = signedFeed();
  tampered.body += " ";
  assert.equal((await app.networkFeed(tampered)).outputKey, "forbidden");
  assert.equal((await app.networkFeed(signedFeed())).outputKey, "accepted");
  assert.equal((await app.networkFeed(signedFeed())).outputKey, "accepted");
  const stale = {
    ...feedSnapshot,
    AsOf: new Date(clock - 2000).toISOString(),
    Incidents: [],
  };
  assert.equal(
    (await app.networkFeed(signedFeed(feed.secret, stale))).outputKey,
    "accepted",
  );
  const loadedFeed = await invoke("networkFeedSettings", { action: "load" });
  assert.equal(loadedFeed.result.rows.length, feedSnapshot.Incidents.length);
  const rotate = await invoke("networkFeedSettings", { action: "rotate" });
  assert.equal((await app.networkFeed(signedFeed())).outputKey, "forbidden");
  assert.equal(
    (await app.networkFeed(signedFeed(rotate.secret))).outputKey,
    "accepted",
  );
  const dbFeed = require("../dist/src/store");
  assert.equal(
    await dbFeed.feedRecurrence(
      "10",
      "fixture-nms",
      feedSnapshot.Incidents[0].Equipment,
      clock - 4000,
      clock,
    ),
    clock - 1000,
  );
  await invoke("networkFeedSettings", { action: "disable" });
  assert.equal(
    (await app.networkFeed(signedFeed(rotate.secret))).outputKey,
    "forbidden",
  );
  assert.equal(
    (await invoke("networkFeedSettings", { action: "status" })).secret,
    undefined,
  );
  const raw = fs.readFileSync("../network/example-result.json", "utf8");
  const selection = (await invoke("intakePreview", { raw })).rows.find(
    (r) => r.sites.length === 4,
  );
  const data = { raw, revision: selection.revision };
  assert.equal((await invoke("importAlarm", data)).status, "created");
  assert.equal((await invoke("importAlarm", data)).status, "reserved");
  assert.equal(issueCreates, 1);
  const mapped = await invoke("validateMapping", {
    config,
    exampleKey: issue.key,
  });
  assert.equal(mapped.alarm.equipment, issue.fields.customfield_1);
  assert.equal(writes, 0);
  await assert.rejects(
    invoke("validateMapping", {
      config: { ...config, issueType: "9" },
      exampleKey: issue.key,
    }),
  );
  await assert.rejects(invoke("reconcileImport", { ...data, key: "CHG-2" }));
  assert.equal(
    await invoke("reconcileImport", { ...data, key: "NOC-7" }),
    "NOC-7",
  );
  assert.equal(issueCreates, 1);
  await app.onIssue({ issue });
  tick(2);
  await app.worker(queue.shift());
  await app.worker(queue.shift());
  await app.worker(queue.shift());
  assert.equal(writes, 1);
  actor = "blocked";
  await assert.rejects(read());
  await assert.rejects(invoke("getSettings"));
  tick(34);
  assert.deepEqual((await invoke("myShift")).rows, []);
  actor = "alex";
  const assigned = (await invoke("myShift")).rows[0];
  assert.deepEqual(assigned.actions, ["acknowledge", "decline"]);
  const ack = {
    id: assigned.id,
    version: assigned.version,
    action: "acknowledge",
  };
  await invoke("myShift", { response: ack });
  await assert.rejects(invoke("myShift", { response: ack }));
  const linked = await invoke("related");
  assert.equal(linked.guide.title, "Transport checks");
  assert(linked.graph);
  assert.deepEqual(
    linked.history.items.map((x) => x.key),
    ["NOC-8"],
  );
  assert.deepEqual(
    linked.impacts[0].items.map((x) => x.key),
    ["NOC-9"],
  );
  assert.equal((await read()).suggested.affectedCustomers, 2);
  const sites = (await read()).suggested.sites;
  await record({
    kind: "reference",
    link: "https://network-demo.slack.com/archives/C12345/p1740456789123456?utm_source=fixture",
  });
  assert.equal(
    (await read()).book.sources[0].url,
    "https://network-demo.slack.com/archives/C12345/p1740456789123456",
  );
  const slackEnabled = process.env.NOCRELAY_SLACK_MESSAGES;
  try {
    process.env.NOCRELAY_SLACK_MESSAGES = "true";
    const previewMessage = () =>
      invoke("collaborationPreview", { url: permittedSlack.url });
    const message = await previewMessage();
    assert.equal(message.status, "available");
    const finding = {
      kind: "collaborationFinding",
      url: permittedSlack.url,
      revision: message.revision,
      note: "Transport team requested a field check.",
    };
    slackText = "Updated fixture-only Slack excerpt";
    await assert.rejects(record(finding));
    finding.revision = (await previewMessage()).revision;
    slackVisible = false;
    await assert.rejects(record(finding));
    slackVisible = true;
    await record(finding);
    await assert.rejects(record(finding));
    const saved = await read();
    assert.equal(saved.book.sources[0].finding.note, finding.note);
    assert(!JSON.stringify(saved).includes(slackText));
  } finally {
    if (slackEnabled === undefined) delete process.env.NOCRELAY_SLACK_MESSAGES;
    else process.env.NOCRELAY_SLACK_MESSAGES = slackEnabled;
  }
  await assert.rejects(
    record({
      kind: "reference",
      link: "https://teams.microsoft.com.evil.invalid/l/message/19%3A1234/1234",
    }),
  );
  await record({
    kind: "scope",
    sites,
    started: selection.started,
  });
  assert.equal(
    (await invoke("related")).hypotheses[0].classification,
    "Contradicted",
  );
  const step = {
    ...linked.guide.step,
    kind: "guideStep",
    reference: "OBS-2",
    outcome: "failed",
  };
  guideVersion = 4;
  await assert.rejects(record(step));
  guideVersion = 3;
  tick(20);
  await record(step);
  tick(25);
  await record({ ...step, reference: "OBS-3" });
  assert.equal((await invoke("related")).guide.step.failed, 2);
  tick(45);
  await record({ ...step, outcome: "passed", reference: "OBS-4" });
  assert.equal((await invoke("related")).guide.step.stepId, "D2");
  await assert.rejects(record(step));
  await record({
    ...step,
    stepId: "D2",
    reference: "OBS-5",
    outcome: "passed",
  });
  await record({
    kind: "cause",
    confirmed: false,
    note: "The firmware change followed the first symptom. Awaiting transport team analysis.",
  });
  const restored = async (site) => {
    tick(15);
    await record({
      kind: "observe",
      site,
      at: new Date(clock).toISOString(),
      reference: "Field check " + site,
      state: "restored",
    });
  };
  for (const site of sites.slice(0, 3)) await restored(site);
  await assert.rejects(record({ kind: "verify" }));
  const partial = await read();
  assert.equal(partial.drafts.outstanding, "Verify Site-4");
  tick(5);
  await record({
    kind: "offer",
    account: "sam",
    note: "Verify the fourth site",
  });
  const previous = queue.shift();
  const shift = (await read()).drafts.handover;
  tick(20);
  actor = "sam";
  const incoming = (await invoke("myShift")).rows[0];
  assert.equal(incoming.note, "Verify the fourth site");
  assert.equal(incoming.pending, "Verify Site-4");
  assert.deepEqual(incoming.actions, ["take", "reject"]);
  const take = { id: incoming.id, version: incoming.version, action: "take" };
  actor = "alex";
  await assert.rejects(invoke("myShift", { response: take }));
  actor = "blocked";
  assert.deepEqual((await invoke("myShift")).rows, []);
  actor = "sam";
  await invoke("myShift", { response: take });
  await assert.rejects(invoke("myShift", { response: take }));
  await app.worker(queue.pop());
  await app.worker(previous);
  assert.equal(issue.fields.assignee.accountId, "sam");
  assert.equal((await read()).mine, true);
  const fieldPayload = {
    action: "create",
    version: (await read()).version,
    note: "Verify the fourth site",
    by: new Date(clock + 600000).toISOString(),
  };
  assert.equal(
    (await invoke("fieldRequest", fieldPayload)).status,
    "uncertain",
  );
  assert.equal(
    (await read()).drafts.outstanding,
    "Confirm linked specialist task",
  );
  await assert.rejects(
    invoke("fieldRequest", {
      ...fieldPayload,
      version: (await read()).version,
    }),
  );
  assert.equal(specialistCreates, 1);
  assert.equal(
    (
      await invoke("fieldRequest", {
        action: "reconcile",
        key: "NOC-14",
        version: (await read()).version,
      })
    ).status,
    "created",
  );
  assert((await read()).drafts.outstanding.includes("Verify the fourth site"));
  await record({ kind: "finishFollow", reference: "Field observation NOC-14" });
  await restored(sites[3]);
  tick(8);
  await record({ kind: "verify" });
  const state = await read();
  assert(state.drafts.handover.some((line) => line.includes("4 of 4")));
  assert.match(state.drafts.internal, /First acceptance after intake · \d+ ms/);
  const request = {
    reviewed: state.drafts.internal,
    version: state.version,
    space: "77",
  };
  await assert.rejects(invoke("draft", { ...request, reviewed: "changed" }));
  const equipment = issue.fields.customfield_1;
  issue.fields.customfield_1 = "OTHER";
  await assert.rejects(invoke("draft", request));
  assert.equal(drafts, 0);
  issue.fields.customfield_1 = equipment;
  assert.equal(await invoke("draft", request), "uncertain");
  await assert.rejects(invoke("draft", request));
  assert.equal(drafts, 1);
  const pendingReport = await read();
  assert.match(
    pendingReport.draftRecovery.title,
    /Internal incident review · NOC-7/,
  );
  await assert.rejects(
    invoke("reconcileDraft", { version: pendingReport.version, pageId: "999" }),
  );
  actor = "alex";
  await assert.rejects(
    invoke("reconcileDraft", { version: pendingReport.version, pageId: "101" }),
  );
  actor = "sam";
  assert.equal(
    (
      await invoke("reconcileDraft", {
        version: pendingReport.version,
        pageId: "101",
      })
    ).id,
    "101",
  );
  assert.equal((await read()).book.draft.pageId, "101");
  assert.equal(drafts, 1);
  const store = require("../dist/src/store");
  const { move } = require("../dist/src/domain");
  peerIncident = { ...issue, id: "23", key: "NOC-23" };
  await store.ensure("23", "10");
  const parent = await store.load("7");
  assert(
    await store.save(
      move(
        {
          ...(await store.load("23")),
          alarm: parent.alarm,
          investigation: parent.investigation,
        },
        "accepted",
        "sam",
        null,
        "Fixture",
        Date.now(),
      ),
    ),
  );
  actor = "admin";
  const recommendation = (await invoke("guideReview")).recommendations[0];
  assert.equal(recommendation.failures, 2);
  const proposal = await invoke("guideProposal", {
    action: "preview",
    proposal: recommendation.proposal,
  });
  assert.equal(proposal.status, "review");
  const guideWrite = {
    action: "create",
    proposal: recommendation.proposal,
    revision: proposal.revision,
  };
  guideVersion = 4;
  await assert.rejects(invoke("guideProposal", guideWrite));
  guideVersion = 3;
  await assert.rejects(
    invoke("guideProposal", { ...guideWrite, revision: "b".repeat(64) }),
  );
  const attempts = await Promise.allSettled([
    invoke("guideProposal", guideWrite),
    invoke("guideProposal", guideWrite),
  ]);
  assert(
    attempts.some(
      (result) =>
        result.status === "fulfilled" && result.value.status === "created",
    ),
  );
  assert.equal(guideDrafts, 1);
  assert.equal((await invoke("guideProposal", guideWrite)).status, "created");
  actor = "sam";
  const result = await app.brief({ issueKey: "NOC-7" }, { cloudId: "test" });
  assert.equal(result.scope.length, 4);
  issue.fields.customfield_1 = "NEW";
  issue.fields.assignee.accountId = "alex";
  await app.worker({ body: { id: "7" } });
  const reset = await read();
  assert.equal(reset.drafts.confirmed, false);
  assert.equal(reset.suggested, undefined);
  assert.equal(reset.book.sites.length, 0);
  assert.equal((await invoke("getOwnership")).phase, "waiting");
  actor = "blocked";
  assert.deepEqual(
    await app.brief({ issueKey: "NOC-7" }, { cloudId: "test" }),
    { unavailable: true },
  );
  actor = "trainer";
  queue.length = 0;
  let lab = await invoke("lab", { action: "create", project: "20" });
  assert.equal(lab.phase, "pending", JSON.stringify(lab));
  await app.worker(queue.shift());
  lab = await invoke("lab", { action: "view" });
  assert.equal(lab.phase, "waiting");
  for (const step of ["accept", "first", "last", "verify"]) {
    tick(5);
    lab = await invoke("lab", { action: step, version: lab.version });
    assert(!lab.error, JSON.stringify(lab));
    if (step === "first") {
      assert.equal(lab.report.outstanding, "Verify Site-4");
      assert(!lab.report.canVerify);
    }
  }
  assert(lab.report.confirmed);
  assert(
    lab.frames.some((f) =>
      f.lines.includes("Recovery reviewed across all listed sites"),
    ),
  );
  assert.deepEqual(
    (await invoke("lab", { action: "view" })).frames,
    lab.frames,
  );
  assert.equal(issueCreates, 2);
  assert.equal(
    (await invoke("lab", { action: "create", project: "20" })).phase,
    "accepted",
  );
  assert.equal(issueCreates, 2);
  const trainees = await invoke("trainingPartner", { version: lab.version });
  assert.deepEqual(
    trainees.choices.map((u) => u.account),
    ["sam"],
  );
  await assert.rejects(
    invoke("trainingPartner", { version: lab.version, account: "bot" }),
  );
  const partner = await invoke("trainingPartner", {
    version: lab.version,
    account: "sam",
  });
  assert.equal(partner.partner, "sam");
  const selectSpace = { action: "reportSpace", version: lab.version };
  assert.match(
    (await invoke("lab", { ...selectSpace, homePage: "404" })).error,
    /Could not open/,
  );
  assert.equal((await invoke("workspace", {}, "17")).reportSpace, undefined);
  lab = await invoke("lab", { ...selectSpace, homePage: "88" });
  assert.equal(lab.reportSpace, "89");
  const trainingReport = await invoke("workspace", {}, "17");
  assert(trainingReport.drafts.confirmed);
  const trainingDraft = {
    version: trainingReport.version,
    reviewed: trainingReport.drafts.internal,
  };
  await assert.rejects(
    invoke("draft", { ...trainingDraft, space: "77" }, "17"),
  );
  assert.equal(
    await invoke("draft", { ...trainingDraft, space: "89" }, "17"),
    "created",
  );
  assert.equal((await invoke("workspace", {}, "17")).book.draft.pageId, "103");
  assert.equal(drafts, 2);
  tick(3601);
  const expired = await invoke("lab", { action: "view" });
  assert.equal(expired.report.expiredCount, 4);
  const partialFrame = expired.frames.find((frame) =>
    frame.lines.some((line) => line.startsWith("Site-3 · restored")),
  );
  assert.deepEqual(partialFrame.recovery, {
    checked: 3,
    total: 4,
    pending: ["Site-4"],
  });
  const before = writes;
  const tryDrill = (...steps) => invoke("shiftDrill", { steps });
  assert.equal((await tryDrill("timeout")).owner, "Lee");
  assert.equal((await tryDrill("decline")).owner, "Maya");
  const offer = ["accept", "probe", "offer"];
  assert.equal((await tryDrill(...offer, "reject")).owner, "Sam");
  assert.equal((await tryDrill(...offer, "expire")).owner, "Sam");
  assert.equal((await tryDrill(...offer, "take")).owner, "Maya");
  await assert.rejects(tryDrill(...offer, "take", "verify"));
  assert(
    (await tryDrill(...offer, "take", "finish", "verify")).report.confirmed,
  );
  assert.equal(writes, before);
  assert.equal(issueCreates, 2);
  console.log(
    "Single-ticket journey, shift inbox, partner eligibility and handover drill passed",
  );
  if (process.argv.includes("--demo")) {
    const block = (lines) => lines.map((line) => "    " + line).join("\n");
    const content =
      [
        "# NOCRelay · R7 incident replay",
        "Synthetic incident NOC-7 · 14 December 2026 · UTC",
        "This output uses the compiled Forge handlers and a scripted clock. Jira, SQL, Graph, queues and Confluence run as local test doubles. All timings are illustrative.",
        "## Alarm intake",
        selection.events +
          " alarms grouped under R7 · " +
          sites.length +
          " potential sites · " +
          selection.level +
          ". The unrelated CPE-5 incident remains separate. The unmapped alarm goes to review.",
        "## Shift handover",
        block(shift),
        "## Customer email before the last check",
        "**" + partial.drafts.customerSubject + "**",
        partial.drafts.customer,
        "## Internal draft after the last check",
        block(state.drafts.internal.split("\n")),
        "## Customer email after review",
        "**" + state.drafts.customerSubject + "**",
        state.drafts.customer,
        "The replay blocked early verification, rejected an edited draft, created one simulated Confluence draft and left the cause unresolved. No email was sent.",
      ].join("\n\n") + "\n";
    fs.writeFileSync("dist/SAMPLE-INCIDENT.md", content);
    console.log(content);
  }
  console.log(
    "Mock Forge journey passed · one import, restricted user denied, approved guide, changed hypothesis, handover, recovery, one draft, Rovo read",
  );
}
run().finally(sql.close);
