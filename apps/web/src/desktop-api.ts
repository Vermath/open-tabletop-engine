export interface CloudflareSetup {
  state: "ready" | "installing" | "missing" | "unavailable";
  version?: string;
  downloadBytes?: number;
  receivedBytes?: number;
  problem?: string;
}

export interface DesktopShareStatus {
  provider?: "cloudflare";
  state: "stopped" | "starting" | "connected" | "reconnecting" | "error";
  relayBaseUrl: string;
  tableSlug?: string;
  publicUrl?: string;
  lastError?: string;
  since?: string;
  addressChanged?: boolean;
}

export interface DesktopStatus {
  apiUrl?: string;
  webUrl?: string;
  dataRoot: string;
  uploadDir: string;
  logsDir: string;
  relay: DesktopShareStatus;
  cloudflare?: CloudflareSetup;
}

/** Neither field is set when the window was closed before anyone signed in. */
export interface BeyondSignIn {
  cookie?: string;
  problem?: string;
}

export interface DesktopPreloadApi {
  getDesktopStatus(): Promise<DesktopStatus>;
  startInternetShare(input?: { provider?: "cloudflare" }): Promise<DesktopStatus>;
  stopInternetShare(): Promise<DesktopStatus>;
  /** Stops sharing and permanently disables the current public link. Absent in older desktop builds. */
  retireShareAddress?(): Promise<DesktopStatus>;
  installCloudflare?(): Promise<DesktopStatus>;
  copyInviteLink(inviteToken?: string): Promise<string>;
  openDataFolder(): Promise<string>;
  exportLogs(): Promise<string>;
  /** Opens D&D Beyond's own sign-in page in a separate window. Absent in older desktop builds. */
  signInToBeyond?(): Promise<BeyondSignIn>;
}

declare global {
  interface Window {
    otteDesktop?: DesktopPreloadApi;
  }
}

export {};
