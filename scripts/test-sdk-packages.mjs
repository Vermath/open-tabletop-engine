import assert from "node:assert/strict";
import { execFileSync, execSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { pnpmCommand } from "./pnpm-command.mjs";

const root = process.cwd();
const compiler = join(root, "node_modules/typescript/bin/tsc");
const sdks = ["api-contracts", "api-client", "system-sdk"];
const all = [...sdks, "core", "plugin-sdk"];
const notices = {
  "api-contracts": ["TYPE_CONTRACT_NOTICE.md"],
  "system-sdk": ["CONTENT_NOTICE.md"],
  core: ["README.md"],
  "plugin-sdk": ["README.md"],
};
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
// Module resolution canonicalizes symlinked temporary directories on macOS.
const temp = mkdtempSync(join(realpathSync(tmpdir()), "otte-sdk-"));

try {
  // Run each real prepack hook in dependency order, including on a clean checkout.
  assert(process.env.npm_execpath, "Run this check with pnpm sdk:check");
  for (const name of all) {
    execFileSync(...pnpmCommand(process.env.npm_execpath, "pack", "--out", join(temp, name + ".tgz")), {
      cwd: join(root, "packages", name),
      stdio: ["ignore", "ignore", "inherit"],
    });
  }
  checkConsumer("independent", sdks);
  checkConsumer("with-core", all);
  const author = checkConsumer("plugin-author", ["plugin-sdk"]);
  for (const file of ["command-consumer.ts", "tsconfig.json"]) {
    copyFileSync(join(root, "packages/plugin-sdk/examples", file), join(author, file));
  }
  execFileSync(process.execPath, [compiler, "-p", "tsconfig.json"], { cwd: author, stdio: "inherit" });
} finally {
  rmSync(temp, { recursive: true, force: true });
}

function checkConsumer(label, names) {
  const cwd = join(temp, label);
  mkdirSync(cwd);
  const dependencies = Object.fromEntries(names.map((name) => ["@open-tabletop/" + name, "file:../" + name + ".tgz"]));
  writeFileSync(join(cwd, "package.json"), JSON.stringify({ private: true, type: "module", dependencies }));
  // No inherited pnpm overrides, registry credentials or warm npm cache.
  execSync("npm install --ignore-scripts --offline --no-package-lock --no-audit --no-fund --no-update-notifier", {
    cwd,
    env: {
      PATH: process.env.PATH,
      SystemRoot: process.env.SystemRoot,
      HOME: cwd,
      npm_config_cache: join(cwd, ".cache"),
    },
    stdio: "inherit",
  });
  const resolve = createRequire(join(cwd, "package.json")).resolve;
  if (!names.includes("core")) assert.throws(() => resolve("@open-tabletop/core"), { code: "MODULE_NOT_FOUND" });

  const installed = join(cwd, "node_modules", "@open-tabletop");
  assert.deepEqual(readdirSync(installed).sort(), [...names].sort());
  const imports = new Set(Object.keys(dependencies));
  for (const name of names) {
    const pkg = join(installed, name);
    const manifest = readJson(join(pkg, "package.json"));
    const source = join(root, "packages", name);
    const original = readJson(join(source, "package.json"));
    assert.equal(manifest.name, "@open-tabletop/" + name);
    assert.equal(manifest.version, original.version);
    assert.deepEqual(manifest.exports, original.exports);
    assert.equal(manifest.private, true);
    assert.equal(manifest.license, name === "core" ? "AGPL-3.0-only" : "MIT");
    if (name === "system-sdk") {
      assert.equal(manifest.contentLicense, "CC-BY-4.0");
      assert.equal(manifest.contentNotice, "CONTENT_NOTICE.md");
    }
    const docs = ["LICENSE", ...(notices[name] ?? [])];
    for (const file of docs) assert.deepEqual(readFileSync(join(pkg, file)), readFileSync(join(source, file)));

    // Derive expected JS/declaration pairs from production sources. This catches
    // stale output and compiled fixtures even if they are never imported.
    const files = readdirSync(join(source, "src"), { recursive: true })
      .filter((file) => file.endsWith(".ts") && !/(\.(test|spec|d)|test-fixtures)\.ts$/.test(file))
      .flatMap((file) => [file.replace(/\.ts$/, ".js"), file.replace(/\.ts$/, ".d.ts")]);
    // A clean build alone cannot expose broad globs that ship old dist files.
    const publishFiles = [...docs, ...files.map((file) => "dist/" + file.split(sep).join("/"))];
    assert.deepEqual(original.files.toSorted(), publishFiles.sort(), name + " package allowlist");
    const contents = readdirSync(pkg, { recursive: true, withFileTypes: true })
      .filter((file) => !file.isDirectory())
      .map((file) => relative(pkg, join(file.parentPath, file.name)));
    assert.deepEqual(contents.sort(), [...docs, "package.json", ...files.map((file) => join("dist", file))].sort(), name);

    for (const entry of Object.keys(manifest.exports ?? {})) {
      if (!entry.includes("*")) imports.add(manifest.name + entry.slice(1));
    }
    if (name === "api-contracts") {
      assert.equal(manifest.exports["./*"], "./*");
      for (const file of files.filter((file) => file.endsWith(".js"))) {
        imports.add(manifest.name + "/dist/" + file.split(sep).join("/"));
      }
    }
  }
  for (const entry of imports) assert(resolve(entry).startsWith(installed + sep), entry);
  const usage = [...imports].map((entry, i) => "import * as m" + i + " from " + JSON.stringify(entry) + "; void m" + i + ";");
  writeFileSync(join(cwd, "use.mts"), usage.join("\n"));
  execFileSync(process.execPath, ["use.mts"], { cwd, stdio: "inherit" });
  execFileSync(process.execPath, [
    compiler, "--noEmit", "--strict", "--target", "ES2022", "--module", "NodeNext", "--skipLibCheck", "false", "use.mts",
  ], { cwd, stdio: "inherit" });
  console.log(label + " consumer passed " + imports.size + " runtime and strict TypeScript imports.");
  return cwd;
}
