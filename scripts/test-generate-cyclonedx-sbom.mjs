import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const repoRoot = process.cwd();
const generator = join(repoRoot, "scripts", "generate-cyclonedx-sbom.mjs");
const root = mkdtempSync(join(tmpdir(), "otte-sbom-"));
const appPath = join(root, "app");
const sharedPath = join(root, "shared");
const outputPath = join(root, "output", "desktop.cdx.json");

try {
  writeManifest(appPath, {
    name: "@example/desktop",
    version: "2.0.0",
    license: "AGPL-3.0-only",
  });
  writeManifest(sharedPath, {
    name: "@example/shared",
    version: "1.2.3",
    license: "MIT",
  });

  const inventory = [
    {
      name: "@example/desktop",
      version: "2.0.0",
      path: appPath,
      dependencies: {
        "@example/shared": {
          from: "@example/shared",
          version: "link:../shared",
          path: sharedPath,
        },
      },
      optionalDependencies: {
        "@example/other-platform": {
          name: "@example/other-platform",
          version: "9.0.0",
          path: join(root, "not-installed"),
        },
      },
    },
  ];
  const result = spawnSync(
    process.execPath,
    [generator, "--output", outputPath, "--platform", "test-platform"],
    {
      cwd: repoRoot,
      input: JSON.stringify(inventory),
      encoding: "utf8",
    },
  );
  assert(result.status === 0, `SBOM generator failed: ${result.stderr}`);

  const document = JSON.parse(readFileSync(outputPath, "utf8"));
  const shared = document.components.find(
    (component) => component.name === "@example/shared",
  );
  assert(shared, "linked workspace dependency should be included");
  assert(
    shared.version === "1.2.3",
    "linked workspace dependency should use its package manifest version",
  );
  assert(
    shared.purl === "pkg:npm/%40example/shared@1.2.3",
    "linked workspace dependency should have a portable npm package URL",
  );
  assert(
    !JSON.stringify(document).includes("link%3A"),
    "SBOM must not encode machine-local link: dependency specs as versions",
  );
  assert(
    !document.components.some(
      (component) => component.name === "@example/other-platform",
    ),
    "SBOM should omit optional packages that are not installed on the build platform",
  );
  const rootDependency = document.dependencies.find(
    (dependency) => dependency.ref === document.metadata.component["bom-ref"],
  );
  assert(
    rootDependency?.dependsOn.includes(shared["bom-ref"]),
    "root dependency graph should reference the linked workspace component",
  );
  assert(
    document.metadata.properties.some(
      (property) =>
        property.name === "open-tabletop.build.platform" &&
        property.value === "test-platform",
    ),
    "SBOM should record the requested build platform",
  );
  assert(!document.components.some((entry) => entry.name === "electron"), "Services should omit desktop runtimes");

  writeManifest(appPath, { name: "@open-tabletop/desktop", version: "2.0.0" });
  const runtimePath = join(root, "packaged-runtime.json");
  const runtime = {
    appVersion: "2.0.0", platform: "darwin", arch: "arm64",
    electron: "45.8.2", chromium: "151.0.8000.12", node: "26.1.0",
  };
  function desktop(platform, evidence) {
    if (evidence) writeFileSync(runtimePath, JSON.stringify(evidence));
    return spawnSync(process.execPath, [
      generator, "--output", outputPath, "--platform", platform,
      ...(evidence ? ["--runtime", runtimePath] : []),
    ], { input: JSON.stringify(inventory), encoding: "utf8" });
  }
  assert(desktop("macos-arm64").status !== 0, "Desktop SBOM requires measured runtime data");
  assert(desktop("macos-x64", runtime).status !== 0, "Wrong architecture should fail");
  assert(desktop("windows-arm64", runtime).status !== 0, "Wrong OS should fail");
  assert(desktop("macos-arm64", { ...runtime, appVersion: "1.0" }).status !== 0, "Stale app version should fail");
  assert(desktop("macos-arm64", { ...runtime, node: undefined }).status !== 0, "Missing Node version should fail");
  for (const [platform, os, arch] of [
    ["macos-arm64", "darwin", "arm64"], ["macos-x64", "darwin", "x64"],
    ["windows-x64", "win32", "x64"], ["linux-x64", "linux", "x64"],
  ]) {
    const run = desktop(platform, { ...runtime, platform: os, arch });
    assert(run.status === 0, run.stderr);
    const bom = JSON.parse(readFileSync(outputPath, "utf8"));
    const component = (name) => bom.components.find((entry) => entry.name === name);
    const children = (entry) => bom.dependencies.find((dep) => dep.ref === entry["bom-ref"]).dependsOn;
    const electron = component("electron");
    assert(electron.version === runtime.electron, "Unexpected Electron version");
    assert(electron.purl.endsWith("?arch=" + arch + "&os=" + platform.split("-")[0]), "Wrong target");
    assert(children(bom.metadata.component).includes(electron["bom-ref"]), "App must depend on Electron");
    assert(children(bom.metadata.component).includes(shared["bom-ref"]), "Preserve workspace dependencies");
    assert(!component("@example/other-platform"), "Omit absent optional binaries");
    for (const [name, version] of [["chromium", runtime.chromium], ["nodejs", runtime.node]]) {
      assert(component(name).version === version, "Wrong runtime version for " + name);
      assert(children(electron).includes(component(name)["bom-ref"]), "Missing Electron dependency on " + name);
    }
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}

console.log("CycloneDX SBOM generator tests passed.");

function writeManifest(path, manifest) {
  mkdirSync(path, { recursive: true });
  writeFileSync(
    join(path, "package.json"),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
