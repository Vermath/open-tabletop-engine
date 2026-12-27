// Sandboxed preloads are classic scripts. Type queries keep tsc from emitting ESM imports or markers.
const { contextBridge, ipcRenderer } = require("electron") as typeof import("electron");
type DesktopPreloadApi = import("./desktop-api.js").DesktopPreloadApi;
type DesktopStatus = import("./desktop-api.js").DesktopStatus;
type BeyondSignIn = import("./desktop-api.js").BeyondSignIn;
type StartInternetShareInput = import("./desktop-api.js").StartInternetShareInput;

const desktopApi: DesktopPreloadApi = {
  getDesktopStatus: () => ipcRenderer.invoke("desktop:getStatus") as Promise<DesktopStatus>,
  startInternetShare: (input?: StartInternetShareInput) => ipcRenderer.invoke("desktop:startInternetShare", input) as Promise<DesktopStatus>,
  stopInternetShare: () => ipcRenderer.invoke("desktop:stopInternetShare") as Promise<DesktopStatus>,
  retireShareAddress: () => ipcRenderer.invoke("desktop:retireShareAddress") as Promise<DesktopStatus>,
  installCloudflare: () => ipcRenderer.invoke("desktop:installCloudflare") as Promise<DesktopStatus>,
  copyInviteLink: (inviteToken?: string) => ipcRenderer.invoke("desktop:copyInviteLink", inviteToken) as Promise<string>,
  openDataFolder: () => ipcRenderer.invoke("desktop:openDataFolder") as Promise<string>,
  exportLogs: () => ipcRenderer.invoke("desktop:exportLogs") as Promise<string>,
  signInToBeyond: () => ipcRenderer.invoke("desktop:signInToBeyond") as Promise<BeyondSignIn>
};

contextBridge.exposeInMainWorld("otteDesktop", desktopApi);
