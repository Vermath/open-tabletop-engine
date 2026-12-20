import { setImmediate } from "node:timers/promises";
import { Children, isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiGet, createOrganizationWorkspace, loadMfaStatus, type MfaInfo } from "./api.js";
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
  apiGet: vi.fn(), loadMfaStatus: vi.fn(), createOrganizationWorkspace: vi.fn(),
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
function accountPanel(open: boolean, epoch = 1, demo = false,
  { temporaryNotebook = false, onSso, ...overrides }: Partial<Parameters<typeof useAccountSettings>[0]> & { temporaryNotebook?: boolean; onSso?: () => void } = {}) {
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
    snapshot, refresh, setStatus: vi.fn(), selectWorkspaceContext: vi.fn(),
    blockCampaignSetupNavigation: () => false, blockUnsavedSceneDraft: () => false, cancelInviteAcceptance: vi.fn(),
    ...overrides,
  });
  return settings.renderAccountSettings({ currentUserId: userId, activeOrganizationId: "", temporaryNotebook, onSso, submitLogout: vi.fn() });
}

function renderAccount(open: boolean, epoch = 1, demo = false) {
  return renderToStaticMarkup(accountPanel(open, epoch, demo));
}

describe("Manage account reads", () => {
  it("warns at Logout and Password only while this tab has temporary notebook writing", () => {
    vi.mocked(loadMfaStatus).mockResolvedValue(enabled);
    const html = renderToStaticMarkup(accountPanel(true, 1, false, { temporaryNotebook: true }));
    const warning = html.match(/<div\b[^>]*id="temporary-notebook-warning"[^>]*>.*?<\/div>/s)?.[0];
    expect(warning).toContain("temporary notes");
    expect(warning).toContain("My notes");
    expect(warning).not.toMatch(/\bhidden\b|sr-only/);
    const described = html.match(/<button\b[^>]*aria-describedby="temporary-notebook-warning"[^>]*>.*?<\/button>/gs) ?? [];
    expect(described.map(button => button.replace(/<[^>]+>/g, "").trim()).sort()).toEqual(["Logout", "Password"]);

    const sso = renderToStaticMarkup(accountPanel(true, 1, false, { temporaryNotebook: true, onSso: vi.fn() }));
    expect(sso).toContain("starting SSO");
    expect(sso.match(/aria-describedby="temporary-notebook-warning"/g)).toHaveLength(3);

    const cleared = renderAccount(true);
    expect(cleared).not.toContain("temporary-notebook-warning");
    expect(cleared).not.toContain("temporary notes");
  });

  it("keeps an unsaved scene in place, then loads the new organization through one full refresh", async () => {
    const snapshot = createBlankCanvasDemoSnapshot();
    const organization = { ...snapshot.organizations[0]!, id: "new-org", name: "Side Workspace" };
    vi.mocked(loadMfaStatus).mockResolvedValue(enabled);
    vi.mocked(createOrganizationWorkspace).mockResolvedValue({
      organization, organizations: [organization],
      session: { ...snapshot.session!.session!, activeOrganizationId: organization.id, tokenHash: "fixture" },
    });
    const blockUnsavedSceneDraft = vi.fn().mockReturnValueOnce(true).mockReturnValue(false);
    const selectWorkspaceContext = vi.fn();
    const refresh = vi.fn(async () => snapshot);
    const setStatus = vi.fn();
    function createForm() {
      const view = accountPanel(true, 1, false, { snapshot, blockUnsavedSceneDraft, selectWorkspaceContext, refresh, setStatus });
      const form = Children.toArray(view.props.children).find(child => isValidElement(child) && child.type === "form");
      if (!isValidElement<{ children: ReactNode; onSubmit(event: { preventDefault(): void }): void }>(form)) throw new Error("Missing form");
      const input = Children.toArray(form.props.children).find(child =>
        isValidElement<{ "aria-label"?: string }>(child) && child.props["aria-label"] === "New workspace name");
      if (!isValidElement<{ onChange(event: { target: { value: string } }): void }>(input)) throw new Error("Missing workspace input");
      return { edit: input.props.onChange, submit: () => form.props.onSubmit({ preventDefault() {} }) };
    }
    createForm().edit({ target: { value: organization.name } });
    createForm().submit();
    expect(blockUnsavedSceneDraft).toHaveBeenCalledWith("creating a workspace");
    expect(createOrganizationWorkspace).not.toHaveBeenCalled();
    expect(selectWorkspaceContext).not.toHaveBeenCalled();
    createForm().submit();
    await setImmediate();
    expect(createOrganizationWorkspace).toHaveBeenCalledExactlyOnceWith({ name: organization.name }, { idempotencyKey: expect.any(String) });
    expect(snapshot.session?.organization?.id).not.toBe(organization.id);
    expect(selectWorkspaceContext).toHaveBeenCalledWith("", "");
    expect(refresh).toHaveBeenCalledExactlyOnceWith("", "", { syncStatus: false });
    expect(setStatus).toHaveBeenLastCalledWith("Workspace created: Side Workspace");
  });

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
