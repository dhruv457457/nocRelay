import { z } from "zod";

export const slackTimestamp = /^[1-9]\d{0,9}\.\d{6}$/;

export const collaborationLink = z
  .string()
  .trim()
  .max(600)
  .transform((input, ctx) => {
    let url: URL;
    try {
      url = new URL(input);
    } catch {
      ctx.addIssue({
        code: "custom",
        message: "Enter a Slack or Teams message link",
      });
      return z.NEVER;
    }
    if (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.port
    ) {
      if (
        /^[a-z0-9-]+\.slack\.com$/i.test(url.hostname) &&
        /^\/archives\/C[A-Z0-9]+\/p[1-9][0-9]{6,15}$/.test(url.pathname)
      ) {
        const channel = url.pathname.split("/")[2];
        const parents = url.searchParams.getAll("thread_ts");
        const channels = url.searchParams.getAll("cid");
        if (
          parents.length <= 1 &&
          channels.length <= 1 &&
          (!channels.length || channels[0] === channel) &&
          (!parents.length || slackTimestamp.test(parents[0]))
        ) {
          return {
            source: "Slack" as const,
            url:
              url.origin +
              url.pathname +
              (parents.length ? "?thread_ts=" + parents[0] : ""),
          };
        }
      }
      if (
        url.hostname === "teams.microsoft.com" &&
        /^\/l\/message\/(?:19%3A|19:)[a-z0-9_%@.:-]{10,200}\/[0-9]+$/i.test(
          url.pathname,
        )
      ) {
        const parent = url.searchParams.get("parentMessageId");
        return {
          source: "Microsoft Teams" as const,
          url:
            url.origin +
            url.pathname +
            (parent && /^\d+$/.test(parent)
              ? "?parentMessageId=" + parent
              : ""),
        };
      }
    }
    ctx.addIssue({
      code: "custom",
      message:
        "Choose a Slack channel message or Microsoft Teams channel message",
    });
    return z.NEVER;
  });
