#!/usr/bin/env node
/**
 * Load every built entry point the way a CommonJS and an ESM consumer do, with
 * no experimental Node flags.
 *
 * `@opensea/sdk` ships CommonJS entry points (`"type": "commonjs"`) that
 * require ESM-only dependencies such as `@noble/hashes`. Vitest transforms
 * modules and does not catch a runtime `ERR_REQUIRE_ESM` on the minimum
 * declared Node version; running `require()` and `import()` directly against
 * the built exports does.
 *
 * Reads `package.json#exports` dynamically so new subpaths are covered without
 * editing this file. Works in both the monorepo and the flat mirror layout.
 * Run after `pnpm --filter @opensea/sdk build`.
 */

import { spawnSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const TAG = "[check-consumer-imports]"
const pkgDir = join(dirname(fileURLToPath(import.meta.url)), "..")
const pkg = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8"))

const entries = Object.entries(pkg.exports ?? {})
  .filter(([subpath]) => !subpath.includes("*"))
  .map(([subpath, entry]) => {
    const target = typeof entry === "string" ? entry : entry?.default
    return {
      specifier:
        subpath === "." ? pkg.name : `${pkg.name}/${subpath.replace(/^\.\//, "")}`,
      target: typeof target === "string" ? join(pkgDir, target) : null,
    }
  })
  .filter(e => e.target !== null)

if (entries.length === 0) {
  console.error(`${TAG} ${pkg.name} exports no runtime entry points`)
  process.exit(1)
}

const missing = entries.filter(e => !existsSync(e.target))
if (missing.length > 0) {
  for (const e of missing) console.error(`${TAG} ${e.target} not found`)
  console.error(`${TAG} build the package first (\`pnpm --filter ${pkg.name} build\`)`)
  process.exit(1)
}

let failed = false
for (const { specifier } of entries) {
  const checks = [
    {
      label: "cjs require",
      args: [
        "-e",
        `const mod = require(${JSON.stringify(specifier)}); if (!mod || Object.keys(mod).length === 0) throw new Error("empty exports");`,
      ],
    },
    {
      label: "esm import",
      args: [
        "--input-type=module",
        "-e",
        `const mod = await import(${JSON.stringify(specifier)}); if (!mod || Object.keys(mod).length === 0) throw new Error("empty exports");`,
      ],
    },
  ]

  for (const { label, args } of checks) {
    const result = spawnSync(process.execPath, args, {
      cwd: pkgDir,
      encoding: "utf8",
    })
    if (result.status !== 0) {
      failed = true
      console.error(`${TAG} FAILED (${label}) for ${specifier} on Node ${process.versions.node}:`)
      if (result.stderr) console.error(result.stderr.trimEnd())
      if (result.stdout) console.error(result.stdout.trimEnd())
    }
  }
}

if (failed) {
  process.exit(1)
}

console.log(
  `${TAG} OK on Node ${process.versions.node}: ${entries.map(e => e.specifier).join(", ")} load via CJS require and ESM import`,
)
