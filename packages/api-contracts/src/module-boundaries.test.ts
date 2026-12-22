import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const directory = new URL("./", import.meta.url);
const lines = (name: string) => readFileSync(new URL(name, directory), "utf8").trimEnd().split(/\r?\n/).length;

describe("contract module boundaries", () => {
  it("keeps the entrypoint to assembly", () => {
    expect(lines("index.ts")).toBeLessThanOrEqual(600);
  });

  it.each(readdirSync(directory).filter((name) => /^(?:schemas|operations)[\w-]*\.ts$/.test(name)))(
    "keeps %s to one area and free of the entrypoint", (name) => {
      expect(lines(name)).toBeLessThanOrEqual(2_300);
      expect(readFileSync(new URL(name, directory), "utf8")).not.toContain('from "./index.js"');
    });
});
