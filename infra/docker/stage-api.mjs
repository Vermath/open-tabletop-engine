// Add first-party runtime output to the clean, production-only workspace.
// Keep the pnpm links from that install intact. Never copy build node_modules.
import { copyFileSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";

const build = resolve(import.meta.dirname, "../..");
const packages = readdirSync("packages", { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => join("packages", entry.name));

for (const folder of ["apps/api", ...packages]) {
  const from = join(build, folder);
  const dist = join(folder, "dist");
  // Never merge with an existing build, including output from a removed source file.
  mkdirSync(dist);
  for (const file of readdirSync(from)) {
    if (file === "LICENSE" || file.endsWith("NOTICE.md")) {
      copyFileSync(join(from, file), join(folder, file));
    }
  }
  // Include CLI entry points and process helpers as well as static imports.
  for (const file of readdirSync(join(from, "src"), { recursive: true })) {
    if (!file.endsWith(".ts") || file.endsWith(".d.ts") || /\.(test|spec)\.ts$/.test(file)) continue;
    if (file.startsWith("fixtures" + sep) || file.startsWith("test-") || file === "vitest.setup.ts") continue;
    for (const extension of [".js", ".d.ts"]) {
      const target = join(dist, file.slice(0, -3) + extension);
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(join(build, target), target);
    }
  }
}
