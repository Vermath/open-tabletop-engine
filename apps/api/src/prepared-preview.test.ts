import { createTimestamped } from "@open-tabletop/core";
import { expect, it } from "vitest";
import { createPreparedPreviewReader } from "./prepared-preview.js";
import { MemoryStateStore } from "./store.js";

const request = { key: "preview-key", path: "/api/v1/actors/example/concentration/end", userId: "owner" };
const headers = { "x-user-id": request.userId };
const readPreview = createPreparedPreviewReader((_store, incoming, userId) => (incoming["x-user-id"] === userId ? "active" : undefined));

function previewRecord() {
  return createTimestamped("idem", {
    ...request,
    method: "POST",
    requestHash: "request",
    authorizationHash: "active",
    statusCode: 200,
    responseBody: JSON.stringify({ status: "ready", preparation: { amount: 4 } }),
  });
}

it("resolves a reviewed POST only for the same user, path, method, key and current authority", () => {
  const store = new MemoryStateStore();
  const preview = previewRecord();
  const unavailable = { reason: "unavailable or expired" };
  const lookup = () => readPreview(store, headers, request);
  expect(lookup()).toEqual(unavailable);
  for (const overrides of [
    { userId: "another-user" },
    { path: request.path + "/other" },
    { method: "PATCH" },
    { key: "another-preview" },
    { authorizationHash: "obsolete" },
  ]) {
    store.state.idempotencyRecords = [{ ...preview, ...overrides, responseBody: "invalid JSON" }];
    expect(lookup()).toEqual(unavailable);
  }
  store.state.idempotencyRecords = [preview];
  expect(readPreview(store, {}, request)).toEqual(unavailable);
  expect(lookup()).toEqual({ value: { status: "ready", preparation: { amount: 4 } } });
  preview.responseBody = "invalid JSON";
  expect(lookup()).toEqual({ reason: "invalid" });
});
