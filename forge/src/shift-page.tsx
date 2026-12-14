import React, { useState, useEffect } from "react";
import {
  Button,
  Heading,
  Inline,
  Stack,
  Link,
  Text,
  SectionMessage,
  Lozenge,
} from "@forge/react";
import type { ShiftPage, ShiftResponse } from "./shift";
import type { Step, Drill } from "./drill";
import { invoke } from "./client";

const labels = {
  acknowledge: "Accept responsibility",
  decline: "Decline assignment",
  take: "Accept handover",
  reject: "Decline handover",
  withdraw: "Withdraw offer",
};
export function ShiftInbox() {
  const [page, set] = useState<ShiftPage>();
  const [busy, lock] = useState(false);
  const [error, fail] = useState(false);
  const [message, notify] = useState("");
  const [confirm, ask] = useState<ShiftResponse>();
  async function run(offset = 0, response?: ShiftResponse) {
    lock(true);
    fail(false);
    notify("");
    ask(undefined);
    try {
      const next = await invoke<ShiftPage>("myShift", { offset, response });
      set(next);
      if (response)
        notify(
          response.action === "take" || response.action === "decline"
            ? "Routing queued. Refresh after Jira updates the assignee."
            : "Response recorded.",
        );
    } catch {
      fail(true);
      set(undefined);
    } finally {
      lock(false);
    }
  }
  useEffect(() => {
    void run();
  }, []);
  return (
    <Stack space="space.200">
      <Heading as="h2">My shift</Heading>
      <Text>
        Check incoming handovers and your active tickets. Open a ticket for
        evidence and the internal report.
      </Text>
      <Inline shouldWrap space="space.100" alignBlock="center">
        <Button isDisabled={busy} onClick={() => run(page?.offset)}>
          Refresh shift
        </Button>
        {busy && <Text>Checking Jira permissions and ownership…</Text>}
      </Inline>
      {error && (
        <SectionMessage appearance="warning">
          <Text>
            Could not confirm the latest state. Refresh before retrying a
            response.
          </Text>
        </SectionMessage>
      )}
      {message && <Text>{message}</Text>}
      {page?.incomplete && (
        <Text>
          Some tickets could not be verified. Refresh or check your project
          permissions.
        </Text>
      )}
      {page && page.rows.length === 0 && !busy && (
        <Text>No verified assignments or incoming handovers on this page.</Text>
      )}
      {page?.rows.map((item) => (
        <Stack key={item.id} space="space.100">
          <Inline shouldWrap space="space.150" alignBlock="center">
            <Link href={"/browse/" + item.key}>{item.key}</Link>
            {item.simulation && <Lozenge>Simulation</Lozenge>}
            <Lozenge
              appearance={item.actions.length ? "inprogress" : "information"}
            >
              {item.priority ?? "Review"}
            </Lozenge>
            <Heading as="h3">
              {item.equipment || "Equipment unknown"} · {item.status}
            </Heading>
          </Inline>
          {item.due !== null && (
            <Text>Response due · {new Date(item.due).toUTCString()}</Text>
          )}
          <Text>
            {item.progress} · {item.cause}
          </Text>
          <Text>Next action · {item.pending}</Text>
          {item.note && (
            <SectionMessage title="Shift note">
              <Text>{item.note}</Text>
            </SectionMessage>
          )}
          <Inline shouldWrap space="space.100">
            {item.actions.map((action) => (
              <Button
                isDisabled={busy}
                key={action}
                appearance={
                  action === "acknowledge" || action === "take"
                    ? "primary"
                    : "default"
                }
                onClick={() =>
                  ask({ id: item.id, version: item.version, action })
                }
              >
                {labels[action]}
              </Button>
            ))}
          </Inline>
          {item.id === confirm?.id && (
            <Stack space="space.100">
              <Text>
                {labels[confirm.action]} on {item.key}? This changes the saved
                incident.
              </Text>
              <Inline space="space.100">
                <Button
                  isDisabled={busy}
                  appearance="primary"
                  onClick={() => run(0, confirm)}
                >
                  Confirm
                </Button>
                <Button onClick={() => ask(undefined)}>Cancel</Button>
              </Inline>
            </Stack>
          )}
        </Stack>
      ))}
      {page && (
        <Inline space="space.100">
          {page.offset > 0 && (
            <Button isDisabled={busy} onClick={() => run(page.offset - 6)}>
              Previous page
            </Button>
          )}
          {page.more && (
            <Button isDisabled={busy} onClick={() => run(page.offset + 6)}>
              Next page
            </Button>
          )}
        </Inline>
      )}
    </Stack>
  );
}

export function ShiftDrill() {
  const [view, set] = useState<Drill>();
  const [steps, update] = useState<Step[]>([]);
  const [busy, lock] = useState(false);
  const [error, fail] = useState(false);
  async function jump(next: Step[]) {
    lock(true);
    fail(false);
    try {
      set(await invoke<Drill>("shiftDrill", { steps: next }));
      update(next);
    } catch {
      fail(true);
    } finally {
      lock(false);
    }
  }
  useEffect(() => {
    void jump([]);
  }, []);
  const title: Record<Step, string> = {
    accept: "Accept as " + view?.owner,
    decline: "Decline as " + view?.owner,
    timeout: "Skip five minutes",
    probe: "Check first three sites",
    offer: "Offer to " + view?.next,
    take: "Accept as " + view?.next,
    reject: "Decline as " + view?.next,
    expire: "Let offer expire",
    finish: "Check Site-4",
    verify: "Verify recovery",
  };
  return (
    <Stack space="space.200">
      <Heading as="h2">Shift drill · R7</Heading>
      <Text>
        Practice with two transport analysts and a duty lead. This simulation
        runs the routing rules with a training clock. No Jira tickets or user
        accounts change.
      </Text>
      {error && <Text>Could not load the drill. Restart to try again.</Text>}
      {view && (
        <>
          <Inline shouldWrap space="space.150" alignBlock="center">
            <Lozenge
              appearance={view.report.confirmed ? "success" : "inprogress"}
            >
              {view.report.confirmed ? "Verified" : view.phase}
            </Lozenge>
            <Heading as="h3">Owner · {view.owner}</Heading>
            {view.until && <Text>Respond by {view.until} UTC</Text>}
          </Inline>
          <SectionMessage
            appearance={view.report.confirmed ? "success" : "information"}
            title={view.lines[view.lines.length - 1]}
          >
            <Text>{view.report.progress}</Text>
            {view.phase === "accepted" && (
              <Text>Next action · {view.report.outstanding}</Text>
            )}
          </SectionMessage>
          <Inline shouldWrap space="space.100">
            {view.options.map((step, i) => (
              <Button
                key={step}
                appearance={i === 0 ? "primary" : "default"}
                isDisabled={busy}
                onClick={() => jump([...steps, step])}
              >
                {title[step]}
              </Button>
            ))}
          </Inline>
          {view.report.confirmed && (
            <>
              <Heading as="h3">Customer draft</Heading>
              <Text>{view.report.customer}</Text>
            </>
          )}
          <Heading as="h3">Decision history</Heading>
          {view.lines.map((line, i) => (
            <Text key={i}>
              {i + 1}. {line}
            </Text>
          ))}
        </>
      )}
      <Inline space="space.100">
        <Button
          isDisabled={busy || !steps.length}
          onClick={() => jump(steps.slice(0, -1))}
        >
          Undo last step
        </Button>
        <Button isDisabled={busy} onClick={() => jump([])}>
          Restart drill
        </Button>
      </Inline>
    </Stack>
  );
}
