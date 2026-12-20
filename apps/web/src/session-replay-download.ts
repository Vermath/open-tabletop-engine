import type { Replay } from "./session-replay.js";

function escape(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

/** A self-contained reader with fragment navigation. No scripts, embeds or network requests. */
export function replayDocument(replay: Replay, restricted: boolean): string {
  const contents: string[] = [];
  const cards: string[] = [];
  const total = replay.moments.length;
  replay.moments.forEach((moment, index) => {
    const number = index + 1;
    const stamp = new Date(moment.at).toISOString().slice(0, 19).replace("T", " ") + " UTC";
    const kind = escape(moment.kind);
    contents.push('<li><a href="#moment-' + number + '">' + kind + " · " + stamp + "</a></li>");
    cards.push([
      '<article tabindex="-1" id="moment-' + number + '">',
      "<small>" + number + " of " + total + " · " + stamp + "</small>",
      "<h2>" + kind + "</h2>",
      "<p>" + escape(moment.text) + "</p>",
      "<nav>",
      index > 0 ? '<a href="#moment-' + index + '">← Previous</a>' : "",
      '<a href="#contents">Timeline</a>',
      number < total ? '<a href="#moment-' + (number + 1) + '">Next →</a>' : "",
      "</nav></article>",
    ].join("\n"));
  });
  return [
    '<!doctype html><html lang="en"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'">',
    "<title>" + escape(replay.title) + "</title>",
    "<style>",
    "body{background:#131814;color:#f3ecdf;margin:3rem auto;padding:0 1rem;max-width:40rem;font:1rem/1.55 system-ui;overflow-wrap:anywhere}",
    "h1,h2{font:700 2rem/1.2 Georgia,serif;margin:.5em 0}h2{font-size:1.45rem;color:#e9bb84}",
    "p{white-space:pre-wrap}article{padding:1.2rem;margin:1rem 0;border:1px solid #455045;background:#202720;border-radius:.7rem;break-inside:avoid;scroll-margin-top:1rem}",
    "article:target{border-color:#efbd86}article p{font:1.35rem/1.4 Georgia,serif}small{color:#ccd3c1}",
    "nav{display:flex;gap:1rem;flex-wrap:wrap}a{display:inline-block;color:#efbd86;padding:.5rem 0}a:hover,a:focus{color:white}",
    "@media print{nav,ol{display:none}body,article{background:white;color:black}small,h2{color:black}}",
    "</style></head><body>",
    '<header id="contents"><small>' + (restricted ? "Private copy · Keep with the intended audience" : "Table recap") + " · OpenTabletop</small>",
    "<h1>" + escape(replay.title) + "</h1><p>" + escape(replay.intro) + "</p></header>",
    '<ol aria-label="Timeline">' + contents.join("\n") + "</ol>",
    "<main>" + cards.join("\n") + "</main></body></html>",
  ].join("\n");
}

export function downloadReplay(replay: Replay, restricted: boolean) {
  const blob = new Blob([replayDocument(replay, restricted)], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "OpenTabletop-" + (restricted ? "private-" : "") + "highlights-" + replay.moments[0]!.at.slice(0, 10) + ".html";
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
