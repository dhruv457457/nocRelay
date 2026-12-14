import React, { useState } from "react";
import {
  Stack,
  Heading,
  Text,
  Button,
  TextArea,
  Textfield,
  Label,
  Inline,
} from "@forge/react";
import { invoke } from "./client";
import { AlarmExportForm } from "./alarm-export-form";
import type { preview, importOne } from "./imports";
import type { checkNetworkRemote, correlatePreview } from "./network-remote";
import type { feedSettings } from "./network-feed";
type Preview = ReturnType<typeof preview>;
type Feed = Awaited<ReturnType<typeof feedSettings>>;
type Remote = Awaited<ReturnType<typeof checkNetworkRemote>>;
export function AlarmImport() {
  const [raw, input] = useState(""),
    [format, chooseFormat] = useState<
      "result" | "normalized" | "export" | "nsp"
    >("result"),
    [result, show] = useState<Preview>(),
    [busy, lock] = useState(false),
    [message, status] = useState(""),
    [pending, reconcile] = useState(""),
    [ticket, pick] = useState(""),
    [confirmed, select] = useState("");
  const [feed, setFeed] = useState<Feed>();
  const [feedAction, setFeedAction] = useState<"rotate" | "disable">();
  const [remote, setRemote] = useState<Remote>();
  async function verifyRemote() {
    lock(true);
    status("");
    setRemote(undefined);
    try {
      setRemote(await invoke<Remote>("checkNetworkRemote"));
    } catch {
      status("Could not check the network service. Check project access.");
    } finally {
      lock(false);
    }
  }
  async function openFeed(action: "status" | "rotate" | "disable" | "load") {
    lock(true);
    status("");
    setFeedAction(undefined);
    try {
      const current = await invoke<Feed>("networkFeedSettings", { action });
      if (current.status === "ready") {
        input(current.raw);
        show(current.result);
        chooseFormat("result");
        select("");
        reconcile("");
      } else if (current.status === "empty") {
        show(undefined);
        status("No signed snapshots received.");
      } else {
        setFeed(current);
      }
    } catch {
      setFeed(undefined);
      status(
        "Could not check the signed feed. Confirm project access and try again.",
      );
    } finally {
      lock(false);
    }
  }
  async function run(revision?: string, exportInput?: string) {
    lock(true);
    status("");
    reconcile("");
    pick("");
    try {
      if (!revision) {
        if (format === "result") {
          show(await invoke<Preview>("intakePreview", { raw }));
        } else {
          const remote = await invoke<
            Awaited<ReturnType<typeof correlatePreview>>
          >("correlatePreview", {
            format: format === "nsp" ? "export" : format,
            input: exportInput ?? raw,
          });
          if (remote.status === "disabled") {
            status(
              "Network service is disconnected. Import a correlated result or configure the service.",
            );
            return;
          }
          show(remote.result);
          input(remote.raw);
          chooseFormat("result");
        }
        return;
      }
      const r = await invoke<Awaited<ReturnType<typeof importOne>>>(
        "importAlarm",
        { raw, revision },
      );
      if (r.status !== "created") reconcile(revision);
      status(
        r.status === "created"
          ? "Created Jira issue ID " + r.issue
          : "Creation already claimed or uncertain. Check Jira for label " +
              r.label +
              " before any retry.",
      );
    } catch {
      status(
        "Check routing settings and snapshot format. Check Jira before repeating an interrupted import.",
      );
    } finally {
      select("");
      lock(false);
    }
  }
  return (
    <Stack space="space.100">
      <Heading as="h3">Import alarms</Heading>
      <Text>Preview an input before creating Jira work.</Text>
      <Inline shouldWrap space="space.100">
        <Button isDisabled={busy} onClick={() => void verifyRemote()}>
          Check Go connection
        </Button>
        <Button isDisabled={busy} onClick={() => void openFeed("load")}>
          Preview latest signed feed
        </Button>
        <Button
          isDisabled={busy}
          onClick={() => {
            if (feed) {
              setFeed(undefined);
              setFeedAction(undefined);
            } else void openFeed("status");
          }}
        >
          {feed ? "Close feed setup" : "Signed feed setup"}
        </Button>
      </Inline>
      {remote && (
        <Stack space="space.050">
          <Text>
            {remote.status === "verified"
              ? "Connection verified · Go correlated a test alarm."
              : remote.status === "disabled"
                ? "Go service needs an approved HTTPS host."
                : remote.status === "unexpected"
                  ? "Go returned an unexpected test result."
                  : "code" in remote
                    ? "Go request failed · HTTP " + remote.code
                    : "Could not reach the Go service."}
          </Text>
          {remote.status === "disabled" && (
            <>
              <Text>App ARI · {remote.app}</Text>
              <Text>Installation ARI · {remote.installation}</Text>
            </>
          )}
        </Stack>
      )}
      {feed && (
        <Stack space="space.100">
          {feed.status === "unconfigured" && (
            <Text>
              Save a signed feed source in routing settings to enable setup.
            </Text>
          )}
          {feed.status === "connected" && (
            <>
              <Text>
                Source · {feed.source} · Project ID {feed.project}
              </Text>
              <Text>{feed.url}</Text>
              {feed.secret && (
                <>
                  <Text>
                    Copy this signing key to your monitoring sender. This is the
                    only time it is shown.
                  </Text>
                  <Text>{feed.secret}</Text>
                  <Inline>
                    <Button
                      onClick={() => setFeed({ ...feed, secret: undefined })}
                    >
                      Hide signing key
                    </Button>
                  </Inline>
                </>
              )}
            </>
          )}
          {(feed.status === "disconnected" || feed.status === "connected") && (
            <Inline shouldWrap space="space.100">
              <Button isDisabled={busy} onClick={() => setFeedAction("rotate")}>
                {feed.status === "connected"
                  ? "Rotate signing key"
                  : "Generate signing key"}
              </Button>
              {feed.status === "connected" && (
                <Button
                  isDisabled={busy}
                  onClick={() => setFeedAction("disable")}
                >
                  Disconnect feed
                </Button>
              )}
            </Inline>
          )}
          {feedAction && (
            <>
              <Text>
                {feedAction === "disable"
                  ? "Disconnect the sender and reject future signed snapshots?"
                  : feed.status === "connected"
                    ? "Replace the signing key? The previous key stops working immediately."
                    : "Generate the project's first signing key?"}
              </Text>
              <Inline space="space.100">
                <Button
                  appearance="primary"
                  isDisabled={busy}
                  onClick={() => void openFeed(feedAction)}
                >
                  Confirm
                </Button>
                <Button onClick={() => setFeedAction(undefined)}>Cancel</Button>
              </Inline>
            </>
          )}
        </Stack>
      )}
      {(
        [
          ["result", "Correlated result"],
          ["normalized", "Network snapshot"],
          ["nsp", "Nokia NSP CSV"],
          ["export", "Mapped CSV JSON"],
        ] as const
      ).map(([value, title]) => (
        <Button
          key={value}
          isSelected={format === value}
          isDisabled={busy}
          onClick={() => {
            chooseFormat(value);
            input("");
            show(undefined);
            reconcile("");
            select("");
            status("");
          }}
        >
          {title}
        </Button>
      ))}
      {format === "nsp" ? (
        <AlarmExportForm
          busy={busy}
          onPreview={(payload) => void run(undefined, payload)}
        />
      ) : (
        <>
          <TextArea
            minimumRows={5}
            isDisabled={busy}
            value={raw}
            onChange={(e) => {
              input(e.target.value);
              reconcile("");
              show(undefined);
              status("");
              select("");
            }}
          />
          <Button isDisabled={busy || !raw} onClick={() => run()}>
            Preview incidents
          </Button>
        </>
      )}
      {message && <Text>{message}</Text>}
      {pending && (
        <Stack space="space.100">
          <Label labelFor="existing-key">
            Existing ticket with the exact alarm label
          </Label>
          <Textfield
            id="existing-key"
            value={ticket}
            isDisabled={busy}
            onChange={(e) => pick(e.target.value)}
          />
          <Button
            isDisabled={busy || !ticket.trim()}
            onClick={async () => {
              lock(true);
              try {
                const key = await invoke<string>("reconcileImport", {
                  key: ticket.trim().toUpperCase(),
                  revision: pending,
                  raw,
                });
                status(
                  "Confirmed " +
                    key +
                    ". Routing queued without creating a new incident.",
                );
                reconcile("");
              } catch {
                status(
                  "Could not confirm the ticket. Check the label, project, mapped fields and original snapshot.",
                );
              } finally {
                lock(false);
              }
            }}
          >
            Verify existing ticket and resume routing
          </Button>
        </Stack>
      )}
      {result && (
        <>
          <Text>
            {result.source} · {result.asOf} · {result.duplicates} duplicate
            events
          </Text>
          {result.review.slice(0, 10).map((review, i) => (
            <Text key={i}>
              Manual review · {review.Event} · {review.Reason}
            </Text>
          ))}
          {result.review.length > 10 && (
            <Text>
              {result.review.length - 10} more events in the original review
              list
            </Text>
          )}
          {result.rows.map((r) => (
            <Stack key={r.id} space="space.050">
              <Text>
                {r.summary} · {r.level}
              </Text>
              <Text>
                {r.affectedCustomers} potential customers · {r.events} alarms ·{" "}
                {r.observed.length} endpoints observed ·{" "}
                {r.hold || "Ready for review"}
              </Text>
              <Button
                isDisabled={busy || !!r.hold}
                onClick={() =>
                  confirmed === r.revision
                    ? run(r.revision)
                    : select(r.revision)
                }
              >
                {confirmed === r.revision
                  ? "Confirm Jira issue creation"
                  : "Review this incident"}
              </Button>
            </Stack>
          ))}
        </>
      )}
    </Stack>
  );
}
