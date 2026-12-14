import { createHash } from "node:crypto";
import api from "@forge/api";
import { z } from "zod";
import { access } from "./atlassian";
import { collaborationLink } from "./collaboration";
import type { Config, State } from "./domain";

const slackMessage = z.object({
  ts: z.string(),
  thread_ts: z.string().optional(),
  text: z.string().max(50000),
});
const slackIdentity = z.object({ ok: z.literal(true), url: z.url() });
const slackRead = z.object({
  ok: z.literal(true),
  messages: z.array(slackMessage).max(25),
});
const teamsRead = z.object({
  id: z.string(),
  createdDateTime: z.iso.datetime({ offset: true }),
  body: z.object({
    content: z.string().max(100000),
    contentType: z.enum(["text", "html"]),
  }),
});
type Connection = ReturnType<ReturnType<typeof api.asUser>["withProvider"]>;

function textOnly(text: string, html: boolean) {
  const raw = html
    ? text
        .replace(/<(br|\/div|\/p|\/li)\b[^>]*>/gi, " ")
        .replace(/<[^>]*>/g, " ")
    : text;
  return raw.replace(/\s+/g, " ").trim().slice(0, 800);
}

type MessageSpec =
  | {
      kind: "slack";
      url: string;
      hostname: string;
      channel: string;
      message: string;
      parent?: string;
    }
  | {
      kind: "teams";
      url: string;
      team: string;
      channel: string;
      message: string;
      parent?: string;
    };

export function allowedMessage(
  c: Config,
  url: string,
): MessageSpec | undefined {
  const result = collaborationLink.safeParse(url);
  if (!result.success) return;
  const canonical = new URL(result.data.url);
  if (result.data.source === "Slack") {
    const [, , channel, stamp] = canonical.pathname.split("/");
    if (
      !c.collaboration?.slack?.some(
        (entry) =>
          entry.host.toLowerCase() === canonical.hostname &&
          entry.channel === channel,
      ) ||
      stamp.length < 8 ||
      stamp.length > 24
    )
      return;
    const seconds = stamp.slice(1, -6);
    const micros = stamp.slice(-6);
    const message = seconds + "." + micros;
    const parent = canonical.searchParams.get("thread_ts") ?? undefined;
    if (
      !Number.isFinite(Number(seconds)) ||
      Number(seconds) <= 0 ||
      Number(seconds) > 4.1e9 ||
      (parent !== undefined && Number(parent) > Number(message))
    )
      return;
    return {
      kind: "slack",
      url: canonical.href,
      hostname: canonical.hostname,
      channel,
      message,
      parent: parent === message ? undefined : parent,
    };
  }
  const [, , , encoded, message] = canonical.pathname.split("/");
  let channel: string;
  try {
    channel = decodeURIComponent(encoded);
  } catch {
    return;
  }
  const approved = c.collaboration?.teams?.find(
    (entry) => entry.channel === channel,
  );
  if (!approved || message.length > 20) return;
  return {
    kind: "teams",
    url: canonical.href,
    team: approved.team,
    channel,
    message,
    parent: canonical.searchParams.get("parentMessageId") ?? undefined,
  };
}

