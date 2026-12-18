import { useEffect, useState } from "react";
import { tableMount } from "./table-path.js";

/** Only offer offline tools after the installed client is actually available. */
export function useOfflineShell() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!import.meta.env.PROD || window.otteDesktop || tableMount || !navigator.serviceWorker) return;
    let current = true;
    void navigator.serviceWorker.ready.then(registration => {
      if (current && registration.active?.scriptURL === new URL("/table-worker.js", location.href).href) setReady(true);
    }).catch(() => { /* Storage policy can block a service worker. */ });
    return () => { current = false; };
  }, []);
  return ready;
}
