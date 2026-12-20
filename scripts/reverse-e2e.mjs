import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { stripVTControlCharacters } from "node:util";

const cli = fileURLToPath(import.meta.resolve("@playwright/test/cli"));
const args = process.argv.slice(2);
if (args[0] === "--") args.shift();

function playwright(options, batch = "", stdout = "inherit") {
  const result = spawnSync(process.execPath, [cli, "test", ...options, "--workers=1"], {
    env: { ...process.env, OTTE_E2E_REVERSE_BATCH: batch },
    stdio: ["inherit", stdout, "inherit"],
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exitCode = result.status ?? 1;
}

// Use Playwright's own discovery, including the shared suite's exclusions.
// A --list entry identifies the project, original file, line, column and
// complete title path. Playwright's opaque hashes include the wrapper name.
function inventory(directory, batch) {
  const path = join(directory, "listing.txt");
  const stdout = openSync(path, "w");
  try {
    playwright(["--list", "--reporter=list"], batch, stdout);
  } finally {
    closeSync(stdout);
  }
  const listing = stripVTControlCharacters(readFileSync(path, "utf8"));
  if (process.exitCode) return console.error(listing);
  const groups = [];
  for (const [row, file] of listing.matchAll(/^  \[.+?\] › (.+?):\d+:\d+ › .+$/gm)) {
    if (groups.at(-1)?.[0] !== file) groups.push([file, []]);
    groups.at(-1)[1].push(row);
  }
  const rows = groups.flatMap(([, tests]) => tests);
  const total = listing.match(/^Total: (\d+) tests? in (\d+) files?\s*$/m);
  assert.ok(total && groups.length > 0, "Could not read the Playwright test list.");
  assert.equal(groups.length, Number(total[2]), "Incomplete or split spec inventory");
  assert.equal(rows.length, Number(total[1]), "Incomplete test inventory");
  assert.equal(new Set(rows).size, rows.length, "Duplicate test in inventory");
  return groups;
}

function main() {
  const output = join("tests", "e2e", "output");
  mkdirSync(output, { recursive: true });
  const directory = mkdtempSync(join(output, "reverse-"));
  const batch = basename(directory);
  try {
    const forward = inventory(directory);
    if (!forward) return;
    const reversed = forward.reverse();
    // CLI file filters only select tests. One import per numbered file keeps
    // file-scoped hooks separate, with a single runner and shared servers.
    for (const [i, [file]] of reversed.entries()) {
      const entry = join(directory, `${String(i).padStart(6, "0")}.ordered.mjs`);
      writeFileSync(entry, `import ${JSON.stringify("../../" + file.replaceAll("\\", "/"))};\n`);
    }
    if (!args.includes("--list")) return playwright(args, batch);
    assert.equal(args.length, 1, "Use --list alone to compare the complete suite.");
    const actual = inventory(directory, batch);
    if (!actual) return;
    assert.deepEqual(actual, reversed);
    const rows = actual.flatMap(([, tests]) => tests);
    console.log(rows.join("\n"));
    console.log(`Verified ${rows.length} tests in ${actual.length} files in reverse file order.`);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

main();
