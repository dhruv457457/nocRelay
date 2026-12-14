import sql, { type UpdateQueryResponse } from "@forge/sql";
import { type State, initial } from "./domain";
export async function init() {
  await sql.executeDDL(
    "CREATE TABLE IF NOT EXISTS ownership_archive (issue_id VARCHAR(32) NOT NULL, project VARCHAR(32) NOT NULL, revision INT NOT NULL, payload MEDIUMTEXT NOT NULL, PRIMARY KEY(issue_id,project,revision))",
  );
  await sql.executeDDL(
    "CREATE TABLE IF NOT EXISTS alarm_imports (fingerprint CHAR(64) PRIMARY KEY, project VARCHAR(32) NOT NULL, created_at BIGINT NOT NULL, jira_id VARCHAR(32), scope MEDIUMTEXT NOT NULL, INDEX jira_ref(project,jira_id))",
  );
  await sql.executeDDL(
    "CREATE TABLE IF NOT EXISTS ownership (issue_id VARCHAR(32) PRIMARY KEY, project VARCHAR(32) NOT NULL, revision INT NOT NULL, owner_id VARCHAR(128), phase VARCHAR(24) NOT NULL, due BIGINT, payload MEDIUMTEXT NOT NULL, INDEX due_idx (due), INDEX roster_idx(project,phase,owner_id))",
  );
  await sql.executeDDL(
    "CREATE TABLE IF NOT EXISTS feed_snapshots (project VARCHAR(32) NOT NULL, source VARCHAR(128) NOT NULL, as_of BIGINT NOT NULL, body MEDIUMTEXT NOT NULL, PRIMARY KEY(project,source))",
  );
  await sql.executeDDL(
    "CREATE TABLE IF NOT EXISTS feed_events (fingerprint CHAR(64) PRIMARY KEY, project VARCHAR(32) NOT NULL, source VARCHAR(128) NOT NULL, equipment VARCHAR(100) NOT NULL, symptom VARCHAR(100) NOT NULL, started BIGINT NOT NULL, INDEX signal_idx(project,source,equipment,started), INDEX feed_age_idx(started))",
  );
}
export async function ensure(id: string, project: string) {
  await sql
    .prepare(
      "INSERT IGNORE INTO ownership(issue_id,project,revision,phase,due,payload) VALUES (?,?,0,'pending',0,?)",
    )
    .bindParams(id, project, JSON.stringify(initial(id, project)))
    .execute();
}
export async function load(id: string) {
  const result = await sql
    .prepare<{ payload: string }>(
      "SELECT payload FROM ownership WHERE issue_id=?",
    )
    .bindParams(id)
    .execute();
  return result.rows.length
    ? (JSON.parse(result.rows[0].payload) as State)
    : null;
}
export async function save(s: State) {
  if (Buffer.byteLength(JSON.stringify(s)) > 400000)
    throw Error("Incident history too large");
  if (s.resetAtVersion === s.version) {
    // Copy only the exact revision being superseded. A failed CAS can at most
    // retain an extra snapshot and cannot erase another worker's evidence.
    await sql
      .prepare(
        "INSERT IGNORE INTO ownership_archive(issue_id,project,revision,payload) SELECT issue_id,project,revision,payload FROM ownership WHERE issue_id=? AND project=? AND revision=?",
      )
      .bindParams(s.id, s.project, s.version - 1)
      .execute();
  }
  const r = await sql
    .prepare<UpdateQueryResponse>(
      "UPDATE ownership SET revision=?,owner_id=?,phase=?,due=?,payload=? WHERE issue_id=? AND revision=? AND project=?",
    )
    .bindParams(
      s.version,
      s.owner,
      s.phase,
      s.due,
      JSON.stringify(s),
      s.id,
      s.version - 1,
      s.project,
    )
    .execute();
  return r.rows.affectedRows === 1;
}
export async function overdue() {
  return (
    await sql
      .prepare<{ issue_id: string }>(
        "SELECT issue_id FROM ownership WHERE due<=? ORDER BY due LIMIT 100",
      )
      .bindParams(Date.now())
      .execute()
  ).rows;
}
export async function loads(project: string) {
  const r = await sql
    .prepare<{ owner_id: string; n: number }>(
      "SELECT owner_id,COUNT(*) n FROM ownership WHERE project=? AND phase IN ('assigning','waiting','accepted','escalated') GROUP BY owner_id",
    )
    .bindParams(project)
    .execute();
  return Object.fromEntries(r.rows.map((x) => [x.owner_id, Number(x.n)]));
}
export async function reserve(
  row: import("./imports").ImportRow,
  project: string,
) {
  const data = JSON.stringify({
    revision: row.revision,
    eventIds: row.eventIds,
    observed: row.observed,
    source: row.source,
    equipment: row.equipment,
    symptom: row.symptom,
    affectedCustomers: row.affectedCustomers,
    sites: row.sites,
    started: row.started,
    simulated: row.simulated,
  });
  const r = await sql
    .prepare<UpdateQueryResponse>(
      "INSERT IGNORE INTO alarm_imports(fingerprint,project,created_at,scope) VALUES (?,?,?,?)",
    )
    .bindParams(row.id, project, Date.now(), data)
    .execute();
  return r.rows.affectedRows === 1;
}
export async function complete(id: string, issue: string) {
  const r = await sql
    .prepare<UpdateQueryResponse>(
      "UPDATE alarm_imports SET jira_id=? WHERE fingerprint=? AND jira_id IS NULL",
    )
    .bindParams(issue, id)
    .execute();
  if (r.rows.affectedRows !== 1) throw Error("Import claim changed");
}
export async function scopeFor(id: string, project: string) {
  const r = await sql
    .prepare<{ scope: string }>(
      "SELECT scope FROM alarm_imports WHERE project=? AND jira_id=? LIMIT 1",
    )
    .bindParams(project, id)
    .execute();
  return r.rows[0]
    ? (JSON.parse(r.rows[0].scope) as {
        observed?: string[];
        affectedCustomers?: number;
        source?: string;
        eventIds?: string[];
        sites: string[];
        started: string;
        simulated: boolean;
      })
    : undefined;
}
export async function verifyClaim(
  row: import("./imports").ImportRow,
  project: string,
  issue: string,
) {
  const { rows } = await sql
    .prepare<{ jira_id: string | null; scope: string }>(
      "SELECT jira_id,scope FROM alarm_imports WHERE fingerprint=? AND project=?",
    )
    .bindParams(row.id, project)
    .execute();
  const previous = rows[0];
  if (
    !previous ||
    JSON.parse(previous.scope).revision !== row.revision ||
    (previous.jira_id && previous.jira_id !== issue)
  )
    throw Error("Import does not match");
  if (!previous.jira_id) await complete(row.id, issue);
}
export async function rejectImport(id: string, project: string) {
  await sql
    .prepare(
      "DELETE FROM alarm_imports WHERE fingerprint=? AND project=? AND jira_id IS NULL",
    )
    .bindParams(id, project)
    .execute();
}

