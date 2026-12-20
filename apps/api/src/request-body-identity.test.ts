import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { matchesStoredBody, requestBodyHash } from "./request-body-identity.js";
import { hashStableJson, stableJson } from "./stable-json.js";

describe("durable body identity", () => {
  it("keeps the previous JSON ordering, object omissions and positional nulls", () => {
    const value = { z: { 3: "three", 20: "twenty" }, b: [undefined, Symbol(), NaN, null, { z: undefined, a: 1 }], a: false, f: () => 1 };
    const expected = '{"a":false,"b":[null,null,null,null,{"a":1}],"z":{"20":"twenty","3":"three"}}';
    expect(stableJson(value)).toBe(expected);
    expect(requestBodyHash(value)).toBe(createHash("sha256").update(expected).digest("hex"));
    expect(requestBodyHash(JSON.parse(expected))).toBe(hashStableJson(value));
  });

  it("uses just the raw bytes of a view and distinguishes a JSON object with numeric keys", () => {
    const bytes = Buffer.from([0, 255, 2, 1]).subarray(1, 3);
    const current = requestBodyHash(bytes);
    expect(current).toBe("bytes:sha256:" + createHash("sha256").update(Buffer.from([255, 2])).digest("hex"));
    expect(requestBodyHash({ 0: 255, 1: 2 })).not.toBe(current);
    expect(matchesStoredBody(current, current, bytes)).toBe(true);
    const changed = Buffer.from([255, 3]);
    expect(matchesStoredBody(current, requestBodyHash(changed), changed)).toBe(false);
  });

  it("recognizes pre-upgrade upload retries across decimal boundaries and multiple digest chunks", () => {
    for (const length of [0, 1, 2, 9, 10, 11, 20, 99, 100, 101, 1_987, 27_001]) {
      const body = Buffer.alloc(length);
      for (let i = 0; i < body.length; i++) body[i] = (13 * i) % 256;
      const legacy = hashStableJson(body);
      expect(matchesStoredBody(legacy, requestBodyHash(body), body), "bytes: " + length).toBe(true);
      const changed = Buffer.concat([body, Buffer.from([42])]);
      expect(matchesStoredBody(legacy, requestBodyHash(changed), changed)).toBe(false);
    }
  });
});
