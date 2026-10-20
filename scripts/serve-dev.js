#!/usr/bin/env node
// Bundles scripts/dev-server.ts with esbuild and runs the result instead of using ts-node.
//
// src/libs/express.ts's getContent() resolves `dist/<widgetType>` via 5 literal `../`
// segments from its own __dirname. Unbundled, __dirname is per-source-file (src/libs) and
// that path overshoots the repo root, crashing /preview and its sibling routes. Bundling
// collapses every module's __dirname to the output file's directory, so the output file is
// placed 5 levels below the repo root (see outfile below).
const esbuild = require("esbuild")
const path = require("path")

const repoRoot = path.resolve(__dirname, "..")
// 5 directories below repoRoot, so getContent()'s `../../../../../dist` lands on repoRoot/dist.
const outfile = path.join(repoRoot, ".dev-server/service/src/functions/main/server.js")

async function main() {
  await esbuild.build({
    entryPoints: [path.join(repoRoot, "scripts/dev-server.ts")],
    outfile,
    bundle: true,
    platform: "node",
    target: "node20",
    sourcemap: "inline",
    logLevel: "info"
  })

  require(outfile)
}

main().catch(error => {
  console.error(error)
  process.exit(1)
})
