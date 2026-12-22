export interface DesktopShareStatus {
  state: "stopped" | "starting" | "connected" | "reconnecting" | "error";
  relayBaseUrl: string;
  tableSlug?: string;
  publicUrl?: string;
  inviteUrl?: string;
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
}

export interface DesktopPreloadApi {
  getDesktopStatus(): Promise<DesktopStatus>;
  startInternetShare(input?: { inviteToken?: string }): Promise<DesktopStatus>;
  stopInternetShare(): Promise<DesktopStatus>;
  /** Stops sharing and permanently disables the current public link. Absent in older desktop builds. */
  retireShareAddress?(): Promise<DesktopStatus>;
  copyInviteLink(): Promise<string>;
  openDataFolder(): Promise<string>;
  exportLogs(): Promise<string>;
}

declare global {
  interface Window {
    otteDesktop?: DesktopPreloadApi;
  }
}

export {};
