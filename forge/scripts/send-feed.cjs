const { readFile } = require("node:fs/promises");
const { createHmac } = require("node:crypto");

async function main() {
  const [snapshot, ...extra] = process.argv.slice(2);
  const {
    NOCRELAY_FEED_URL: endpoint,
    NOCRELAY_FEED_PROJECT: project,
    NOCRELAY_FEED_KEY: key,
  } = process.env;
  if (
    !snapshot ||
    extra.length ||
    !endpoint ||
    !/^\d{1,18}$/.test(project ?? "") ||
    !/^[a-zA-Z0-9_-]{43}$/.test(key ?? "")
  ) {
    throw Error(
      "Set the project feed URL, ID and signing key. Supply the path to one correlated JSON snapshot.",
    );
  }
  const url = new URL(endpoint);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    !url.hostname.endsWith(".webtrigger.atlassian.app")
  ) {
    throw Error(
      "Use the Atlassian HTTPS web trigger shown in project settings.",
    );
  }
  const body = await readFile(snapshot, "utf8");
  if (Buffer.byteLength(body) > 160000)
    throw Error("Snapshot exceeds the feed size limit.");
  const time = String(Date.now());
  const signature = createHmac("sha256", Buffer.from(key, "base64url"))
    .update(project + "\n" + time + "\n")
    .update(body, "utf8")
    .digest("hex");
  const response = await fetch(url, {
    method: "POST",
    body,
    redirect: "error",
    signal: AbortSignal.timeout(15000),
    headers: {
      "content-type": "application/json",
      "x-nocrelay-project": project,
      "x-nocrelay-timestamp": time,
      "x-nocrelay-signature": signature,
    },
  });
  if (response.status !== 202)
    throw Error("Forge returned HTTP " + response.status + ".");
  console.log("Snapshot accepted.");
}
main().catch((error) => {
  console.error(
    error instanceof TypeError
      ? "Could not reach the configured Forge web trigger."
      : error.message,
  );
  process.exitCode = 1;
});
