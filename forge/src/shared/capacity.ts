// Pure, bounded preview. Adapters must supply a complete, normalized, fixed-route snapshot.
// Every pool represents one resource, direction and assured traffic class. Rates are integer kb/s.
type Pool = { id: string, usableKbps: number | null, up: boolean | null };
type Service = { id: string, minimumKbps: number | null, via: string[] };
type Event = { key: string, service: string } & (
  { state: "planned", start: string, end: string } |
  { state: "on-backup" | "off-backup", at: string }
);
export type Snapshot = {
  asOf: string, until: string, snapshotAt: string, maxAgeSeconds: number, complete: boolean,
  pools: Pool[], services: Service[], events: Event[]
};
export type Slice = {
  start: string, end: string, pool: string, keys: string[], services: string[],
  requiredKbps: number, usableKbps: number, gapKbps: number
};
export type Result = {
  status: "shortfall" | "fits plan" | "verify", rows: Slice[], reasons: string[]
};

function utc(value: string): number {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(value)) return NaN;
  const ms = Date.parse(value);
  return Number.isFinite(ms) && iso(ms) === value ? ms : NaN;
}
function iso(ms: number) { return new Date(ms).toISOString().replace(".000Z","Z"); }
function id(value: string) { return typeof value === "string" && value.length > 0 && value.trim() === value; }
function verify(reason: string): Result { return { status: "verify", rows: [], reasons: [reason] }; }

export function evaluate(s: Snapshot): Result {
  if (!s || s.complete !== true) return verify("Confirm complete coverage of services, work and reservations.");
  const now = utc(s.asOf), until = utc(s.until);
  const fresh = (stamp: string) => utc(stamp) <= now && now - utc(stamp) <= s.maxAgeSeconds * 1000;
  if (!(until > now) || !Number.isSafeInteger(s.maxAgeSeconds) || s.maxAgeSeconds < 0 || !fresh(s.snapshotAt))
    return verify("Check UTC time, horizon and inventory freshness.");
  if (!Array.isArray(s.pools) || !s.pools.length || !Array.isArray(s.services) ||
      !s.services.length || !Array.isArray(s.events) || !s.events.length)
    return verify("Missing inventory or event list.");

  const pools = new Map<string, number>(), services = new Map<string, { rate: number, via: Set<string> }>();
  for (const p of s.pools) {
    if (!p || !id(p.id) || pools.has(p.id) || p.up !== true || p.usableKbps === null ||
        !Number.isSafeInteger(p.usableKbps) || p.usableKbps < 0)
      return verify("Check pool identity, availability and assured capacity.");
    pools.set(p.id, p.usableKbps);
  }
  for (const a of s.services) {
    if (!a || !id(a.id) || services.has(a.id) || a.minimumKbps === null ||
        !Number.isSafeInteger(a.minimumKbps) || a.minimumKbps <= 0 || !Array.isArray(a.via) ||
        !a.via.length || !a.via.every(k => pools.has(k)))
      return verify("Check service identity, contracted minimum and backup path.");
    services.set(a.id, { rate: a.minimumKbps, via: new Set(a.via) });
  }

  const cuts = new Set([now, until]);
  const spans: { start: number, end: number, key: string, service: string }[] = [];
  const observations = new Map<string, string>(), seen = new Map<string, string>();
  for (const e of s.events) {
    if (!e || !id(e.key) || !services.has(e.service)) return verify("Map every event to a known service.");
    const uid = JSON.stringify([e.key, e.service]);
    const signature = JSON.stringify(e.state === "planned" ? [e.state,e.start,e.end] : [e.state,e.at]);
    if (seen.has(uid) && seen.get(uid) !== signature) return verify("Reconcile conflicting event revisions.");
    if (seen.has(uid)) continue;
    seen.set(uid, signature);
    let start = now, end = until;
    if (e.state === "planned") {
      start = utc(e.start);
      end = utc(e.end);
      if (!(end > start)) return verify("Check maintenance start and end.");
      if (start < now) return verify("Refresh started work with an observed routing state.");
      if (start >= until) continue;
      end = Math.min(end, until);
    } else {
      if (!["on-backup","off-backup"].includes(e.state) || !fresh(e.at))
        return verify("Refresh observed routing state.");
      if (observations.has(e.service) && observations.get(e.service) !== e.state)
        return verify("Resolve contradictory observations.");
      observations.set(e.service, e.state);
      if (e.state === "off-backup") continue;
      // A forecasted repair time cannot free an observed reservation.
    }
    cuts.add(start); cuts.add(end);
    spans.push({ start, end, key: e.key, service: e.service });
  }

  const times = [...cuts].sort((a,b) => a-b);
  const rows: Slice[] = [];
  for (let i = 0; i + 1 < times.length; i++) {
    const start = times[i], end = times[i+1];
    const active = spans.filter(e => e.start <= start && start < e.end);
    for (const [pool,usableKbps] of pools) {
      const matching = active.filter(e => services.get(e.service)!.via.has(pool));
      const ids = [...new Set(matching.map(e => e.service))].sort();
      const requiredKbps = ids.reduce((n,key) => n + services.get(key)!.rate,0);
      if (!Number.isSafeInteger(requiredKbps)) return verify("Sum exceeds integer precision.");
      rows.push({ start: iso(start), end: iso(end), pool, services: ids,
        keys: [...new Set(matching.map(e => e.key))].sort(),
        requiredKbps, usableKbps, gapKbps: Math.max(0, requiredKbps-usableKbps) });
    }
  }
  return { status: rows.some(r => r.gapKbps > 0) ? "shortfall" : "fits plan", rows, reasons: [] };
}

// The input lists only work visible to the viewer after a Graph traversal and a fresh Jira read.
// This function proposes an action. It cannot write Jira or transfer responsibility.
export type Review = { id: string, pool: string, change: string, revision: string,
  open: boolean, acceptedBy?: string, eligible: boolean };
export function handoff(current: string, target: Pick<Review,"pool"|"change"|"revision">,
                        visible: Review[], context: "complete" | "partial") {
  const keep = (action: string) => ({ responsible: current, action });
  if (context !== "complete") return keep("Verify linked work manually");
  const matches = visible.filter(r => r.open && r.pool === target.pool && r.change === target.change);
  if (matches.length > 1) return keep("Reconcile overlapping reviews");
  if (!matches.length) return keep("Check for an existing review before requesting one");
  const r = matches[0];
  if (r.revision !== target.revision) return keep("Refresh " + r.id + " and request acceptance again");
  if (!r.eligible || !r.acceptedBy?.trim()) return keep("Request qualified acceptance on " + r.id);
  return { responsible: r.acceptedBy, action: "Follow " + r.id };
}
