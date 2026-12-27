import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, extname, join, relative } from "node:path";
import { publicMedia } from "./docs-media.mjs";
import { releaseEvidenceGates } from "./v1-release-gates.mjs";

const root = process.cwd();
const outputDir = join(root, "dist", "docs-site");
const repository =
  process.env.GITHUB_REPOSITORY || "Vermath/open-tabletop-engine";
// Only these public example files can be downloaded from the adventure guide.
// Other campaign exports can contain private table data.
const adventureFiles = new Set([
  "low-water.ottx.json",
  ...[
    "barbarian",
    "bard",
    "cleric",
    "druid",
    "fighter",
    "monk",
    "paladin",
    "ranger",
    "rogue",
    "sorcerer",
    "warlock",
    "wizard",
  ].map((name) => `characters/${name}.json`),
]);
const markdownRoots = [
  join(root, "README.md"),
  join(root, "CHANGELOG.md"),
  join(root, "docs"),
  join(root, "packages", "api-contracts", "TYPE_CONTRACT_NOTICE.md"),
];
const excludedPublicSources = new Set(
  [
    "docs/verification/mvp-acceptance-audit.md",
    "docs/verification/mvp-progress.md",
    "docs/verification/v0.3-dogfood-acceptance.md",
    "docs/verification/v0.3-dogfood-progress.md",
  ].map((file) => file.toLowerCase()),
);

rmSync(outputDir, { recursive: true, force: true });
mkdirSync(outputDir, { recursive: true });

const markdownFiles = markdownRoots.flatMap((entry) => collectMarkdown(entry));
const rendered = new Map();

for (const file of markdownFiles) {
  const relativePath = relative(root, file);
  const outputPath = htmlOutputPath(relativePath);
  const sections = new Set();
  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(
    outputPath,
    renderPage(relativePath, readFileSync(file, "utf8"), sections),
  );
  rendered.set(relativePath.replaceAll("\\", "/"), sections);
}

for (const file of publicMedia) {
  const source = join(root, "docs", "media", file);
  const target = join(outputDir, "docs", "media", file);
  if (
    !lstatSync(source).isFile() ||
    !lstatSync(dirname(source)).isDirectory() ||
    !lstatSync(join(root, "docs", "media")).isDirectory()
  ) {
    throw new Error(`Expected regular public media: ${file}`);
  }
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(source, target);
}

const siteIndex = join(outputDir, "index.html");
const publicIndex = join(outputDir, "docs", "site", "index.html");
if (existsSync(publicIndex)) {
  writeFileSync(siteIndex, renderLandingPage());
}

const manifest = {
  generatedAt: new Date().toISOString(),
  sourceCount: rendered.size,
  sources: Array.from(rendered.keys()).sort(),
};
writeFileSync(
  join(outputDir, "site-manifest.json"),
  `${JSON.stringify(manifest, null, 2)}\n`,
);

if (process.argv.includes("--check")) {
  const requiredReleaseEvidenceOutputs = Array.from(
    new Set(
      releaseEvidenceGates.map((gate) =>
        gate.evidence.replace(/\.md$/i, ".html"),
      ),
    ),
  );
  const required = [
    "index.html",
    "CHANGELOG.html",
    "docs/site/index.html",
    "docs/release/v1.0.html",
    "docs/release/v1-release-checklist.html",
    "docs/deployment/hosted-deployment-recipes.html",
    "docs/prd-v1-gap-closure.html",
    "docs/verification/v1-gap-closure-completion-audit.html",
    "docs/verification/v1-release-owner-handoff.html",
    ...requiredReleaseEvidenceOutputs,
  ];
  const missing = required.filter((file) => !existsSync(join(outputDir, file)));
  if (missing.length > 0) {
    console.error(
      `Docs site build missing required outputs: ${missing.join(", ")}`,
    );
    process.exit(1);
  }
  const brokenLinks = markdownFiles.flatMap((file) =>
    findBrokenMarkdownLinks(file),
  );
  if (brokenLinks.length > 0) {
    console.error(
      `Docs site build found broken markdown links:\n${brokenLinks.join("\n")}`,
    );
    process.exit(1);
  }
  const localPathLeaks = markdownFiles.flatMap((file) =>
    findLocalPathLeaks(file),
  );
  if (localPathLeaks.length > 0) {
    console.error(
      `Docs site build found local filesystem paths in public docs:\n${localPathLeaks.join("\n")}`,
    );
    process.exit(1);
  }
  const releaseGateGaps = findReleaseGateGaps();
  if (releaseGateGaps.length > 0) {
    console.error(
      `Docs site build found missing release-gate references:\n${releaseGateGaps.join("\n")}`,
    );
    process.exit(1);
  }
  const staleReleaseEvidenceGaps = findStaleReleaseEvidenceGaps();
  if (staleReleaseEvidenceGaps.length > 0) {
    console.error(
      `Docs site build found stale release evidence references:\n${staleReleaseEvidenceGaps.join("\n")}`,
    );
    process.exit(1);
  }
}

