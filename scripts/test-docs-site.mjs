import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { publicMedia } from "./docs-media.mjs";
import { releaseEvidenceGates } from "./v1-release-gates.mjs";

const repoRoot = process.cwd();
const builder = join(repoRoot, "scripts", "build-docs-site.mjs");
const finalEvidenceTerms = releaseEvidenceGates.map((gate) => {
  assert(
    gate.publicDocsTerm,
    `release evidence gate ${gate.name} must define publicDocsTerm`,
  );
  return gate.publicDocsTerm;
});
const finalEvidenceText = finalEvidenceTerms
  .join(", ")
  .replace(/, ([^,]+)$/, ", and $1");

runPassesWithRequiredDocsAndExcludedInternalLogs();
runCopiesOnlyPublicMedia();
runCopiesOnlyLinkedAdventureDownloads();
runFailsWhenRequiredReleasePageLeaksLocalPath();
runFailsWhenPublicDocsLinkIsBroken();
runChecksHeadingLinks();
runChecksReportReferences();
runFailsWhenPublicDocsLinkTargetsExcludedSource();
runNeutralizesUnsafeLinkProtocols();
runFailsWhenReleaseGateCommandsAreMissing();
runFailsWhenCurrentHostedReleaseSmokeCommitIsMissing();

console.log("docs site publication guard tests passed.");

