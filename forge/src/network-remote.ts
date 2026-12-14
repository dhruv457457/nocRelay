import { getAppContext, invokeRemote } from "@forge/api";
import { z } from "zod";
import type { Config } from "./domain";
import { preview } from "./imports";

const request = z.object({
  format: z.enum(["normalized", "export"]),
  input: z.string().min(1).max(155000),
});
const paths = {
  normalized: "/v1/correlate",
  export: "/v1/correlate/export",
} as const;
const enabled = () => process.env.NOCRELAY_REMOTE_ENABLED === "true";
const runCorrelation = (format: keyof typeof paths, body: string) =>
  invokeRemote("nocrelay-network", {
    path: paths[format],
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  });

export async function checkNetworkRemote() {
  const { appAri, installationAri } = getAppContext();
  const setup = {
    app: appAri.toString(),
    installation: installationAri.toString(),
  };
  if (!enabled()) return { ...setup, status: "disabled" as const };
  // Exercise the exact import route without sharing tenant or incident data.
  const source = "synthetic-remote-check";
  const equipment = "Test-CPE";
  const site = "Test-Site";
  const asOf = new Date().toISOString();
  try {
    const response = await runCorrelation(
      "normalized",
      JSON.stringify({
        Source: source,
        AsOf: asOf,
        WindowSeconds: 60,
        MaxAgeSeconds: 120,
        Services: [
          {
            Site: site,
            Customer: "Test",
            Class: "standard",
            Skill: "transport",
            Path: [equipment],
          },
        ],
        Alarms: [
          {
            ID: "Test-Event",
            Device: equipment,
            State: "DOWN",
            Symptom: "reachability",
            At: asOf,
          },
        ],
      }),
    );
    if (!response.ok)
      return {
        ...setup,
        status: "unavailable" as const,
        code: response.status,
      };
    const result = z
      .object({
        Source: z.literal(source),
        AsOf: z.iso.datetime(),
        Incidents: z.tuple([
          z.object({
            Equipment: z.literal(equipment),
            RootEvent: z.literal("Test-Event"),
            Sites: z.tuple([z.literal(site)]),
          }),
        ]),
      })
      .safeParse(await response.json());
    if (!result.success || Date.parse(result.data.AsOf) !== Date.parse(asOf))
      return { ...setup, status: "unexpected" as const };
    return { ...setup, status: "verified" as const };
  } catch {
    return { ...setup, status: "unavailable" as const };
  }
}

export async function correlatePreview(
  project: string,
  config: Config,
  payload: unknown,
) {
  if (!enabled()) {
    return { status: "disabled" as const };
  }
  const { format, input } = request.parse(payload);
  if (Buffer.byteLength(input) > 160000) throw Error("Use a smaller snapshot");
  const body: unknown = JSON.parse(input);
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    throw Error("Expected a network snapshot object");
  }
  const response = await runCorrelation(format, input);
  if (!response.ok) throw Error("Network preview failed");
  const result = await response.text();
  return {
    status: "ready" as const,
    raw: result,
    result: preview(project, result, config, Date.now()),
  };
}
