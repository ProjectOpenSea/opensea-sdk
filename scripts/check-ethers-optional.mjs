#!/usr/bin/env node
/**
 * Prove that ethers is optional: `@opensea/sdk/viem` works without it, and the root entry only
 * asks for it when an ethers-backed `OpenSeaSDK` is constructed.
 *
 * ethers is an optional peer dependency. This checks the built `lib/` three ways:
 *
 * 1. Runtime. Requires `@opensea/sdk/viem` in a child Node process where resolving `ethers` (or
 *    any `ethers/...` subpath) throws, the way it does when the package is absent, then constructs
 *    the SDK from viem clients. This covers the whole CommonJS require graph, including
 *    seaport-js's own build.
 * 2. Types. Walks the declaration files `lib/viem.d.ts` and `lib/index.d.ts` reach through relative
 *    imports and fails on any import of `ethers`, which a consumer without ethers could not
 *    resolve with `skipLibCheck: false`. The root entry describes the ethers values it accepts
 *    with structural types (src/provider/ethers-types.ts) for this reason.
 * 3. The root entry. It needs ethers only to construct `OpenSeaSDK`, so loading it for its other
 *    exports (auth, upload, types, as `@opensea/cli` does) must work without ethers, and
 *    constructing the ethers SDK must fail with an error that says to install it.
 *
 * Run after `pnpm --filter @opensea/sdk build`.
 */

import { spawnSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const TAG = "[check-ethers-optional]"
const pkgDir = join(dirname(fileURLToPath(import.meta.url)), "..")
const entry = join(pkgDir, "lib", "viem.js")
const rootEntry = join(pkgDir, "lib", "index.js")
const declarations = join(pkgDir, "lib", "viem.d.ts")
const rootDeclarations = join(pkgDir, "lib", "index.d.ts")

for (const file of [entry, rootEntry, declarations, rootDeclarations]) {
  if (!existsSync(file)) {
    console.error(`${TAG} ${file} not found; build the package first`)
    process.exit(1)
  }
}

let failed = false

// 1. Runtime: load the viem entry with ethers unresolvable.
const hideEthers = `
const Module = require("node:module")
const resolveFilename = Module._resolveFilename
Module._resolveFilename = function (request, ...rest) {
  if (request === "ethers" || request.startsWith("ethers/")) {
    const error = new Error("Cannot find module '" + request + "' (hidden by ${TAG})")
    error.code = "MODULE_NOT_FOUND"
    throw error
  }
  return resolveFilename.call(this, request, ...rest)
}
`
const runtimeCheck = `${hideEthers}
const { createPublicClient, http } = require("viem")
const { mainnet } = require("viem/chains")
const { OpenSeaSDK, Chain } = require(${JSON.stringify(entry)})
const sdk = new OpenSeaSDK(
  { publicClient: createPublicClient({ chain: mainnet, transport: http("http://127.0.0.1:1") }) },
  { chain: Chain.Mainnet },
)
if (!sdk.seaport) throw new Error("no seaport instance")
const loaded = Object.keys(require.cache).filter(path => /[\\\\/]node_modules[\\\\/]ethers[\\\\/]/.test(path))
if (loaded.length > 0) throw new Error("ethers was loaded: " + loaded[0])
`
const result = spawnSync(process.execPath, ["-e", runtimeCheck], {
  cwd: pkgDir,
  encoding: "utf8",
})
if (result.status !== 0) {
  failed = true
  console.error(`${TAG} FAILED: @opensea/sdk/viem needs ethers at runtime:`)
  if (result.stderr) console.error(result.stderr.trimEnd())
  if (result.stdout) console.error(result.stdout.trimEnd())
}

// 3. The root entry loads without ethers and only asks for it when constructing the SDK.
const rootCheck = `${hideEthers}
const root = require(${JSON.stringify(rootEntry)})
if (typeof root.createSiwxMessage !== "function") throw new Error("root entry is missing its helpers")
let message = ""
try {
  new root.OpenSeaSDK({ provider: { send: async () => "0x1" }, signTransaction() {}, sendTransaction: async () => ({}), getAddress: async () => "0x" })
} catch (error) {
  message = error.message
}
if (!message.includes("npm install ethers")) throw new Error("constructing the ethers SDK without ethers gave: " + message)
`
const rootResult = spawnSync(process.execPath, ["-e", rootCheck], {
  cwd: pkgDir,
  encoding: "utf8",
})
if (rootResult.status !== 0) {
  failed = true
  console.error(`${TAG} FAILED: the root entry without ethers:`)
  if (rootResult.stderr) console.error(rootResult.stderr.trimEnd())
  if (rootResult.stdout) console.error(rootResult.stdout.trimEnd())
}

// 2. Types: no declaration reachable from lib/viem.d.ts or lib/index.d.ts imports ethers.
const importPattern =
  /(?:import|export)\s[^"';]*?from\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g
const seen = new Set()
const queue = [declarations, rootDeclarations]
while (queue.length > 0) {
  const file = queue.pop()
  if (seen.has(file)) continue
  seen.add(file)
  // Comments are dropped first: JSDoc examples such as `import { ethers } from "ethers"` are
  // not imports.
  const source = readFileSync(file, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
  for (const match of source.matchAll(importPattern)) {
    const specifier = match[1] ?? match[2]
    if (specifier === "ethers" || specifier.startsWith("ethers/")) {
      failed = true
      console.error(
        `${TAG} FAILED: ${file.slice(pkgDir.length + 1)} imports "${specifier}"`,
      )
    } else if (specifier.startsWith(".")) {
      const base = resolve(dirname(file), specifier.replace(/\.js$/, ""))
      for (const candidate of [`${base}.d.ts`, join(base, "index.d.ts")]) {
        if (existsSync(candidate)) {
          queue.push(candidate)
          break
        }
      }
    }
  }
}

if (failed) {
  process.exit(1)
}
console.log(
  `${TAG} OK: @opensea/sdk/viem loads without ethers, the root entry loads without it too, and none of the ${seen.size} declaration files either entry reaches imports it`,
)
