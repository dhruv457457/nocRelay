const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const http = require("node:http");
const path = require("node:path");
const { performance } = require("node:perf_hooks");
const { build } = require("esbuild");
const { chromium } = require("playwright");
const media = {
  "/index.html": "text/html",
  "/main.js": "text/javascript",
  "/main.css": "text/css",
};
async function staleEvidence(browser, url) {
  const page = await browser.newPage({ colorScheme: "dark" });
  page.setDefaultTimeout(5000);
  try {
    await page.goto(url + "/index.html?expired=1");
    await page
      .getByText("Recheck Site-1, Site-2, Site-3, Site-4", { exact: true })
      .waitFor();
    await page.getByText(/4 checks expired · previously verified/).waitFor();
    await page.getByRole("button", { name: /^R7/ }).click();
    const panel = page.getByRole("region", { name: "Incident investigation" });
    await panel
      .getByText(/Previously verified .*Refresh the evidence/)
      .waitFor();
    assert.equal(await panel.getByText("Expired", { exact: true }).count(), 4);
    const verify = panel.getByRole("button", { name: "Verify recovery" });
    assert.equal(await verify.isEnabled(), false);
    assert.equal(
      await verify.evaluate(
        (element) => getComputedStyle(element).backgroundColor,
      ),
      "rgb(34, 39, 43)",
    );
    console.log(
      "Expired checks: past verification visible and new confirmation blocked.",
    );
  } finally {
    await page.close();
  }
}
async function trial(browser, url, viewport, colorScheme) {
  const page = await browser.newPage({ viewport, colorScheme });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error));
  try {
    const began = performance.now();
    await page.goto(url + "/index.html");
    const trigger = page
      .getByRole("button", { name: "R7", exact: false })
      .first();
    await trigger.waitFor();
    const initialMs = Math.round(performance.now() - began);
    assert.equal(
      await page.locator("html").getAttribute("data-test-theme"),
      colorScheme,
    );
    if (colorScheme === "dark")
      assert.equal(
        await page
          .locator("html")
          .evaluate((element) => getComputedStyle(element).backgroundColor),
        "rgb(29, 33, 37)",
      );
    await trigger.focus();
    await page.keyboard.press("Enter");
    const investigation = page.getByRole("region", {
      name: "Incident investigation",
    });
    await investigation
      .getByRole("heading", { name: "R7", exact: true })
      .waitFor();
    assert.equal(
      await page.evaluate(() => document.activeElement.textContent),
      "R7",
    );
    const verify = investigation.getByRole("button", {
      name: "Verify recovery",
    });
    await verify.waitFor();
    assert.equal(await verify.isEnabled(), false);
    await investigation
      .getByRole("combobox", { name: "Site", exact: true })
      .selectOption("Site-4");
    await investigation.getByLabel("Check reference").fill("Probe-4");
    await investigation
      .getByRole("button", { name: "Record restored" })
      .click();
    await investigation
      .getByText("4 of 4 sites meet recovery checks", { exact: true })
      .waitFor();
    await verify.click();
    await investigation.getByText("Verified", { exact: true }).waitFor();
    await investigation
      .getByRole("button", { name: "Reports", exact: true })
      .click();
    await investigation
      .getByText("Service has recovered.", { exact: true })
      .waitFor();
    await investigation.getByRole("button", { name: "Ask NOCRelay" }).click();
    assert.equal(
      await page.locator("html").getAttribute("data-rovo"),
      "nocrelay-assistant",
    );
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    assert.equal(overflow, false);
    assert.deepEqual(errors, []);
    console.log(
      `${viewport.width}px ${colorScheme}: keyboard focus, partial recovery, verification, report and Rovo entry point passed (fixture first content ${initialMs} ms)`,
    );
  } finally {
    await page.close();
  }
}
async function measure(browser, url) {
  const samples = 25;
  const timings = async (page) => {
    const started = performance.now();
    await page.goto(url + "/index.html", { waitUntil: "commit" });
    const card = page.getByRole("button", { name: /^R7/ });
    await card.waitFor();
    const initial = performance.now() - started;
    const opened = performance.now();
    await card.click();
    await page
      .getByRole("region", { name: "Incident investigation" })
      .getByRole("heading", { name: "R7", exact: true })
      .waitFor();
    return { initial, investigation: performance.now() - opened };
  };
  const report = (mode, runs) => {
    for (const [key, label] of [
      ["initial", "My shift card visible"],
      ["investigation", "open investigation"],
    ]) {
      const sorted = runs.map((run) => run[key]).sort((a, b) => a - b);
      const median = Math.round(sorted[Math.floor(sorted.length / 2)]);
      const p95 = Math.round(sorted[Math.ceil(sorted.length * 0.95) - 1]);
      console.log(
        `${mode} · ${label} · ${runs.length} runs · median ${median} ms · p95 ${p95} ms`,
      );
    }
  };
  const viewport = { width: 1280, height: 900 };
  const cold = [];
  for (let index = 0; index < samples; index++) {
    const page = await browser.newPage({ viewport });
    try {
      cold.push(await timings(page));
    } finally {
      await page.close();
    }
  }
  const warm = [];
  const page = await browser.newPage({ viewport });
  try {
    await timings(page);
    for (let index = 0; index < samples; index++)
      warm.push(await timings(page));
  } finally {
    await page.close();
  }
  console.log(
    "Local Chromium fixture · 1280 × 900 · cache disabled · no Jira or Forge network latency",
  );
  report("Fresh context", cold);
  report("Reused tab", warm);
}

async function run() {
  const bundle = await build({
    entryPoints: ["src/console/main.tsx"],
    bundle: true,
    write: false,
    outdir: "dist/browser-fixture",
    entryNames: "main",
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [
      {
        name: "forge-fixture",
        setup(ctx) {
          ctx.onResolve({ filter: /^@forge\/bridge$/ }, () => ({
            path: path.resolve("test/browser-bridge.mjs"),
          }));
        },
      },
    ],
  });
  const assets = new Map(
    bundle.outputFiles.map((file) => [
      "/" + path.basename(file.path),
      file.contents,
    ]),
  );
  assets.set("/index.html", await fs.readFile("src/console/index.html"));
  const server = http.createServer((request, response) => {
    const assetPath = new URL(request.url, "http://127.0.0.1").pathname;
    const asset = assets.get(assetPath);
    response.writeHead(asset ? 200 : 404, {
      "Content-Type": media[assetPath] ?? "text/plain",
      "Cache-Control": "no-store",
    });
    response.end(asset ?? "Not found");
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  try {
    const browser = await chromium.launch({
      channel:
        process.env.NOCRELAY_TEST_BROWSER ||
        (process.platform === "win32" ? "msedge" : undefined),
    });
    try {
      const url = "http://127.0.0.1:" + server.address().port;
      if (process.argv.includes("--measure")) {
        await measure(browser, url);
      } else {
        await trial(browser, url, { width: 1280, height: 900 }, "light");
        await trial(browser, url, { width: 390, height: 844 }, "dark");
        await staleEvidence(browser, url);
      }
    } finally {
      await browser.close();
    }
  } finally {
    server.close();
  }
}
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
