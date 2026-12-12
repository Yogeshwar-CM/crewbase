import { build } from "esbuild";
import { copyFileSync } from "node:fs";

await build({
  entryPoints: ["web/src/faces/site-entry.ts"],
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
  outfile: "site/faces.js",
  legalComments: "none",
});
copyFileSync("web/src/faces/faces.css", "site/faces.css");
console.log("site/faces.js + site/faces.css written");
