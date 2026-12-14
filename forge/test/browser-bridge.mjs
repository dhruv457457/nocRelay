const stale = new URLSearchParams(location.search).has("expired");
const previousVerificationAt = stale ? Date.now() - 40 * 60000 : undefined;
const sites = ["Site-1", "Site-2", "Site-3", "Site-4"];
const checks = sites.slice(0, stale ? 4 : 3).map((site) => ({
  site,
  state: "restored",
  at: previousVerificationAt ?? Date.now() - 10000,
  reference: "Fixture check",
}));
let version = 4,
  verified = false;
export const view = {
  theme: {
    async enable() {
      const dark = matchMedia("(prefers-color-scheme: dark)").matches;
      document.documentElement.dataset.testTheme = dark ? "dark" : "light";
      if (dark) {
        for (const [token, value] of Object.entries({
          surface: "#1d2125",
          "surface-raised": "#22272b",
          "surface-sunken": "#161a1d",
          text: "#dee4ea",
          "text-subtle": "#9fadbc",
          "text-brand": "#579dff",
          border: "#384148",
          "background-brand-bold": "#579dff",
          "text-inverse": "#161a1d",
        }))
          document.documentElement.style.setProperty("--ds-" + token, value);
      }
    },
  },
  async getContext() {
    return { environmentType: "development" };
  },
};
export const router = {
  navigate: async (path) => {
    document.documentElement.dataset.lastNavigation = path;
  },
};
export const rovo = {
  open: async (input) => {
    if (
      input.agentKey !== "nocrelay-assistant" ||
      !input.prompt.includes("ITO-9642")
    )
      throw Error("Wrong Rovo context");
    document.documentElement.dataset.rovo = input.agentKey;
  },
};
export async function invoke(name, payload) {
  const missing = sites.find(
    (site) =>
      !checks.some(
        (check) => check.site === site && check.state === "restored",
      ),
  );
  const outstanding = stale
    ? "Recheck Site-1, Site-2, Site-3, Site-4"
    : missing
      ? "Verify " + missing
      : verified
        ? "Review follow-up monitoring"
        : "Review recovery evidence";
  if (name === "myShift")
    return {
      rows: [
        {
          id: "942",
          key: "ITO-9642",
          version,
          status: "Owned by you",
          actions: [],
          equipment: "R7",
          priority: "P1",
          simulation: true,
          due: null,
          pending: outstanding,
          previousVerificationAt,
          recoveryConfirmed: !stale && verified,
          expiredCount: stale ? 4 : 0,
          progress: checks.length + " of 4 sites meet recovery checks",
          cause: "Unconfirmed",
        },
      ],
      incomplete: false,
      more: false,
      offset: 0,
    };
  if (payload?.issueId !== "942") throw Error("Wrong fixture issue");
  if (name === "workspace") {
    return {
      key: "ITO-9642",
      asset: "R7",
      phase: "accepted",
      ownerName: "Sam",
      version,
      mine: true,
      incoming: false,
      targets: [],
      names: {},
      minutes: 30,
      stability: 0,
      suggested: {
        sites,
        observed: sites,
        affectedCustomers: 2,
        simulated: true,
        started: new Date(Date.now() - 20000).toISOString(),
      },
      book: { sites, checks, entries: [], started: Date.now() - 15000 },
      drafts: {
        progress: checks.length + " of 4 sites meet recovery checks",
        outstanding,
        confirmed: !stale && verified,
        canVerify: !stale && !missing && !verified,
        previousVerificationAt,
        expiredCount: stale ? 4 : 0,
        cause: "Unconfirmed",
        customerSubject: verified
          ? "Service update · Recovery verified"
          : "Service interruption",
        customer: verified
          ? "Service has recovered."
          : "Verification is ongoing.",
        internal: verified
          ? "Recovery verified across all four sites."
          : "Recovery remains open.",
        handover: [
          "ITO-9642 · R7",
          "Owner · Sam",
          "3 of 4 checks",
          "Cause · Unconfirmed",
          "Next action · Site-4",
        ],
      },
    };
  }
  if (name === "record" && payload.version === version) {
    const command = payload.command;
    if (
      command.kind === "observe" &&
      command.site === "Site-4" &&
      command.state === "restored" &&
      command.reference === "Probe-4"
    ) {
      checks.push({
        site: command.site,
        state: command.state,
        at: Date.parse(command.at),
        reference: command.reference,
      });
      version++;
      return;
    }
    if (command.kind === "verify" && !missing) {
      verified = true;
      version++;
      return;
    }
  }
  throw Error("Unexpected fixture operation " + name);
}
