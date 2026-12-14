import React, { useEffect, useState } from "react";
import { invoke } from "../client";
import type { lab, trainingPartner } from "../lab";
import type { Drill, Step } from "../drill";
type Lab = Awaited<ReturnType<typeof lab>>;
type Partners = Awaited<ReturnType<typeof trainingPartner>>;

export function Training() {
  const [tab, setTab] = useState<"incident" | "drill">("incident");
  return (
    <section className="card">
      <nav className="tabs" aria-label="Training">
        <button
          aria-pressed={tab === "incident"}
          onClick={() => setTab("incident")}
        >
          Recorded incident
        </button>
        <button aria-pressed={tab === "drill"} onClick={() => setTab("drill")}>
          Shift drill
        </button>
      </nav>
      <div className="content">
        {tab === "incident" ? <RecordedIncident /> : <ShiftDrill />}
      </div>
    </section>
  );
}

function RecordedIncident() {
  const [data, setData] = useState<Lab>();
  const [busy, setBusy] = useState(true);
  const [problem, setProblem] = useState("");
  const [project, setProject] = useState("");
  const [frame, setFrame] = useState(-1);
  const [partners, setPartners] = useState<Partners>();
  const [partner, setPartner] = useState("");
  const [homePage, setHomePage] = useState("");
  async function request(action = "view") {
    setBusy(true);
    setProblem("");
    try {
      const next = await invoke<Lab>("lab", {
        version: data?.version,
        action,
        project,
        ...(action === "reportSpace" ? { homePage: homePage.trim() } : {}),
      });
      if (next.error) {
        setProblem(next.error);
        if (action !== "reportSpace") setData(next);
      } else {
        setData(next);
        if (action === "reportSpace") setHomePage("");
      }
    } catch {
      setProblem("Could not load the training incident. Refresh to retry.");
    } finally {
      setBusy(false);
    }
  }
  async function findPartner(account?: string) {
    setBusy(true);
    setProblem("");
    try {
      setPartners(
        await invoke<Partners>("trainingPartner", {
          version: data?.version,
          ...(account ? { account } : {}),
        }),
      );
      setPartner("");
    } catch {
      setProblem(
        "Could not verify assignable analysts. Check project permissions.",
      );
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void request();
  }, []);
  const frames = data?.frames ?? [];
  const current = frames[frame];
  const report = data?.report;
  const firstMissing = ["Site-1", "Site-2", "Site-3"].some(
    (site) =>
      !data?.checks?.some(
        (check) => check.site === site && check.state === "restored",
      ),
  );
  const lastMissing = !data?.checks?.some(
    (check) => check.site === "Site-4" && check.state === "restored",
  );
  return (
    <>
      <h2>R7 · Four sites lost connectivity</h2>
      <p>
        Synthetic telemetry · Five alarms share one router. One separate fault
        and one unmapped device remain in review.
      </p>
      {busy && <p role="status">Checking Jira…</p>}
      {problem && (
        <p className="notice error" role="alert">
          {problem}
        </p>
      )}
      {data?.targets && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void request("create");
          }}
        >
          <label>
            Sandbox project
            <select
              required
              value={project}
              onChange={(event) => setProject(event.target.value)}
            >
              <option value="">Choose a test project</option>
              {data.targets.map((target) => (
                <option key={target.project} value={target.project}>
                  {target.title} · {target.kind}
                </option>
              ))}
            </select>
          </label>
          <button className="primary" disabled={busy} type="submit">
            Create training ticket
          </button>
        </form>
      )}
      {data?.key && report && (
        <>
          <div className="meta">
            <strong>{data.key}</strong>
            {!current && (
              <>
                <span>
                  {report.confirmed ? "Recovery verified" : data.phase}
                </span>
                <strong>{report.progress}</strong>
              </>
            )}
          </div>
          <div className="actions">
            <button disabled={busy} onClick={() => void request()}>
              Refresh
            </button>
            {frames.length > 0 && (
              <button onClick={() => setFrame(current ? -1 : 0)}>
                {current ? "Exit replay" : "Replay recorded steps"}
              </button>
            )}
          </div>
          {current ? (
            <>
              <div className="notice">
                <strong>
                  {frame + 1} of {frames.length} ·{" "}
                  {new Date(current.at).toLocaleTimeString()}
                </strong>
                {current.recovery && (
                  <p>
                    {current.recovery.checked} of {current.recovery.total} sites
                    meet recovery checks
                    {current.recovery.pending.length > 0 &&
                      " · Verify " + current.recovery.pending.join(", ")}
                  </p>
                )}
                {current.lines.map((line, i) => (
                  <p key={i}>{line}</p>
                ))}
              </div>
              <div className="actions">
                <button
                  disabled={frame === 0}
                  onClick={() => setFrame(frame - 1)}
                >
                  Previous
                </button>
                <button
                  className="primary"
                  onClick={() =>
                    setFrame(frame + 1 < frames.length ? frame + 1 : -1)
                  }
                >
                  {frame + 1 < frames.length ? "Next" : "Back to live incident"}
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="notice">{report.outstanding}</p>
              <div className="actions">
                {(data.phase === "waiting" || data.phase === "escalated") && (
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() => void request("accept")}
                  >
                    Accept responsibility
                  </button>
                )}
                {data.phase === "accepted" && !report.confirmed && (
                  <>
                    {firstMissing && (
                      <button
                        disabled={busy}
                        onClick={() => void request("first")}
                      >
                        Run first three checks
                      </button>
                    )}
                    {!firstMissing && lastMissing && (
                      <button
                        disabled={busy}
                        onClick={() => void request("last")}
                      >
                        Check Site-4
                      </button>
                    )}
                    <button
                      className="primary"
                      disabled={busy || !report.canVerify}
                      onClick={() => void request("verify")}
                    >
                      Verify recovery
                    </button>
                  </>
                )}
              </div>
              <details>
                <summary>Customer draft and incident timeline</summary>
                <h3>{report.customerSubject}</h3>
                <p>{report.customer}</p>
                <p className="report">{report.internal}</p>
              </details>
              {(data.canSetReportSpace || data.reportSpace) && (
                <details>
                  <summary>Test Confluence report space</summary>
                  {data.reportSpace && (
                    <p role="status">
                      Space {data.reportSpace} selected for this ticket.
                    </p>
                  )}
                  {data.canSetReportSpace && (
                    <form
                      onSubmit={(event) => {
                        event.preventDefault();
                        void request("reportSpace");
                      }}
                    >
                      <label>
                        Page ID from the test space
                        <input
                          inputMode="numeric"
                          pattern="[0-9]{1,32}"
                          value={homePage}
                          onChange={(event) => setHomePage(event.target.value)}
                          required
                        />
                      </label>
                      <button type="submit" disabled={busy}>
                        Use this space
                      </button>
                    </form>
                  )}
                </details>
              )}
              {data.phase === "accepted" && (
                <details>
                  <summary>Two-person handover setup</summary>
                  <p>
                    Select an authorized test partner for this ticket. The
                    partner needs Jira edit access.
                  </p>
                  <button disabled={busy} onClick={() => void findPartner()}>
                    Check available analysts
                  </button>
                  {partners?.partner && (
                    <p>
                      {partners.partner} can receive a handover until{" "}
                      {partners.until}.
                    </p>
                  )}
                  {partners?.choices.length === 0 && !partners.partner && (
                    <p>No second analyst in the first 50 assignable results.</p>
                  )}
                  {partners && partners.choices.length > 0 && (
                    <form
                      onSubmit={(event) => {
                        event.preventDefault();
                        void findPartner(partner);
                      }}
                    >
                      <label>
                        Training partner
                        <select
                          required
                          value={partner}
                          onChange={(event) => setPartner(event.target.value)}
                        >
                          <option value="">Choose an analyst</option>
                          {partners.choices.map((row) => (
                            <option key={row.account} value={row.account}>
                              {row.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <button type="submit" disabled={busy}>
                        Add to training roster for 24 hours
                      </button>
                    </form>
                  )}
                </details>
              )}
            </>
          )}
        </>
      )}
    </>
  );
}
function ShiftDrill() {
  const [steps, setSteps] = useState<Step[]>([]);
  const [drill, setDrill] = useState<Drill>();
  const [busy, setBusy] = useState(true);
  const [error, fail] = useState(false);
  async function run(path: Step[]) {
    setBusy(true);
    fail(false);
    try {
      setDrill(await invoke<Drill>("shiftDrill", { steps: path }));
      setSteps(path);
    } catch {
      fail(true);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void run([]);
  }, []);
  const labels: Record<Step, string> = {
    accept: "Accept as " + drill?.owner,
    decline: "Decline as " + drill?.owner,
    timeout: "Skip five minutes",
    probe: "Check first three sites",
    offer: "Offer to " + drill?.next,
    take: "Accept as " + drill?.next,
    reject: "Decline as " + drill?.next,
    expire: "Let offer expire",
    finish: "Check Site-4",
    verify: "Verify recovery",
  };
  return (
    <>
      <h2>Shift drill · R7</h2>
      <p>Training simulation with a scripted clock.</p>
      {error && (
        <p className="notice error" role="alert">
          Could not load this step.
        </p>
      )}
      {drill && (
        <>
          <p>
            <strong>Owner · {drill.owner}</strong> · {drill.report.progress}
          </p>
          <p className="notice" role="status">
            {drill.lines.at(-1)}
          </p>
          <div className="actions">
            {drill.options.map((step, i) => (
              <button
                className={i === 0 ? "primary" : ""}
                key={step}
                disabled={busy}
                onClick={() => void run([...steps, step])}
              >
                {labels[step]}
              </button>
            ))}
          </div>
          {drill.report.confirmed && <p>{drill.report.customer}</p>}
          <details>
            <summary>Decision history</summary>
            <ol>
              {drill.lines.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ol>
          </details>
        </>
      )}
      <div className="actions">
        <button
          disabled={busy || !steps.length}
          onClick={() => void run(steps.slice(0, -1))}
        >
          Undo
        </button>
        <button disabled={busy} onClick={() => void run([])}>
          Restart
        </button>
      </div>
    </>
  );
}
