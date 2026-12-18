import { readFileSync } from "node:fs";
import { posix } from "node:path";
import { expect, it } from "vitest";

it("ships runtime modules and declarations for all local core imports and re-exports", () => {
  const manifest: { main: string; types: string; files: string[] } =
    JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  const files = new Set(manifest.files);
  expect(files.has(manifest.types)).toBe(true);
  // Check source imports so this also works in a clean checkout before tsc runs.
  const modules = new Set([manifest.main]);
  for (const entry of modules) {
    const source = new URL("../" + entry.replace(/^dist\//, "src/").replace(/\.js$/, ".ts"), import.meta.url);
    const text = readFileSync(source, "utf8");
    for (const match of text.matchAll(/\b(?:from\s*|import\s*\(?\s*)["'](\.{1,2}\/[^"']+\.js)["']/g)) {
      modules.add(posix.join(posix.dirname(entry), match[1]!));
    }
  }
  const required = [...modules].flatMap((entry) => [entry, entry.replace(/\.js$/, ".d.ts")]);
  expect(required.filter((entry) => !files.has(entry))).toEqual([]);
  expect([...files].filter((entry) => entry.includes(".test."))).toEqual([]);
});
