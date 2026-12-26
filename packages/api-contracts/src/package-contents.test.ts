import { readFileSync, readdirSync } from "node:fs";
import { expect, it } from "vitest";

it("ships each contract module and its declaration in the packaged client dependencies", () => {
  const source = new URL("./", import.meta.url);
  const manifest: { files: string[] } = JSON.parse(readFileSync(new URL("../package.json", source), "utf8"));
  const files = new Set(manifest.files);
  const expected = readdirSync(source)
    .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts") && !name.endsWith(".d.ts"))
    .flatMap((name) => [".js", ".d.ts"].map((ext) => "dist/" + name.slice(0, -3) + ext));
  expect(expected.filter((file) => !files.has(file))).toEqual([]);
});

