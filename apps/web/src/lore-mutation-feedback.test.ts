import { describe, expect, it, vi } from "vitest";
import { ApiError } from "./api.js";
import { loreMutationFeedback } from "./lore-mutation-feedback.js";
import { staleDraftPreservedMessage } from "./shared-mutation.js";

const stale = new ApiError("Stale revision", 409, { code: "stale_write" }, "");

describe("shared lore saves", () => {
  it("reports a confirmed write even when the follow-up refresh fails", async () => {
    const onStatus = vi.fn();
    const onRefreshSharedState = vi.fn().mockRejectedValue(new Error("offline"));
    const feedback = loreMutationFeedback({ onStatus, onRefreshSharedState });
    await expect(feedback.refreshAfterSave("Handout saved. Refresh to update the library.")).resolves.toBeUndefined();
    expect(onStatus).toHaveBeenCalledExactlyOnceWith("Handout saved. Refresh to update the library.");
    expect(onRefreshSharedState).toHaveBeenCalledOnce();
  });

  it("distinguishes a refreshed stale edit from an unavailable refresh and from an ordinary error", async () => {
    const onStatus = vi.fn();
    const onRefreshSharedState = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("offline"));
    const { handleMutationError } = loreMutationFeedback({ onStatus, onRefreshSharedState });
    await handleMutationError("Atlas edit failed", stale);
    expect(onStatus).toHaveBeenLastCalledWith(expect.stringContaining(staleDraftPreservedMessage));
    await handleMutationError("Atlas edit failed", stale);
    expect(onStatus).toHaveBeenLastCalledWith(expect.stringContaining("Your draft is preserved. Refresh to review it."));
    await handleMutationError("Atlas edit failed", new Error("Unavailable reference"));
    expect(onStatus).toHaveBeenLastCalledWith(expect.stringContaining("Unavailable reference"));
    expect(onRefreshSharedState).toHaveBeenCalledTimes(2);
  });

  it("does not follow a completed change into another workspace", async () => {
    let active = true;
    const onStatus = vi.fn();
    const onRefreshSharedState = vi.fn(async () => { active = false; });
    const feedback = loreMutationFeedback({ onStatus, onRefreshSharedState }, () => active);
    await feedback.handleMutationError("Handout save failed", stale);
    await feedback.refreshAfterSave("Handout saved.");
    await feedback.handleMutationError("Handout save failed", new Error("Private record"));
    expect(onRefreshSharedState).toHaveBeenCalledOnce();
    expect(onStatus).not.toHaveBeenCalled();
  });
});
