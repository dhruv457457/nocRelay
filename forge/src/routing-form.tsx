import React, { useState } from "react";
import {
  Button,
  Heading,
  Inline,
  Label,
  Link,
  Stack,
  Text,
  Textfield,
} from "@forge/react";
import type { Config } from "./domain";
import type { guideReview } from "./guide-review";
import type { guideProposal } from "./guide-proposal";
import { invoke } from "./client";

export function RoutingForm({
  config,
  change,
  busy,
}: {
  config: Config;
  change: (config: Config) => void;
  busy: boolean;
}) {
  function field(
    title: string,
    value: string | number,
    update: (value: string) => void,
    type: "text" | "number" = "text",
  ) {
    const id = title.replace(/\W+/g, "-");
    return (
      <Stack space="space.050" key={title}>
        <Label labelFor={id}>{title}</Label>
        <Textfield
          id={id}
          value={String(value)}
          type={type}
          isDisabled={busy}
          onChange={(e) => update(e.target.value)}
        />
      </Stack>
    );
  }
  const update = <K extends keyof Config>(key: K, value: Config[K]) =>
    change({ ...config, [key]: value });
  const optional = (value: string) => (value.trim() ? value.trim() : undefined);
  const now = () => new Date(Date.now()).toISOString();
  return (
    <Stack space="space.150">
      <Inline space="space.100" shouldWrap>
        <Button
          isDisabled={busy}
          isSelected={config.enabled}
          onClick={() => update("enabled", !config.enabled)}
        >
          {config.enabled ? "Routing enabled" : "Routing paused"}
        </Button>
        {field(
          "Acknowledgement minutes",
          config.ackMinutes,
          (value) => update("ackMinutes", Number(value)),
          "number",
        )}
        {field(
          "Evidence freshness (minutes)",
          config.freshMinutes,
          (value) => update("freshMinutes", Number(value)),
          "number",
        )}
        {field(
          "Post-resolution watch (minutes)",
          config.monitorMinutes ?? 0,
          (value) => update("monitorMinutes", Number(value)),
          "number",
        )}
        {field(
          "Stable service window (minutes)",
          config.stabilityMinutes ?? 0,
          (value) => update("stabilityMinutes", Number(value)),
          "number",
        )}
      </Inline>
      <Heading as="h3">Jira intake fields</Heading>
      {field(
        "Signed feed source (optional)",
        config.feedSource ?? "",
        (value) => update("feedSource", optional(value)),
      )}
      <Inline space="space.100" shouldWrap>
        {field("Incident type ID", config.issueType, (value) =>
          update("issueType", value),
        )}
        {field("Equipment field", config.equipment, (value) =>
          update("equipment", value),
        )}
        {field("Required skill field", config.skill, (value) =>
          update("skill", value),
        )}
        {field("Severity field", config.severity, (value) =>
          update("severity", value),
        )}
        {field("Symptom field (optional)", config.symptom ?? "", (value) =>
          update("symptom", optional(value)),
        )}
      </Inline>
      <Inline space="space.100" shouldWrap>
        {(["P0", "P1", "P2"] as const).map((priority) =>
          field(
            priority + " Jira priority ID",
            config.priorities[priority],
            (value) =>
              update("priorities", { ...config.priorities, [priority]: value }),
          ),
        )}
      </Inline>
      <Heading as="h3">On-duty roster</Heading>
      {field("Duty lead account ID", config.escalationLead, (value) =>
        update("escalationLead", value),
      )}
      {config.roster.map((row, index) => {
        const edit = (patch: Partial<Config["roster"][number]>) =>
          update(
            "roster",
            config.roster.map((r, i) => (i === index ? { ...r, ...patch } : r)),
          );
        return (
          <Stack key={index} space="space.100">
            <Text>{row.displayName || "Analyst " + (index + 1)}</Text>
            <Inline space="space.100" shouldWrap>
              {field("Account ID " + (index + 1), row.account, (value) =>
                edit({ account: value }),
              )}
              {field(
                "Display name " + (index + 1),
                row.displayName ?? "",
                (value) => edit({ displayName: optional(value) }),
              )}
              {field("Skills " + (index + 1), row.skills.join(","), (value) =>
                edit({ skills: value.split(",") }),
              )}
            </Inline>
            <Inline space="space.100" shouldWrap>
              {field("Shift starts UTC " + (index + 1), row.start, (value) =>
                edit({ start: value }),
              )}
              {field("Shift ends UTC " + (index + 1), row.end, (value) =>
                edit({ end: value }),
              )}
              <Button
                isSelected={row.available}
                isDisabled={busy}
                onClick={() => edit({ available: !row.available })}
              >
                {row.available ? "Available" : "Unavailable"}
              </Button>
              {config.roster.length > 1 && (
                <Button
                  isDisabled={busy}
                  onClick={() =>
                    update(
                      "roster",
                      config.roster.filter((_, i) => i !== index),
                    )
                  }
                >
                  Remove analyst
                </Button>
              )}
            </Inline>
          </Stack>
        );
      })}
      <Inline>
        <Button
          isDisabled={busy || config.roster.length >= 100}
          onClick={() =>
            update("roster", [
              ...config.roster,
              {
                account: "",
                skills: [],
                available: false,
                start: now(),
                end: new Date(Date.now() + 8 * 3600000).toISOString(),
              },
            ])
          }
        >
          Add analyst
        </Button>
      </Inline>
      <Heading as="h3">Reports and specialist work</Heading>
      <Inline space="space.100" shouldWrap>
        {field(
          "Confluence report space ID",
          config.reportSpace ?? "",
          (value) => update("reportSpace", optional(value)),
        )}
        {field(
          "Specialist task type ID",
          config.fieldRequest?.issueType ?? "",
          (value) =>
            update(
              "fieldRequest",
              value || config.fieldRequest?.linkType
                ? {
                    issueType: value,
                    linkType: config.fieldRequest?.linkType ?? "",
                  }
                : undefined,
            ),
        )}
        {field(
          "Specialist link type ID",
          config.fieldRequest?.linkType ?? "",
          (value) =>
            update(
              "fieldRequest",
              value || config.fieldRequest?.issueType
                ? {
                    issueType: config.fieldRequest?.issueType ?? "",
                    linkType: value,
                  }
                : undefined,
            ),
        )}
      </Inline>
      <Heading as="h3">Approved Confluence guides</Heading>
      {config.guide && (
        <Text>
          Default guide · page {config.guide.pageId}, version{" "}
          {config.guide.version}. Edit the default in Advanced configuration.
        </Text>
      )}
      {(config.guides ?? []).map((guide, index) => {
        const title = (name: string) => name + " " + (index + 1);
        const edit = (patch: Partial<typeof guide>) =>
          update(
            "guides",
            (config.guides ?? []).map((other, i) =>
              i === index ? { ...other, ...patch } : other,
            ),
          );
        return (
          <Stack key={index} space="space.100">
            <Inline space="space.100" shouldWrap>
              {field(title("Page ID"), guide.pageId, (value) =>
                edit({ pageId: value }),
              )}
              {field(
                title("Version"),
                guide.version,
                (value) => edit({ version: Number(value) }),
                "number",
              )}
              {field(title("Skill"), guide.skill, (value) =>
                edit({ skill: value }),
              )}
              {field(
                title("Equipment (optional)"),
                guide.equipment ?? "",
                (value) => edit({ equipment: optional(value) }),
              )}
              {field(
                title("Symptom (optional)"),
                guide.symptom ?? "",
                (value) => edit({ symptom: optional(value) }),
              )}
              {field(
                title("Step IDs"),
                guide.stepIds?.join(",") ?? "",
                (value) =>
                  edit({
                    stepIds: optional(value)
                      ?.split(",")
                      .map((step) => step.trim()),
                  }),
              )}
            </Inline>
            <Inline>
              <Button
                isDisabled={busy}
                onClick={() =>
                  update(
                    "guides",
                    (config.guides ?? []).filter((_, i) => i !== index),
                  )
                }
              >
                Remove guide
              </Button>
            </Inline>
          </Stack>
        );
      })}
      <Inline>
        <Button
          isDisabled={busy || (config.guides?.length ?? 0) >= 40}
          onClick={() =>
            update("guides", [
              ...(config.guides ?? []),
              { pageId: "", version: 1, skill: "" },
            ])
          }
        >
          Add guide
        </Button>
      </Inline>
    </Stack>
  );
}

