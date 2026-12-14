import { evaluate, type Snapshot } from "./shared/capacity";
export const example: Snapshot = {
  asOf: "2026-12-17T02:20:00Z",
  until: "2026-12-17T03:30:00Z",
  snapshotAt: "2026-12-17T02:19:00Z",
  maxAgeSeconds: 120,
  complete: true,
  pools: [
    {
      id: "R7-east-gold",
      usableKbps: 100000,
      up: true,
    },
  ],
  services: [
    {
      id: "A",
      minimumKbps: 50000,
      via: ["R7-east-gold"],
    },
    {
      id: "B",
      minimumKbps: 40000,
      via: ["R7-east-gold"],
    },
    {
      id: "C",
      minimumKbps: 30000,
      via: ["R7-east-gold"],
    },
  ],
  events: [
    {
      key: "NOC-17",
      service: "A",
      state: "on-backup",
      at: "2026-12-17T02:19:00Z",
    },
    {
      key: "CHG-41",
      service: "B",
      state: "planned",
      start: "2026-12-17T02:25:00Z",
      end: "2026-12-17T02:50:00Z",
    },
    {
      key: "CHG-42",
      service: "C",
      state: "planned",
      start: "2026-12-17T02:40:00Z",
      end: "2026-12-17T03:10:00Z",
    },
  ],
};
export function whatIf(raw: string, shiftKey: string, delay: number) {
  if (
    raw.length > 90000 ||
    !Number.isInteger(delay) ||
    delay < 0 ||
    delay > 1440
  )
    throw Error(
      "Choose a delay between zero and 1440 whole minutes, and keep the snapshot below 90 KB.",
    );
  const plan: Snapshot = JSON.parse(raw);
  if (
    !Array.isArray(plan.events) ||
    plan.events.length > 120 ||
    plan.pools?.length > 30 ||
    plan.services?.length > 300
  )
    throw Error(
      "Limit the planning scenario to 120 events, 30 pools and 300 services.",
    );
  const check = evaluate(plan);
  if (check.status === "verify" || delay === 0) return check;
  let found = false;
  for (const e of plan.events) {
    if (e.key !== shiftKey || e.state !== "planned") continue;
    found = true;
    e.start = new Date(Date.parse(e.start) + 60000 * delay)
      .toISOString()
      .replace(".000Z", "Z");
    e.end = new Date(Date.parse(e.end) + 60000 * delay)
      .toISOString()
      .replace(".000Z", "Z");
    if (Date.parse(e.end) > Date.parse(plan.until))
      throw Error("Extend the horizon to cover the whole proposed window.");
  }
  if (!found) throw Error("Choose a planned change from the snapshot.");
  return evaluate(plan);
}

