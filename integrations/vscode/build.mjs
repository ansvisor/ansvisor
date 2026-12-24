// Bundles the extension into dist/extension.js: the VS Code glue, Site
// Audit's rules (from the server's source, through packages/audit, so there
// is no copy to keep in sync), Cheerio and the Markdown parser. Uses the
// server's locked esbuild, as packages/audit does: run `npm ci` in server/
// and in this folder first.
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import {
  copyFile,
  mkdir,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { resolve } from "node:path";

const require = createRequire(
  new URL("../../server/package.json", import.meta.url),
);
const { build } = require("esbuild");
const root = fileURLToPath(new URL(".", import.meta.url));

await rm(resolve(root, "dist"), { recursive: true, force: true });
await mkdir(resolve(root, "dist"));
const { metafile } = await build({
  absWorkingDir: root,
  entryPoints: ["src/extension.mjs"],
  bundle: true,
  format: "cjs",
  platform: "node",
  target: "node20",
  external: ["vscode"],
  outfile: "dist/extension.js",
  minify: true,
  legalComments: "none",
  metafile: true,
  logLevel: "warning",
});
await copyFile(resolve(root, "../../LICENSE"), resolve(root, "dist/LICENSE"));

// The licences of the packages the bundle actually holds.
const packages = new Set();
for (const path of Object.keys(metafile.inputs)) {
  const match = path.match(/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//);
  if (match) packages.add(match[1]);
}
const notices = [];
for (const path of [...packages].sort()) {
  const dir = resolve(root, path);
  const { name, version } = JSON.parse(
    await readFile(resolve(dir, "package.json"), "utf8"),
  );
  // boolbase 1.0.0 omits its upstream LICENSE from the npm tarball.
  const license =
    name === "boolbase" && version === "1.0.0"
      ? resolve(root, "../../packages/audit/boolbase.LICENSE")
      : resolve(
          dir,
          (await readdir(dir)).find((file) =>
            /^licen[cs]e(\.(md|txt))?$/i.test(file),
          ),
        );
  notices.push(name + " " + version + "\n" + (await readFile(license, "utf8")));
}
await writeFile(resolve(root, "dist/NOTICES.txt"), notices.join("\n"));
console.log("Built dist/extension.js");
