import "./design-tokens.css";
import { createRoot } from "react-dom/client";
import { loadLocale } from "./i18n.js";
import { restoreUiTheme } from "./ui-theme.js";
import { SessionRoot } from "./session-root.js";
import { tableMount } from "./table-path.js";
// Bundled variable fonts (SIL Open Font License 1.1) so the interface looks the same on every
// operating system and works offline in the desktop app. Alegreya is the display face, Figtree the interface face.
import "@fontsource-variable/alegreya/wght.css";
import "@fontsource-variable/figtree/wght.css";
import "./session.css";

restoreUiTheme();
const root = createRoot(document.getElementById("root")!);
if (new URLSearchParams(window.location.search).has("table-display")) {
  void Promise.all([import("./table-display-screen.js"), loadLocale()]).then(([{ TableDisplayScreen }]) => root.render(<TableDisplayScreen />));
} else {
  void loadLocale().then(() => root.render(<SessionRoot />));
  if (import.meta.env.PROD && !window.otteDesktop && !tableMount && "serviceWorker" in navigator) {
    navigator.serviceWorker.register("/table-worker.js", { updateViaCache: "none" }).catch(() => {
      // Restricted browsing modes can disable workers. Live play is independent.
    });
  }
}