export async function readMessage(
  spec: MessageSpec,
  p: Pick<Connection, "fetch">,
) {
  if (spec.kind === "slack") {
    const identity = await p.fetch("/api/auth.test", {
      method: "POST",
      redirect: "error",
    });
    if (!identity.ok) throw Error("Slack authorization unavailable");
    const team = slackIdentity.parse(await identity.json());
    if (new URL(team.url).hostname !== spec.hostname)
      throw Error("Connect the approved Slack workspace");
    const query = new URLSearchParams({
      channel: spec.channel,
      latest: spec.message,
      inclusive: "true",
      limit: "1",
    });
    if (spec.parent) {
      query.set("ts", spec.parent);
      query.set("oldest", spec.message);
      query.delete("latest");
      query.set("limit", "2");
    }
    const method = spec.parent
      ? "conversations.replies"
      : "conversations.history";
    const response = await p.fetch("/api/" + method + "?" + query, {
      redirect: "error",
    });
    if (!response.ok) throw Error("Slack message unavailable");
    const message = slackRead
      .parse(await response.json())
      .messages.find(
        (row) =>
          row.ts === spec.message &&
          (spec.parent
            ? row.thread_ts === spec.parent
            : !row.thread_ts || row.thread_ts === row.ts),
      );
    if (!message)
      throw Error("The Slack message is not visible to this account");
    return {
      source: "Slack",
      url: spec.url,
      at: new Date(Number(message.ts) * 1000).toISOString(),
      excerpt: textOnly(message.text, false),
    };
  }
  const path =
    "/v1.0/teams/" +
    encodeURIComponent(spec.team) +
    "/channels/" +
    encodeURIComponent(spec.channel) +
    "/messages/";
  const suffix =
    spec.parent && spec.parent !== spec.message
      ? encodeURIComponent(spec.parent) +
        "/replies/" +
        encodeURIComponent(spec.message)
      : encodeURIComponent(spec.message);
  const response = await p.fetch(path + suffix, { redirect: "error" });
  if (!response.ok) throw Error("Teams message unavailable");
  const message = teamsRead.parse(await response.json());
  if (message.id !== spec.message)
    throw Error("Teams returned a different message");
  return {
    source: "Microsoft Teams",
    url: spec.url,
    at: message.createdDateTime,
    excerpt: textOnly(
      message.body.content,
      message.body.contentType === "html",
    ),
  };
}

const providerConfig = {
  slack: ["nocrelay-slack", "nocrelay-slack-api", "NOCRELAY_SLACK_MESSAGES"],
  teams: ["nocrelay-teams", "nocrelay-teams-api", "NOCRELAY_TEAMS_MESSAGES"],
} as const;
const userInput = z.object({
  url: z.url().max(600),
  connect: z.boolean().default(false),
});

async function peek(spec: MessageSpec, connect: boolean) {
  const [provider, remote, flag] = providerConfig[spec.kind];
  if (process.env[flag] !== "true") return { status: "disabled" as const };
  const auth = api.asUser().withProvider(provider, remote);
  if (!(await auth.hasCredentials())) {
    if (!connect) return { status: "sign-in" as const };
    if (!(await auth.requestCredentials()))
      return { status: "sign-in" as const };
  }
  return { status: "available" as const, ...(await readMessage(spec, auth)) };
}

function reviewRevision(message: { url: string; at: string; excerpt: string }) {
  return createHash("sha256")
    .update(JSON.stringify([message.url, message.at, message.excerpt]))
    .digest("hex");
}

function attachedMessage(c: Config, state: State, url: string) {
  const linked = state.investigation?.sources?.some(
    (entry) => entry.url === url,
  );
  return linked ? allowedMessage(c, url) : undefined;
}

export async function collaborationPreview(
  id: string,
  actor: string,
  raw: unknown,
) {
  const payload = userInput.parse(raw);
  const { s, c } = await access(id, actor);
  const spec = attachedMessage(c, s, payload.url);
  if (!spec) return { status: "unavailable" as const };
  const result = await peek(spec, payload.connect);
  return result.status === "available"
    ? { ...result, revision: reviewRevision(result) }
    : result;
}

export async function verifyCollaborationFinding(
  c: Config,
  state: State,
  url: string,
  revision: string,
) {
  if (
    state.investigation?.sources?.some(
      (source) => source.url === url && source.finding,
    )
  )
    return false;
  const spec = attachedMessage(c, state, url);
  if (!spec) return false;
  const result = await peek(spec, false);
  return (
    result.status === "available" &&
    !!result.excerpt &&
    reviewRevision(result) === revision
  );
}

export async function briefMessages(c: Config, urls: string[]) {
  const specs = urls.flatMap((url) => allowedMessage(c, url) ?? []);
  const results = await Promise.allSettled(
    specs.slice(-2).map((spec) => peek(spec, false)),
  );
  return results.flatMap((row) =>
    row.status === "fulfilled" && row.value.status === "available"
      ? [row.value]
      : [],
  );
}
