import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { webTrigger, type WebTriggerRequest } from "@forge/api";
import { kvs } from "@forge/kvs";
import { z } from "zod";
import { admin, config } from "./atlassian";
import { preview } from "./imports";
import * as db from "./store";

const maxBytes = 160000;
const projectId = z.string().regex(/^\d{1,18}$/);
const secretKey = (project: string) => "network-feed-" + project;
const staleSignature = 120000;
const feedModule = "correlated-network-feed";

export function validFeedSignature(
  project: string,
  time: string,
  body: string,
  signature: string,
  key: string,
  now: number,
) {
  if (
    !/^\d{13}$/.test(time) ||
    Math.abs(now - Number(time)) > staleSignature ||
    !/^[a-f0-9]{64}$/.test(signature)
  )
    return false;
  const expected = createHmac("sha256", Buffer.from(key, "base64url"))
    .update(project + "\n" + time + "\n")
    .update(body, "utf8")
    .digest();
  return timingSafeEqual(expected, Buffer.from(signature, "hex"));
}

export async function feedSettings(project: string, action: unknown) {
  await admin(projectId.parse(project));
  const command = z
    .enum(["status", "rotate", "disable", "load"])
    .parse(action ?? "status");
  const policy = await config(project);
  const source = policy?.feedSource;
  if (command === "disable") {
    await kvs.deleteSecret(secretKey(project));
    return { status: "disconnected" as const, source };
  }
  if (!source || !policy?.enabled) return { status: "unconfigured" as const };
  if (command === "load") {
    const latest = await db.latestFeed(project, source);
    return latest
      ? {
          status: "ready" as const,
          raw: latest.body,
          result: preview(project, latest.body, policy, Date.now()),
        }
      : { status: "empty" as const };
  }
  if (command === "rotate") {
    await db.init();
    const url = await webTrigger.getUrl(feedModule);
    const secret = randomBytes(32).toString("base64url");
    await kvs.setSecret(secretKey(project), secret);
    return { status: "connected" as const, url, project, source, secret };
  }
  const existing = await kvs.getSecret<string>(secretKey(project));
  if (!existing) return { status: "disconnected" as const, source };
  return {
    status: "connected" as const,
    url: await webTrigger.getUrl(feedModule),
    project,
    source,
  };
}

function header(request: WebTriggerRequest, name: string) {
  const values = Object.entries(request.headers ?? {})
    .filter(([key]) => key.toLowerCase() === name)
    .flatMap(([, value]) => value);
  return values.length === 1 ? values[0] : "";
}

export async function networkFeed(request: WebTriggerRequest) {
  const project = header(request, "x-nocrelay-project");
  const time = header(request, "x-nocrelay-timestamp");
  const signature = header(request, "x-nocrelay-signature");
  const contentType = header(request, "content-type")
    .split(";")[0]
    .trim()
    .toLowerCase();
  const body = request.body;
  if (
    request.method !== "POST" ||
    contentType !== "application/json" ||
    typeof body !== "string"
  )
    return { outputKey: "invalid" };
  if (Buffer.byteLength(body) > maxBytes) return { outputKey: "too-large" };
  if (
    !projectId.safeParse(project).success ||
    !/^\d{13}$/.test(time) ||
    Math.abs(Date.now() - Number(time)) > staleSignature ||
    !/^[a-f\d]{64}$/.test(signature)
  )
    return { outputKey: "forbidden" };
  const secret = await kvs.getSecret<string>(secretKey(project));
  if (
    !secret ||
    !validFeedSignature(project, time, body, signature, secret, Date.now())
  )
    return { outputKey: "forbidden" };
  const policy = await config(project);
  if (!policy?.enabled || !policy.feedSource) return { outputKey: "forbidden" };
  const now = Date.now();
  let decoded: ReturnType<typeof preview>;
  try {
    decoded = preview(project, body, policy, now);
  } catch {
    return { outputKey: "invalid" };
  }
  const asOf = Date.parse(decoded.asOf);
  if (
    decoded.source !== policy.feedSource ||
    asOf > now ||
    now - asOf > policy.freshMinutes * 60000
  )
    return { outputKey: "invalid" };
  await db.saveFeed(project, decoded.source, asOf, body, decoded.rows);
  return { outputKey: "accepted" };
}
