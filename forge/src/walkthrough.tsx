import { ShiftInbox, ShiftDrill } from "./shift-page";
import { view as bridgeView } from "@forge/bridge";
import React, { useState, useEffect } from "react";
import ForgeReconciler, {
  Stack,
  Inline,
  Heading,
  Button,
  Text,
  SectionMessage,
  Lozenge,
  Link,
} from "@forge/react";
import { invoke } from "./client";
import type { lab, trainingPartner } from "./lab";
import { snapshot } from "./snapshot";
type View = Awaited<ReturnType<typeof lab>>;
function Partner({ version }: { version: number }) {
  const [team, set] = useState<Awaited<ReturnType<typeof trainingPartner>>>();
  const [choice, choose] = useState("");
  const [busy, lock] = useState(false);
  const [error, fail] = useState(false);
  async function check(account?: string) {
    lock(true);
    fail(false);
    try {
      set(
        await invoke<Awaited<ReturnType<typeof trainingPartner>>>(
          "trainingPartner",
          { version, ...(account ? { account } : {}) },
        ),
      );
    } catch {
      set(undefined);
      fail(true);
    } finally {
      choose("");
      lock(false);
    }
  }
  const selected = team?.choices.find((u) => u.account === choice);
  return (
    <Stack space="space.100">
      <Heading as="h3">Two-person handover</Heading>
      <Text>
        Project admins can select a second analyst for this training ticket. The
        analyst needs Jira edit access.
      </Text>
      <Inline>
        <Button isDisabled={busy} onClick={() => check()}>
          Check available analysts
        </Button>
      </Inline>
      {error && (
        <Text>
          Refresh the ticket and check your project admin permissions.
        </Text>
      )}
      {team &&
        (team.partner ? (
          <Text>
            {team.partner} is on the training roster until {team.until}. Offer
            the handover in the ticket’s NOCRelay ownership panel. The incoming
            analyst can respond from My shift.
          </Text>
        ) : team.choices.length === 0 ? (
          <Text>
            No other active analyst found in the first 50 assignable results.
            Try Shift drill for a simulated transfer.
          </Text>
        ) : (
          <>
            <Inline shouldWrap space="space.100">
              {team.choices.map((u) => (
                <Button
                  key={u.account}
                  isDisabled={busy}
                  isSelected={u.account === choice}
                  onClick={() => choose(u.account)}
                >
                  {u.name}
                </Button>
              ))}
            </Inline>
            {selected && (
              <>
                <Text>
                  Add {selected.name} to this ticket’s training roster for 24
                  hours? They can view incident evidence and receive a handover.
                  This does not assign the issue.
                </Text>
                <Inline>
                  <Button isDisabled={busy} onClick={() => check(choice)}>
                    Confirm analyst
                  </Button>
                </Inline>
              </>
            )}
          </>
        ))}
    </Stack>
  );
}
function Walkthrough() {
  const [view, set] = useState<View>();
  const [busy, working] = useState(false);
  const [target, select] = useState("");
  const [report, expand] = useState(false);
  const [step, go] = useState(-1);
  const polls = React.useRef(0);
  async function run(action = "view") {
    working(true);
    try {
      set(
        await invoke<View>("lab", {
          action,
          project: target,
          version: view?.version,
        }),
      );
    } catch {
      set({ error: "The app could not connect. Check consent and refresh." });
    } finally {
      working(false);
    }
  }
  useEffect(() => {
    void run();
  }, []);
  useEffect(() => {
    if (busy || view?.phase !== "pending" || polls.current >= 5) return;
    const timer = setTimeout(() => {
      polls.current += 1;
      void run();
    }, 3000);
    return () => clearTimeout(timer);
  }, [busy, view]);
  const frames = view?.frames ?? [];
  const frame = frames[step];
  const ticket = view?.key;
  const data = view?.report;
  const rows = view?.checks ?? [];
  const sites = snapshot.Incidents.find((i) => i.Equipment === "R7")!.Sites;
  const needsCheck = (site: string) =>
    !rows.some((r) => r.site === site && r.state === "restored");
  return (
    <Stack space="space.250">
      <Inline shouldWrap space="space.150" alignBlock="center">
        <Lozenge appearance="information">Training incident</Lozenge>
        <Text>Transport operations · Synthetic telemetry</Text>
      </Inline>
      <Heading as="h2">R7 · Four sites lost connectivity</Heading>
      <Text>
        Five alarms share one upstream router. A fifth site on CPE-5 has a
        separate fault. The unmapped alarm EV-6 needs manual review.
      </Text>
      {busy && <Text>Checking Jira and saved evidence…</Text>}
      {view?.error && (
        <SectionMessage appearance="warning">
          <Text>{view.error}</Text>
        </SectionMessage>
      )}
      {view?.targets && (
        <>
          <Heading as="h3">Choose a sandbox project</Heading>
          <Text>
            This creates one labelled Jira issue assigned to you. Existing
            project routing stays unchanged. Use a test project only.
          </Text>
          {!view.targets.length && (
            <Text>No project with create access found.</Text>
          )}
          <Inline shouldWrap space="space.100">
            {view.targets.map((t) => (
              <Button
                key={t.project}
                isDisabled={busy}
                isSelected={t.project === target}
                onClick={() => select(t.project)}
              >
                {t.title} · {t.kind}
              </Button>
            ))}
          </Inline>
          <Inline>
            <Button
              appearance="primary"
              isDisabled={!target || busy}
              onClick={() => run("create")}
            >
              Create simulated R7 incident
            </Button>
          </Inline>
        </>
      )}
      {ticket && data && (
        <>
          <Inline shouldWrap space="space.150" alignBlock="center">
            <Link href={"/browse/" + ticket}>{ticket}</Link>
            {!frame && (
              <Lozenge appearance={data.confirmed ? "success" : "inprogress"}>
                {data.confirmed ? "Recovery verified" : view.phase}
              </Lozenge>
            )}
            <Text>P1 · 2 potentially affected organizations</Text>
          </Inline>
          {frames.length > 0 && (
            <Inline shouldWrap space="space.100" alignBlock="center">
              <Button
                appearance={frame ? "default" : "primary"}
                onClick={() => go(frame ? -1 : 0)}
              >
                {frame ? "Exit replay" : "Replay recorded steps"}
              </Button>
              {frame && (
                <>
                  <Button isDisabled={step === 0} onClick={() => go(step - 1)}>
                    Previous
                  </Button>
                  <Text>
                    {step + 1} of {frames.length}
                  </Text>
                  <Button
                    appearance="primary"
                    onClick={() =>
                      go(step + 1 === frames.length ? -1 : step + 1)
                    }
                  >
                    {step + 1 === frames.length
                      ? "Return to live view"
                      : "Next"}
                  </Button>
                </>
              )}
            </Inline>
          )}
          {frame ? (
            <SectionMessage
              appearance="information"
              title={"Read-only replay · " + new Date(frame.at).toISOString()}
            >
              {frame.recovery && (
                <Text>
                  {frame.recovery.checked} of {frame.recovery.total} sites meet
                  recovery checks
                  {frame.recovery.pending.length > 0 &&
                    " · Verify " + frame.recovery.pending.join(", ")}
                </Text>
              )}
              {frame.lines.map((line, i) => (
                <Text key={i}>{line}</Text>
              ))}
            </SectionMessage>
          ) : (
            <>
              <SectionMessage
                appearance={data.confirmed ? "success" : "information"}
                title={
                  view.phase === "accepted" ? data.outstanding : view.reason
                }
              >
                <Text>
                  {data.confirmed
                    ? "All four sites have fresh evidence. Root cause remains a separate decision."
                    : view.phase === "waiting"
                      ? "Jira assigned this incident to you. Accept to start the investigation."
                      : view.phase === "accepted"
                        ? "Confirm each site before declaring recovery."
                        : "Refresh after the ownership worker finishes."}
                </Text>
              </SectionMessage>
              <Inline shouldWrap space="space.150">
                {sites.map((site) => (
                  <Stack key={site} space="space.050">
                    <Text>{site}</Text>
                    <Lozenge
                      appearance={
                        rows.some(
                          (r) => r.site === site && r.state === "restored",
                        )
                          ? "success"
                          : "default"
                      }
                    >
                      {rows.find((r) => r.site === site)?.state ?? "Unchecked"}
                    </Lozenge>
                  </Stack>
                ))}
              </Inline>
              <Inline shouldWrap space="space.100">
                {(view.phase === "waiting" || view.phase === "escalated") && (
                  <Button
                    appearance="primary"
                    isDisabled={busy}
                    onClick={() => run("accept")}
                  >
                    Accept responsibility
                  </Button>
                )}
                {view.phase === "accepted" && !data.confirmed && (
                  <>
                    {!data.canVerify && sites.slice(0, 3).some(needsCheck) && (
                      <Button
                        appearance="primary"
                        isDisabled={busy}
                        onClick={() => run("first")}
                      >
                        Run three simulated checks
                      </Button>
                    )}
                    {!data.canVerify &&
                      !sites.slice(0, 3).some(needsCheck) &&
                      needsCheck(sites[3]) && (
                        <Button
                          appearance="primary"
                          isDisabled={busy}
                          onClick={() => run("last")}
                        >
                          Check Site-4
                        </Button>
                      )}
                    <Button
                      isDisabled={busy || !data.canVerify}
                      onClick={() => run("verify")}
                    >
                      Verify recovery
                    </Button>
                  </>
                )}
                <Button onClick={() => expand(!report)}>
                  {report ? "Hide timeline" : "View incident timeline"}
                </Button>
              </Inline>
              {view.phase === "accepted" && (
                <Partner key={view.version} version={view.version} />
              )}
              <Heading as="h3">Shift handover</Heading>
              {data.handover.map((line, n) => (
                <Text key={n}>{line}</Text>
              ))}
              <Heading as="h3">Customer email draft</Heading>
              <Text>{data.customerSubject}</Text>
              <Text>{data.customer}</Text>
              <Text>
                No email is sent. Open NOCRelay ownership on the Jira issue for
                evidence and reports.
              </Text>
              {report && (
                <Stack space="space.050">
                  <Heading as="h3">Internal report</Heading>
                  {data.internal.split("\n").map((line, n) => (
                    <Text key={n}>{line}</Text>
                  ))}
                </Stack>
              )}
            </>
          )}
        </>
      )}
      <Inline>
        <Button isDisabled={busy} onClick={() => run()}>
          Refresh
        </Button>
      </Inline>
    </Stack>
  );
}
function Home() {
  const [tab, choose] = useState("My shift");
  const [development, enable] = useState(false);
  useEffect(() => {
    void bridgeView
      .getContext()
      .then((c) => {
        if (c.environmentType?.toLowerCase() === "development") enable(true);
      })
      .catch(() => {});
  }, []);
  return (
    <Stack space="space.250">
      {development && (
        <Inline shouldWrap space="space.100">
          {["My shift", "Training incident", "Shift drill"].map((t) => (
            <Button key={t} isSelected={t === tab} onClick={() => choose(t)}>
              {t}
            </Button>
          ))}
        </Inline>
      )}
      {tab === "Training incident" ? (
        <Walkthrough />
      ) : tab === "Shift drill" ? (
        <ShiftDrill />
      ) : (
        <ShiftInbox />
      )}
    </Stack>
  );
}
ForgeReconciler.render(<Home />);
