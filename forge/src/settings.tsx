import { AlarmImport } from "./import-panel";
import { RoutingForm, GuideReviewPanel } from "./routing-form";
import type { Config } from "./domain";
import { settings as routingConfig } from "./domain";
import React, { useState, useEffect } from "react";
import ForgeReconciler, {
  Text,
  Button,
  Stack,
  TextArea,
  Heading,
  Textfield,
  Label,
} from "@forge/react";
import { invoke } from "./client";
const sample = {
  enabled: true,
  freshMinutes: 15,
  issueType: "10001",
  equipment: "customfield_10101",
  skill: "customfield_10102",
  severity: "customfield_10103",
  priorities: { P0: "1", P1: "2", P2: "3" },
  ackMinutes: 5,
  escalationLead: "replace-lead",
  roster: [
    {
      account: "replace-account",
      displayName: "Transport analyst",
      skills: ["transport"],
      available: true,
      start: new Date().toISOString(),
      end: new Date(Date.now() + 28800000).toISOString(),
    },
  ],
};
function Settings() {
  const [example, choose] = useState("");
  const [advanced, useAdvanced] = useState(false);
  const [value, set] = useState(""),
    [message, status] = useState("Loading settings…"),
    [busy, lock] = useState(true),
    [checked, verify] = useState("");
  useEffect(() => {
    invoke("getSettings")
      .then((data) => {
        set(JSON.stringify(data ?? sample, null, 2));
        status(
          data
            ? "Saved configuration loaded."
            : "Example only. Replace IDs before enabling.",
        );
        lock(false);
      })
      .catch(() =>
        status("Unable to load. Project administrator permission required."),
      );
  }, []);
  async function run(save: boolean) {
    lock(true);
    try {
      const config = JSON.parse(value);
      if (save) {
        await invoke("saveSettings", { config });
        status("Saved. Routing follows the enabled flag.");
        verify("");
      } else {
        const fields = {
          [config.equipment]: "OLT-07",
          [config.skill]: "transport",
          [config.severity]: "MAJOR",
        };
        const exampleKey = example.trim().toUpperCase();
        const result = await invoke<{
          priority: string | null;
          alarm: { equipment: string; skill: string; severity: string };
          assigned?: boolean;
          closed?: boolean;
        }>("validateMapping", { config, fields, exampleKey });
        if (!result.priority) {
          status(
            "Check your field IDs and sample ticket. Expected equipment, skill and CRITICAL, MAJOR or MINOR.",
          );
          verify("");
          return;
        }
        status(
          (exampleKey
            ? exampleKey +
              (result.closed
                ? " · Closed"
                : result.assigned
                  ? " · Existing assignee"
                  : " · Unassigned")
            : "Synthetic sample · Jira IDs unchecked") +
            " · " +
            [
              result.alarm.equipment,
              result.alarm.skill,
              result.alarm.severity,
              result.priority,
            ].join(" · "),
        );
        verify(value);
      }
    } catch {
      verify("");
      status(
        "Check configuration, access and storage availability. No save confirmed.",
      );
    } finally {
      lock(false);
    }
  }
  return (
    <Stack space="space.150">
      <Heading as="h2">Incident routing</Heading>
      <Button
        isSelected={advanced}
        isDisabled={busy}
        onClick={() => {
          if (advanced) {
            try {
              const parsed: unknown = JSON.parse(value);
              if (
                !routingConfig.safeParse(parsed).success &&
                value !== JSON.stringify(sample, null, 2)
              ) {
                status(
                  "Correct incomplete routing values in Advanced configuration first.",
                );
                return;
              }
            } catch {
              status(
                "Fix the configuration JSON before returning to the form.",
              );
              return;
            }
          }
          useAdvanced(!advanced);
        }}
      >
        {advanced ? "Routing form" : "Advanced configuration"}
      </Button>
      {!advanced && value && (
        <RoutingForm
          config={JSON.parse(value) as Config}
          busy={busy}
          change={(next) => {
            set(JSON.stringify(next, null, 2));
            verify("");
          }}
        />
      )}
      {advanced && (
        <TextArea
          minimumRows={18}
          value={value}
          onChange={(e) => {
            set(e.target.value);
            verify("");
          }}
          isDisabled={busy}
        />
      )}
      <Label labelFor="sample-key">
        Optional existing incident key in this project
      </Label>
      <Textfield
        id="sample-key"
        value={example}
        isDisabled={busy}
        placeholder="NOC-7"
        onChange={(e) => {
          choose(e.target.value);
          verify("");
        }}
      />
      <Text>
        Preview reads mapped fields only. It makes no changes to Jira.
      </Text>
      <Text>{message}</Text>
      <Button isDisabled={busy} onClick={() => run(false)}>
        {example.trim()
          ? "Preview existing ticket"
          : "Preview synthetic ticket"}
      </Button>
      <Button
        appearance="primary"
        isDisabled={
          busy || !checked || value !== checked || value.includes("replace-")
        }
        onClick={() => run(true)}
      >
        Save routing settings
      </Button>
      <AlarmImport />
      <GuideReviewPanel />
    </Stack>
  );
}
ForgeReconciler.render(<Settings />);
