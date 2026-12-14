import { z } from "zod";
export const issueKey = z.string().regex(/^[A-Z][A-Z0-9_]*-[1-9]\d*$/);
export type Related = {
  key: string;
  title: string;
  status: string;
  owner: string;
  equipment?: string;
  changedAt?: string;
  change: boolean;
  rollback?: string;
  url: string;
};
export type ContextPorts = {
  graph: (cursor: string | null) => Promise<unknown>;
  read: (key: string) => Promise<Related>;
};
export class GraphRequestError extends Error {
  constructor(readonly status: number) {
    super("Teamwork Graph request failed");
  }
}
const page = z.object({
  data: z.object({
    jiraWorkItemHierarchy: z.object({
      edges: z
        .array(
          z
            .object({ node: z.object({ key: z.string().nullable() }) })
            .nullable(),
        )
        .nullable(),
      pageInfo: z.object({
        hasNextPage: z.boolean(),
        endCursor: z.string().nullable(),
      }),
    }),
  }),
  errors: z.array(z.object({ message: z.string().optional() })).optional(),
});
const graphErrors = page.pick({ errors: true });

class GraphResponseError extends Error {
  constructor(messages: (string | undefined)[]) {
    const message = messages.filter(Boolean).join(" ");
    super(
      /not permitted|not authori[sz]ed|forbidden|permission denied|access denied/i.test(
        message,
      )
        ? "GraphQL access denied"
        : /cannot query field|unknown argument|unknown type|operation name|validation/i.test(
              message,
            )
          ? "GraphQL query rejected"
          : "GraphQL operation failed",
    );
  }
}
// Viewer-filtered. A graph hit alone never grants access to a record.
export async function linked(p: ContextPorts, fallback: string[]) {
  const keys = new Set<string>();
  let cursor: string | null = null,
    partial = false,
    graph = true;
  try {
    for (let i = 0; i < 2; i++) {
      const response = await p.graph(cursor);
      const envelope = graphErrors.safeParse(response);
      if (envelope.success && envelope.data.errors?.length)
        throw new GraphResponseError(
          envelope.data.errors.map((error) => error.message),
        );
      const c: z.infer<typeof page>["data"]["jiraWorkItemHierarchy"] =
        page.parse(response).data.jiraWorkItemHierarchy;
      if (c.edges === null) partial = true;
      for (const edge of c.edges ?? []) {
        const key = issueKey.safeParse(edge?.node.key);
        if (key.success) keys.add(key.data);
        else partial = true;
      }
      if (!c.pageInfo.hasNextPage) break;
      if (!c.pageInfo.endCursor || c.pageInfo.endCursor === cursor || i === 1) {
        partial = true;
        break;
      }
      cursor = c.pageInfo.endCursor;
    }
  } catch (error) {
    partial = true;
    graph = false;
    console.warn(
      "Teamwork Graph fell back to Jira links",
      error instanceof GraphRequestError
        ? "HTTP " + error.status
        : error instanceof GraphResponseError
          ? error.message
          : error instanceof z.ZodError
            ? "Unexpected GraphQL response at " +
              (error.issues[0]?.path.join(".") || "root")
            : "Request unavailable",
    );
  }
  for (const key of fallback)
    if (issueKey.safeParse(key).success) keys.add(key);
  const items: Related[] = [];
  if (keys.size > 12) partial = true;
  const list = [...keys].slice(0, 12);
  for (let i = 0; i < list.length; i += 4) {
    const group = await Promise.allSettled(
      list.slice(i, i + 4).map((key) => p.read(key)),
    );
    for (const r of group)
      if (r.status === "fulfilled") items.push(r.value);
      else partial = true;
  }
  return { items, partial, graph };
}
export function hypotheses(items: Related[], device?: string, start?: number) {
  return items
    .filter((item) => item.change)
    .map((item) => {
      const at = item.changedAt ? Date.parse(item.changedAt) : NaN;
      const same = !!device && item.equipment === device;
      const known = Number.isFinite(at) && start !== undefined;
      const elapsed = known ? start! - at : NaN;
      const contradicted = elapsed < 0;
      const recent = elapsed >= 0 && elapsed <= 72 * 3600000;
      const timing = contradicted
        ? "Change occurred after the first symptom"
        : recent
          ? "Change within the previous 72 hours"
          : known
            ? "Outside the 72-hour review window"
            : "Timing unavailable";
      return {
        key: item.key,
        explanation: [
          same ? "Same equipment" : "Equipment match unverified",
          timing,
        ].join(" · "),
        classification: contradicted
          ? "Contradicted"
          : same && recent
            ? "Investigate"
            : "Insufficient evidence",
        order: contradicted ? 3 : same && recent ? 0 : same ? 1 : 2,
      };
    })
    .sort((a, b) => a.order - b.order || a.key.localeCompare(b.key));
}
export function escapeStorage(text: string) {
  return (
    "<p>" +
    text
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll("\n", "<br />") +
    "</p>"
  );
}
