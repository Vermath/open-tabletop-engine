import "./design-tokens.css";
import { createRoot } from "react-dom/client";
import { SessionRoot } from "./session-root.js";
import { tableMount } from "./table-path.js";
// Bundled variable fonts (SIL Open Font License 1.1) so the interface looks the same on every
// operating system and works offline in the desktop app. Alegreya is the display face, Figtree the interface face.
import "@fontsource-variable/alegreya/wght.css";
import "@fontsource-variable/figtree/wght.css";
import "./styles.css";
import "./form-controls.css";
import "./interface-motion.css";
import "./table-layout.css";

const root = createRoot(document.getElementById("root")!);
if (new URLSearchParams(window.location.search).has("table-display")) {
  void import("./table-display-screen.js").then(({ TableDisplayScreen }) => root.render(<TableDisplayScreen />));
} else {
  root.render(<SessionRoot />);
  if (import.meta.env.PROD && !window.otteDesktop && !tableMount && "serviceWorker" in navigator) {
    navigator.serviceWorker.register("/table-worker.js", { updateViaCache: "none" }).catch(() => {
      // Restricted browsing modes can disable workers. Live play is independent.
    });
  }
}