function collectMarkdown(entry) {
  // The media directory publishes only the files listed in publicMedia.
  if (entry === join(root, "docs", "media")) return [];
  if (!existsSync(entry)) return [];
  const stats = statSync(entry);
  if (stats.isFile()) {
    const relativePath = relative(root, entry)
      .replaceAll("\\", "/")
      .toLowerCase();
    return extname(entry).toLowerCase() === ".md" &&
      !excludedPublicSources.has(relativePath)
      ? [entry]
      : [];
  }
  return readdirSync(entry, { withFileTypes: true }).flatMap((item) =>
    collectMarkdown(join(entry, item.name)),
  );
}

function htmlOutputPath(relativePath) {
  const normalized = relativePath
    .replaceAll("\\", "/")
    .replace(/\.md$/i, ".html");
  return join(outputDir, normalized);
}

// Reports cite both checked-in source files and machine-local captures.
// Neither belongs in the downloadable Pages assets.
function reportReference(source, href) {
  if (!href || /^(?:[a-z][\w+.-]*:|[/#?\\])/i.test(href)) return;
  const [path, hash] = href.split("#");
  const file = join(dirname(source), path).replaceAll("\\", "/");
  if (file.startsWith("output/")) return { file, local: true };
  if (
    /^(?:apps|artifacts|packages|tests|docs\/verification)\/.+\.(?:ts|json|png)$/.test(
      file,
    )
  ) {
    const encoded = file.split("/").map(encodeURIComponent).join("/");
    return {
      file,
      url: `https://github.com/${repository}/blob/main/${encoded}${hash ? "#" + hash : ""}`,
    };
  }
}

function findBrokenMarkdownLinks(file) {
  const markdown = readFileSync(file, "utf8").replace(/```[\s\S]*?```/g, "");
  const sourceRelative = relative(root, file).replaceAll("\\", "/");
  const broken = [];
  for (const match of markdown.matchAll(/\[([^\]]+)\]\(([^)]+)\)/g)) {
    const href = match[2].trim();
    if (!href || /^[a-z]+:/i.test(href)) continue;
    const reference = reportReference(sourceRelative, href);
    if (reference) {
      if (
        !reference.local &&
        !lstatSync(join(root, reference.file), {
          throwIfNoEntry: false,
        })?.isFile()
      ) {
        broken.push(`${sourceRelative} -> ${href}`);
      }
      continue;
    }
    const [path, hash] = href.split("#");
    if (path && !path.endsWith(".md")) continue;
    const target = path ? join(dirname(file), path) : file;
    const targetRelative = relative(root, target).replaceAll("\\", "/");
    const sections = rendered.get(targetRelative);
    let section;
    try {
      section = hash && decodeURIComponent(hash);
    } catch {
      section = hash;
    }
    if (!sections || (section && !sections.has(section))) {
      broken.push(`${sourceRelative} -> ${href}`);
    }
  }
  return broken;
}

function findLocalPathLeaks(file) {
  const markdown = readFileSync(file, "utf8").replace(/```[\s\S]*?```/g, "");
  const sourceRelative = relative(root, file).replaceAll("\\", "/");
  return markdown
    .split(/\r?\n/)
    .flatMap((line, index) =>
      /(^|[^A-Za-z])[A-Za-z]:[\\/]/.test(line)
        ? [`${sourceRelative}:${index + 1}`]
        : [],
    );
}

function findReleaseGateGaps() {
  const requiredCommands = [
    "pnpm release:smoke",
    "pnpm v1:completion:audit",
    "pnpm v1:evidence:check",
    "pnpm v1:issues:check",
  ];
  const requiredEvidenceTerms = releaseEvidenceGates.map(
    (gate) => gate.publicDocsTerm,
  );
  const requiredFiles = ["docs/release/v1.0.md", "docs/site/index.md"];
  const commandGaps = requiredFiles.flatMap((source) => {
    const markdown = readFileSync(join(root, source), "utf8");
    return requiredCommands
      .filter((command) => !markdown.includes(command))
      .map((command) => `${source} missing ${command}`);
  });
  const evidenceFiles = [
    "docs/release/v1.0.md",
    "docs/release/v1-release-checklist.md",
    "docs/prd-v1-gap-closure.md",
    "docs/verification/v1-gap-closure-completion-audit.md",
    "docs/verification/v1-release-owner-handoff.md",
  ];
  const evidenceGaps = evidenceFiles.flatMap((source) => {
    const markdown = readFileSync(join(root, source), "utf8").toLowerCase();
    return requiredEvidenceTerms
      .filter((term) => !markdown.includes(term.toLowerCase()))
      .map((term) => `${source} missing final evidence gate: ${term}`);
  });
  return [...commandGaps, ...evidenceGaps];
}

function findStaleReleaseEvidenceGaps() {
  const evidencePath = join(
    root,
    "docs",
    "verification",
    "release-workflow-evidence.md",
  );
  if (!existsSync(evidencePath)) {
    return ["docs/verification/release-workflow-evidence.md missing"];
  }
  const releaseCommit = latestPassingHostedReleaseSmokeCommit(
    readFileSync(evidencePath, "utf8"),
  );
  if (!releaseCommit) {
    return [
      "docs/verification/release-workflow-evidence.md missing passing Hosted Workflow Evidence: Release Smoke commit",
    ];
  }
  const requiredCurrentEvidenceFiles = [
    "docs/prd-v1-gap-closure.md",
    "docs/verification/v1-release-owner-handoff.md",
  ];
  return requiredCurrentEvidenceFiles
    .filter(
      (source) =>
        !readFileSync(join(root, source), "utf8").includes(releaseCommit),
    )
    .map(
      (source) =>
        `${source} missing current hosted release-smoke commit ${releaseCommit}`,
    );
}

function latestPassingHostedReleaseSmokeCommit(markdown) {
  return markdown
    .split(/^## /m)
    .map((section) => section.trim())
    .filter((section) =>
      section.startsWith("Hosted Workflow Evidence: Release Smoke"),
    )
    .map((section) => {
      const commit = section.match(/- Commit SHA:\s*`([0-9a-f]{40})`/i)?.[1];
      const result = section
        .match(/- Result:\s*(.+)/i)?.[1]
        ?.trim()
        .toLowerCase();
      return commit && result === "pass" ? commit : null;
    })
    .filter(Boolean)
    .at(-1);
}

function renderPage(relativePath, markdown, sections) {
  const title = pageTitle(
    markdown,
    basename(relativePath, extname(relativePath)),
  );
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escapeHtml(title)} - OpenTabletop Engine</title>
    <style>${siteCss()}</style>
  </head>
  <body>
    <header>
      <a href="${relativeLink(relativePath, "docs/site/index.html")}">OpenTabletop Docs</a>
      <nav>
        <a href="${relativeLink(relativePath, "README.html")}">README</a>
        <a href="${relativeLink(relativePath, "CHANGELOG.html")}">Changelog</a>
        <a href="${relativeLink(relativePath, "docs/release/v1.0.html")}">v1.0</a>
      </nav>
    </header>
    <main>
${renderMarkdown(markdown, relativePath, sections)}
    </main>
  </body>
</html>
`;
}

function renderLandingPage() {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta http-equiv="refresh" content="0; url=./docs/site/index.html">
    <title>OpenTabletop Engine Docs</title>
    <style>${siteCss()}</style>
  </head>
  <body>
    <header>
      <a href="./docs/site/index.html">OpenTabletop Docs</a>
    </header>
    <main>
      <h1>OpenTabletop Engine Docs</h1>
      <p>Continue to the <a href="./docs/site/index.html">public documentation index</a>.</p>
    </main>
  </body>
</html>
`;
}

function sectionId(heading, sections) {
  const base =
    heading
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, "")
      .replace(/\s/g, "-") || "section";
  let id = base;
  for (let n = 1; sections.has(id); n++) id = `${base}-${n}`;
  sections.add(id);
  return id;
}