export function GuideReviewPanel() {
  type Review = Awaited<ReturnType<typeof guideReview>>;
  type Result = Omit<Review, "recommendations"> & {
    recommendations: (Review["recommendations"][number] & {
      proposal: string;
    })[];
  };
  const [result, setResult] = useState<Result>();
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState(false);
  async function load() {
    setBusy(true);
    fail(false);
    try {
      setResult(await invoke<Result>("guideReview"));
    } catch {
      fail(true);
      setResult(undefined);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Stack space="space.150">
      <Heading as="h3">Guide improvement</Heading>
      <Inline>
        <Button onClick={() => void load()} isDisabled={busy}>
          Review repeated step outcomes
        </Button>
      </Inline>
      {error && (
        <Text>
          Unable to check the guide sample. Check project access and retry.
        </Text>
      )}
      {result && (
        <>
          <Text>
            {result.sample} visible incidents sampled.{" "}
            {result.partial ? "The sample or source access is limited." : ""}
          </Text>
          {result.recommendations.length === 0 && (
            <Text>No step met the two-incident threshold.</Text>
          )}
          {result.recommendations.map((row) => (
            <Stack
              key={JSON.stringify([
                row.page,
                row.version,
                row.step,
                row.equipment,
                row.skill,
              ])}
              space="space.050"
            >
              <Text>
                Guide {row.page} v{row.version} · {row.step} · {row.equipment}
              </Text>
              <Text>
                {row.assessed} with a result · {row.failures} failed ·{" "}
                {row.skipped} skipped · {row.blocked} blocked
              </Text>
              <Text>Evidence · {row.cases.join(", ")}</Text>
              <ProposalControls id={row.proposal} />
            </Stack>
          ))}
        </>
      )}
    </Stack>
  );
}

function ProposalControls({ id }: { id: string }) {
  type Proposal = Awaited<ReturnType<typeof guideProposal>>;
  const [result, setResult] = useState<Proposal>();
  const [page, changePage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState(false);
  async function run(action: "preview" | "create" | "recover") {
    setBusy(true);
    fail(false);
    try {
      setResult(
        await invoke<Proposal>("guideProposal", {
          action,
          proposal: id,
          revision: result?.status === "review" ? result.revision : undefined,
          draftId: page.trim() || undefined,
        }),
      );
    } catch {
      fail(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Stack space="space.100">
      {!result && (
        <Inline>
          <Button isDisabled={busy} onClick={() => void run("preview")}>
            Review proposal
          </Button>
        </Inline>
      )}
      {error && (
        <Text>
          Could not verify this proposal or draft. Check the current guide and
          page ID.
        </Text>
      )}
      {result?.status === "review" && (
        <>
          {result.body.split("\n").map((line, index) => (
            <Text key={index}>{line}</Text>
          ))}
          <Inline shouldWrap space="space.100">
            <Button
              appearance="primary"
              isDisabled={busy}
              onClick={() => void run("create")}
            >
              Create Confluence draft
            </Button>
            <Button isDisabled={busy} onClick={() => setResult(undefined)}>
              Cancel
            </Button>
          </Inline>
        </>
      )}
      {result?.status === "created" && (
        <Link href={result.url}>Open guide proposal</Link>
      )}
      {result?.status === "owned" && (
        <Text>
          Another project administrator has already claimed this proposal.
        </Text>
      )}
      {result?.status === "rejected" && (
        <>
          <Text>
            Confluence rejected the draft. Check the guide space permissions.
          </Text>
          <Inline>
            <Button isDisabled={busy} onClick={() => void run("preview")}>
              Review again
            </Button>
          </Inline>
        </>
      )}
      {result?.status === "uncertain" && (
        <>
          <Text>
            Find this draft in Confluence before taking further action.
          </Text>
          <Text>{result.title}</Text>
          <Label labelFor={"proposal-" + id}>Confluence page ID</Label>
          <Textfield
            id={"proposal-" + id}
            value={page}
            onChange={(event) => changePage(event.target.value)}
          />
          <Inline shouldWrap space="space.100">
            <Button
              isDisabled={
                busy ||
                !/^[0-9]{1,32}$/.test(page.trim()) ||
                result.availableAt > Date.now()
              }
              onClick={() => void run("recover")}
            >
              Link existing draft
            </Button>
            <Button isDisabled={busy} onClick={() => void run("preview")}>
              Refresh status
            </Button>
          </Inline>
        </>
      )}
    </Stack>
  );
}
