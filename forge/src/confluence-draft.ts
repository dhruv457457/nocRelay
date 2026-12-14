import { randomUUID } from "node:crypto";
import api, { route } from "@forge/api";
import { z } from "zod";
import { escapeStorage } from "./context";

export const pageId = z.string().regex(/^\d{1,32}$/);
export type DraftLocation = {
  title: string;
  space: string;
  author: string;
  parent?: string;
};
export const draftUrl = (id: string) =>
  "/wiki/pages/viewpage.action?pageId=" + pageId.parse(id);
export function draftLocation(
  title: string,
  space: string,
  author: string,
  parent?: string,
): DraftLocation {
  return {
    title: title.slice(0, 190) + " · NR " + randomUUID(),
    space,
    author,
    ...(parent ? { parent } : {}),
  };
}
export class DraftRejected extends Error {}

export async function createDraft(location: DraftLocation, body: string) {
  const response = await api
    .asUser()
    .requestConfluence(route`/wiki/api/v2/pages`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        spaceId: location.space,
        status: "draft",
        title: location.title,
        ...(location.parent ? { parentId: location.parent } : {}),
        body: { representation: "storage", value: escapeStorage(body) },
      }),
    });
  if ([400, 401, 403, 404, 422].includes(response.status))
    throw new DraftRejected("Confluence rejected the draft");
  if (!response.ok) throw Error("Confluence draft outcome uncertain");
  const page = z
    .object({ id: pageId, status: z.literal("draft") })
    .parse(await response.json());
  return page.id;
}

export async function recoverDraft(location: DraftLocation, id: string) {
  const response = await api
    .asUser()
    .requestConfluence(
      route`/wiki/api/v2/pages/${pageId.parse(id)}?get-draft=true`,
    );
  if (!response.ok) throw Error("Cannot open the draft with your account");
  const page = z
    .object({
      id: pageId,
      status: z.enum(["draft", "current"]),
      title: z.string(),
      spaceId: pageId,
      authorId: z.string(),
      parentId: pageId.nullish(),
    })
    .parse(await response.json());
  if (
    page.id !== id ||
    page.title !== location.title ||
    page.spaceId !== location.space ||
    page.authorId !== location.author ||
    (location.parent !== undefined && page.parentId !== location.parent)
  ) {
    throw Error("This page does not match the original draft request");
  }
  return { id: page.id, publishedByUser: page.status === "current" };
}