function tableCells(line) {
  if (!line?.startsWith("|") || !line.trimEnd().endsWith("|")) return;
  return line
    .trimEnd()
    .slice(1, -1)
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim().replaceAll("\\|", "|"));
}

function renderMarkdown(markdown, relativePath, sections) {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const html = [];
  let codeBlock;
  let listTag;
  let paragraph = [];

  const flushParagraph = () => {
    if (paragraph.length === 0) return;
    html.push(`      <p>${inline(paragraph.join(" "), relativePath)}</p>`);
    paragraph = [];
  };
  const closeList = () => {
    if (!listTag) return;
    html.push(`      </${listTag}>`);
    listTag = undefined;
  };
  const closeCode = () => {
    if (!codeBlock) return;
    html.push(
      `      <pre><code>${escapeHtml(codeBlock.join("\n"))}</code></pre>`,
    );
    codeBlock = undefined;
  };

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (line.startsWith("```")) {
      flushParagraph();
      closeList();
      if (codeBlock) closeCode();
      else codeBlock = [];
      continue;
    }
    if (codeBlock) {
      codeBlock.push(line);
      continue;
    }
    if (!line.trim()) {
      flushParagraph();
      closeList();
      continue;
    }
    const header = tableCells(line);
    const divider = header && tableCells(lines[index + 1]);
    if (
      divider &&
      divider.length === header.length &&
      divider.every((cell) => /^:?-+:?$/.test(cell))
    ) {
      flushParagraph();
      closeList();
      const row = (cells, tag, attrs = "") =>
        "<tr>" +
        cells
          .map(
            (cell) => `<${tag}${attrs}>${inline(cell, relativePath)}</${tag}>`,
          )
          .join("") +
        "</tr>";
      html.push(
        '      <div class="table-scroll"><table><thead>',
        row(header, "th", ' scope="col"'),
        "</thead><tbody>",
      );
      index++;
      for (;;) {
        const cells = tableCells(lines[index + 1]);
        if (!cells || cells.length !== header.length) break;
        html.push(row(cells, "td"));
        index++;
      }
      html.push("</tbody></table></div>");
      continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      flushParagraph();
      closeList();
      const level = heading[1].length;
      const id = sectionId(heading[2], sections);
      html.push(
        `      <h${level} id="${id}">${inline(heading[2], relativePath)}</h${level}>`,
      );
      continue;
    }
    const item = line.match(/^\s*(-|\d{1,9}\.)\s+(.+)$/);
    if (item) {
      flushParagraph();
      const tag = item[1] === "-" ? "ul" : "ol";
      if (tag !== listTag) {
        closeList();
        const start = item[1].slice(0, -1);
        const attr = tag === "ol" && start !== "1" ? ` start="${start}"` : "";
        html.push(`      <${tag}${attr}>`);
        listTag = tag;
      }
      html.push(`        <li>${inline(item[2], relativePath)}</li>`);
      continue;
    }
    paragraph.push(line.trim());
  }
  flushParagraph();
  closeList();
  closeCode();
  return html.join("\n");
}

