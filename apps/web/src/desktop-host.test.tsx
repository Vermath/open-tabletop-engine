import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { DesktopPreloadApi, DesktopShareStatus, DesktopStatus } from "./desktop-api.js";
import { DesktopHostPanel, useDesktopHost } from "./desktop-host.js";

const local = "http://127.0.0.1:42000";
const relayBaseUrl = "https://share.example.test";
const publicUrl = relayBaseUrl + "/t/test";
const inviteUrl = publicUrl + "/join?invite=oti_sample";

function status(state: DesktopShareStatus["state"], details: Partial<DesktopShareStatus> = {}): DesktopStatus {
  return {
    webUrl: local, dataRoot: "/private/root", uploadDir: "/private/uploads", logsDir: "/private/logs",
    relay: { relayBaseUrl, state, ...details },
  };
}

function panel(state: DesktopStatus, busy = false) {
  return renderToStaticMarkup(<DesktopHostPanel status={state} busy={busy} onShare={vi.fn()} onCopy={vi.fn()}
      onOpenFolder={vi.fn()} onExport={vi.fn()} onRefresh={vi.fn()} />);
}

it("hides addresses until revealed and links the export reminder to Stop only while connected", () => {
  const initial = panel(status("stopped"));
  expect(initial).toContain("Show local address");
  expect(initial).toContain("Share makes your sign-in page public until you stop.");
  expect(initial).not.toContain(local);
  expect(initial).toMatch(/ Share<\/button>/);
  expect(initial).toMatch(/<button[^>]*disabled=""[^>]*title="Copy table link"/);
  for (const label of ["Open data folder", "Export logs", "Refresh desktop status"]) {
    expect(initial).toContain(`aria-label="${label}"`);
  }
  const starting = panel(status("starting"), true);
  expect(starting).toMatch(/<button[^>]*disabled=""[^>]*title="Stop internet sharing"/);
  const error = panel(status("error", { lastError: "Host unavailable" }));
  expect(error).toContain('role="alert">Host unavailable');
  expect(error).toMatch(/ Share<\/button>/);
  for (const html of [initial, starting, error]) expect(html).not.toContain("Before stopping");
  const active = panel(status("connected", { publicUrl }));
  expect(active).not.toContain(publicUrl);
  expect(active).toContain("Your sign-in page is public");
  expect(active).not.toContain("?invite=");
  expect(active).not.toContain("/private/");
  expect(active).not.toMatch(/<button[^>]*disabled/);
  const hint = active.match(/aria-describedby="([^"]+)"[^>]*title="Stop internet sharing"/)?.[1];
  expect(hint).toBeTruthy();
  expect(active).toContain(`id="${hint}">Before stopping, ask remote players`);
  expect(active).toContain("My notes → Files");
  expect(active).toContain("Show table address");
  const waiting = panel(status("reconnecting", { publicUrl, lastError: "Relay unavailable" }));
  expect(waiting).toContain("Reconnecting with the same link");
  expect(waiting).not.toContain(publicUrl);
  expect(waiting).toContain("Show table address");
  expect(waiting).toContain('title="Stop internet sharing"');
  expect(waiting).not.toContain("Before stopping");
  expect(panel(status("connected", { publicUrl, addressChanged: true }))).toContain("Send players this new link");
});

it("uses only the preload bridge and passes the current invite at Copy, never at Share", async () => {
  const desktop = {
    getDesktopStatus: vi.fn(async () => status("stopped")),
    startInternetShare: vi.fn(async () => status("connected", { publicUrl })),
    stopInternetShare: vi.fn(async () => status("stopped")),
    copyInviteLink: vi.fn(async () => inviteUrl),
    openDataFolder: vi.fn(async () => ""),
    exportLogs: vi.fn(async () => "diagnostics.zip"),
  } satisfies DesktopPreloadApi;
  const onStatus = vi.fn();
  const onError = vi.fn();
  let actions!: ReturnType<typeof useDesktopHost>;
  function Host({ token }: { token: string }) {
    actions = useDesktopHost({ desktop, inviteToken: token, onStatus, onError });
    return null;
  }
  renderToStaticMarkup(<Host token="oti_original" />);
  expect(desktop.startInternetShare).not.toHaveBeenCalled();
  await actions.onShare(false);
  expect(desktop.startInternetShare).toHaveBeenCalledWith(undefined);
  renderToStaticMarkup(<Host token="oti_sample" />);
  await actions.onCopy();
  expect(desktop.copyInviteLink).toHaveBeenCalledWith("oti_sample");
  await actions.onOpenFolder();
  await actions.onExport();
  await actions.onRefresh();
  await actions.onShare(true);
  for (const method of Object.values(desktop)) expect(method).toHaveBeenCalledOnce();
  expect(onStatus.mock.calls.flat()).toEqual([
    "Internet sharing started", "Invite link copied", "Logs exported to diagnostics.zip", "Internet sharing stopped",
  ]);
  renderToStaticMarkup(<Host token="" />);
  desktop.copyInviteLink.mockResolvedValueOnce(publicUrl);
  await actions.onCopy();
  expect(desktop.copyInviteLink).toHaveBeenLastCalledWith("");
  expect(onStatus).toHaveBeenLastCalledWith("Table link copied for returning players");
  desktop.copyInviteLink.mockResolvedValueOnce("");
  await actions.onCopy();
  expect(onStatus).toHaveBeenLastCalledWith("Start sharing before copying an invite link");
  const failure = new Error("Sharing unavailable");
  desktop.startInternetShare.mockRejectedValueOnce(failure);
  await actions.onShare(false);
  expect(onError).toHaveBeenCalledWith(failure);
});

