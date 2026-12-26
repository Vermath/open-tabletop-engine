import { randomUUID } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const scannerImage = "anchore/syft:latest@sha256:b4f1df79f97b817682d8b5ff941eb6bfe74f6172553a5e312c75bbc2eabc405c";
const dockerfile = resolve(valueAfter("--dockerfile") ?? "infra/docker/api.Dockerfile");
const output = resolve(valueAfter("--output") ?? ".codex-artifacts/sbom/open-tabletop-api-image.cdx.json");
const image = valueAfter("--image") ?? "open-tabletop-api:sbom-scan";

// Each run owns a temporary tag. Never replace or remove the caller's image.
const tag = `open-tabletop-sbom:${randomUUID()}`;
const temp = mkdtempSync(join(tmpdir(), "otte-sbom-"));
try {
  const archive = join(temp, "image.tar");
  run("docker", ["build", "--file", dockerfile, "--tag", tag, "."], "container image build");
  try {
    run("docker", ["image", "save", "--output", archive, tag], "container image export");
  } finally {
    spawnSync("docker", ["image", "rm", tag], { stdio: "ignore" });
  }
  // Keep the directory private. The scanner's unprivileged user only gets
  // the archive, mounted read-only, with no network or Docker daemon access.
  chmodSync(archive, 0o644);
  const scan = spawnSync("docker", [
    "run", "--rm", "--network=none", "--read-only", "--user", "65532:65532",
    "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
    "--env", "SYFT_CHECK_FOR_APP_UPDATE=false", "--env", "HOME=/tmp",
    "--tmpfs", "/tmp:rw,noexec,nosuid,nodev,size=3g,mode=1777",
    "--mount", `type=bind,src=${archive},dst=/image.tar,readonly`,
    scannerImage,
    "scan", "docker-archive:/image.tar", "--source-name", image,
    "--output", "cyclonedx-json",
  ], { cwd: process.cwd(), encoding: "utf8", maxBuffer: 128 * 1024 * 1024 });
  if (scan.status !== 0) throw new Error(`container SBOM scan failed (${scan.status ?? "no exit code"}): ${bounded(scan.stderr)}`);
  const document = JSON.parse(scan.stdout);
  if (document.bomFormat !== "CycloneDX" || !Array.isArray(document.components) || document.components.length === 0) {
    throw new Error("container SBOM scanner returned an empty or invalid CycloneDX document");
  }
  document.metadata ??= {};
  document.metadata.properties = [
    ...(Array.isArray(document.metadata.properties) ? document.metadata.properties : []),
    { name: "open-tabletop.scan.target", value: "built-container-image" },
    { name: "open-tabletop.image.name", value: image },
    { name: "open-tabletop.scanner.image", value: scannerImage },
  ];
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, `${JSON.stringify(document, null, 2)}\n`, { mode: 0o600 });
  process.stdout.write(`Wrote built-image CycloneDX SBOM with ${document.components.length} components to ${output}\n`);
} finally {
  rmSync(temp, { recursive: true, force: true });
}

function valueAfter(flag) {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function run(command, args, label) {
  const result = spawnSync(command, args, { cwd: process.cwd(), stdio: "inherit" });
  if (result.status !== 0) throw new Error(`${label} failed with exit code ${result.status ?? "unknown"}`);
}

function bounded(value) {
  return String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").slice(-4_096);
}
