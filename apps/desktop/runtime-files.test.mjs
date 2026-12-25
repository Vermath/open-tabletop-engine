import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, posix } from "node:path";
import { expect, it } from "vitest";
import runtimeFiles from "./runtime-files.mjs";

it("omits old workspace output from the desktop archive without deleting files or excluding live siblings", () => {
  const root = mkdtempSync(join(tmpdir(), "desktop-pack-"));
  try {
    for (const folder of ["apps/desktop", "apps/api", "packages/core"]) {
      for (const file of [
        "src/sub/main.ts", "dist/sub/main.js", "dist/sub/main.d.ts", "dist/old.json",
        "dist/sub/deleted.js", "dist/sub/deleted.d.ts", "dist/sub/[main].js", "dist/sub/mai{n,x}.js",
      ]) {
        const path = join(root, folder, file);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, file);
      }
    }
    const { files } = runtimeFiles({ projectDir: join(root, "apps/desktop") });
    const excluded = (path) => files.some((pattern) => pattern.startsWith("!") && posix.matchesGlob(path, pattern.slice(1)));
    for (const prefix of ["", "node_modules/@open-tabletop/api/", "node_modules/@open-tabletop/core/"]) {
      expect(excluded(prefix + "dist/sub/main.js")).toBe(false);
      expect(excluded(prefix + "dist/sub/main.d.ts")).toBe(false);
      expect(excluded(prefix + "dist/sub/deleted.js")).toBe(true);
      expect(excluded(prefix + "dist/sub/deleted.d.ts")).toBe(true);
      expect(excluded(prefix + "dist/sub/[main].js")).toBe(true);
      expect(excluded(prefix + "dist/sub/mai{n,x}.js")).toBe(true);
      expect(excluded(prefix + "dist/old.json")).toBe(true);
    }
    expect(readFileSync(join(root, "apps/api/dist/sub/deleted.js"), "utf8")).toBe("dist/sub/deleted.js");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
