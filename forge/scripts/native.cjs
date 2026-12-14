// Use the locked CLI's own native resource compiler without registering or uploading an app.
const path = require("node:path");
const { createRequire } = require("node:module");
const cli = createRequire(require.resolve("@forge/cli/package.json"));
const { getNativeUiBuildConfig } = cli("@forge/bundler");
const webpack = cli("webpack");
const config = getNativeUiBuildConfig(
  ["panel", "settings"].map((name) => ({
    name,
    path: "src/" + name + ".tsx",
    isMultiEntry: true,
  })),
);
config.output.path = path.resolve("dist/native");
webpack(config, (err, stats) => {
  if (err) throw err;
  console.log(
    stats.toString({ all: false, assets: true, errors: true, warnings: true }),
  );
  if (stats.hasErrors()) process.exitCode = 1;
});
