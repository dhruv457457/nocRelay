import { CapacityPanel } from "./capacity-panel";
import React, { useState } from "react";
import {
  Button,
  Heading,
  Inline,
  Stack,
  Text,
  TextArea,
  Textfield,
  Label,
  Link,
} from "@forge/react";
import { invoke } from "./client";
import type { Command, Investigation, drafts } from "./investigation";
import type { State } from "./domain";
import type { contextFor } from "./atlassian";
type View = {
  names: Record<string, string>;
  suggested?: {
    sites: string[];
    started: string;
    simulated: boolean;
    observed?: string[];
    eventIds?: string[];
    source?: string;
    affectedCustomers?: number;
  };
  book: Omit<Investigation, "follow"> & {
    follow?: { note: string; by: number };
  };
  version: number;
  mine: boolean;
  incoming: boolean;
  offer?: State["handoff"];
  targets: string[];
  minutes: number;
  stability: number;
  reportSpace?: string;
  drafts: ReturnType<typeof drafts>;
};
type Base = Awaited<ReturnType<typeof contextFor>>;
type Context = Omit<Base, "items"> & {
  items: (Base["items"][number] & { following: boolean })[];
};
const stamp = (ms: number) => new Date(ms).toISOString();
export function Workspace({ refresh }: { refresh: () => Promise<void> }) {
  const [view, set] = useState<View>();
  const [related, show] = useState<Context>();
  const [error, fail] = useState(""),
    [busy, lock] = useState(false);
  const [note, write] = useState(""),
    [ref, source] = useState(""),
    [sites, scope] = useState(""),
    [start, when] = useState(""),
    [at, observed] = useState("");
  const [request, describe] = useState(""),
    [deadline, due] = useState("");
  const [section, open] = useState("Evidence"),
    [review, confirm] = useState(false);
  const [kind, select] =
    useState<Extract<Command, { kind: "evidence" }>["source"]>("Service check");
  async function run(
    action: "workspace" | "related" | "draft" | "record",
    cmd?: Command,
  ) {
    lock(true);
    fail("");
    try {
      if (action === "related") {
        show(await invoke<Context>("related"));
        return;
      }
      if (action === "record" || action === "draft") {
        await invoke(action, {
          version: view?.version,
          command: cmd,
          space: view?.reportSpace,
          reviewed: view?.drafts.internal,
        });
        describe("");
        due("");
        write("");
        source("");
        observed("");
        confirm(false);
        show(undefined);
        await refresh();
      }
      const result = await invoke<View>("workspace");
      set(result);
      scope(
        (result.book.sites.length
          ? result.book.sites
          : (result.suggested?.sites ?? [])
        ).join(", "),
      );
      when(
        result.book.started
          ? stamp(result.book.started)
          : (result.suggested?.started ?? ""),
      );
      if (action === "workspace") {
        show(undefined);
        confirm(false);
      }
    } catch {
      set(undefined);
      show(undefined);
      fail(
        "Could not verify access or save. Refresh and inspect the timeline before retrying.",
      );
    } finally {
      lock(false);
    }
  }
  const submit = (command: Command) => run("record", command);
  const hasNote = note.trim().length > 0,
    hasRef = ref.trim().length > 0;
  return (
    <Stack space="space.150">
      <Inline space="space.100">
        <Button isDisabled={busy} onClick={() => run("workspace")}>
          {view ? "Reload investigation" : "Open investigation"}
        </Button>
        {view && (
          <Button
            isDisabled={busy}
            onClick={() => {
              set(undefined);
              show(undefined);
              write("");
              source("");
              confirm(false);
            }}
          >
            Hide
          </Button>
        )}
      </Inline>
      {error && <Text>{error}</Text>}
      {view && (
        <>
          <Heading as="h4">{view.drafts.outstanding}</Heading>
          {view.suggested && (
            <Text>
              {view.suggested.simulated ? "Simulation · " : ""}Imported sites
              represent possible impact. Verify the scope before recording
              recovery.
            </Text>
          )}
          {view.suggested?.eventIds && (
            <Text>
              {view.suggested.source} · {view.suggested.eventIds.length} alarm
              events · {view.suggested.observed?.length} sites directly observed
              · {view.suggested.affectedCustomers} potentially affected
              customers
            </Text>
          )}
          {view.offer && (
            <Stack space="space.100">
              <Text>
                Transfer pending until{" "}
                {new Date(view.offer.expires).toUTCString()}. Current owner
                remains responsible.
              </Text>
              <Text>{view.offer.note}</Text>
              {view.incoming && (
                <Inline space="space.100">
                  <Button
                    isDisabled={busy}
                    onClick={() => submit({ kind: "take" })}
                  >
                    Accept handover
                  </Button>
                  <Button
                    isDisabled={busy}
                    onClick={() => submit({ kind: "reject" })}
                  >
                    Decline transfer
                  </Button>
                </Inline>
              )}
              {view.mine && (
                <Button
                  isDisabled={busy}
                  onClick={() => submit({ kind: "withdraw" })}
                >
                  Withdraw transfer
                </Button>
              )}
            </Stack>
          )}
          <Inline space="space.050">
            {[
              "Evidence",
              "Related work",
              "Recovery",
              "Handover",
              "Reports",
              "Capacity",
            ].map((label) => (
              <Button
                key={label}
                isSelected={section === label}
                onClick={() => open(label)}
              >
                {label}
              </Button>
            ))}
          </Inline>
          {section === "Capacity" && <CapacityPanel />}
          {section === "Related work" && (
            <>
              <Button isDisabled={busy} onClick={() => run("related")}>
                Find linked work and guide
              </Button>
              {view.mine &&
                (view.book.follow ? (
                  <Stack>
                    <Label labelFor="response">
                      Specialist response reference
                    </Label>
                    <Textfield
                      id="response"
                      value={ref}
                      onChange={(e) => source(e.target.value)}
                    />
                    <Button
                      isDisabled={busy || !hasRef}
                      onClick={() =>
                        submit({ kind: "finishFollow", reference: ref })
                      }
                    >
                      Record specialist response
                    </Button>
                  </Stack>
                ) : (
                  related && (
                    <Stack space="space.100">
                      <Label labelFor="question">
                        Verification needed from a linked task
                      </Label>
                      <TextArea
                        id="question"
                        value={request}
                        onChange={(e) => describe(e.target.value)}
                      />
                      <Label labelFor="by">Follow up by (UTC)</Label>
                      <Textfield
                        id="by"
                        value={deadline}
                        onChange={(e) => due(e.target.value)}
                      />
                      <Button
                        onClick={() => due(stamp(Date.now() + 15 * 60000))}
                      >
                        In 15 minutes
                      </Button>
                      <Text>
                        Tracking is internal. Use the linked task to contact its
                        owner.
                      </Text>
                    </Stack>
                  )
                ))}
              {related && (
                <>
                  <Text>
                    {related.graph
                      ? "Teamwork Graph and Jira"
                      : "Jira links only"}{" "}
                    ·{" "}
                    {related.partial
                      ? "Partial results. Check access and source records."
                      : "Visible records only."}
                  </Text>
                  {related.items.map((i) => (
                    <Stack key={i.key}>
                      <Link href={i.url}>
                        {i.key} · {i.title}
                      </Link>
                      <Text>
                        {i.status} · {i.owner}
                        {i.following ? " · Verification pending" : ""}
                      </Text>
                      {i.rollback && <Text>Change record · {i.rollback}</Text>}
                      {view.mine && !i.change && !view.book.follow && (
                        <Button
                          isDisabled={busy || !request.trim() || !deadline}
                          onClick={() =>
                            submit({
                              kind: "follow",
                              key: i.key,
                              note: request,
                              by: deadline,
                            })
                          }
                        >
                          Track follow-up
                        </Button>
                      )}
                    </Stack>
                  ))}
                  {!related.items.length && (
                    <Text>
                      No visible links. Confirm with your team before creating
                      another task.
                    </Text>
                  )}
                  {related.hypotheses.map((h) => (
                    <Text key={h.key}>
                      {h.key} · {h.classification} · {h.explanation}
                    </Text>
                  ))}
                  {related.impacts.map((impact) => (
                    <Stack key={impact.change}>
                      <Heading as="h5">
                        Other incidents linked to {impact.change}
                      </Heading>
                      {impact.items.map((item) => (
                        <Link key={item.key} href={item.url}>
                          {item.key} · {item.summary}
                        </Link>
                      ))}
                      {impact.partial ? (
                        <Text>
                          Incomplete results. Verify the change record.
                        </Text>
                      ) : (
                        !impact.items.length && (
                          <Text>
                            No other visible incident in this project.
                          </Text>
                        )
                      )}
                    </Stack>
                  ))}
                  <Heading as="h5">Earlier incidents on this equipment</Heading>
                  <Text>
                    Matches by equipment and skill within the 30 most recently
                    updated closed incidents. A link alone does not confirm a
                    cause.
                  </Text>
                  {related.history.items.map((item) => (
                    <Link key={item.key} href={item.url}>
                      {item.key} · {item.summary}
                    </Link>
                  ))}
                  {related.history.partial ? (
                    <Text>
                      History may be incomplete. Check Jira for older records.
                    </Text>
                  ) : (
                    !related.history.items.length && (
                      <Text>No matching incident in this sample.</Text>
                    )
                  )}
                  <Text>{related.guide.status}</Text>
                  {related.guide.url && (
                    <>
                      <Link href={related.guide.url}>
                        {related.guide.title}
                      </Link>
                      <Text>{related.guide.excerpt}</Text>
                      {related.guide.completed && (
                        <Text>All configured checks recorded.</Text>
                      )}
                      {related.guide.step && (
                        <Stack space="space.100">
                          <Text>
                            Read step {related.guide.step.stepId} on the
                            approved page before recording its outcome.
                          </Text>
                          {related.guide.step.failed >= 2 && (
                            <Text>
                              Repeated failure. Request a review from the
                              procedure owner.
                            </Text>
                          )}
                          {view.mine && (
                            <>
                              <Label labelFor="guide-ref">
                                Result reference visible to the incident team
                              </Label>
                              <Textfield
                                id="guide-ref"
                                value={ref}
                                onChange={(e) => source(e.target.value)}
                              />
                              <Inline space="space.100">
                                {(["passed", "failed"] as const).map(
                                  (outcome) => (
                                    <Button
                                      key={outcome}
                                      isDisabled={busy || !hasRef}
                                      onClick={() =>
                                        submit({
                                          kind: "guideStep",
                                          ...related.guide.step!,
                                          outcome,
                                          reference: ref,
                                        })
                                      }
                                    >
                                      {outcome === "passed"
                                        ? "Record pass"
                                        : "Record failure"}
                                    </Button>
                                  ),
                                )}
                              </Inline>
                            </>
                          )}
                        </Stack>
                      )}
                    </>
                  )}
                </>
              )}
            </>
          )}
          {section === "Recovery" && (
            <>
              <Text>
                Record direct observations. Freshness limit is {view.minutes}{" "}
                minutes. Changes to scope reset prior checks and cause.
              </Text>
              {view.stability > 0 && (
                <Text>
                  For each site, record restored observations at least{" "}
                  {view.stability} minutes apart. A failure or stale gap
                  restarts the window.
                </Text>
              )}
              {view.mine && (
                <>
                  <Label labelFor="sites">Site IDs, comma separated</Label>
                  <Textfield
                    id="sites"
                    value={sites}
                    onChange={(e) => scope(e.target.value)}
                  />
                  <Label labelFor="started">
                    First symptom in UTC, e.g. 2026-12-14T02:20:00Z
                  </Label>
                  <Textfield
                    id="started"
                    value={start}
                    onChange={(e) => when(e.target.value)}
                  />
                  <Button
                    isDisabled={busy || !sites || !start}
                    onClick={() =>
                      submit({
                        kind: "scope",
                        sites: sites.split(",").map((x) => x.trim()),
                        started: start,
                      })
                    }
                  >
                    Confirm scope and reset checks
                  </Button>
                  <Label labelFor="observed">Observation time in UTC</Label>
                  <Textfield
                    id="observed"
                    value={at}
                    onChange={(e) => observed(e.target.value)}
                  />
                  <Button onClick={() => observed(stamp(Date.now()))}>
                    Observed just now
                  </Button>
                </>
              )}
              {view.book.sites.map((site) => {
                const check = view.book.checks.find((x) => x.site === site);
                return (
                  <Stack key={site} space="space.050">
                    {check?.since !== undefined &&
                      check.at - check.since < view.stability * 60000 && (
                        <Text>
                          Repeat check at or after{" "}
                          {stamp(check.since + view.stability * 60000)}
                        </Text>
                      )}
                    <Text>
                      {site} ·{" "}
                      {check
                        ? check.state + " · " + stamp(check.at)
                        : "Awaiting evidence"}
                    </Text>
                    {view.mine && (
                      <Inline space="space.100">
                        {(["failed", "restored"] as const).map((state) => (
                          <Button
                            key={state}
                            isDisabled={busy || !at || !hasRef}
                            onClick={() =>
                              submit({
                                kind: "observe",
                                site,
                                state,
                                reference: ref,
                                at,
                              })
                            }
                          >
                            {state === "failed" ? "Still affected" : "Restored"}
                          </Button>
                        ))}
                      </Inline>
                    )}
                  </Stack>
                );
              })}
              {view.mine && (
                <Button
                  isDisabled={busy || !view.drafts.canVerify}
                  appearance="primary"
                  onClick={() => submit({ kind: "verify" })}
                >
                  Verify recovery
                </Button>
              )}
            </>
          )}
          {view.mine && ["Recovery", "Evidence"].includes(section) && (
            <>
              <Label labelFor="proof">
                Evidence reference (required for checks)
              </Label>
              <Textfield
                id="proof"
                value={ref}
                onChange={(e) => source(e.target.value)}
              />
            </>
          )}
          {view.mine && ["Handover", "Evidence"].includes(section) && (
            <>
              <Label labelFor="note">
                {section === "Handover"
                  ? "Pending action for the next shift"
                  : "Finding or cause assessment"}{" "}
                · visible to the incident team
              </Label>
              <TextArea
                id="note"
                value={note}
                onChange={(e) => write(e.target.value)}
              />
            </>
          )}
          {section === "Evidence" && view.mine && (
            <>
              <Inline space="space.050">
                {(
                  [
                    "Service check",
                    "Monitoring",
                    "Field team",
                    "Guide step",
                    "Shift update",
                  ] as const
                ).map((k) => (
                  <Button
                    key={k}
                    isSelected={kind === k}
                    onClick={() => select(k)}
                  >
                    {k}
                  </Button>
                ))}
              </Inline>
              <Button
                isDisabled={busy || !hasNote || !hasRef}
                appearance="primary"
                onClick={() =>
                  submit({
                    kind: "evidence",
                    note,
                    source: kind,
                    reference: ref,
                  })
                }
              >
                Record finding
              </Button>
              <Inline space="space.100">
                <Button
                  isDisabled={busy || !hasNote}
                  onClick={() =>
                    submit({ kind: "cause", note, confirmed: false })
                  }
                >
                  Cause unresolved
                </Button>
                <Button
                  isDisabled={busy || !hasNote}
                  onClick={() =>
                    submit({ kind: "cause", note, confirmed: true })
                  }
                >
                  Confirm cause
                </Button>
              </Inline>
            </>
          )}
          {section === "Handover" && (
            <Stack space="space.050">
              <Heading as="h4">Shift summary</Heading>
              {view.drafts.handover.map((line, i) => (
                <Text key={i}>{line}</Text>
              ))}
            </Stack>
          )}
          {section === "Handover" && view.mine && !view.offer && (
            <>
              <Text>
                Offer to an on-duty analyst. Changes to evidence cancel pending
                offers.
              </Text>
              {view.targets.length === 0 && (
                <Text>No qualified cover. Contact the duty lead.</Text>
              )}
              {view.targets.map((account) => (
                <Button
                  key={account}
                  isDisabled={busy || !hasNote}
                  onClick={() => submit({ kind: "offer", account, note })}
                >
                  Offer to {view.names[account] ?? account}
                </Button>
              ))}
            </>
          )}
          {section === "Reports" ? (
            <>
              <Heading as="h4">Internal review</Heading>
              {view.drafts.internal.split("\n").map((line, i) => (
                <Text key={i}>{line}</Text>
              ))}
              {view.book.draft ? (
                <Text>
                  Confluence draft · {view.book.draft.status}{" "}
                  {view.book.draft.pageId ?? ""}. Check existing revisions
                  before sharing.
                </Text>
              ) : (
                view.reportSpace &&
                view.drafts.confirmed &&
                !view.offer && (
                  <>
                    <Text>
                      Check the internal notes and destination space{" "}
                      {view.reportSpace}.
                    </Text>
                    <Button
                      isDisabled={busy}
                      onClick={() => (review ? run("draft") : confirm(true))}
                    >
                      {review
                        ? "Confirm creation in Confluence"
                        : "Review draft destination"}
                    </Button>
                  </>
                )
              )}
              <Heading as="h4">Customer email · draft only</Heading>
              <Text>{view.drafts.customerSubject}</Text>
              <Text>{view.drafts.customer}</Text>
            </>
          ) : (
            <>
              <Heading as="h4">Latest evidence</Heading>
              {!view.book.entries.length && (
                <Text>No checks recorded yet.</Text>
              )}
              {view.book.entries
                .slice(-5)
                .reverse()
                .map((e, i) => (
                  <Text key={i}>
                    {stamp(e.at)} · {e.description}
                  </Text>
                ))}
            </>
          )}
        </>
      )}
    </Stack>
  );
}
