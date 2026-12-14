async function check(input) {
  if (!input)
    throw Error(
      "Usage: node scripts/check-network-host.cjs <approved HTTPS base URL>",
    );
  const url = new URL(input);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw Error("Use an HTTPS base URL without credentials, query or fragment");
  }
  const base = url.href.replace(/\/+$/, "");
  const request = (path, options = {}) =>
    fetch(base + path, {
      ...options,
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
  const health = await request("/health");
  if (!health.ok) throw Error("Health check returned HTTP " + health.status);
  const info = await health.json();
  if (info?.service !== "nocrelay-network" || info.api !== "v1") {
    throw Error("Unexpected service or API version");
  }
  const rejected = await request("/v1/correlate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  if (
    rejected.status !== 401 ||
    rejected.headers.get("www-authenticate") !== "Bearer"
  ) {
    throw Error(
      "Correlation endpoint did not reject a request without a Forge token",
    );
  }
  await rejected.body?.cancel();
  console.log(
    "HTTPS service and token requirement verified. Add this remote to the Forge manifest:",
  );
  console.log(
    "remotes:\n  - key: nocrelay-network\n    baseUrl: " +
      JSON.stringify(base) +
      "\n    operations: [compute]",
  );
}

check(process.argv[2]).catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
