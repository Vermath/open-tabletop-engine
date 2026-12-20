import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { tsImport } from "tsx/esm/api";

async function start() {
  // Use the launcher's own checks even on a clean checkout with no dist yet.
  const { localTableDirectory, localTableHelp, checkTableLocation } =
    await tsImport("../apps/desktop/src/local-profile.ts", import.meta.url);
  const root = localTableDirectory(process.argv.slice(2));
  if (!root) return console.log(localTableHelp);
  await checkTableLocation(root, fileURLToPath(new URL("../apps/web/.table-dist/", import.meta.url)));

  const pnpm = process.env.npm_execpath;
  if (!pnpm) throw new Error("Start the table with pnpm table.");
  // npm_execpath is a JS entry point for Corepack, a binary for standalone pnpm.
  const [command, ...prefix] = /\.[cm]?js$/i.test(pnpm) ? [process.execPath, pnpm] : [pnpm];
  const build = spawnSync(command, [...prefix, "run", "table:build"], { stdio: "inherit" });
  if (build.error) throw build.error;
  if (build.status !== 0) {
    process.exitCode = build.status ?? 1;
    return;
  }
  await import("../apps/desktop/dist/local-table.js");
}

start().catch(error => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