// Return IDs only. Each issue still requires a live Jira read as the viewer.
export async function shiftIds(actor: string, offset: number) {
  // Forge SQL rejects bound numeric offsets with ER_WRONG_ARGUMENTS.
  // Only allow a bounded integer literal. All identifiers stay bound.
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100000)
    throw Error("Invalid page");
  const { rows } = await sql
    .prepare<{ issue_id: string }>(
      `SELECT issue_id FROM ownership
    WHERE (owner_id=? AND phase IN ('waiting','escalated','accepted'))
       OR (phase='accepted' AND due IS NOT NULL AND JSON_UNQUOTE(JSON_EXTRACT(payload,'$.handoff.to'))=?)
    ORDER BY CASE WHEN phase='escalated' THEN 0 WHEN due IS NOT NULL THEN 1 ELSE 2 END, due, issue_id
    LIMIT 7 OFFSET ${offset}`,
    )
    .bindParams(actor, actor)
    .execute();
  return rows.map((row) => row.issue_id);
}

export async function guideReviewIds(project: string) {
  const { rows } = await sql
    .prepare<{ issue_id: string }>(
      "SELECT issue_id FROM ownership WHERE project=? AND JSON_EXTRACT(payload,'$.investigation.procedure.pageId') IS NOT NULL ORDER BY CAST(issue_id AS UNSIGNED) DESC LIMIT 26",
    )
    .bindParams(project)
    .execute();
  return rows.map((row) => row.issue_id);
}

