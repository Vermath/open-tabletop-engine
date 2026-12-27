const messages = {
  unknown_table: {
    title: "Table not found",
    action: "Check that you opened the full link, or ask your host for a fresh invite.",
  },
  table_expired: {
    title: "This table link has expired",
    action: "Ask your host to share the table again and send a fresh invite. A new link opens a separate notebook.",
  },
  host_offline: {
    title: "The host is offline",
    action: "This link starts working again when your host reconnects. If they’ve replaced it, ask for a fresh invite.",
  },
  rate_limited: {
    title: "Too many requests",
    action: "Wait a moment, then reload this page.",
  },
} as const;

const notes = `<section>
  <h2>Still have the table open?</h2>
  <p>Keep that tab open. If you can reach <strong>My notes → Files</strong>, use <strong>Save backup</strong> for finished entries and <strong>Save draft file</strong> for unfinished text.</p>
</section>`;

const styles = `* { box-sizing: border-box; }
body {
  margin: 0; min-height: 100vh; min-height: 100dvh; padding: 1rem;
  display: grid; place-items: center;
  background: #101317; color: #f5f3ee; font: 1rem/1.55 system-ui, sans-serif;
}
main {
  width: min(100%, 31rem); padding: clamp(1rem, 5vw, 2rem);
  background: #1b1f25; border: 1px solid #343b43; border-radius: 1rem;
  overflow-wrap: anywhere;
}
header { display: flex; align-items: center; gap: .45rem; font-weight: 740; letter-spacing: -.035em; }
svg { color: #ffdfa6; flex: none; }
h1 { margin: 1.5rem 0 .75rem; font: bold clamp(1.6rem, 6vw, 2.125rem)/1.15 Georgia, serif; }
p { margin: 0; color: #b4bbc3; }
section { margin-top: 1.5rem; padding-top: 1rem; border-top: 1px solid #343b43; }
h2 { margin: 0 0 .375rem; font-size: 1rem; color: #ffdfa6; }
strong { font-weight: 600; color: #f5f3ee; }`;
const styleHash = "sha256-QbotQXKleLzKK8yFL1SDMsRImlJM21te7DpTF0YEWug=";

/** Browser navigation only. Never reflect the requested address or any invitation details. */
export function shareUnavailable(code: keyof typeof messages, status: number, retrySeconds?: number): Response {
  const { title, action } = messages[code];
  const headers = new Headers({
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": `default-src 'none'; style-src '${styleHash}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
  });
  if (retrySeconds !== undefined && Number.isSafeInteger(retrySeconds) && retrySeconds > 0) {
    headers.set("Retry-After", String(retrySeconds));
  }
  return new Response(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title} · OpenTabletop</title>
  <style>${styles}</style>
</head>
<body>
<main>
  <header>
    <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
      <rect x="2" y="2" width="20" height="20" rx="4" fill="none" stroke="currentColor" stroke-width="2"/>
      <circle cx="7" cy="7" r="1.65"/><circle cx="12" cy="12" r="1.65"/><circle cx="17" cy="17" r="1.65"/>
    </svg>
    OpenTabletop
  </header>
  <h1>${title}</h1>
  <p>${action}</p>
  ${code === "host_offline" || code === "table_expired" ? notes : ""}
</main>
</body>
</html>`, { status, headers });
}
