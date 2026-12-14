import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { router, rovo, view as bridge } from "@forge/bridge";
import { invoke } from "../client";
import type { ShiftPage, ShiftResponse } from "../shift";
import type { Command, Investigation, drafts } from "../investigation";
import type { contextFor } from "../atlassian";
import type { collaborationPreview } from "../collaboration-provider";
import { Training } from "./training";
import "./style.css";

type Incident = ShiftPage["rows"][number];
type Workflow = {
  key: string;
  phase: string;
  asset?: string;
  ownerName: string;
  version: number;
  mine: boolean;
  incoming: boolean;
  targets: string[];
  names: Record<string, string>;
  minutes: number;
  stability: number;
  reportSpace?: string;
  draftRecovery?: { title: string; availableAt: number };
  canCreateFieldRequest: boolean;
  suggested?: {
    sites: string[];
    started: string;
    observed?: string[];
    affectedCustomers?: number;
    source?: string;
    simulated?: boolean;
  };
  offer?: { note: string; expires: number };
  book: Omit<Investigation, "follow"> & {
    follow?: { by: number; note: string };
  };
  drafts: ReturnType<typeof drafts>;
};
type Related = Awaited<ReturnType<typeof contextFor>>;
type Section =
  "Recovery" | "Evidence" | "Related work" | "Handover" | "Reports";
const sections: Section[] = [
  "Recovery",
  "Evidence",
  "Related work",
  "Handover",
  "Reports",
];
const labels = {
  acknowledge: "Accept responsibility",
  decline: "Decline assignment",
  take: "Accept handover",
  reject: "Decline handover",
  withdraw: "Withdraw offer",
};
const sourceOptions = [
  "Service check",
  "Monitoring",
  "Field team",
  "Guide step",
  "Shift update",
] as const;
type ConsoleCommand =
  Exclude<Command, { kind: "reference" }> | { kind: "reference"; link: string };
