import { z } from "zod";
import { initial, reply, type Config, type State } from "./domain";
import { processIssue, type Ports } from "./engine";
import { apply, drafts } from "./investigation";

// Replay from a bounded command list. No identity, clock, evidence, or Jira credentials come from the browser.
const steps = z
  .array(
    z.enum([
      "accept",
      "decline",
      "timeout",
      "probe",
      "offer",
      "take",
      "reject",
      "expire",
      "finish",
      "verify",
    ]),
  )
  .max(18);
export type Step = z.infer<typeof steps>[number];
export async function drill(input: unknown) {
  const actions = steps.parse(input);
  const start = Date.UTC(2026, 11, 14, 2, 0);
  let now = start;
  const iso = (t: number) => new Date(t).toISOString();
  const c: Config = {
    issueType: "1",
    equipment: "customfield_1",
    skill: "customfield_2",
    severity: "customfield_3",
    priorities: { P0: "1", P1: "2", P2: "3" },
    enabled: true,
    freshMinutes: 60,
    stabilityMinutes: 0,
    ackMinutes: 5,
    escalationLead: "Lee",
    roster: ["Sam", "Maya", "Lee"].map((account) => ({
      account,
      displayName: account,
      skills: ["transport"],
      available: account !== "Lee",
      start: iso(start - 1),
      end: iso(start + 3600000),
    })),
  };
  const issue = {
    project: "1",
    issueType: "1",
    closed: false,
    owner: null as null | string,
    fields: {
      customfield_1: "R7",
      customfield_2: "transport",
      customfield_3: "MAJOR",
    },
  };
  let state: State = { ...initial("demo", "1"), timing: { intake: start } };
  const p: Ports = {
    now: () => now,
    read: async () => ({ ...issue }),
    eligible: async () => true,
    loads: async () => ({ Sam: 1, Maya: 3 }),
    write: async (owner) => {
      issue.owner = owner;
    },
    save: async (next) => {
      if (next.version !== state.version + 1) return false;
      state = next;
      return true;
    },
  };
  async function route() {
    const result = await processIssue(state, c, p);
    if (!result) throw Error("Revision conflict");
    state = result;
  }
  await route();
  const offerTo = () => (state.owner === "Maya" ? "Sam" : "Maya");
  const options = (): Step[] => {
    if (state.phase === "waiting") return ["accept", "decline", "timeout"];
    if (state.phase === "escalated") return ["accept"];
    if (state.handoff) return ["take", "reject", "expire"];
    if (state.phase !== "accepted" || state.investigation?.verifiedAt)
      return [];
    if (!state.investigation?.sites.length) return ["probe"];
    if (state.investigation.checks.length === 4) return ["verify"];
    return ["offer", "finish"];
  };
  const sites = ["Site-1", "Site-2", "Site-3", "Site-4"];
  const lines = [
    "Sam has 1 active incident and Maya has 3. The routing worker assigned P1 to " +
      issue.owner +
      ".",
  ];
  for (const step of actions) {
    if (!options().includes(step)) throw Error("Invalid drill step");
    now += 10000;
    const owner = issue.owner!;
    if (step === "accept" || step === "decline") {
      state = reply(state, owner, state.version, step === "accept", now);
      await route();
      lines.push(
        step === "accept"
          ? owner + " accepted responsibility."
          : owner + " declined. Assigned to " + issue.owner + ".",
      );
    } else if (step === "timeout" || step === "expire") {
      now = state.due!;
      await route();
      lines.push(
        step === "timeout"
          ? "Five minutes passed without acknowledgement. Escalated to duty lead " +
              issue.owner +
              "."
          : "Offer expired. " + issue.owner + " remains accountable.",
      );
    } else if (step === "probe" || step === "finish") {
      if (step === "probe")
        state = apply(
          state,
          c,
          owner,
          { kind: "scope", sites, started: iso(start) },
          now,
        );
      for (const site of step === "probe"
        ? sites.slice(0, 3)
        : sites.slice(3)) {
        state = apply(
          state,
          c,
          owner,
          {
            kind: "observe",
            at: iso(now),
            site,
            state: "restored",
            reference: "Training probe " + site,
          },
          now,
        );
      }
      lines.push(
        step === "probe"
          ? owner +
              " checked three sites. Verification stays blocked until Site-4 is checked."
          : owner + " checked Site-4. All four probes now pass.",
      );
    } else if (step === "offer") {
      const account = offerTo();
      state = apply(
        state,
        c,
        owner,
        {
          kind: "offer",
          account,
          note: "Follow up on Site-4. Keep the first three checks.",
        },
        now,
      );
      lines.push(
        owner +
          " offered the incident to " +
          account +
          ". " +
          owner +
          " still owns it.",
      );
    } else if (step === "verify") {
      state = apply(state, c, owner, { kind: "verify" }, now);
      lines.push(owner + " verified recovery. The cause remains unconfirmed.");
    } else {
      const target = state.handoff!.to;
      state = apply(state, c, target, { kind: step }, now);
      await route();
      lines.push(
        step === "take"
          ? target + " accepted the transfer with all three prior checks."
          : target + " declined. " + owner + " retains ownership.",
      );
    }
  }
  return {
    lines,
    owner: issue.owner!,
    phase: state.phase,
    next: state.handoff?.to ?? offerTo(),
    until: state.due ? iso(state.due).slice(11, 16) : null,
    options: actions.length === 18 ? [] : options(),
    report: drafts(state, "DRILL-7", now, c),
  };
}
export type Drill = Awaited<ReturnType<typeof drill>>;