it("keeps Cloudflare setup optional, separates installing from sharing and describes temporary links", () => {
  function quick(state: DesktopStatus) {
    return renderToStaticMarkup(<DesktopHostPanel status={state} busy={false} onShare={vi.fn()} onCopy={vi.fn()}
      onInstall={vi.fn()} onRetire={vi.fn()} onOpenFolder={vi.fn()} onExport={vi.fn()} onRefresh={vi.fn()} />);
  }
  const setup = { state: "missing" as const, downloadBytes: 40_733_367 };
  const relay = quick({ ...status("stopped"), cloudflare: setup });
  expect(relay).toContain("OpenTabletop relay");
  expect(relay).toContain("Cloudflare Tunnel");
  expect(relay).not.toContain("Install cloudflared");
  const before = quick({ ...status("error", { provider: "cloudflare" }), cloudflare: setup });
  expect(before).toContain("Install cloudflared");
  expect(before).toContain("Installing won’t start sharing");
  expect(before).not.toContain("Share this table online");
  const failed = quick({ ...status("error", { provider: "cloudflare", publicUrl, lastError: "Connector unavailable" }), cloudflare: { state: "ready" } });
  expect(failed).toContain("Connector unavailable");
  expect(failed).toContain("Share this table online");
  expect(failed).not.toContain("Show table address");
  expect(failed).not.toContain(publicUrl);
  expect(failed).not.toContain("Your sign-in page is public");
  const active = quick({ ...status("connected", { provider: "cloudflare", publicUrl }), cloudflare: { state: "ready" } });
  expect(active).toContain("Cloudflare Quick Tunnel");
  expect(active).toContain("Manage → People");
  expect(active).toContain("This link expires when you stop.");
  expect(active).toContain("Copy table link");
  expect(active).not.toContain("Replace link");
  expect(active).not.toContain("The same link works next time");
  expect(quick({ ...status("starting", { provider: "cloudflare" }), cloudflare: { state: "ready" } })).toContain("Cancel");
});

it("installs only after an explicit action and keeps invite tokens away from the Cloudflare connector", async () => {
  const desktop = {
    getDesktopStatus: vi.fn(async () => status("stopped")),
    installCloudflare: vi.fn(async () => ({ ...status("stopped"), cloudflare: { state: "ready" as const } })),
    startInternetShare: vi.fn(async () => status("connected", { provider: "cloudflare", publicUrl })),
    stopInternetShare: vi.fn(async () => status("stopped")),
    copyInviteLink: vi.fn(async () => inviteUrl),
    openDataFolder: vi.fn(async () => ""),
    exportLogs: vi.fn(async () => ""),
  } satisfies DesktopPreloadApi;
  let actions!: ReturnType<typeof useDesktopHost>;
  function Host() {
    actions = useDesktopHost({ desktop, inviteToken: "oti_current", onStatus: vi.fn(), onError: vi.fn() });
    return null;
  }
  renderToStaticMarkup(<Host />);
  expect(desktop.installCloudflare).not.toHaveBeenCalled();
  await actions.onInstall!();
  expect(desktop.installCloudflare).toHaveBeenCalledOnce();
  expect(desktop.startInternetShare).not.toHaveBeenCalled();
  await actions.onShare(false, true);
  expect(desktop.startInternetShare).toHaveBeenCalledWith({ provider: "cloudflare" });
  await actions.onCopy();
  expect(desktop.copyInviteLink).toHaveBeenCalledWith("oti_current");
});
