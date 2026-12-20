import { readListeningPreferences, rememberAudio, type ListeningPreferences } from "./audio-cues.js";

/** Another tab can mute the device or revoke permission to fetch audio.
 * Read through the normal validator, including after localStorage.clear().
 * A delayed event must never reinstate an earlier permission. */
export function listeningDevice(key: string, saveData: boolean) {
  let current = { prefs: readListeningPreferences(key, saveData), saved: true };
  const read = () => readListeningPreferences(key, saveData, current.prefs);
  const subscribers = new Set<() => void>();

  function notify(prefs: ListeningPreferences, saved: boolean) {
    const previous = current.prefs;
    if (current.saved === saved && prefs.muted === previous.muted && prefs.masterVolume === previous.masterVolume &&
        prefs.linked === previous.linked && prefs.files === previous.files && prefs.mapSounds === previous.mapSounds) return;
    current = { prefs, saved };
    subscribers.forEach((subscriber) => subscriber());
  }

  function refresh() {
    const latest = read();
    if (current.saved) return notify(latest, true);
    // An older persisted opt-in cannot override a revoke that failed to save.
    const { prefs } = current;
    notify({
      ...prefs,
      linked: prefs.linked && latest.linked,
      muted: prefs.muted || latest.muted,
      files: prefs.files && latest.files,
      masterVolume: Math.min(prefs.masterVolume, latest.masterVolume),
      ...(latest.mapSounds === false && { mapSounds: false }),
    }, false);
  }
  function changed(event: StorageEvent) {
    if (event.key === key || event.key === null) refresh();
  }

  return {
    snapshot: () => current,
    subscribe(subscriber: () => void) {
      subscribers.add(subscriber);
      if (subscribers.size === 1) {
        window.addEventListener("storage", changed);
        window.addEventListener("pageshow", refresh);
        refresh();
      }
      return () => {
        subscribers.delete(subscriber);
        if (!subscribers.size) {
          window.removeEventListener("storage", changed);
          window.removeEventListener("pageshow", refresh);
        }
      };
    },
    change(update: Partial<ListeningPreferences>) {
      // Merge only the explicit control change. A volume edit arriving
      // before a storage event must leave another tab's mute intact.
      const next = { ...(current.saved ? read() : current.prefs), ...update };
      notify(next, rememberAudio(key, next));
    },
  };
}
