import React, { useState } from "react";
import {
  Stack,
  Text,
  Button,
  Inline,
  Label,
  TextArea,
  Textfield,
  Heading,
} from "@forge/react";
import { example, whatIf } from "./what-if";
export function CapacityPanel() {
  const [raw, input] = useState(JSON.stringify(example, null, 2)),
    [key, select] = useState("CHG-42"),
    [delay, adjust] = useState("0");
  const [result, set] = useState(() => whatIf(raw, key, 0)),
    [problem, fail] = useState("");
  function run(shift: string) {
    adjust(shift);
    try {
      if (!shift.trim()) throw Error("Enter a delay.");
      set(whatIf(raw, key, Number(shift)));
      fail("");
    } catch (e) {
      fail(
        e instanceof SyntaxError
          ? "Invalid snapshot JSON"
          : e instanceof Error
            ? e.message
            : "Check input",
      );
    }
  }
  const peak = result.rows.reduce(
    (a, b) =>
      !a || b.requiredKbps - b.usableKbps > a.requiredKbps - a.usableKbps
        ? b
        : a,
    result.rows[0],
  );
  const gaps = result.rows.filter((r) => r.gapKbps > 0);
  return (
    <Stack space="space.100">
      <Heading as="h4">Backup capacity simulation</Heading>
      <Text>
        Starts with synthetic data. Snapshot times are relative to the recorded
        observation. Recheck live routing before work. No ticket changes.
      </Text>
      <Label labelFor="snapshot">Service commitments and windows (JSON)</Label>
      <TextArea
        id="snapshot"
        minimumRows={4}
        value={raw}
        onChange={(e) => {
          input(e.target.value);
          fail("Run the updated scenario.");
        }}
      />
      <Label labelFor="change">Change key</Label>
      <Textfield
        id="change"
        value={key}
        onChange={(e) => {
          select(e.target.value);
          fail("Run the updated scenario.");
        }}
      />
      <Label labelFor="delay">Delay in minutes</Label>
      <Textfield
        id="delay"
        value={delay}
        onChange={(e) => {
          adjust(e.target.value);
          fail("Run the updated scenario.");
        }}
      />
      <Inline space="space.100">
        <Button appearance="primary" onClick={() => run(delay)}>
          Recalculate
        </Button>
        <Button onClick={() => run("0")}>Baseline</Button>
        <Button onClick={() => run("9")}>+9 min</Button>
        <Button onClick={() => run("10")}>+10 min</Button>
      </Inline>
      {problem ? (
        <Text>{problem}</Text>
      ) : result.status === "verify" ? (
        <Text>{result.reasons.join(" ")}</Text>
      ) : (
        <>
          <Heading as="h4">
            {gaps.length
              ? peak.gapKbps / 1000 + " Mbps short"
              : "Fits the supplied plan"}
          </Heading>
          <Text>
            {peak.pool} · {peak.requiredKbps / 1000} of {peak.usableKbps / 1000}{" "}
            Mbps at the tightest interval
          </Text>
          {gaps.slice(0, 6).map((g) => (
            <Text key={g.pool + g.start}>
              {g.pool} · {g.start} to {g.end} · {g.gapKbps / 1000} Mbps short ·{" "}
              {g.keys.join(", ")}
            </Text>
          ))}
          {gaps.length > 6 && (
            <Text>{gaps.length - 6} additional intervals exceed capacity.</Text>
          )}
        </>
      )}
    </Stack>
  );
}
