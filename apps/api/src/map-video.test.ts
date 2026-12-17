import { readFileSync } from "node:fs";
import { open } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { inspectMapVideo } from "./map-video.js";

const source = (extension: "webm" | "mp4") => new URL(`../../../tests/e2e/fixtures/river.${extension}`, import.meta.url);
const metadata = { width: 256, height: 144, durationMs: 2000 };

describe("bounded map video inspection", () => {
  for (const type of ["webm", "mp4"] as const) {
    it(`inspects ${type} upload bytes and the same track in an archive staging file`, async () => {
      const fixture = source(type);
      const body = readFileSync(fixture);
      expect(await inspectMapVideo(body, `video/${type}`)).toEqual(metadata);
      const file = await open(fixture, "r");
      try { expect(await inspectMapVideo(file, `video/${type}`)).toEqual(metadata); }
      finally { await file.close(); }
      expect(await inspectMapVideo(body, type === "mp4" ? "video/webm" : "video/mp4")).toBeUndefined();
      for (const length of [0, 1, 4, 8, 64, Math.floor(body.length / 2), body.length - 1]) {
        expect(await inspectMapVideo(body.subarray(0, length), `video/${type}`)).toBeUndefined();
      }
    });
  }

  it("rejects a bad track, oversize dimensions, invalid duration and impossible container lengths", async () => {
    const mp4 = readFileSync(source("mp4"));
    const webm = readFileSync(source("webm"));
    const mutated = (body: Buffer, key: string | Buffer, change: (copy: Buffer, index: number) => void) => {
      const copy = Buffer.from(body);
      const offset = copy.indexOf(key);
      expect(offset).toBeGreaterThanOrEqual(0);
      change(copy, offset);
      return copy;
    };
    for (const input of [
      mutated(mp4, "hdlr", (bytes, i) => bytes.write("soun", i + 12)),
      mutated(mp4, "stsd", (bytes, i) => bytes.writeUInt16BE(5000, i + 44)),
      mutated(mp4, "mvhd", (bytes, i) => bytes.writeUInt32BE(999_999_999, i + 20)),
      mutated(mp4, "moov", (bytes, i) => bytes.writeUInt32BE(2, i - 4)),
      mutated(mp4, "mdat", (bytes, i) => bytes.write("free", i)),
    ]) expect(await inspectMapVideo(input, "video/mp4")).toBeUndefined();
    for (const input of [
      mutated(webm, "V_VP9", (bytes, i) => bytes.write("A_OPU", i)),
      mutated(webm, "webm", (bytes, i) => bytes.write("abcd", i)),
      mutated(webm, Buffer.from([0x44, 0x89, 0x88]), (bytes, i) => bytes.writeDoubleBE(Infinity, i + 3)),
      mutated(webm, Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), (bytes, i) => bytes.writeUInt8(0, i + 4)),
      mutated(webm, Buffer.from([0x1f, 0x43, 0xb6, 0x75]), (bytes, i) => bytes.writeUInt8(0, i + 4)),
    ]) expect(await inspectMapVideo(input, "video/webm")).toBeUndefined();
  });
});