const asLocal = (ms: number) => {
  const date = new Date(ms);
  return new Date(ms - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
};
function NavLink({
  path,
  children,
}: {
  path: string;
  children: React.ReactNode;
}) {
  return (
    <a
      href={path}
      onClick={(event) => {
        event.preventDefault();
        void router.navigate(path);
      }}
    >
      {children}
    </a>
  );
}
function Badge({
  children,
  tone = "",
}: {
  children: React.ReactNode;
  tone?: string;
}) {
  return <span className={("badge " + tone).trim()}>{children}</span>;
}
function Notice({
  text,
  problem = false,
}: {
  text: string;
  problem?: boolean;
}) {
  return (
    <p
      className={problem ? "notice error" : "notice"}
      role={problem ? "alert" : "status"}
    >
      {text}
    </p>
  );
}
function Console() {
  const [page, setPage] = useState<ShiftPage>();
  const [selected, select] = useState<Incident>();
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState("");
  const [error, fail] = useState(false);
  const [pending, confirm] = useState<ShiftResponse>();
  const [development, setDevelopment] = useState(false);
  const [training, showTraining] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  async function load(offset = 0, response?: ShiftResponse) {
    setBusy(true);
    fail(false);
    setMessage("");
    confirm(undefined);
    try {
      setPage(await invoke<ShiftPage>("myShift", { offset, response }));
      if (response)
        setMessage(
          response.action === "take" || response.action === "decline"
            ? "Routing queued. Refresh to check the Jira assignee."
            : "Response recorded.",
        );
    } catch {
      fail(true);
      setPage(undefined);
      setMessage("Could not verify My shift. Refresh before retrying.");
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void bridge.theme.enable().catch(() => {});
    void bridge
      .getContext()
      .then((ctx) =>
        setDevelopment(ctx.environmentType.toLowerCase() === "development"),
      )
      .catch(() => {});
    void load();
  }, []);
  useEffect(() => {
    if (!selected) heading.current?.focus();
  }, [selected?.id]);
  const rows = page?.rows ?? [];
  return (
    <main className="shell">
      <header className="masthead">
        <div>
          <p className="product">NOCRelay Operations</p>
          <h1 ref={heading} tabIndex={-1}>
            {training ? "Training" : "My shift"}
          </h1>
        </div>
        <div className="actions">
          {development && (
            <button onClick={() => showTraining(!training)}>
              {training ? "My shift" : "Open training"}
            </button>
          )}
          {!training && (
            <button disabled={busy} onClick={() => void load(page?.offset)}>
              Refresh
            </button>
          )}
        </div>
      </header>
      {training ? (
        <Training />
      ) : (
        <>
          {message && <Notice text={message} problem={error} />}
          {page?.incomplete && (
            <Notice text="Some tickets could not be verified. Check project access or refresh." />
          )}
          <div className={selected ? "layout split" : "layout"}>
            <section
              className="card inbox"
              aria-label="Shift assignments"
              aria-busy={busy}
            >
              <div className="sectionHeader">
                <h2>Assignments and handovers</h2>
                <span>{rows.length} shown</span>
              </div>
              {busy && <Notice text="Checking Jira access…" />}
              {!busy && page && !rows.length && (
                <p className="empty">No verified work on this page.</p>
              )}
              <ul className="incidents">
                {rows.map((item) => (
                  <li
                    key={item.id}
                    className={selected?.id === item.id ? "selected" : ""}
                  >
                    <div className="meta">
                      <span>{item.key}</span>
                      <Badge
                        tone={
                          item.priority === "P0"
                            ? "critical"
                            : item.priority === "P1"
                              ? "pending"
                              : ""
                        }
                      >
                        {item.priority ?? "Review"}
                      </Badge>
                      {item.simulation && <Badge>Simulation</Badge>}
                    </div>
                    <button
                      className="incidentLink"
                      onClick={() => select(item)}
                      aria-expanded={selected?.id === item.id}
                    >
                      {item.equipment ?? "Equipment unknown"}{" "}
                      <span aria-hidden="true">↗</span>
                    </button>
                    <p className="strong">{item.status}</p>
                    <p>{item.pending}</p>
                    {!item.recoveryConfirmed && item.expiredCount > 0 && (
                      <p className="muted" role="status">
                        {item.expiredCount}{" "}
                        {item.expiredCount === 1
                          ? "check expired"
                          : "checks expired"}
                        {item.previousVerificationAt !== undefined && (
                          <>
                            {" "}
                            · previously verified{" "}
                            <time
                              dateTime={new Date(
                                item.previousVerificationAt,
                              ).toISOString()}
                            >
                              {new Date(
                                item.previousVerificationAt,
                              ).toLocaleString()}
                            </time>
                          </>
                        )}
                      </p>
                    )}
                    {item.due !== null && (
                      <p className="muted">
                        Respond by{" "}
                        <time dateTime={new Date(item.due).toISOString()}>
                          {new Date(item.due).toLocaleString()}
                        </time>
                      </p>
                    )}
                    {item.note && <blockquote>{item.note}</blockquote>}
                    <div className="actions">
                      {item.actions.map((action) => (
                        <button
                          key={action}
                          disabled={busy}
                          onClick={() =>
                            confirm({
                              id: item.id,
                              version: item.version,
                              action,
                            })
                          }
                        >
                          {labels[action]}
                        </button>
                      ))}
                    </div>
                    {pending?.id === item.id && (
                      <div className="confirm">
                        <p>
                          {labels[pending.action]} on {item.key}?
                        </p>
                        <div className="actions">
                          <button
                            className="primary"
                            onClick={() => void load(0, pending)}
                          >
                            Confirm
                          </button>
                          <button onClick={() => confirm(undefined)}>
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
              {page && (page.offset > 0 || page.more) && (
                <div className="actions pagination">
                  {page.offset > 0 && (
                    <button
                      disabled={busy}
                      onClick={() => void load(page.offset - 6)}
                    >
                      Previous page
                    </button>
                  )}
                  {page.more && (
                    <button
                      disabled={busy}
                      onClick={() => void load(page.offset + 6)}
                    >
                      Next page
                    </button>
                  )}
                </div>
              )}
            </section>
            {selected && (
              <InvestigationPanel
                key={selected.id}
                item={selected}
                close={() => select(undefined)}
              />
            )}
          </div>
        </>
      )}
    </main>
  );
}
function InvestigationPanel({
  item,
  close,
}: {
  item: Incident;
  close: () => void;
}) {
  const [state, setState] = useState<Workflow>();
  const [section, select] = useState<Section>("Recovery");
  const [related, setRelated] = useState<Related>();
  const [busy, setBusy] = useState(true);
  const [message, say] = useState("");
  const [error, fail] = useState(false);
  const [review, setReview] = useState(false);
  const [note, setNote] = useState("");
  const [reference, setReference] = useState("");
  const [externalLink, setExternalLink] = useState("");
  const [site, setSite] = useState("");
  const [target, setTarget] = useState("");
  const [task, setTask] = useState("");
  const [deadline, setDeadline] = useState("");
  const [reviewField, confirmField] = useState(false);
  const [draftId, setDraftId] = useState("");
  const [source, setSource] =
    useState<(typeof sourceOptions)[number]>("Service check");
  const [scope, setScope] = useState("");
  const [started, setStarted] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  async function load(operation?: ConsoleCommand | "draft" | "reconcileDraft") {
    setBusy(true);
    fail(false);
    say("");
    setReview(false);
    try {
      const context = { issueId: item.id, version: state?.version };
      if (operation === "draft") {
        const result = await invoke<string>("draft", {
          ...context,
          reviewed: state?.drafts.internal,
          space: state?.reportSpace,
        });
        say(
          result === "created"
            ? "Confluence draft created."
            : result === "rejected"
              ? "Confluence rejected the draft. Check your space permissions."
              : "Draft status is uncertain. Check Confluence before retrying.",
        );
      } else if (operation === "reconcileDraft") {
        await invoke("reconcileDraft", { ...context, pageId: draftId.trim() });
        setDraftId("");
        say("Existing Confluence report linked.");
      } else if (operation) {
        await invoke("record", { ...context, command: operation });
        setNote("");
        setReference("");
      }
      const next = await invoke<Workflow>("workspace", context);
      setState(next);
      setScope(
        (next.book.sites.length
          ? next.book.sites
          : (next.suggested?.sites ?? [])
        ).join(", "),
      );
      setStarted(
        asLocal(
          next.book.started ??
            (next.suggested ? Date.parse(next.suggested.started) : Date.now()),
        ),
      );
    } catch {
      fail(true);
      if (
        typeof operation === "object" &&
        operation.kind === "collaborationFinding"
      ) {
        say(
          "The finding could not be confirmed. Review the message and refresh the incident before retrying.",
        );
      } else {
        say("Could not verify the latest state. Refresh before retrying.");
        setState(undefined);
      }
    } finally {
      setBusy(false);
    }
  }
  async function loadRelated() {
    fail(false);
    say("");
    setBusy(true);
    setRelated(undefined);
    try {
      setRelated(await invoke<Related>("related", { issueId: item.id }));
    } catch {
      fail(true);
      say("Related work is unavailable. Check source access and try again.");
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    heading.current?.focus();
    void load();
  }, []);
  const report = state?.drafts;
  const record = (command: ConsoleCommand) => void load(command);
  const date = (value: string) => new Date(value).toISOString();
  async function submitField(action: "create" | "reconcile") {
    setBusy(true);
    fail(false);
    confirmField(false);
    try {
      const result = await invoke<{
        status: string;
        key?: string;
        label?: string;
      }>("fieldRequest", {
        issueId: item.id,
        version: state?.version,
        action,
        ...(action === "create"
          ? { note, by: date(deadline) }
          : { key: task.trim().toUpperCase() }),
      });
      setRelated(undefined);
      await load();
      if (result.status === "created") {
        setNote("");
        setTask("");
        setDeadline("");
        say("Tracking specialist task " + result.key + ".");
      } else if (result.status === "rejected") {
        fail(true);
        say(
          "Jira rejected the task. Check the configured issue type, link type and permissions.",
        );
      } else {
        fail(true);
        say(
          "Task creation is uncertain. Look for the Jira label " +
            result.label +
            " before retrying.",
        );
      }
    } catch {
      fail(true);
      say("Could not confirm the field request. Refresh to check its status.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      className="card investigation"
      aria-label="Incident investigation"
      aria-busy={busy}
    >
      <header className="sectionHeader">
        <div>
          <div className="meta">
            <NavLink path={"/browse/" + item.key}>{item.key}</NavLink>
            <Badge tone={report?.confirmed ? "verified" : ""}>
              {report?.confirmed
                ? "Verified"
                : (item.priority ?? "Investigation")}
            </Badge>
          </div>
          <h2 ref={heading} tabIndex={-1}>
            {state?.asset ?? item.equipment ?? "Investigation"}
          </h2>
        </div>
        <div className="actions">
          {state && (
            <button
              onClick={async () => {
                fail(false);
                say("");
                try {
                  await rovo.open({
                    type: "forge",
                    agentName: "NOCRelay",
                    agentKey: "nocrelay-assistant",
                    prompt:
                      "For Jira issue " +
                      state.key +
                      ", summarize verified evidence, contradictions and the next approved check. Cite your sources.",
                  });
                } catch {
                  fail(true);
                  say(
                    "Could not open Rovo. Check whether this Jira site has Rovo access.",
                  );
                }
              }}
            >
              Ask NOCRelay
            </button>
          )}
          <button disabled={busy} onClick={() => void load()}>
            Refresh
          </button>
          <button onClick={close} aria-label="Close investigation">
            Close
          </button>
        </div>
      </header>
      {message && <Notice text={message} problem={error} />}
      {busy && <Notice text="Checking incident…" />}
      {state && report && (
        <>
          <div className="summary">
            <div>
              <span>Owner</span>
              <strong>{state.ownerName}</strong>
            </div>
            <div>
              <span>Recovery</span>
              <strong>{report.progress}</strong>
            </div>
            <div>
              <span>Next action</span>
              <strong>{report.outstanding}</strong>
            </div>
          </div>
          <nav className="tabs" aria-label="Investigation sections">
            {sections.map((name) => (
              <button
                key={name}
                aria-pressed={section === name}
                disabled={busy}
                onClick={() => {
                  select(name);
                  setReview(false);
                  if (name === "Related work" && !related) void loadRelated();
                }}
              >
                {name}
              </button>
            ))}
          </nav>
          <div className="content">
            {section === "Recovery" && (
              <>
                {!report.confirmed &&
                  report.previousVerificationAt !== undefined && (
                    <div className="notice" role="status">
                      Previously verified{" "}
                      <time
                        dateTime={new Date(
                          report.previousVerificationAt,
                        ).toISOString()}
                      >
                        {new Date(
                          report.previousVerificationAt,
                        ).toLocaleString()}
                      </time>
                      . Refresh the evidence before verifying again.
                    </div>
                  )}
                {state.suggested && state.suggested.sites.length > 0 && (
                  <details className="impact" open={!state.book.sites.length}>
                    <summary>
                      Network impact · {state.suggested.sites.length} potential
                      sites
                    </summary>
                    <div className="impactMap">
                      <div className="dependency">
                        <strong>
                          {state.asset ?? item.equipment ?? "Network equipment"}
                        </strong>
                        <span>
                          Correlated equipment
                          {state.suggested.simulated ? " · Simulation" : ""}
                        </span>
                      </div>
                      <ul aria-label="Potentially affected sites">
                        {state.suggested.sites.map((name) => (
                          <li key={name}>
                            <strong>{name}</strong>
                            <Badge
                              tone={
                                state.suggested?.observed?.includes(name)
                                  ? "pending"
                                  : ""
                              }
                            >
                              {state.suggested?.observed?.includes(name)
                                ? "Alarm observed"
                                : "Potential impact"}
                            </Badge>
                          </li>
                        ))}
                      </ul>
                      {state.suggested.affectedCustomers !== undefined && (
                        <p>
                          {state.suggested.affectedCustomers} potential customer
                          groups
                        </p>
                      )}
                    </div>
                  </details>
                )}
                {state.book.sites.length ? (
                  <ul className="checks">
                    {state.book.sites.map((name) => {
                      const check = state.book.checks.find(
                        (row) => row.site === name,
                      );
                      const expired =
                        check && Date.now() - check.at > state.minutes * 60000;
                      const status = !check
                        ? "Awaiting check"
                        : expired
                          ? "Expired"
                          : check.state === "restored"
                            ? "Restored"
                            : "Failed";
                      return (
                        <li key={name}>
                          <strong>{name}</strong>
                          <Badge
                            tone={
                              status === "Restored"
                                ? "verified"
                                : status === "Failed"
                                  ? "critical"
                                  : "pending"
                            }
                          >
                            {status}
                          </Badge>
                          {check && (
                            <small>
                              {check.reference} ·{" "}
                              {new Date(check.at).toLocaleString()}
                            </small>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <Notice text="Confirm affected sites to start recovery checks." />
                )}
                {state.mine && (
                  <>
                    <details open={!state.book.sites.length}>
                      <summary>Confirm scope</summary>
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          record({
                            kind: "scope",
                            sites: scope
                              .split(",")
                              .map((s) => s.trim())
                              .filter(Boolean),
                            started: date(started),
                          });
                        }}
                      >
                        <label>
                          Affected sites
                          <input
                            value={scope}
                            onChange={(e) => setScope(e.target.value)}
                            placeholder="Site-1, Site-2"
                            required
                          />
                        </label>
                        <label>
                          First symptom
                          <input
                            type="datetime-local"
                            value={started}
                            onChange={(e) => setStarted(e.target.value)}
                            required
                          />
                        </label>
                        <button disabled={busy} type="submit">
                          Save scope
                        </button>
                      </form>
                    </details>
                    {state.book.sites.length > 0 && (
                      <div className="form">
                        <label>
                          <span id="recovery-site-label">Site</span>
                          <select
                            aria-labelledby="recovery-site-label"
                            value={site}
                            onChange={(e) => setSite(e.target.value)}
                          >
                            <option value="">Choose a site</option>
                            {state.book.sites.map((s) => (
                              <option key={s}>{s}</option>
                            ))}
                          </select>
                        </label>
                        <label>
                          Check reference
                          <input
                            maxLength={100}
                            value={reference}
                            onChange={(e) => setReference(e.target.value)}
                            placeholder="Probe ID or field reference"
                          />
                        </label>
                        <div className="actions">
                          {(["restored", "failed"] as const).map((status) => (
                            <button
                              key={status}
                              disabled={busy || !site || !reference.trim()}
                              onClick={() =>
                                record({
                                  kind: "observe",
                                  site,
                                  state: status,
                                  reference,
                                  at: new Date().toISOString(),
                                })
                              }
                            >
                              {status === "restored"
                                ? "Record restored"
                                : "Record failed"}
                            </button>
                          ))}
                          <button
                            className="primary"
                            disabled={busy || !report.canVerify}
                            onClick={() => record({ kind: "verify" })}
                          >
                            Verify recovery
                          </button>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </>
            )}
            {section === "Evidence" && (
              <>
                <p>
                  <strong>Cause</strong> · {report.cause}
                </p>
                {state.mine && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      record({ kind: "evidence", note, reference, source });
                    }}
                  >
                    <label>
                      Source
                      <select
                        value={source}
                        onChange={(e) =>
                          setSource(e.target.value as typeof source)
                        }
                      >
                        {sourceOptions.map((s) => (
                          <option key={s}>{s}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Reference
                      <input
                        required
                        maxLength={100}
                        value={reference}
                        onChange={(e) => setReference(e.target.value)}
                      />
                    </label>
                    <label>
                      Finding
                      <textarea
                        required
                        maxLength={900}
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                      />
                    </label>
                    <div className="actions">
                      <button className="primary" disabled={busy} type="submit">
                        Record finding
                      </button>
                      <button
                        type="button"
                        disabled={busy || !note.trim()}
                        onClick={() =>
                          record({ kind: "cause", note, confirmed: false })
                        }
                      >
                        Mark cause unresolved
                      </button>
                      <button
                        type="button"
                        disabled={busy || !note.trim()}
                        onClick={() =>
                          record({ kind: "cause", note, confirmed: true })
                        }
                      >
                        Confirm cause
                      </button>
                    </div>
                  </form>
                )}
                <details open>
                  <summary>Recent evidence</summary>
                  <ul className="timeline">
                    {state.book.entries
                      .slice(-12)
                      .reverse()
                      .map((event, i) => (
                        <li key={i}>
                          <time>{new Date(event.at).toLocaleString()}</time>
                          {event.description}
                        </li>
                      ))}
                  </ul>
                </details>
                <details>
                  <summary>Collaboration references</summary>
                  {(state.book.sources ?? []).length === 0 && (
                    <p>No message references saved.</p>
                  )}
                  <ul className="timeline">
                    {(state.book.sources ?? []).map((link) => (
                      <li key={link.url}>
                        <NavLink path={link.url}>{link.source} message</NavLink>
                        <time>{new Date(link.at).toLocaleString()}</time>
                        {link.finding && <p>{link.finding.note}</p>}
                        <ConnectedMessage
                          issueId={item.id}
                          url={link.url}
                          saveFinding={
                            state.mine && !link.finding
                              ? (note, revision) =>
                                  record({
                                    kind: "collaborationFinding",
                                    url: link.url,
                                    note,
                                    revision,
                                  })
                              : undefined
                          }
                          locked={busy}
                        />
                      </li>
                    ))}
                  </ul>
                  {state.mine && (
                    <form
                      onSubmit={(event) => {
                        event.preventDefault();
                        record({ kind: "reference", link: externalLink });
                        setExternalLink("");
                      }}
                    >
                      <label>
                        Slack or Teams message URL
                        <input
                          value={externalLink}
                          type="url"
                          required
                          maxLength={600}
                          onChange={(event) =>
                            setExternalLink(event.target.value)
                          }
                        />
                      </label>
                      <p>
                        Share a link with the incident team. Message content
                        stays in Slack or Teams.
                      </p>
                      <button type="submit" disabled={busy}>
                        Attach reference
                      </button>
                    </form>
                  )}
                </details>
              </>
            )}
            {section === "Related work" && (
              <>
                {state.canCreateFieldRequest &&
                  (state.book.fieldRequest ? (
                    <form
                      onSubmit={(event) => {
                        event.preventDefault();
                        void submitField("reconcile");
                      }}
                    >
                      <h3>Confirm specialist task</h3>
                      <p>
                        Find the task linked to this incident with label{" "}
                        <strong>{state.book.fieldRequest.label}</strong>.
                      </p>
                      <label>
                        Jira task key
                        <input
                          required
                          value={task}
                          onChange={(event) => setTask(event.target.value)}
                        />
                      </label>
                      <button type="submit" disabled={busy}>
                        Confirm existing task
                      </button>
                    </form>
                  ) : (
                    <details>
                      <summary>Create linked specialist task</summary>
                      <form
                        onSubmit={(event) => {
                          event.preventDefault();
                          confirmField(true);
                        }}
                      >
                        <label>
                          Question
                          <textarea
                            required
                            maxLength={900}
                            value={note}
                            onChange={(event) => {
                              setNote(event.target.value);
                              confirmField(false);
                            }}
                          />
                        </label>
                        <label>
                          Response due
                          <input
                            required
                            type="datetime-local"
                            value={deadline}
                            onChange={(event) => {
                              setDeadline(event.target.value);
                              confirmField(false);
                            }}
                          />
                        </label>
                        {reviewField ? (
                          <div className="confirm">
                            <p>
                              Create a Jira task in this project with the
                              incident key, equipment, affected sites, question
                              and deadline?
                            </p>
                            <div className="actions">
                              <button
                                type="button"
                                className="primary"
                                disabled={busy}
                                onClick={() => void submitField("create")}
                              >
                                Create task
                              </button>
                              <button
                                type="button"
                                onClick={() => confirmField(false)}
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button type="submit" disabled={busy}>
                            Review new task
                          </button>
                        )}
                      </form>
                    </details>
                  ))}
                <button disabled={busy} onClick={() => void loadRelated()}>
                  Refresh context
                </button>
                {related && (
                  <>
                    <p>
                      {related.graph
                        ? "Teamwork Graph and Jira links"
                        : "Jira links only · Teamwork Graph unavailable"}
                      {related.graph && related.partial
                        ? " · Some sources unavailable"
                        : ""}
                    </p>
                    <h3>Approved guide</h3>
                    <p>
                      {related.guide.url ? (
                        <NavLink path={related.guide.url}>
                          {related.guide.title}
                        </NavLink>
                      ) : (
                        related.guide.status
                      )}
                    </p>
                    {related.guide.excerpt && (
                      <details>
                        <summary>Guide excerpt</summary>
                        <p>{related.guide.excerpt}</p>
                      </details>
                    )}
                    {related.guide.step && state.mine && (
                      <div className="form">
                        <label>
                          Evidence for {related.guide.step.stepId}
                          <input
                            value={reference}
                            maxLength={100}
                            onChange={(e) => setReference(e.target.value)}
                          />
                        </label>
                        <div className="actions">
                          {(
                            ["passed", "failed", "skipped", "blocked"] as const
                          ).map((outcome) => (
                            <button
                              key={outcome}
                              disabled={busy || !reference.trim()}
                              onClick={() => {
                                const step = related.guide.step!;
                                record({
                                  kind: "guideStep",
                                  stepId: step.stepId,
                                  version: step.version,
                                  pageId: step.pageId,
                                  outcome,
                                  reference,
                                });
                                setRelated(undefined);
                              }}
                            >
                              {
                                {
                                  passed: "Record pass",
                                  failed: "Record failure",
                                  skipped: "Skip step",
                                  blocked: "Mark blocked",
                                }[outcome]
                              }
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    <h3>Likely causes</h3>
                    {related.hypotheses.length ? (
                      <ul className="timeline">
                        {related.hypotheses.map((h) => (
                          <li key={h.key}>
                            <strong>
                              <NavLink path={"/browse/" + h.key}>
                                {h.key}
                              </NavLink>{" "}
                              · {h.classification}
                            </strong>
                            {h.explanation}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p>No change hypotheses found.</p>
                    )}
                    {related.impacts
                      .filter((x) => x.items.length)
                      .map((group) => (
                        <p key={group.change}>
                          Related to {group.change} ·{" "}
                          {group.items.map((row) => (
                            <React.Fragment key={row.key}>
                              {" "}
                              <NavLink path={row.url}>{row.key}</NavLink>
                            </React.Fragment>
                          ))}
                        </p>
                      ))}
                    <h3>Linked work</h3>
                    {related.items.length ? (
                      <ul>
                        {related.items.map((link) => (
                          <li key={link.key}>
                            <NavLink path={link.url}>
                              {link.key} · {link.title}
                            </NavLink>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p>No linked Jira work is visible.</p>
                    )}
                    {related.history.items.length > 0 && (
                      <details>
                        <summary>Prior incidents</summary>
                        <ul>
                          {related.history.items.map((link) => (
                            <li key={link.key}>
                              <NavLink path={link.url}>
                                {link.key} · {link.summary}
                              </NavLink>
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </>
                )}
                {state.book.follow ? (
                  <div className="notice">
                    <strong>
                      Field verification due{" "}
                      {new Date(state.book.follow.by).toLocaleString()}
                    </strong>
                    <p>{state.book.follow.note}</p>
                    {state.mine && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          record({ kind: "finishFollow", reference });
                        }}
                      >
                        <label>
                          Response reference
                          <input
                            required
                            maxLength={100}
                            value={reference}
                            onChange={(e) => setReference(e.target.value)}
                          />
                        </label>
                        <button disabled={busy} type="submit">
                          Record response
                        </button>
                      </form>
                    )}
                  </div>
                ) : (
                  state.mine &&
                  related &&
                  related.items.some((link) => !link.change) && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        record({
                          kind: "follow",
                          key: task,
                          note,
                          by: date(deadline),
                        });
                      }}
                    >
                      <h3>Field verification</h3>
                      <label>
                        Specialist task
                        <select
                          required
                          value={task}
                          onChange={(e) => setTask(e.target.value)}
                        >
                          <option value="">Select linked work</option>
                          {related.items
                            .filter((link) => !link.change)
                            .map((link) => (
                              <option key={link.key} value={link.key}>
                                {link.key} · {link.title}
                              </option>
                            ))}
                        </select>
                      </label>
                      <label>
                        Due
                        <input
                          required
                          type="datetime-local"
                          value={deadline}
                          onChange={(e) => setDeadline(e.target.value)}
                        />
                      </label>
                      <label>
                        Question
                        <textarea
                          required
                          maxLength={900}
                          value={note}
                          onChange={(e) => setNote(e.target.value)}
                        />
                      </label>
                      <button type="submit" disabled={busy}>
                        Track verification
                      </button>
                    </form>
                  )
                )}
              </>
            )}
            {section === "Handover" && (
              <>
                <ul className="timeline">
                  {report.handover.slice(0, 5).map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
                {state.offer && (
                  <Notice
                    text={
                      state.offer.note +
                      " · Until " +
                      new Date(state.offer.expires).toLocaleString()
                    }
                  />
                )}
                {state.incoming && (
                  <div className="actions">
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={() => record({ kind: "take" })}
                    >
                      Accept handover
                    </button>
                    <button
                      disabled={busy}
                      onClick={() => record({ kind: "reject" })}
                    >
                      Decline handover
                    </button>
                  </div>
                )}
                {state.mine && state.offer && (
                  <button
                    disabled={busy}
                    onClick={() => record({ kind: "withdraw" })}
                  >
                    Withdraw offer
                  </button>
                )}
                {state.mine &&
                  !state.offer &&
                  (state.targets.length ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        record({ kind: "offer", account: target, note });
                      }}
                    >
                      <label>
                        Incoming analyst
                        <select
                          required
                          value={target}
                          onChange={(e) => setTarget(e.target.value)}
                        >
                          <option value="">Select on-duty analyst</option>
                          {state.targets.map((account) => (
                            <option value={account} key={account}>
                              {state.names[account] ?? "On-duty analyst"}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Shift note
                        <textarea
                          required
                          maxLength={900}
                          value={note}
                          onChange={(e) => setNote(e.target.value)}
                        />
                      </label>
                      <button className="primary" disabled={busy} type="submit">
                        Offer handover
                      </button>
                    </form>
                  ) : (
                    <p>No qualified analyst on duty.</p>
                  ))}
              </>
            )}
            {section === "Reports" && (
              <>
                <h3>Customer draft</h3>
                <strong>{report.customerSubject}</strong>
                <p>{report.customer}</p>
                <details>
                  <summary>Internal incident review</summary>
                  <p className="report">{report.internal}</p>
                </details>
                {state.book.draft && (
                  <Notice
                    text={"Confluence draft · " + state.book.draft.status}
                  />
                )}
                {state.draftRecovery && (
                  <form
                    onSubmit={(event) => {
                      event.preventDefault();
                      void load("reconcileDraft");
                    }}
                  >
                    <p>Find this draft in Confluence and enter its page ID.</p>
                    <strong>{state.draftRecovery.title}</strong>
                    <label>
                      Confluence page ID
                      <input
                        required
                        pattern="[0-9]{1,32}"
                        inputMode="numeric"
                        value={draftId}
                        onChange={(event) => setDraftId(event.target.value)}
                      />
                    </label>
                    {state.draftRecovery.availableAt > Date.now() && (
                      <p>Refresh after the pending creation has timed out.</p>
                    )}
                    <button
                      type="submit"
                      disabled={
                        busy || state.draftRecovery.availableAt > Date.now()
                      }
                    >
                      Link existing draft
                    </button>
                  </form>
                )}
                {state.book.draft?.pageId && (
                  <NavLink
                    path={
                      "/wiki/pages/viewpage.action?pageId=" +
                      state.book.draft.pageId
                    }
                  >
                    Open Confluence draft
                  </NavLink>
                )}
                {state.mine &&
                  report.confirmed &&
                  state.reportSpace &&
                  !state.book.draft &&
                  !state.offer && (
                    <>
                      {review ? (
                        <div className="confirm">
                          <p>
                            Save the reviewed internal report to Confluence
                            space {state.reportSpace}?
                          </p>
                          <p className="report">{report.internal}</p>
                          <div className="actions">
                            <button
                              className="primary"
                              onClick={() => void load("draft")}
                              disabled={busy}
                            >
                              Create draft
                            </button>
                            <button onClick={() => setReview(false)}>
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button onClick={() => setReview(true)}>
                          Review Confluence draft
                        </button>
                      )}
                    </>
                  )}
              </>
            )}
          </div>
        </>
      )}
    </section>
  );
}

function ConnectedMessage({
  issueId,
  url,
  saveFinding,
  locked,
}: {
  issueId: string;
  url: string;
  saveFinding?: (note: string, revision: string) => void;
  locked: boolean;
}) {
  const [preview, setPreview] =
    useState<Awaited<ReturnType<typeof collaborationPreview>>>();
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState(false);
  const [note, setNote] = useState("");
  async function load(connect = false) {
    setBusy(true);
    fail(false);
    setPreview(undefined);
    try {
      setPreview(
        await invoke("collaborationPreview", { issueId, url, connect }),
      );
    } catch {
      fail(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="actions">
        <button disabled={busy || locked} onClick={() => void load()}>
          {busy ? "Checking access…" : "Preview message"}
        </button>
        {preview?.status === "sign-in" && (
          <button disabled={busy || locked} onClick={() => void load(true)}>
            Connect my account
          </button>
        )}
      </div>
      {preview?.status === "available" && (
        <div className="notice">
          <strong>Source excerpt</strong>
          <p>{preview.excerpt || "This message has no text to preview."}</p>
          <time dateTime={preview.at}>
            {new Date(preview.at).toLocaleString()}
          </time>
          {saveFinding && preview.excerpt && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (!locked && note.trim())
                  saveFinding(note.trim(), preview.revision);
              }}
            >
              <label>
                Finding to share with the Jira incident team
                <textarea
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  maxLength={900}
                  required
                />
              </label>
              <button disabled={locked || !note.trim()} type="submit">
                Save reviewed finding
              </button>
            </form>
          )}
        </div>
      )}
      {preview?.status === "disabled" && (
        <p>Message previews are disabled for this provider.</p>
      )}
      {(preview?.status === "unavailable" || error) && (
        <p role="status">
          This message could not be verified. Open it in the source app.
        </p>
      )}
    </>
  );
}

const root = document.getElementById("root");
if (root) createRoot(root).render(<Console />);
