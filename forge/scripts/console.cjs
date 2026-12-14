const fs = require("node:fs");
const path = require("node:path");
const esbuild = require("esbuild");

async function build() {
  const outdir = path.resolve("dist/console");
  const bundle = await esbuild.build({
    entryPoints: ["src/console/main.tsx"],
    outdir,
    entryNames: "main-[hash]",
    write: false,
    bundle: true,
    minify: true,
    target: ["es2022"],
    define: { "process.env.NODE_ENV": '"production"' },
  });
  const assets = new Map(
    bundle.outputFiles.map((file) => [path.extname(file.path), file]),
  );
  let html = fs.readFileSync("src/console/index.html", "utf8");
  fs.mkdirSync(outdir, { recursive: true });
  for (const extension of [".css", ".js"]) {
    const asset = assets.get(extension);
    if (!asset) throw Error("Console build is missing " + extension);
    fs.writeFileSync(asset.path, asset.contents);
    html = html.replace("./main" + extension, "./" + path.basename(asset.path));
  }
  fs.writeFileSync(path.join(outdir, "index.html"), html);
  const currentFiles = new Set(
    bundle.outputFiles.map((file) => path.basename(file.path)),
  );
  for (const file of fs.readdirSync(outdir, { withFileTypes: true })) {
    if (
      file.isFile() &&
      /^main(?:-[A-Z0-9]+)?\.(css|js)$/.test(file.name) &&
      !currentFiles.has(file.name)
    )
      fs.unlinkSync(path.join(outdir, file.name));
  }
}

build().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