function inline(value, relativePath) {
  return escapeHtml(value)
    .replace(/`([^`]+)`|\*\*([^*`[\]]+)\*\*/g, (_match, code, strong) =>
      code ? `<code>${code}</code>` : `<strong>${strong}</strong>`,
    )
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_match, text, href) => {
      const reference = reportReference(relativePath, href.trim());
      if (reference?.local) {
        return `${text} <small>(local file <code>${escapeHtml(reference.file)}</code>)</small>`;
      }
      if (reference?.url)
        return `<a href="${escapeAttribute(reference.url)}">${text}</a>`;
      if (
        relativePath.replaceAll("\\", "/") === "docs/demo/low-water.md" &&
        adventureFiles.has(href)
      ) {
        const source = join(root, "docs", "demo", href);
        if (!lstatSync(source).isFile()) {
          throw new Error(
            `Expected a regular file for adventure download: ${href}`,
          );
        }
        const target = join(outputDir, "docs", "demo", href);
        mkdirSync(dirname(target), { recursive: true });
        copyFileSync(source, target);
        return `<a download href="${href}">${text}</a>`;
      }
      return `<a href="${escapeAttribute(rewriteMarkdownHref(href, relativePath))}">${text}</a>`;
    });
}

function rewriteMarkdownHref(href, relativePath) {
  const normalized = href.trim();
  if (normalized.startsWith("#")) return normalized;
  const scheme = normalized.match(/^([a-z][a-z0-9+.-]*):/i)?.[1]?.toLowerCase();
  if (scheme)
    return ["http", "https", "mailto"].includes(scheme) ? normalized : "#";
  if (normalized.startsWith("//")) return "#";
  const [path, hash = ""] = normalized.split("#");
  if (!path.endsWith(".md")) return normalized;
  const sourceDir = dirname(relativePath).replaceAll("\\", "/");
  const target = join(sourceDir, path)
    .replaceAll("\\", "/")
    .replace(/\.md$/i, ".html");
  return `${relativeLink(relativePath, target)}${hash ? `#${hash}` : ""}`;
}

