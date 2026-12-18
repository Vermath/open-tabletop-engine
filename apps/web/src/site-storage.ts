type StoragePolicy = Pick<StorageManager, "persist" | "persisted">;
export type SiteStorageState = "unsupported" | "standard" | "protected" | "declined" | "unavailable";

export function siteStorage(): StoragePolicy | undefined {
  try {
    const storage = navigator.storage;
    if (typeof storage?.persisted === "function" && typeof storage.persist === "function") return storage;
  } catch { /* Some embedding and privacy policies block the storage manager. */ }
}

/** Read only. Never prompt on entry or while reviewing a device copy. */
export async function inspectSiteStorage(storage = siteStorage()): Promise<SiteStorageState> {
  if (!storage) return "unsupported";
  try { return await storage.persisted() ? "protected" : "standard"; }
  catch { return "unavailable"; }
}

/** Must run directly from an explicit click. The decision belongs to the browser. */
export async function requestSiteStorage(storage = siteStorage()): Promise<SiteStorageState> {
  if (!storage) return "unsupported";
  try { return await storage.persist() ? "protected" : "declined"; }
  catch { return "unavailable"; }
}
