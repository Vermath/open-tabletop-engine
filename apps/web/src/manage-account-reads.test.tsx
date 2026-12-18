import { setImmediate } from "node:timers/promises";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiGet, loadMfaStatus, type MfaInfo } from "./api.js";
import { createBlankCanvasDemoSnapshot } from "./blank-canvas-demo.js";
import { CharacterTransferPanel } from "./character-transfer-panel.js";
import { SessionCredentialCommitQueue } from "./session-credential-commit.js";
import { useAccountSettings } from "./use-account-settings.js";
import { useWorkspaceRequests } from "./use-workspace-requests.js";

// Exercise the real request registry and effect cleanups without a browser.
const hooks = vi.hoisted(() => ({
  cursor: 0, values: [] as unknown[],
  effects: new Map<number, { deps: unknown[]; cleanup?: () => void }>()
}));
vi.mock("react", async () => ({
  ...await vi.importActual<typeof import("react")>("react"),
  useMemo: (create: () => unknown) => create(),
  useRef: (initial: unknown) => hooks.values[hooks.cursor++] ??= { current: initial },
  useState: (initial: unknown) => {
    const index = hooks.cursor++;
    if (!(index in hooks.values)) hooks.values[index] = initial;
    return [hooks.values[index], (next: unknown) => {
      hooks.values[index] = typeof next === "function" ? next(hooks.values[index]) : next;
    }];
  },
  useEffect: (run: () => void | (() => void), deps: unknown[]) => {
    const index = hooks.cursor++;
    const previous = hooks.effects.get(index);
    if (previous && deps.every((value, i) => Object.is(value, previous.deps[i]))) return;
    previous?.cleanup?.();
    hooks.effects.set(index, { deps, cleanup: run() || undefined });
  },
}));
vi.mock("./api.js", async () => ({
  ...await vi.importActual<typeof import("./api.js")>("./api.js"),
  apiGet: vi.fn(), loadMfaStatus: vi.fn(),
}));

beforeEach(() => {
  hooks.values = [];
  vi.stubGlobal("window", new EventTarget());
});
afterEach(() => {
  for (const effect of hooks.effects.values()) effect.cleanup?.();
  hooks.effects.clear();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

const enabled = { totpEnabled: true, totpPending: false, recoveryCodeCount: 5 };
function renderAccount(open: boolean, epoch = 1, demo = false) {
  hooks.cursor = 0;
  const snapshot = createBlankCanvasDemoSnapshot();
  const { userId, campaignId } = snapshot.members[0]!;
  const refresh = async () => snapshot;
  const requests = useWorkspaceRequests({ current: { userId, campaignId, sceneId: "" } }, { current: snapshot }, refresh);
  const settings = useAccountSettings({
    credentials: {
      sessionToken: "active", sessionTransportEpoch: epoch,
      sessionCredentialCommitQueueRef: { current: new SessionCredentialCommitQueue() }, commitDeferredCredential: async () => false,
    },
    accountOpen: open, authRequired: false, blankCanvasDemoOpen: demo, campaignId, sceneId: "", requests,
    snapshot, refresh, setSnapshot: vi.fn(), setStatus: vi.fn(), selectWorkspaceContext: vi.fn(),
    blockCampaignSetupNavigation: () => false, blockUnsavedSceneDraft: () => false, cancelInviteAcceptance: vi.fn(),
  });
  return renderToStaticMarkup(settings.renderAccountSettings({ currentUserId: userId, activeOrganizationId: "", submitLogout: vi.fn() }));
}

describe("Manage account reads", () => {
  it("reads MFA only while the signed-in account is open and ignores a late reply after reopening", async () => {
    renderAccount(false);
    renderAccount(true, 1, true);
    expect(loadMfaStatus).not.toHaveBeenCalled();
    let release!: (info: MfaInfo) => void;
    vi.mocked(loadMfaStatus).mockReturnValueOnce(new Promise(resolve => { release = resolve; })).mockResolvedValueOnce(enabled);
    const pending = renderAccount(true);
    expect(pending).toContain("Checking MFA status");
    expect(pending).not.toContain("Enable MFA");
    renderAccount(false);
    expect(vi.mocked(loadMfaStatus).mock.calls[0]![0]?.signal?.aborted).toBe(true);
    renderAccount(true);
    await setImmediate();
    expect(renderAccount(true)).toContain("Disable MFA");
    release({ ...enabled, totpEnabled: false });
    await setImmediate();
    expect(renderAccount(true)).toContain("Disable MFA");
    expect(loadMfaStatus).toHaveBeenCalledTimes(2);
  });

  it("hides the previous session’s status during a new read and offers retry instead of enrollment on failure", async () => {
    vi.mocked(loadMfaStatus).mockResolvedValueOnce(enabled).mockRejectedValueOnce(new Error("offline"));
    renderAccount(true);
    await setImmediate();
    expect(renderAccount(true)).toContain("5 recovery codes");
    expect(renderAccount(true, 2)).not.toContain("5 recovery codes");
    await setImmediate();
    const unavailable = renderAccount(true, 2);
    expect(unavailable).toContain("MFA status unavailable");
    expect(unavailable).toContain("Retry MFA status");
    expect(unavailable).not.toContain("MFA password");
    expect(unavailable).not.toContain("MFA off");
  });

  it("lets a new transfer revision supersede an in-flight read and clears the inbox on denial", async () => {
    const count = vi.fn();
    const render = (refreshSignal: number) => {
      hooks.cursor = 0;
      return renderToStaticMarkup(CharacterTransferPanel({
        campaignId: "campaign", currentUserId: "player", actors: [], members: [], canTransferCharacters: false,
        canShareCharacters: false, onActorUpdated: vi.fn(), refreshSignal, onPendingCount: count
      }));
    };
    let release!: () => void;
    vi.mocked(apiGet).mockReturnValueOnce(new Promise(resolve => { release = () => resolve([]); }))
      .mockResolvedValueOnce([{ id: "request", toUserId: "player", status: "pending", createdAt: new Date().toISOString() }])
      .mockRejectedValueOnce(new Error("Access changed"));
    expect(render(0)).toContain("Loading transfer inbox");
    render(1);
    expect(vi.mocked(apiGet).mock.calls[0]![1]?.signal?.aborted).toBe(true);
    await setImmediate();
    expect(render(1)).toContain("Review acceptance");
    release();
    await setImmediate();
    expect(render(1)).toContain("Review acceptance");
    expect(count).toHaveBeenLastCalledWith(1);
    render(2);
    await setImmediate();
    const denied = render(2);
    expect(denied).toContain("Transfer inbox unavailable");
    expect(denied).toContain("Access changed");
    expect(denied).not.toContain("No resolved transfers");
    expect(denied).not.toContain("Review acceptance");
    expect(count).toHaveBeenLastCalledWith(0);
  });
});
