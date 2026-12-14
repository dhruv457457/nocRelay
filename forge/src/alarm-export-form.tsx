import React, { useState } from "react";
import {
  Button,
  CodeBlock,
  Inline,
  Label,
  Select,
  Stack,
  Text,
  TextArea,
  Textfield,
} from "@forge/react";
import { parse } from "csv-parse/browser/esm/sync";
import { z } from "zod";

const columnFields = [
  ["ID", "Alarm ID"],
  ["Device", "Device"],
  ["Symptom", "Symptom"],
  ["State", "State"],
  ["ObservedAt", "Observation time"],
] as const;
type Columns = Partial<Record<(typeof columnFields)[number][0], string>>;

const formats = [
  { label: "RFC 3339 with offset", value: "" },
  { label: "YYYY-MM-DD HH:mm:ss", value: "2006-01-02 15:04:05" },
  { label: "Month/day/year with AM or PM", value: "1/2/2006 3:04:05 PM" },
  { label: "Day/month/year, 24-hour clock", value: "2/1/2006 15:04:05" },
];
const fields = [
  ["source", "Monitoring source", "nokia-nsp-east"],
  ["asOf", "Snapshot time with UTC offset", "2026-12-14T02:21:00Z"],
  ["down", "Active state in CSV", "Active"],
  ["clear", "Cleared state in CSV", "Cleared"],
  ["window", "Correlation window (seconds)", "60"],
  ["age", "Maximum event age (seconds)", "900"],
] as const;
const bytes = (value: string) => new TextEncoder().encode(value).byteLength;