function runPassesWithRequiredDocsAndExcludedInternalLogs() {
  const root = fixtureRoot();
  writeRequiredDocs(root);
  writeFileSync(
    join(root, "docs", "verification", "mvp-progress.md"),
    "# Internal MVP Progress\n\nLocal run: D:\\internal\\repo\n",
  );

  try {
    const result = runBuilder(root);
    assert(result.status === 0, result.stderr);
    assert(
      !existsSync(
        join(
          root,
          "dist",
          "docs-site",
          "docs",
          "verification",
          "mvp-progress.html",
        ),
      ),
      "excluded internal log should not render",
    );
    const manifest = JSON.parse(
      readFileSync(
        join(root, "dist", "docs-site", "site-manifest.json"),
        "utf8",
      ),
    );
    assert(
      !manifest.sources.includes("docs/verification/mvp-progress.md"),
      "excluded internal log should not appear in manifest",
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function runCopiesOnlyPublicMedia() {
  const root = fixtureRoot();
  try {
    writeRequiredDocs(root);
    const media = join(root, "docs", "media");
    const built = join(root, "dist", "docs-site", "docs", "media");
    writeFileSync(join(media, "Clips", "session.mp3"), "private recording");
    writeFileSync(join(media, "Press", "notes.md"), "private draft");
    const result = runBuilder(root);
    assert(result.status === 0, result.stderr);
    for (const file of publicMedia) {
      assert(
        readFileSync(join(built, file), "utf8") === file,
        `missing or changed media: ${file}`,
      );
    }
    assert(!existsSync(join(built, "Clips", "session.mp3")), "private clip");
    assert(!existsSync(join(built, "Press", "notes.html")), "private draft");
    rmSync(join(media, "Start.html"));
    const missing = runBuilder(root);
    assert(
      missing.status !== 0 && missing.stderr.includes("Start.html"),
      "a missing gallery should block publication",
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function runCopiesOnlyLinkedAdventureDownloads() {
  const root = fixtureRoot();
  writeRequiredDocs(root);
  const demo = join(root, "docs", "demo");
  const built = join(root, "dist", "docs-site", "docs", "demo");
  mkdirSync(join(demo, "characters"), { recursive: true });
  const downloads = ["low-water.ottx.json", "characters/cleric.json"];
  const privateFiles = ["session.ottx.json", "characters/private.json"];
  const links = [...downloads, ...privateFiles];
  writeFileSync(
    join(demo, "low-water.md"),
    links.map((file) => `- [Get this file](${file})`).join("\n"),
  );
  for (const file of [...links, "characters/druid.json"]) {
    writeFileSync(join(demo, file), JSON.stringify({ file }));
  }
  try {
    const result = runBuilder(root);
    assert(result.status === 0, result.stderr);
    const page = readFileSync(join(built, "low-water.html"), "utf8");
    for (const file of downloads) {
      assert(
        page.includes(`<a download href="${file}">`),
        `missing link to ${file}`,
      );
      assert(
        readFileSync(join(demo, file)).equals(readFileSync(join(built, file))),
        `download differs from ${file}`,
      );
    }
    for (const file of [...privateFiles, "characters/druid.json"]) {
      assert(!existsSync(join(built, file)), `unexpected download of ${file}`);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function runFailsWhenRequiredReleasePageLeaksLocalPath() {
  const root = fixtureRoot();
  writeRequiredDocs(root);
  writeFileSync(
    join(root, "docs", "verification", "release-workflow-evidence.md"),
    "# Release Workflow Evidence\n\nLocal path: D:\\internal\\repo\n",
  );

  try {
    const result = runBuilder(root);
    assert(
      result.status === 1,
      "docs check should fail when a required release page leaks a local path",
    );
    assert(
      result.stderr.includes(
        "Docs site build found local filesystem paths in public docs",
      ),
      "docs check should explain local path leak",
    );
    assert(
      result.stderr.includes(
        "docs/verification/release-workflow-evidence.md:3",
      ),
      "docs check should name the leaking release page",
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function runFailsWhenPublicDocsLinkIsBroken() {
  const root = fixtureRoot();
  writeRequiredDocs(root);
  writeFileSync(
    join(root, "docs", "site", "index.md"),
    "# Public Docs\n\n- [Missing](../missing-page.md)\n",
  );

  try {
    const result = runBuilder(root);
    assert(
      result.status === 1,
      "docs check should fail when a public docs link is broken",
    );
    assert(
      result.stderr.includes("Docs site build found broken markdown links"),
      "docs check should explain broken markdown links",
    );
    assert(
      result.stderr.includes("docs/site/index.md -> ../missing-page.md"),
      "docs check should name the broken source and target",
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function runChecksReportReferences() {
  const root = fixtureRoot();
  try {
    writeRequiredDocs(root);
    const directory = join(root, "docs", "verification");
    const report = join(directory, "proof.md");
    const source = join(root, "tests", "example.ts");
    mkdirSync(dirname(source), { recursive: true });
    mkdirSync(join(root, "output"));
    writeFileSync(source, "example");
    writeFileSync(join(directory, "summary.json"), "{}");
    writeFileSync(join(root, "output", "private.json"), "private data");
    writeFileSync(
      report,
      [
        "# Report",
        "[Source](../../tests/example.ts#L2)",
        "[Summary](summary.json)",
        "[Trace](../../output/private.json)",
        "[Other](https://example.org/output/external.json)",
      ].join("\n"),
    );
    const res = runBuilder(root);
    assert(res.status === 0, res.stderr);
    const site = join(root, "dist", "docs-site");
    const html = readFileSync(
      join(site, "docs", "verification", "proof.html"),
      "utf8",
    );
    assert(html.includes('/blob/main/tests/example.ts#L2"'), "source link");
    assert(
      html.includes('/blob/main/docs/verification/summary.json"'),
      "evidence link",
    );
    assert(
      html.includes('href="https://example.org/output/external.json"'),
      "external link",
    );
    assert(
      html.includes("local file <code>output/private.json</code>"),
      "local evidence label",
    );
    assert(
      !html.includes("private data") && !html.includes('href="../../output/'),
      "local contents stay private",
    );
    for (const file of [
      "tests/example.ts",
      "docs/verification/summary.json",
      "output/private.json",
    ]) {
      assert(!existsSync(join(site, file)), "unexpected copy of " + file);
    }
    writeFileSync(report, "[Broken](missing.json)");
    const broken = runBuilder(root);
    assert(
      broken.status === 1 && broken.stderr.includes("proof.md -> missing.json"),
      "missing report file",
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function runChecksHeadingLinks() {
  const root = fixtureRoot();
  try {
    writeRequiredDocs(root);
    const notes = join(root, "docs", "notes.md");
    const content = [
      "# Notes",
      "[Return](#sound-effects-and-ambience-1)",
      "[Release](release/v1.0.md#release-gate)",
      "[Café](#caf%C3%A9)",
      "## Sound effects and ambience",
      "1. Open **AI Studio**.",
      "2. Select **Sound**.",
      "- Keep `**` literal in code.",
      "3. Preview the sound.",
      "| Choice | Link lifetime |",
      "| --- | ---: |",
      "| **Cloudflare Tunnel** | One \\| session |",
      "| Relay | <reusable> |",
      "## Sound effects and `ambience`!",
      "### Café",
      "```",
      "# Comment",
      "a < b",
      "```",
    ].join("\n");
    writeFileSync(notes, content);
    const result = runBuilder(root);
    assert(result.status === 0, result.stderr);
    const html = readFileSync(
      join(root, "dist", "docs-site", "docs", "notes.html"),
      "utf8",
    );
    assert(html.includes('<h2 id="sound-effects-and-ambience">'), "heading");
    assert(html.includes('<h2 id="sound-effects-and-ambience-1">'), "repeat");
    assert(html.includes('href="./release/v1.0.html#release-gate"'), "link");
    assert(
      html.includes("<ol>\n        <li>Open <strong>AI Studio</strong>."),
      "numbered steps",
    );
    assert(
      html.includes("Select <strong>Sound</strong>.</li>\n      </ol>"),
      "end of steps",
    );
    assert(
      html.includes("<ul>\n        <li>Keep <code>**</code> literal"),
      "code in bullet",
    );
    assert(html.includes('<ol start="3">'), "resumed steps");
    assert(
      html.includes('<th scope="col">Link lifetime</th>'),
      "column header",
    );
    assert(
      html.includes(
        "<td><strong>Cloudflare Tunnel</strong></td><td>One | session</td>",
      ),
      "table row",
    );
    assert(html.includes("<td>&lt;reusable&gt;</td>"), "escaped cell");
    assert(
      html.includes("<pre><code># Comment\na &lt; b</code></pre>"),
      "verbatim code",
    );
    writeFileSync(
      notes,
      content +
        "\n[Code](#comment) [Missing](release/v1.0.md#missing) [Bad](#%)",
    );
    const broken = runBuilder(root);
    assert(broken.status === 1, "missing sections should block publication");
    for (const link of ["#comment", "release/v1.0.md#missing", "#%"]) {
      assert(broken.stderr.includes("docs/notes.md -> " + link), link);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function runFailsWhenPublicDocsLinkTargetsExcludedSource() {
  const root = fixtureRoot();
  writeRequiredDocs(root);
  const excludedPath = join(
    root,
    "docs",
    "verification",
    "v0.3-dogfood-acceptance.md",
  );
  writeFileSync(excludedPath, "# Internal acceptance evidence\n");
  writeFileSync(
    join(root, "CHANGELOG.md"),
    "# Changelog\n\n[Internal evidence](docs/verification/v0.3-dogfood-acceptance.md)\n",
  );

  try {
    const result = runBuilder(root);
    assert(
      result.status === 1,
      "docs check should fail when a public page links to an excluded source",
    );
    assert(
      result.stderr.includes(
        "CHANGELOG.md -> docs/verification/v0.3-dogfood-acceptance.md",
      ),
      "docs check should name the public link to the unpublished target",
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function runNeutralizesUnsafeLinkProtocols() {
  const root = fixtureRoot();
  writeRequiredDocs(root);
  const indexPath = join(root, "docs", "site", "index.md");
  writeFileSync(
    indexPath,
    `${readFileSync(indexPath, "utf8")}\n[Unsafe](javascript:alert(document.domain))\n[Data](data:text/html,unsafe)\n`,
  );

  try {
    const result = runBuilder(root);
    assert(
      result.status === 0,
      "docs check should render while neutralizing unsafe link protocols",
    );
    const html = readFileSync(
      join(root, "dist", "docs-site", "docs", "site", "index.html"),
      "utf8",
    );
    assert(
      !html.includes("javascript:"),
      "rendered docs must not retain javascript links",
    );
    assert(
      !html.includes("data:text/html"),
      "rendered docs must not retain data links",
    );
    assert(
      html.includes('<a href="#">Unsafe</a>'),
      "unsafe links should render as inert anchors",
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function runFailsWhenReleaseGateCommandsAreMissing() {
  const root = fixtureRoot();
  writeRequiredDocs(root);
  writeFileSync(
    join(root, "docs", "release", "v1.0.md"),
    "# v1.0\n\n## Release Gate\n\n```bash\npnpm release:smoke\npnpm v1:evidence:check\n```\n",
  );

  try {
    const result = runBuilder(root);
    assert(
      result.status === 1,
      "docs check should fail when release gate commands are missing",
    );
    assert(
      result.stderr.includes(
        "Docs site build found missing release-gate references",
      ),
      "docs check should explain missing release gate references",
    );
    assert(
      result.stderr.includes(
        "docs/release/v1.0.md missing pnpm v1:completion:audit",
      ),
      "docs check should name missing release note aggregate audit",
    );
    assert(
      result.stderr.includes(
        "docs/release/v1.0.md missing pnpm v1:issues:check",
      ),
      "docs check should name missing release note issue gate",
    );
    assert(
      result.stderr.includes(
        "docs/release/v1.0.md missing final evidence gate: assistive-technology",
      ),
      "docs check should name missing final evidence gate",
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function runFailsWhenCurrentHostedReleaseSmokeCommitIsMissing() {
  const root = fixtureRoot();
  writeRequiredDocs(root);
  writeFileSync(
    join(root, "docs", "verification", "v1-release-owner-handoff.md"),
    `# v1 Release Owner Handoff\n\nRemaining final evidence gates: ${finalEvidenceText}.\n`,
  );

  try {
    const result = runBuilder(root);
    assert(
      result.status === 1,
      "docs check should fail when current release evidence commit is missing",
    );
    assert(
      result.stderr.includes(
        "Docs site build found stale release evidence references",
      ),
      "docs check should explain stale release evidence",
    );
    assert(
      result.stderr.includes(
        `docs/verification/v1-release-owner-handoff.md missing current hosted release-smoke commit ${fixtureReleaseCommit()}`,
      ),
      "docs check should name the stale owner handoff",
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function fixtureRoot() {
  const root = mkdtempSync(join(tmpdir(), "otte-docs-site-"));
  mkdirSync(join(root, "docs", "deployment"), { recursive: true });
  mkdirSync(join(root, "docs", "release"), { recursive: true });
  mkdirSync(join(root, "docs", "site"), { recursive: true });
  mkdirSync(join(root, "docs", "verification"), { recursive: true });
  return root;
}

function writeRequiredDocs(root) {
  for (const file of publicMedia) {
    const path = join(root, "docs", "media", file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, file);
  }
  writeFileSync(
    join(root, "README.md"),
    "# README\n\nSee [release notes](docs/release/v1.0.md).\n",
  );
  writeFileSync(join(root, "CHANGELOG.md"), "# Changelog\n");
  writeFileSync(
    join(root, "docs", "site", "index.md"),
    "# Public Docs\n\n- [Release notes](../release/v1.0.md)\n\nRun `pnpm release:smoke`, `pnpm v1:completion:audit`, `pnpm v1:evidence:check`, and `pnpm v1:issues:check`.\n",
  );
  writeFileSync(
    join(root, "docs", "release", "v1.0.md"),
    `# v1.0\n\n## Release Gate\n\n\`\`\`bash\npnpm release:smoke\npnpm v1:completion:audit\npnpm v1:evidence:check\npnpm v1:issues:check\n\`\`\`\n\nRecord final ${finalEvidenceText} evidence before publishing.\n`,
  );
  writeFileSync(
    join(root, "docs", "release", "v1-release-checklist.md"),
    `# v1 Release Checklist\n\nFinal evidence gates: ${finalEvidenceText}.\n`,
  );
  writeFileSync(
    join(root, "docs", "deployment", "hosted-deployment-recipes.md"),
    "# Hosted Deployment Recipes\n",
  );
  writeFileSync(
    join(root, "docs", "prd-v1-gap-closure.md"),
    `# v1 Gap Closure PRD\n\nCurrent hosted release-smoke commit: ${fixtureReleaseCommit()}.\n\nRemaining final evidence gates: ${finalEvidenceText}.\n`,
  );
  writeFileSync(
    join(root, "docs", "verification", "v1-gap-closure-completion-audit.md"),
    `# v1 Gap Closure Completion Audit\n\nRemaining final evidence gates: ${finalEvidenceText}.\n`,
  );
  writeFileSync(
    join(root, "docs", "verification", "v1-release-owner-handoff.md"),
    `# v1 Release Owner Handoff\n\nCurrent hosted release-smoke commit: ${fixtureReleaseCommit()}.\n\nRemaining final evidence gates: ${finalEvidenceText}.\n`,
  );
  writeFileSync(
    join(root, "docs", "verification", "release-workflow-evidence.md"),
    `# Release Workflow Evidence\n\n## Hosted Workflow Evidence: Release Smoke\n\n- Commit SHA: \`${fixtureReleaseCommit()}\`\n- Result: pass\n- Release command or build command: \`pnpm release:smoke\`\n`,
  );
  for (const gate of releaseEvidenceGates) {
    const evidencePath = join(root, gate.evidence);
    if (existsSync(evidencePath)) continue;
    mkdirSync(dirname(evidencePath), { recursive: true });
    writeFileSync(evidencePath, `# ${gate.name} Evidence\n`);
  }
}

function runBuilder(root) {
  const result = spawnSync(process.execPath, [builder, "--check"], {
    cwd: root,
    encoding: "utf8",
  });
  if (result.error) throw result.error;
  return result;
}

function fixtureReleaseCommit() {
  return "0123456789abcdef0123456789abcdef01234567";
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}
