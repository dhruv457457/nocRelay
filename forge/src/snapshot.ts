// Synthetic result generated from network/sample.json. Checked by test/pipeline.ts.
export const snapshot = {
  Source: "synthetic-nms",
  AsOf: "2026-12-14T02:21:00Z",
  Incidents: [
    {
      RootEvent: "EV-5",
      Equipment: "CPE-5",
      Skill: "transport",
      Severity: "MINOR",
      Symptom: "reachability",
      Sites: ["Site-5"],
      Customers: ["Org-3"],
      Events: ["EV-5"],
      ObservedSites: ["Site-5"],
      Start: "2026-12-14T02:20:05Z",
    },
    {
      RootEvent: "EV-0",
      Equipment: "R7",
      Skill: "transport",
      Severity: "MAJOR",
      Symptom: "reachability",
      Sites: ["Site-1", "Site-2", "Site-3", "Site-4"],
      Customers: ["Org-1", "Org-2"],
      Events: ["EV-0", "EV-1", "EV-2", "EV-3", "EV-4"],
      ObservedSites: ["Site-1", "Site-2", "Site-3", "Site-4"],
      Start: "2026-12-14T02:20:00Z",
    },
  ],
  Review: [
    {
      Event: "EV-6",
      Reason: "Unmapped equipment",
    },
  ],
  DuplicateEvents: 0,
  ClearedDevices: 0,
};