export async function recurrence(
  project: string,
  exclude: string,
  source: string,
  equipment: string,
  after: number,
  by: number,
  symptom?: string,
) {
  const { rows } = await sql
    .prepare<{ jira_id: string; scope: string }>(
      `SELECT jira_id,scope FROM alarm_imports
    WHERE project=? AND jira_id IS NOT NULL AND jira_id<>? AND created_at>=?
      AND JSON_UNQUOTE(JSON_EXTRACT(scope,'$.source'))=?
      AND JSON_UNQUOTE(JSON_EXTRACT(scope,'$.equipment'))=?
    ORDER BY created_at DESC LIMIT 60`,
    )
    .bindParams(project, exclude, after, source, equipment)
    .execute();
  for (const row of rows) {
    const details = JSON.parse(row.scope) as {
      simulated?: boolean;
      started?: string;
      symptom?: string;
    };
    const started = Date.parse(details.started ?? "");
    if (
      !details.simulated &&
      started > after &&
      started <= by &&
      (!symptom || details.symptom?.trim().toLowerCase() === symptom)
    ) {
      return row.jira_id;
    }
  }
}

export async function saveFeed(
  project: string,
  source: string,
  asOf: number,
  body: string,
  rows: import("./imports").ImportRow[],
) {
  const values = rows.filter(
    (row) => !row.simulated && Date.parse(row.started) <= asOf,
  );
  if (values.length) {
    const tuple = "(?,?,?,?,?,?)";
    await sql
      .prepare(
        `INSERT IGNORE INTO feed_events(fingerprint,project,source,equipment,symptom,started) VALUES ${values.map(() => tuple).join(",")}`,
      )
      .bindParams(
        ...values.flatMap((row) => [
          row.id,
          project,
          source,
          row.equipment,
          row.symptom.trim().toLowerCase(),
          Date.parse(row.started),
        ]),
      )
      .execute();
  }
  await sql
    .prepare(
      "INSERT IGNORE INTO feed_snapshots(project,source,as_of,body) VALUES (?,?,?,?)",
    )
    .bindParams(project, source, asOf, body)
    .execute();
  await sql
    .prepare(
      "UPDATE feed_snapshots SET as_of=?,body=? WHERE project=? AND source=? AND as_of<?",
    )
    .bindParams(asOf, body, project, source, asOf)
    .execute();
}

export async function latestFeed(project: string, source: string) {
  const { rows } = await sql
    .prepare<{ body: string; as_of: number }>(
      "SELECT body,as_of FROM feed_snapshots WHERE project=? AND source=?",
    )
    .bindParams(project, source)
    .execute();
  return rows[0];
}

export async function feedRecurrence(
  project: string,
  source: string,
  equipment: string,
  closed: number,
  now: number,
  symptom?: string,
) {
  const { rows } = await sql
    .prepare<{ started: number }>(
      `SELECT started FROM feed_events
    WHERE project=? AND source=? AND equipment=? AND started>? AND started<=?${symptom ? " AND symptom=?" : ""}
    ORDER BY started DESC LIMIT 1`,
    )
    .bindParams(
      project,
      source,
      equipment,
      closed,
      now,
      ...(symptom ? [symptom] : []),
    )
    .execute();
  return rows[0] && Number(rows[0].started);
}

export async function pruneFeed(now: number) {
  await sql
    .prepare("DELETE FROM feed_events WHERE started < ? LIMIT 500")
    .bindParams(now - 172800000)
    .execute();
  await sql
    .prepare("DELETE FROM feed_snapshots WHERE as_of < ? LIMIT 100")
    .bindParams(now - 172800000)
    .execute();
}
