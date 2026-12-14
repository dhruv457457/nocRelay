import { createHash } from "node:crypto";
import api, { route } from "@forge/api";
import { kvs } from "@forge/kvs";
import { z } from "zod";
import {
  createDraft,
  DraftRejected,
  draftLocation,
  draftUrl,
  pageId,
  recoverDraft,
  type DraftLocation,
} from "./confluence-draft";
import { guideReview } from "./guide-review";

const input = z.object({
  proposal: z.string().regex(/^[a-f\d]{64}$/),
  action: z.enum(["preview", "create", "recover"]),
  revision: z
    .string()
    .regex(/^[a-f\d]{64}$/)
    .optional(),
  draftId: pageId.optional(),
});
type Claim = {
  status: "saving" | "uncertain" | "created";
  at: number;
  location: DraftLocation;
  id?: string;
};
type Metric = Awaited<
  ReturnType<typeof guideReview>
>["recommendations"][number];
const digest = (input: unknown) =>
  createHash("sha256").update(JSON.stringify(input)).digest("hex");
export function guideProposalKey(
  row: Pick<Metric, "page" | "version" | "step" | "equipment" | "skill">,
) {
  return digest([row.page, row.version, row.step, row.equipment, row.skill]);
}

export async function guideProposal(
  project: string,
  actor: string,
  raw: unknown,
) {
  const payload = input.parse(raw);
  if (!actor) throw Error("Sign in to Confluence");
  const key = "guide-proposal-" + project + "-" + payload.proposal;
  const claim = await kvs.get<Claim>(key);
  if (claim) {
    if (claim.location.author !== actor) return { status: "owned" as const };
    if (claim.status === "created" && claim.id)
      return { status: "created" as const, url: draftUrl(claim.id) };
    if (
      payload.action === "recover" &&
      payload.draftId &&
      (claim.status === "uncertain" || Date.now() - claim.at >= 90000)
    ) {
      const page = await recoverDraft(claim.location, payload.draftId);
      await kvs.set(key, { ...claim, status: "created", id: page.id });
      return { status: "created" as const, url: draftUrl(page.id) };
    }
    return {
      status: "uncertain" as const,
      title: claim.location.title,
      availableAt: claim.status === "saving" ? claim.at + 90000 : 0,
    };
  }
  if (payload.action === "recover") throw Error("No proposal to recover");
  const sample = await guideReview(project, actor);
  const row = sample.recommendations.find(
    (candidate) => guideProposalKey(candidate) === payload.proposal,
  );
  if (!row)
    throw Error("The evidence sample changed. Refresh guide improvement");
  const response = await api
    .asUser()
    .requestConfluence(route`/wiki/api/v2/pages/${row.page}`);
  if (!response.ok) throw Error("The approved guide is unavailable");
  const guide = z
    .object({
      spaceId: pageId,
      title: z.string().min(1),
      status: z.literal("current"),
      version: z.object({ number: z.number().int() }),
    })
    .parse(await response.json());
  if (guide.version.number !== row.version)
    throw Error("The approved guide changed. Review its latest version");
  const body = [
    "Proposed change for " + guide.title,
    "Approved guide " +
      row.page +
      " · version " +
      row.version +
      " · step " +
      row.step,
    "Equipment " + row.equipment + " · skill " + row.skill,
    `${row.assessed} visible incidents assessed · ${row.failures} failed · ${row.skipped} skipped · ${row.blocked} blocked`,
    "Evidence to review " + row.cases.join(", "),
    ...(sample.partial
      ? ["This sample excludes some incidents or records."]
      : []),
    "Proposed revision",
    ...(row.blocked >= 2
      ? [
          "List the prerequisites and access an analyst needs before attempting this step.",
        ]
      : []),
    ...(row.failures >= 2
      ? [
          "Document the expected successful result and where to record its evidence.",
        ]
      : []),
    ...(row.skipped >= 2
      ? ["Explain when to skip this step and what check to perform instead."]
      : []),
    "The guide owner should verify the examples and edit this proposal before applying any changes to the approved guide.",
  ].join("\n");
  const revision = digest([guide.spaceId, row.page, row.version, body]);
  if (payload.action === "preview")
    return { status: "review" as const, body, revision };
  if (payload.revision !== revision)
    throw Error("Review the current proposal before saving");
  const location = draftLocation(
    "Guide improvement proposal · v" + row.version + " · " + row.step,
    guide.spaceId,
    actor,
    row.page,
  );
  const pending: Claim = { status: "saving", at: Date.now(), location };
  await kvs.set(key, pending, { keyPolicy: "FAIL_IF_EXISTS" });
  try {
    const id = await createDraft(location, body);
    await kvs.set(key, { ...pending, status: "created", id });
    return { status: "created" as const, url: draftUrl(id) };
  } catch (error) {
    if (error instanceof DraftRejected) {
      await kvs.delete(key);
      return { status: "rejected" as const };
    }
    await kvs.set(key, { ...pending, status: "uncertain" });
    return {
      status: "uncertain" as const,
      title: location.title,
      availableAt: 0,
    };
  }
}