function relativeLink(fromRelativePath, targetRelativePath) {
  const fromDir = dirname(fromRelativePath).replaceAll("\\", "/");
  const target = targetRelativePath.replaceAll("\\", "/");
  let link = relative(fromDir === "." ? "" : fromDir, target).replaceAll(
    "\\",
    "/",
  );
  if (!link.startsWith(".")) link = `./${link}`;
  return link;
}

function pageTitle(markdown, fallback) {
  return markdown.match(/^#\s+(.+)$/m)?.[1]?.trim() ?? fallback;
}

function escapeHtml(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function escapeAttribute(value) {
  return escapeHtml(value).replaceAll('"', "&quot;");
}

function siteCss() {
  return `
body { margin: 0; font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #172026; background: #f7f8f5; line-height: 1.6; }
header { position: sticky; top: 0; display: flex; justify-content: space-between; gap: 1rem; padding: 1rem clamp(1rem, 4vw, 3rem); background: #ffffff; border-bottom: 1px solid #d8ded2; }
header a { color: #0f4c45; font-weight: 700; text-decoration: none; }
nav { display: flex; flex-wrap: wrap; gap: 1rem; }
main { max-width: 960px; margin: 0 auto; padding: 2rem clamp(1rem, 4vw, 3rem) 4rem; overflow-wrap: anywhere; }
h1, h2, h3, h4, h5, h6 { line-height: 1.25; color: #10231f; scroll-margin-top: 5rem; }
@media (max-width: 40rem) {
  header { position: static; flex-wrap: wrap; }
  h1, h2, h3, h4, h5, h6 { scroll-margin-top: 1rem; }
}
a { color: #0f5f86; }
.table-scroll { overflow-x: auto; }
table { width: 100%; border-collapse: collapse; text-align: left; overflow-wrap: normal; }
th, td { padding: .6rem .8rem; border-bottom: 1px solid #d8ded2; vertical-align: top; }
th { background: #e8ece4; color: #10231f; }
:not(pre) > code { padding: 0.1rem 0.3rem; border-radius: 4px; background: #e8ece4; }
pre { white-space: pre-wrap; padding: 1rem; border-radius: 8px; background: #172026; color: #f7f8f5; }
@media (max-width: 40rem) {
  th, td { padding: .5rem .35rem; font-size: .9rem; }
  ol, ul { padding-inline-start: 1.5rem; }
}
li { margin: 0.3rem 0; }
`;
}