export function AlarmExportForm({
  busy,
  onPreview,
}: {
  busy: boolean;
  onPreview: (payload: string) => void;
}) {
  const [csv, setCSV] = useState("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [columns, setColumns] = useState<Columns>({});
  const [metadata, setMetadata] = useState({
    source: "",
    asOf: "",
    down: "Active",
    clear: "Cleared",
    window: "60",
    age: "900",
  });
  const [layout, setLayout] = useState("");
  const [zone, setZone] = useState("");
  const [inventory, setInventory] = useState("");
  const [error, setError] = useState("");
  const [prepared, setPrepared] = useState("");
  function changed() {
    setPrepared("");
    setError("");
  }
  function readColumns() {
    changed();
    try {
      if (bytes(csv) > 155000) throw Error();
      const [header] = parse(csv, {
        bom: true,
        to: 1,
        skip_empty_lines: true,
        max_record_size: 16000,
      }) as string[][];
      const names = header?.map((label) => label.trim()).filter(Boolean) ?? [];
      if (
        new Set(names).size !== names.length ||
        names.length < 5 ||
        names.length > 120
      )
        throw Error();
      setHeaders(names);
      setColumns({});
    } catch {
      setHeaders([]);
      setError(
        "Use a comma-separated export with distinct column headers and at least five columns.",
      );
    }
  }
  function prepare(preview: boolean) {
    changed();
    const values = Object.values(columns);
    if (
      values.length !== columnFields.length ||
      values.some((value) => !headers.includes(value)) ||
      new Set(values).size !== values.length
    ) {
      setError("Choose a different CSV column for each alarm field.");
      return;
    }
    const { source, asOf, down, clear, window, age } = metadata;
    if (
      !source.trim() ||
      !z.iso.datetime({ offset: true }).safeParse(asOf.trim()).success
    ) {
      setError(
        "Enter a monitoring source and a snapshot timestamp with its UTC offset.",
      );
      return;
    }
    if (!down.trim() || !clear.trim() || down.trim() === clear.trim()) {
      setError("Enter the distinct values used for active and cleared alarms.");
      return;
    }
    if (!/^[1-9]\d{0,5}$/.test(window) || !/^[1-9]\d{0,5}$/.test(age)) {
      setError(
        "Enter positive whole seconds for the correlation window and maximum age.",
      );
      return;
    }
    if (layout && (!zone.trim() || zone.trim() === "Local")) {
      setError(
        "Enter the time zone used by the export, for example America/Toronto.",
      );
      return;
    }
    let services: unknown;
    try {
      const parsed: unknown = JSON.parse(inventory);
      services = z
        .array(
          z
            .object({
              Site: z.string().trim().min(1),
              Customer: z.string().trim().min(1),
              Skill: z.string().trim().min(1),
              Class: z.string().optional(),
              Path: z.array(z.string().trim().min(1)).min(1).max(64),
            })
            .strict(),
        )
        .min(1)
        .max(10000)
        .parse(parsed);
    } catch {
      setError(
        "Paste a valid Services array with site, customer, skill and ordered equipment paths.",
      );
      return;
    }
    const payload = JSON.stringify({
      Source: source.trim(),
      AsOf: asOf.trim(),
      WindowSeconds: Number(window),
      MaxAgeSeconds: Number(age),
      Services: services,
      CSV: csv,
      Columns: columns,
      StateValues: { [down.trim()]: "DOWN", [clear.trim()]: "CLEAR" },
      ...(layout
        ? { TimestampLayout: layout, TimestampZone: zone.trim() }
        : {}),
    });
    if (bytes(payload) > 155000) {
      setError(
        "The prepared snapshot exceeds 155 KB. Reduce the export or inventory.",
      );
      return;
    }
    if (preview) onPreview(payload);
    else setPrepared(payload);
  }
  const options = headers.map((value) => ({ label: value, value }));
  return (
    <Stack space="space.100">
      <Label labelFor="alarm-export-csv">Nokia NSP alarm CSV</Label>
      <TextArea
        id="alarm-export-csv"
        minimumRows={4}
        value={csv}
        isDisabled={busy}
        onChange={(event) => {
          setCSV(event.target.value);
          setHeaders([]);
          setColumns({});
          changed();
        }}
      />
      <Button isDisabled={busy || !csv.trim()} onClick={readColumns}>
        Read column headers
      </Button>
      {headers.length > 0 && (
        <Stack space="space.100">
          {columnFields.map(([field, label]) => (
            <Stack space="space.025" key={field}>
              <Label labelFor={"alarm-column-" + field}>{label}</Label>
              <Select
                inputId={"alarm-column-" + field}
                isDisabled={busy}
                options={options}
                value={
                  options.find((option) => option.value === columns[field]) ??
                  null
                }
                onChange={(option) => {
                  if (option && "value" in option) {
                    setColumns((previous) => ({
                      ...previous,
                      [field]: String(option.value),
                    }));
                    changed();
                  }
                }}
              />
            </Stack>
          ))}
          <Label labelFor="alarm-time-format">CSV timestamp format</Label>
          <Select
            inputId="alarm-time-format"
            isDisabled={busy}
            options={formats}
            value={formats.find((format) => format.value === layout)}
            onChange={(option) => {
              if (option && "value" in option) {
                setLayout(String(option.value));
                changed();
              }
            }}
          />
          {layout && (
            <>
              <Label labelFor="alarm-time-zone">CSV time zone</Label>
              <Textfield
                id="alarm-time-zone"
                value={zone}
                isDisabled={busy}
                placeholder="America/Toronto"
                onChange={(event) => {
                  setZone(event.target.value);
                  changed();
                }}
              />
            </>
          )}
          {fields.map(([field, label, placeholder]) => (
            <Stack space="space.025" key={field}>
              <Label labelFor={"alarm-export-" + field}>{label}</Label>
              <Textfield
                id={"alarm-export-" + field}
                isDisabled={busy}
                placeholder={placeholder}
                value={metadata[field]}
                onChange={(event) => {
                  setMetadata((previous) => ({
                    ...previous,
                    [field]: event.target.value,
                  }));
                  changed();
                }}
              />
            </Stack>
          ))}
          <Label labelFor="alarm-export-inventory">
            Service inventory (JSON array)
          </Label>
          <TextArea
            id="alarm-export-inventory"
            minimumRows={3}
            isDisabled={busy}
            value={inventory}
            onChange={(event) => {
              setInventory(event.target.value);
              changed();
            }}
          />
          <Inline shouldWrap space="space.100">
            <Button
              appearance="primary"
              isDisabled={busy}
              onClick={() => prepare(true)}
            >
              Preview incidents
            </Button>
            <Button isDisabled={busy} onClick={() => prepare(false)}>
              Prepare for offline Go
            </Button>
          </Inline>
        </Stack>
      )}
      {error && <Text>{error}</Text>}
      {prepared && (
        <>
          <Text>Copy this JSON into a file and run the Go export command.</Text>
          <CodeBlock language="json" text={prepared} shouldWrapLongLines />
        </>
      )}
    </Stack>
  );
}
