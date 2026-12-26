import { readFileSync, readdirSync } from "node:fs";
import { dirname, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { assetDeliveryBase } from "./asset-operations.js";

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

function readWorkspaceFile(path: string): string {
  return readFileSync(resolve(rootDir, path), "utf8");
}

describe("deployment smoke", () => {
  it("tracks the web bundle's shared source and art in Turbo and Railway", () => {
    const { tasks } = JSON.parse(readWorkspaceFile("apps/web/turbo.json"));
    const { watchPatterns } = JSON.parse(readWorkspaceFile("railway.web.json")).build;
    const { dependencies } = JSON.parse(readWorkspaceFile("apps/web/package.json"));
    const directInputs = [
      "apps/api/demo-art/NOTICE", "apps/api/demo-art/ember-vault.webp",
      "apps/api/demo-art/previews/ember-vault-thumbnail.webp", "apps/api/src/build-fingerprint.ts",
    ];
    for (const task of ["build", "build:table", "test"]) {
      const inputs: string[] = tasks[task].inputs;
      expect(inputs).toContain("$TURBO_DEFAULT$");
      for (const file of directInputs) {
        expect(inputs.some(pattern => posix.matchesGlob("$TURBO_ROOT$/" + file, pattern)), task + " " + file).toBe(true);
      }
    }
    // The web tests import SDK sources directly, independent of the built package.
    expect(tasks.test.inputs.some((pattern: string) => posix.matchesGlob("$TURBO_ROOT$/packages/system-sdk/src/index.ts", pattern))).toBe(true);
    const shared = Object.keys(dependencies).filter(name => name.startsWith("@open-tabletop/"));
    const sources = shared.map(name => name.replace("@open-tabletop/", "packages/") + "/src/index.ts");
    for (const file of [...directInputs, ...sources]) {
      expect(watchPatterns.some((pattern: string) => posix.matchesGlob(file, pattern)), file).toBe(true);
    }
  });

  it("serves Railway assets through the public origin while preserving explicit delivery settings", () => {
    const headers = { host: "tabletop-api.railway.internal:8080", "x-forwarded-proto": "https" };
    try {
      vi.stubEnv("OTTE_ASSET_CDN_BASE_URL", "");
      vi.stubEnv("OTTE_PUBLIC_URL", "");
      vi.stubEnv("OTTE_WEB_ORIGIN", "https://table.example/");
      expect(assetDeliveryBase(headers)).toBe("https://table.example");
      expect(assetDeliveryBase({ ...headers, host: "api.example" })).toBe("https://api.example");
      vi.stubEnv("OTTE_PUBLIC_URL", "https://api.example");
      expect(assetDeliveryBase(headers)).toBe("https://api.example");
      vi.stubEnv("OTTE_ASSET_CDN_BASE_URL", "https://cdn.example");
      expect(assetDeliveryBase(headers)).toBe("https://cdn.example");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("pins third-party actions and uses the same Node release in CI and Docker", () => {
    const nodeVersion = readWorkspaceFile(".nvmrc").trim();
    expect(nodeVersion).toMatch(/^\d+\.\d+\.\d+$/);
    for (const service of ["api", "web", "worker"]) {
      const base = readWorkspaceFile(`infra/docker/${service}.Dockerfile`).split("\n")[0];
      expect(base).toContain(`FROM node:${nodeVersion}-alpine@sha256:`);
      expect(base).toMatch(/@sha256:[a-f0-9]{64} AS base$/);
    }

    const workflowDirectory = resolve(rootDir, ".github/workflows");
    for (const file of readdirSync(workflowDirectory).filter((name) =>
      name.endsWith(".yml"),
    )) {
      const workflow = readWorkspaceFile(`.github/workflows/${file}`);
      if (/^  pull_request:/m.test(workflow)) {
        const runners = [...workflow.matchAll(/^    runs-on: (.*)$/gm)];
        expect(runners.length, file).toBeGreaterThan(0);
        for (const [, runner] of runners) {
          expect(runner, file).toBe("ubuntu-latest");
        }
      }
      const nodeSetups = workflow.split("uses: actions/setup-node@").slice(1);
      for (const setup of nodeSetups) {
        const step = setup.split(/\n\s*- /, 1)[0];
        const version = file === "v1-completion-audit.yml"
          ? `node-version: ${nodeVersion}`
          : "node-version-file: .nvmrc";
        expect(step, file).toContain(version);
      }
      const actionReferences = [
        ...workflow.matchAll(
          /^\s*(?:-\s+)?uses:\s+["']?([^#\s"']+)["']?\s*(?:#.*)?$/gm,
        ),
      ].map((match) => match[1]);
      expect(
        actionReferences.length,
        `${file} should use at least one action`,
      ).toBeGreaterThan(0);
      for (const reference of actionReferences) {
        expect(
          reference,
          `${file} must pin ${reference} to a full commit SHA`,
        ).toMatch(/^[^@]+@[0-9a-f]{40}$/i);
      }
    }
  });

  it("keeps the release gate wired to Docker Compose and production-like deployment checks", () => {
    const packageJson = JSON.parse(readWorkspaceFile("package.json")) as {
      packageManager: string;
      scripts: Record<string, string>;
    };
    expect(packageJson.packageManager).toBe("pnpm@10.28.0");
    expect(packageJson.scripts["deployment:smoke"]).toBe(
      "turbo run build --filter=@open-tabletop/core... && pnpm --filter @open-tabletop/api exec vitest run src/deployment-smoke.test.ts",
    );
    expect(packageJson.scripts["release:smoke:offline"]).toBe(
      "pnpm release:smoke:checks && pnpm security:audit && pnpm e2e && pnpm release:smoke:runtime && pnpm release:smoke:packages",
    );
    for (const journey of ["playwright.bootstrap.config.ts", "playwright.demo.config.ts", "pnpm e2e:web-build", "pnpm e2e:calls"]) {
      expect(packageJson.scripts["e2e:builds"]).toContain(journey);
    }
    expect(packageJson.scripts["e2e:journeys"]).toBe("playwright test");
    expect(packageJson.scripts.e2e).toBe("pnpm e2e:journeys && pnpm e2e:builds");
    expect(packageJson.scripts["release:smoke:checks"]).toBe(
      "pnpm v1:worktree:check && pnpm gate:check:cold-pair && pnpm gate:diagnostics:test && pnpm gate:evidence:test && pnpm gate:plan:test",
    );
    expect(packageJson.scripts["security:audit"]).toBe(
      "node scripts/audit-production-dependencies.mjs",
    );
    expect(packageJson.scripts["compose:env:init"]).toBe(
      "node scripts/init-compose-env.mjs",
    );
    expect(packageJson.scripts["compose:env:test"]).toBe(
      "node scripts/test-init-compose-env.mjs",
    );
    expect(packageJson.scripts["sbom:api"]).toContain(
      "open-tabletop-api.cdx.json",
    );
    expect(packageJson.scripts["gate:fast"]).toBe(
      "pnpm deployment:smoke && pnpm --filter @open-tabletop/api-contracts test",
    );
    expect(packageJson.scripts["gate:evidence:record"]).toBe(
      "node scripts/record-release-evidence.mjs",
    );
    expect(packageJson.scripts["gate:evidence:check"]).toBe(
      "node scripts/check-release-gate-evidence.mjs --require-check-pair",
    );
    expect(packageJson.scripts["gate:evidence:test"]).toBe(
      "node scripts/test-release-gate-evidence.mjs",
    );
    expect(packageJson.scripts["gate:diagnostics:test"]).toBe(
      "node scripts/test-api-gate-diagnostics.mjs",
    );
    expect(packageJson.scripts["gate:check:cold-pair"]).toBe(
      "node scripts/record-release-gate-pair.mjs",
    );
    expect(packageJson.scripts["release:smoke"]).toBe(
      "pnpm release:smoke:offline && pnpm v1:issues:check",
    );
    expect(packageJson.scripts["release:smoke:runtime"]).toBe(
      "pnpm security:smoke && pnpm migration:smoke && pnpm deployment:smoke && pnpm compose:recovery:test && pnpm perf:smoke && pnpm perf:soak && pnpm perf:capacity",
    );
    expect(packageJson.scripts["release:smoke:packages"]).toBe(
      "pnpm sdk:check && pnpm docs:site:test && pnpm docs:site:check && pnpm compose:env:test && pnpm sbom:test && pnpm sbom:api && pnpm sbom:image:policy:test && pnpm sbom:image:api",
    );
    expect(packageJson.scripts["release:smoke"]).toContain("v1:issues:check");

    const lockfile = readWorkspaceFile("pnpm-lock.yaml");
    expect(lockfile).toContain("lockfileVersion: '9.0'");
    expect(lockfile).toContain("overrides:\n  '@babel/core': 7.29.6");
    expect(lockfile).toContain("tsx>esbuild: 0.28.1");
    const workspace = readWorkspaceFile("pnpm-workspace.yaml");
    // Desktop ships NSIS. Don't grant an install
    // script to its unused installer or silently pull its tooling back in.
    expect(lockfile).not.toContain("electron-winstaller@");
    expect(workspace).not.toContain("electron-winstaller: true");
    for (const dependency of [
      "electron",
      "esbuild",
      "sharp",
      "workerd",
    ]) {
      expect(workspace).toContain(`  ${dependency}: true`);
    }

    const workflow = readWorkspaceFile(".github/workflows/release-smoke.yml");
    expect(workflow).toContain(
      "group: release-smoke-${{ github.event.pull_request.number || github.run_id }}",
    );
    expect(workflow).toContain(
      "cancel-in-progress: ${{ github.event_name == 'pull_request' }}",
    );
    expect(workflow).toContain(
      "retention-days: ${{ github.event_name == 'pull_request' && 1 || 7 }}",
    );
    const shortRetention = "retention-days: ${{ github.event_name == 'pull_request' && 7 || 0 }}";
    expect(workflow.split("\n").filter((line) => line.trim() === shortRetention)).toHaveLength(2);
    expect(workflow).toContain("contents: read");
    expect(workflow).toContain("issues: read");
    expect(workflow).toContain("pnpm release:smoke:offline");
    expect(workflow).toContain("if: github.event_name == 'push'");
    expect(workflow).toContain("GH_TOKEN: ${{ github.token }}");
    expect(workflow).toContain("include-hidden-files: true");
    expect(workflow).toContain("if-no-files-found: error");
    expect(workflow).toContain("open-tabletop-api-sbom");
    expect(workflow).toContain(
      ".codex-artifacts/sbom/open-tabletop-api.cdx.json",
    );

    const identityWorkflow = readWorkspaceFile(
      ".github/workflows/identity-smoke.yml",
    );
    expect(identityWorkflow).toContain("workflow_dispatch:");
    expect(identityWorkflow).toContain("smoke_target:");
    expect(identityWorkflow).toContain("deployed-api");
    expect(identityWorkflow).toContain("local-sandbox");
    expect(identityWorkflow).toContain(
      "OTTE_IDENTITY_SMOKE_TARGET: ${{ inputs.smoke_target }}",
    );
    expect(identityWorkflow).toContain(
      "OTTE_IDENTITY_SMOKE_BASE_URL: ${{ secrets.OTTE_IDENTITY_SMOKE_BASE_URL }}",
    );
    expect(identityWorkflow).toContain(
      "OTTE_IDENTITY_SMOKE_ADMIN_TOKEN: ${{ secrets.OTTE_IDENTITY_SMOKE_ADMIN_TOKEN }}",
    );
    expect(identityWorkflow).toContain(
      "OTTE_SCIM_BEARER_TOKEN: ${{ secrets.OTTE_SCIM_BEARER_TOKEN }}",
    );
    expect(identityWorkflow).toContain(
      "Missing required identity-smoke secrets",
    );
    expect(identityWorkflow).toContain("run: pnpm identity:smoke");
    // The test imports the local API even when the smoke target is deployed.
    expect(packageJson.scripts["identity:smoke"]).toBe(
      "turbo run build --filter=@open-tabletop/api... && pnpm --filter @open-tabletop/api exec vitest run src/identity-smoke.test.ts",
    );

    const completionAuditWorkflow = readWorkspaceFile(
      ".github/workflows/v1-completion-audit.yml",
    );
    expect(completionAuditWorkflow).toContain("workflow_dispatch:");
    expect(completionAuditWorkflow).toContain("release_commit:");
    expect(completionAuditWorkflow).toContain(
      "OTTE_RELEASE_COMMIT: ${{ inputs.release_commit }}",
    );
    expect(completionAuditWorkflow).toContain(
      "ref: ${{ inputs.release_commit }}",
    );
    expect(completionAuditWorkflow).toContain("issues: read");
    expect(completionAuditWorkflow).toContain("GH_TOKEN: ${{ github.token }}");
    expect(completionAuditWorkflow).toContain(
      "release_commit must be a full 40-character SHA",
    );
    expect(completionAuditWorkflow).toContain("pnpm v1:completion:audit");

    const desktopReleaseWorkflow = readWorkspaceFile(
      ".github/workflows/desktop-release.yml",
    );
    expect(desktopReleaseWorkflow).toContain("pnpm audit --audit-level high");
    expect(desktopReleaseWorkflow).not.toContain("pnpm audit --prod");
    expect(desktopReleaseWorkflow.match(/--runtime apps\/desktop\/release\/packaged-runtime\.json/g)).toHaveLength(2);
    expect(desktopReleaseWorkflow).toContain("OTTE_DESKTOP_RELEASE_TARGET: windows");
    expect(desktopReleaseWorkflow).toContain("OTTE_DESKTOP_RELEASE_TARGET: macos");
    expect(desktopReleaseWorkflow).toContain("node apps/desktop/verify-mac-release.mjs");
    expect(desktopReleaseWorkflow).toContain("Get-AuthenticodeSignature -LiteralPath");
    expect(desktopReleaseWorkflow.match(/steps\.signature\.outputs\.status/g)).toHaveLength(2);
    expect(desktopReleaseWorkflow).toContain("jq -er .signing");
    expect(desktopReleaseWorkflow).toContain("body_path: RELEASE-NOTES.md");
    expect(desktopReleaseWorkflow).toContain(
      "Verify release tag matches desktop package version",
    );
    expect(desktopReleaseWorkflow).toContain(
      'desktop_version="$(node -p "require(\'./apps/desktop/package.json\').version\")"',
    );
    expect(desktopReleaseWorkflow).toContain(
      'expected_tag="desktop-v${desktop_version}"',
    );
    expect(desktopReleaseWorkflow).toContain(
      'for artifact in *.dmg "$sbom" "$provenance"; do',
    );
    expect(desktopReleaseWorkflow).toContain('if [ -f "$artifact" ]; then');
    expect(desktopReleaseWorkflow).toContain(
      'if [ "${#checksum_files[@]}" -ne 3 ]; then',
    );
    expect(desktopReleaseWorkflow).toContain(
      '[System.IO.File]::WriteAllText("$release/SHA256SUMS.txt", ($lines -join "`n") + "`n", [System.Text.UTF8Encoding]::new($false))',
    );
    expect(desktopReleaseWorkflow).toContain(
      "$checksumBytes -contains [byte]0x0d",
    );
    expect(desktopReleaseWorkflow).not.toMatch(
      /(?:Set-Content|Out-File)[^\r\n]*SHA256SUMS\.txt/i,
    );
    expect(desktopReleaseWorkflow).not.toContain("shasum -a 256 *");

    const docsSiteWorkflow = readWorkspaceFile(
      ".github/workflows/docs-site.yml",
    );
    expect(docsSiteWorkflow).toContain(
      "group: docs-site-${{ github.event_name == 'pull_request' && github.ref || 'publish' }}",
    );
    // Pages may only be configured, uploaded and deployed from main, even on manual dispatch.
    const docsDeployGuards = docsSiteWorkflow.match(/^\s+if: .*$/gm) ?? [];
    expect(docsDeployGuards.length).toBeGreaterThanOrEqual(2);
    for (const guard of docsDeployGuards) {
      expect(guard).toContain(
        "github.ref == 'refs/heads/main' && (github.event_name == 'push' || github.event_name == 'workflow_dispatch')",
      );
    }

    const compose = readWorkspaceFile("docker-compose.yml");
    expect(compose).toContain("context: ./infra/docker");
    expect(compose).toContain("dockerfile: minio.Dockerfile");
    const storageImage = readWorkspaceFile("infra/docker/minio.Dockerfile");
    expect(storageImage).toContain("minio-checksums/${TARGETARCH}.sha256");
    expect(storageImage).toContain(
      "sha256sum --strict --check /tmp/release.sha256",
    );
    for (const arch of ["amd64", "arm64", "ppc64le"]) {
      const checksums = readWorkspaceFile(
        `infra/docker/minio-checksums/${arch}.sha256`,
      );
      const files = checksums
        .trim()
        .split(/\r?\n/)
        .map((line) => {
          expect(line).toMatch(/^[a-f0-9]{64}  \S+$/);
          return line.slice(66);
        });
      expect(files.sort()).toEqual([
        "mc",
        "mc.minisig",
        "mc.sha256sum",
        "minio",
        "minio.minisig",
        "minio.sha256sum",
      ]);
    }
    expect(compose).toContain("dockerfile: infra/docker/api.Dockerfile");
    expect(compose).toContain("dockerfile: infra/docker/web.Dockerfile");
    expect(compose).toContain("dockerfile: infra/docker/worker.Dockerfile");
    expect(compose).toContain(
      "OTTE_SQLITE_PATH: /app/storage/opentabletop.sqlite",
    );
    expect(compose).toContain("OTTE_ASSET_STORAGE: ${OTTE_ASSET_STORAGE:-s3}");
    expect(compose).toContain("MINIO_ROOT_PASSWORD: ${MINIO_ROOT_PASSWORD:?");
    expect(compose).toContain(
      "OTTE_S3_SECRET_ACCESS_KEY: ${OTTE_S3_SECRET_ACCESS_KEY:?",
    );
    expect(compose).not.toContain("opentabletop-dev");
    expect(compose).toContain(
      "OTTE_S3_ALLOW_INSECURE_LOCAL_ENDPOINT: ${OTTE_S3_ALLOW_INSECURE_LOCAL_ENDPOINT:-true}",
    );
    expect(compose).toContain(
      "OTTE_ALLOW_LEGACY_USER_HEADER: ${OTTE_ALLOW_LEGACY_USER_HEADER:-false}",
    );
    expect(compose).toContain(
      "OTTE_PUBLIC_REGISTRATION: ${OTTE_PUBLIC_REGISTRATION:-false}",
    );
    expect(compose).toContain(
      "OTTE_TRUSTED_PROXY_HOPS: ${OTTE_TRUSTED_PROXY_HOPS:-1}",
    );
    expect(compose).toContain(
      "OTTE_SESSION_COOKIE_SECURE: ${OTTE_SESSION_COOKIE_SECURE:-false}",
    );
    expect(compose).toContain(
      "OTTE_ALLOW_INSECURE_LOCAL_SESSION_COOKIE: ${OTTE_ALLOW_INSECURE_LOCAL_SESSION_COOKIE:-true}",
    );
    expect(compose).toContain(
      "OTTE_PLUGIN_TRUST_POLICY: ${OTTE_PLUGIN_TRUST_POLICY:-require_trusted}",
    );
    expect(compose).toContain(
      "OTTE_PLUGIN_REVIEW_POLICY: ${OTTE_PLUGIN_REVIEW_POLICY:-require_approved}",
    );
    expect(compose).toContain("OTTE_PLUGIN_DIR: /app/storage/plugins");
    expect(compose).toContain("OTTE_BUNDLED_PLUGIN_DIR: /app/plugins");
    expect(compose).toContain("api-plugins:/app/storage/plugins");
    expect(compose).not.toContain("api-plugins:/app/plugins");
    expect(compose).toContain(
      "OTTE_AI_PROVIDER: ${OTTE_AI_PROVIDER:-codex-app-server}",
    );
    expect(compose).toContain(
      "OTTE_ASSET_URL_SIGNING_SECRET: ${OTTE_ASSET_URL_SIGNING_SECRET:?",
    );
    expect(compose).toContain(
      "OTTE_SQLITE_BACKUP_RETENTION_COUNT: ${OTTE_SQLITE_BACKUP_RETENTION_COUNT:-30}",
    );
    expect(compose).toContain(
      "OTTE_SQLITE_BACKUP_RUN_ON_START: ${OTTE_SQLITE_BACKUP_RUN_ON_START:-true}",
    );
    expect(compose).toContain(
      "OTTE_SQLITE_BACKUP_INTERVAL_SECONDS: ${OTTE_SQLITE_BACKUP_INTERVAL_SECONDS:-86400}",
    );
    expect(compose).toContain(
      "OTTE_SQLITE_BACKUP_REASON: ${OTTE_SQLITE_BACKUP_REASON:-compose-daily}",
    );
    expect(compose).toContain("VITE_API_URL: ${VITE_API_URL:-}");
    expect(compose).toContain(
      "OTTE_ASSET_CDN_BASE_URL: ${OTTE_ASSET_CDN_BASE_URL:-}",
    );
    expect(compose).toContain(
      "curl --noproxy 127.0.0.1 -fsS http://127.0.0.1:9000/minio/health/live",
    );
    expect(compose).toContain("wget -Y off -qO- http://127.0.0.1:4000/api/v1/health");
    expect(compose).toContain("wget -Y off -qO- http://127.0.0.1/api/v1/health");
    expect(compose).toContain("condition: service_healthy");
    expect(compose).toContain('OTTE_WORKER_LEASE_POLL: "true"');
    expect(compose).toContain(
      "OTTE_WORKER_PROFILE_ENABLED: ${OTTE_WORKER_PROFILE_ENABLED:-false}",
    );
    expect(compose).toContain(
      "OTTE_WORKER_TOKEN_HASHES: ${OTTE_WORKER_TOKEN_HASHES:-}",
    );
    expect(compose).toContain("OTTE_WORKER_TOKEN: ${OTTE_WORKER_TOKEN:-}");
    expect(compose).not.toContain(
      "OTTE_SESSION_TOKEN: ${OTTE_WORKER_SESSION_TOKEN:-}",
    );
    expect(compose).not.toContain("postgres:");
    expect(compose).not.toContain("redis:");
    expect(compose).not.toContain("POSTGRES_");
    expect(compose).not.toContain("REDIS_");
    expect(compose).toContain(
      "${INFRA_BIND_ADDRESS:-127.0.0.1}:${MINIO_API_PORT:-9000}:9000",
    );
    expect(compose).toContain(
      "${API_BIND_ADDRESS:-127.0.0.1}:${API_PORT:-4000}:4000",
    );
    expect(compose).toContain(
      "${WEB_BIND_ADDRESS:-127.0.0.1}:${WEB_PORT:-5173}:80",
    );
    expect(compose).not.toContain("OTTE_USER_ID:");
    expect(compose).toContain("api-storage:");
    expect(compose).toContain("api-uploads:");
    expect(compose).toContain("api-plugins:");

    const apiDockerfile = readWorkspaceFile("infra/docker/api.Dockerfile");
    expect(apiDockerfile).toContain(
      "pnpm turbo run build --filter=@open-tabletop/api...",
    );
    expect(apiDockerfile).toContain(
      "mkdir -p /app/storage/plugins /app/uploads",
    );
    expect(apiDockerfile).toContain(
      "chown -R node:node /app/storage /app/uploads",
    );
    const webDockerfile = readWorkspaceFile("infra/docker/web.Dockerfile");
    expect(webDockerfile).toContain(
      "pnpm turbo run build --filter=@open-tabletop/web...",
    );
    expect(webDockerfile).toContain(
      "COPY infra/docker/nginx.conf /etc/nginx/templates/default.conf.otte",
    );
    expect(webDockerfile).toContain(
      "COPY --chmod=755 infra/docker/render-web-nginx-config.sh /docker-entrypoint.d/15-render-otte-nginx-config.sh",
    );
    expect(readWorkspaceFile("infra/docker/worker.Dockerfile")).toContain(
      "pnpm turbo run build --filter=@open-tabletop/worker...",
    );
    // Node.js 25+ images no longer ship Corepack; `corepack enable` alone would fail.
    for (const dockerfile of ["api", "web", "worker"]) {
      expect(readWorkspaceFile(`infra/docker/${dockerfile}.Dockerfile`)).toMatch(
        /RUN npm install -g corepack@\d+\.\d+\.\d+ && corepack enable/,
      );
    }

    const composeEnvInitializer = readWorkspaceFile(
      "scripts/init-compose-env.mjs",
    );
    expect(composeEnvInitializer).toContain(
      'setEnvironmentValue(contents, "VITE_API_URL", "")',
    );
    expect(composeEnvInitializer).toContain("chmodSync(path, 0o600)");
    expect(composeEnvInitializer).toContain('spawnSync("icacls.exe"');
    const composeEnvTest = readWorkspaceFile(
      "scripts/test-init-compose-env.mjs",
    );
    expect(composeEnvTest).toContain('assert.equal(replaced.VITE_API_URL, "")');
    expect(composeEnvTest).toContain("assertRestrictedPermissions(output)");
    const environmentExample = readWorkspaceFile(".env.example");
    expect(environmentExample).toContain("MINIO_ROOT_PASSWORD=");
    expect(environmentExample).not.toContain("opentabletop-dev");

    const nginx = readWorkspaceFile("infra/docker/nginx.conf");
    expect(nginx).toContain("connect-src 'self'");
    expect(nginx).toContain(
      "connect-src 'self'${OTTE_ASSET_CDN_CONNECT_SOURCE}",
    );
    expect(nginx).not.toMatch(
      /connect-src[^;]*(?:https:|wss:|localhost|127\.0\.0\.1)/,
    );
    const nginxRenderer = readWorkspaceFile(
      "infra/docker/render-web-nginx-config.sh",
    );
    expect(nginxRenderer).toContain(
      "configured=${OTTE_ASSET_CDN_BASE_URL:-}",
    );
    expect(nginxRenderer).toContain(
      "OTTE_ASSET_CDN_BASE_URL must use HTTPS outside loopback development",
    );
    expect(nginxRenderer).toContain(
      "envsubst '${OTTE_ASSET_CDN_CONNECT_SOURCE} ${OTTE_CALL_FRAME_DIRECTIVE} ${OTTE_WEB_PERMISSIONS_POLICY}'",
    );
    // Frames and device permissions stay same-origin unless the operator configures a call provider.
    expect(nginx).toContain("worker-src 'self' blob:${OTTE_CALL_FRAME_DIRECTIVE}\" always;");
    expect(nginx).not.toContain("frame-src");
    expect(nginx).toContain("add_header Permissions-Policy '${OTTE_WEB_PERMISSIONS_POLICY}' always;");
    expect(nginxRenderer).toContain("call_configured=${OTTE_CALL_EMBED_URL:-}");
    expect(nginxRenderer).toContain('OTTE_WEB_PERMISSIONS_POLICY="camera=(), geolocation=(), microphone=()"');
    expect(nginxRenderer).toContain("OTTE_CALL_EMBED_URL must use HTTPS outside loopback development");
    expect(compose.match(/OTTE_CALL_EMBED_URL: \$\{OTTE_CALL_EMBED_URL:-\}/g)).toHaveLength(2);
    expect(compose).toContain("OTTE_CALL_ROOM_SECRET: ${OTTE_CALL_ROOM_SECRET:-}");
    expect(nginxRenderer).not.toContain("connect-src https:");
    expect(nginx).toContain("types { text/javascript mjs; }");
    expect(compose.match(/OTTE_TABLE_CALLS: \$\{OTTE_TABLE_CALLS:-\}/g)).toHaveLength(2);
    expect(compose.match(/OTTE_TABLE_CALL_TURN_SECRET: /g)).toHaveLength(1);
    expect(nginx).toContain("proxy_set_header Host $http_host;");
    expect(nginx).toContain("proxy_set_header X-Forwarded-Host $http_host;");
    expect(nginx).not.toContain("proxy_set_header Host $host;");
    const nginxBodyLimit = nginx.match(/client_max_body_size\s+(\d+)m;/);
    expect(nginxBodyLimit, "Nginx must explicitly allow API uploads larger than its 1 MiB default").not.toBeNull();
    const nginxBodyLimitBytes = Number(nginxBodyLimit![1]) * 1024 * 1024;
    expect(nginxBodyLimitBytes).toBeGreaterThan(1024 * 1024);
    expect(nginxBodyLimitBytes).toBeGreaterThanOrEqual(25 * 1024 * 1024);
    const dockerIgnore = readWorkspaceFile(".dockerignore");
    for (const ignoredArtifact of [
      ".codex-artifacts",
      "**/artifacts",
      "**/storage",
      "**/uploads",
      "apps/desktop/release",
      "artifacts",
      "output",
    ]) {
      expect(dockerIgnore).toContain(ignoredArtifact);
    }

    const apiPackage = JSON.parse(
      readWorkspaceFile("apps/api/package.json"),
    ) as { dependencies: Record<string, string> };
    expect(apiPackage.dependencies["@openai/codex"]).toBeTruthy();

    const systemSdkPackage = JSON.parse(
      readWorkspaceFile("packages/system-sdk/package.json"),
    ) as {
      license?: string;
      contentLicense?: string;
      contentNotice?: string;
      files?: string[];
    };
    expect(systemSdkPackage.license).toBe("MIT");
    expect(systemSdkPackage.contentLicense).toBe("CC-BY-4.0");
    expect(systemSdkPackage.contentNotice).toBe("CONTENT_NOTICE.md");
    expect(systemSdkPackage.files).toEqual(
      expect.arrayContaining(["dist/index.js", "dist/index.d.ts", "LICENSE", "CONTENT_NOTICE.md"]),
    );
    expect(systemSdkPackage.files).not.toContain("dist");
    const systemSdkContentNotice = readWorkspaceFile(
      "packages/system-sdk/CONTENT_NOTICE.md",
    );
    expect(systemSdkContentNotice).toContain("System Reference Document 5.2.1");
    expect(systemSdkContentNotice).toContain(
      "Creative Commons Attribution 4.0 International License",
    );
    expect(systemSdkContentNotice).toContain("official SRD 5.2.1 PDF");

    expect(apiDockerfile).toContain("USER node");
    expect(apiDockerfile).toContain("/app/storage /app/uploads");

    const workerDockerfile = readWorkspaceFile(
      "infra/docker/worker.Dockerfile",
    );
    expect(workerDockerfile).toContain("USER node");

    const railwayApi = readWorkspaceFile("railway.api.json");
    expect(railwayApi).toContain("OTTE_PUBLIC_URL=${OTTE_PUBLIC_URL:-$OTTE_WEB_ORIGIN}");
    expect(railwayApi).toContain(
      "OTTE_SQLITE_PATH=/app/storage/opentabletop.sqlite",
    );
    expect(railwayApi).toContain("OTTE_UPLOAD_DIR=/app/storage/uploads");
    expect(railwayApi).toContain("OTTE_PLUGIN_DIR=/app/storage/plugins");
    expect(railwayApi).toContain("OTTE_BUNDLED_PLUGIN_DIR=/app/plugins");
    expect(railwayApi).toContain("OTTE_DEMO_SEED=false");
    expect(railwayApi).toContain("OTTE_SQLITE_BACKUP_RUN_ON_START=true");
    expect(railwayApi).toContain("OTTE_SQLITE_BACKUP_INTERVAL_SECONDS=86400");
    expect(railwayApi).toContain("OTTE_SQLITE_BACKUP_REASON=railway-nightly");
    expect(railwayApi).toContain('"numReplicas": 1');
    expect(railwayApi).toContain(
      "OTTE_CODEX_APP_SERVER_COMMAND=apps/api/node_modules/.bin/codex",
    );
    expect(railwayApi).toContain(
      "OTTE_CODEX_APP_SERVER_LOGIN_TYPE=chatgptDeviceCode",
    );
    const apiServer = readWorkspaceFile("apps/api/src/server.ts");
    expect(apiServer).toContain(
      "bundledPluginRoot: process.env.OTTE_BUNDLED_PLUGIN_DIR",
    );

    const railwayWeb = readWorkspaceFile("railway.web.json");
    expect(railwayWeb).toContain(
      '"startCommand": "NODE_ENV=production node apps/web/server.mjs"',
    );
    expect(railwayWeb).toContain('"healthcheckPath": "/api/v1/health"');

    const selfHosting = readWorkspaceFile("docs/deployment/self-hosting.md");
    expect(selfHosting).toContain("docker compose up --build");
    expect(selfHosting).toContain("pnpm compose:env:init");
    expect(selfHosting).toContain("OTTE_PUBLIC_REGISTRATION=true");
    expect(selfHosting).toContain("VITE_API_URL` is intentionally empty");
    expect(selfHosting).toContain(
      "application-managed, content-addressed copy of every recoverable asset object",
    );
    expect(selfHosting).toContain("strict paired restore drill");
    expect(selfHosting).toContain(
      "docker compose --profile worker up -d worker",
    );
    expect(selfHosting).toContain(
      "docker compose --profile worker up -d --scale worker=3 worker",
    );
    expect(selfHosting).toContain("Authorization: Worker");
    expect(selfHosting).toContain(
      "OTTE_WORKER_TOKEN_HASHES=worker-primary=sha256:<new-hex>,worker-primary=sha256:<old-hex>",
    );
    expect(selfHosting).toContain("production hard-refuses them");
    expect(selfHosting).toContain("INFRA_BIND_ADDRESS=127.0.0.1");
    expect(selfHosting).toContain("preview-only");

    const backupRestore = readWorkspaceFile(
      "docs/deployment/backup-restore.md",
    );
    expect(backupRestore).toContain(
      "content-addressed application-managed snapshot",
    );
    expect(backupRestore).toContain("passes a strict paired restore drill");
    expect(backupRestore).not.toContain(
      "Scheduled backups are intentionally marked unpaired",
    );

    const hostedRecipes = readWorkspaceFile(
      "docs/deployment/hosted-deployment-recipes.md",
    );
    expect(hostedRecipes).toContain(
      "Mount the API service volume at `/app/storage`",
    );
    expect(hostedRecipes).toContain("`OTTE_PLUGIN_DIR=/app/storage/plugins`");
    expect(hostedRecipes).toContain(
      "[Railway Persistence](./railway-persistence.md)",
    );
    expect(hostedRecipes).toContain("OTTE_WORKER_PROFILE_ENABLED=true");

    const railwayPersistence = readWorkspaceFile(
      "docs/deployment/railway-persistence.md",
    );
    expect(railwayPersistence).toContain(
      "Attach one Railway Volume to the API service",
    );
    expect(railwayPersistence).toContain("/app/storage");
    expect(railwayPersistence).toContain(
      "OTTE_SQLITE_PATH=/app/storage/opentabletop.sqlite",
    );
    expect(railwayPersistence).toContain(
      "OTTE_PLUGIN_DIR=/app/storage/plugins",
    );
    expect(railwayPersistence).toContain(
      "OTTE_BUNDLED_PLUGIN_DIR=/app/plugins",
    );
    expect(railwayPersistence).toContain(
      "never overwrites an existing persisted package directory",
    );
    expect(railwayPersistence).toContain(
      "OTTE_SQLITE_BACKUP_INTERVAL_SECONDS=86400",
    );
    expect(railwayPersistence).toContain(
      "GET /api/v1/admin/storage/operations",
    );
    expect(railwayPersistence).toContain(
      "POST /api/v1/admin/storage/restore-drill",
    );
    expect(railwayPersistence).toContain("public `/api/v1/health`");

    const securityChecklist = readWorkspaceFile(
      "docs/deployment/security-checklist.md",
    );
    expect(securityChecklist).toContain(
      "OTTE_PLUGIN_TRUST_POLICY=require_trusted",
    );
    expect(securityChecklist).toContain("OTTE_ALLOW_LEGACY_USER_HEADER");
    expect(securityChecklist).toContain("asset signing secrets");

    const dependabot = readWorkspaceFile(".github/dependabot.yml");
    expect(dependabot).toContain("package-ecosystem: npm");
    expect(dependabot.match(/package-ecosystem: docker/g)).toHaveLength(2);
  });
});
