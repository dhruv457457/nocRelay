import { Workspace } from "./workspace";
import React, { useState, useEffect } from "react";
import ForgeReconciler, { Text, Button, Stack, Inline } from "@forge/react";
import { invoke } from "./client";
function Panel() {
  const [state, set] = useState<{
      phase: string;
      reason: string;
      due: number;
      version: number;
      mine: boolean;
      watch?: "observing" | "recurrence" | "noObservation";
    } | null>(),
    [busy, lock] = useState(false),
    [error, fail] = useState("");
  async function run(method = "getOwnership") {
    lock(true);
    fail("");
    try {
      if (method !== "getOwnership")
        await invoke(method, { version: state?.version });
      set(await invoke<NonNullable<typeof state> | null>("getOwnership"));
    } catch {
      set(undefined);
      fail("Unable to confirm the latest state. Refresh before retrying.");
    } finally {
      lock(false);
    }
  }
  useEffect(() => {
    void run();
  }, []);
  return (
    <Stack space="space.100">
      {error && <Text>{error}</Text>}
      {state === null && (
        <Text>
          No tracked incident yet. Check project settings and issue type.
        </Text>
      )}
      {state && (
        <>
          <Text>
            {state.phase.toUpperCase()} · {state.reason}
          </Text>
          {state.watch === "recurrence" && (
            <Text>
              A matching alarm returned. Review the evidence before reopening.
            </Text>
          )}
          {state.phase === "untracked" && (
            <Button isDisabled={busy} onClick={() => run("startIntake")}>
              Start routing
            </Button>
          )}
          {state.phase === "waiting" && (
            <Text>Acknowledge by {new Date(state.due).toUTCString()}</Text>
          )}
          {state.mine && ["waiting", "escalated"].includes(state.phase) && (
            <Inline space="space.100">
              <Button
                appearance="primary"
                isDisabled={busy}
                onClick={() => run("acknowledge")}
              >
                Accept responsibility
              </Button>
              {state.phase === "waiting" && (
                <Button isDisabled={busy} onClick={() => run("decline")}>
                  Decline
                </Button>
              )}
            </Inline>
          )}
        </>
      )}
      {state && state.phase !== "untracked" && (
        <Workspace refresh={() => run()} />
      )}
      <Button isDisabled={busy} onClick={() => run()}>
        Refresh
      </Button>
    </Stack>
  );
}
ForgeReconciler.render(<Panel />);
