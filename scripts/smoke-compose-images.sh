#!/usr/bin/env bash
set -euo pipefail

# Use a private, fresh project and ephemeral loopback ports on shared Docker hosts.
smoke_dir=$(mktemp -d)
project="otte-smoke-$(openssl rand -hex 8)"
compose=(docker compose --project-name "$project" --env-file "$smoke_dir/compose.env" --profile worker)
cleanup() {
  result=$?
  if [[ -f "$smoke_dir/compose.env" ]]; then
    if (( result != 0 )); then
      "${compose[@]}" ps -a || true
    fi
    "${compose[@]}" down --volumes --remove-orphans --rmi local
  fi
  rm -f "$smoke_dir/compose.env"
  rmdir "$smoke_dir"
}
trap cleanup EXIT

node scripts/init-compose-env.mjs --output "$smoke_dir/compose.env"
export API_BIND_ADDRESS=127.0.0.1 WEB_BIND_ADDRESS=127.0.0.1 INFRA_BIND_ADDRESS=127.0.0.1
export API_PORT=0 WEB_PORT=0 MINIO_API_PORT=0 MINIO_CONSOLE_PORT=0
export OTTE_WORKER_PROFILE_ENABLED=true OTTE_WORKER_ID=smoke-worker
OTTE_WORKER_TOKEN=$(openssl rand -hex 32)
token_hash=$(printf '%s' "$OTTE_WORKER_TOKEN" | sha256sum | cut -d' ' -f1)
OTTE_WORKER_TOKEN_HASHES="$OTTE_WORKER_ID=sha256:$token_hash"
export OTTE_WORKER_TOKEN OTTE_WORKER_TOKEN_HASHES

"${compose[@]}" build minio api web worker
"${compose[@]}" up -d --wait --wait-timeout 180 api web
"${compose[@]}" exec -T minio sh -ec '
  mc alias set -- smoke http://127.0.0.1:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null
  mc mb smoke/otte-storage-probe
  printf %s storage-roundtrip | mc pipe smoke/otte-storage-probe/probe.txt
  test "$(mc cat smoke/otte-storage-probe/probe.txt)" = storage-roundtrip
'
echo "Packaged MinIO passed the authenticated object write and read"
api_address=$("${compose[@]}" port api 4000)
web_address=$("${compose[@]}" port web 80)
node --input-type=module - "$api_address" "$web_address" <<'JS'
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { request } from "node:http";

const [api, web] = process.argv.slice(2).map((address) => new URL("http://" + address));
async function get(base, path) {
  const response = await fetch(new URL(path, base));
  assert.equal(response.status, 200, path);
  return response;
}
const direct = await (await get(api, "/api/v1/health")).json();
const proxied = await (await get(web, "/api/v1/health")).json();
assert.equal(direct.ok, true);
assert.equal(proxied.service, "open-tabletop-api");
assert.match(direct.buildFingerprint, /^sha256:[a-f0-9]{64}$/);
assert.equal(proxied.buildFingerprint, direct.buildFingerprint);

// Send just the headers. The API can reject an unsupported media type or
// missing credentials immediately, even for a large declared request. A
// buffering proxy would wait for the body and hit the timeout instead.
function importStatus(path, size, type, headers = {}) {
  return new Promise((resolve, reject) => {
    const probe = request(new URL(path, web), {
      method: "POST", agent: false, signal: AbortSignal.timeout(10_000),
      headers: { ...headers, "Content-Type": type, "Content-Length": size },
    }, (response) => {
      resolve(response.statusCode);
      probe.destroy();
    });
    probe.on("error", reject);
    probe.flushHeaders();
  });
}
const MiB = 1024 * 1024;
const campaign = "/api/v1/import/campaign";
// Both imports authenticate before parsing. A valid worker lets us check
// media-type rejection separately, still without sending a request body.
for (const [path, limit, type] of [
  [campaign, 64 * MiB, "application/json"],
  [campaign + "/stream?mode=dry_run", 738 * MiB, "application/vnd.open-tabletop.ottx-stream"],
]) {
  assert.equal(await importStatus(path, limit, type), 401, path);
  assert.equal(await importStatus(path, limit + 1, type), 413, path);
}
assert.equal(await importStatus(campaign, 64 * MiB, "application/x-unsupported"), 401);
assert.equal(await importStatus(campaign, 64 * MiB, "application/x-unsupported", {
  authorization: `Worker ${process.env.OTTE_WORKER_TOKEN}`,
  "x-otte-worker-id": process.env.OTTE_WORKER_ID,
}), 415);
assert.equal(await importStatus(campaign + "/other", 26 * MiB + 1, "application/json"), 413);

const html = await (await get(web, "/")).text();
const entry = html.match(/<script\b[^>]*\bsrc="([^"]+)"/i);
assert.ok(entry, "Packaged frontend must serve a script entry point");
const script = await get(web, entry[1]);
assert.match(script.headers.get("content-type") ?? "", /javascript/);
assert.match(script.headers.get("cache-control") ?? "", /max-age=31536000, immutable/);
assert.match(script.headers.get("vary") ?? "", /accept-encoding/i);
assert.equal(script.headers.get("content-encoding"), "gzip");
assert.ok(script.headers.has("content-security-policy"));
const identity = await fetch(new URL(entry[1], web), { headers: { "Accept-Encoding": "identity" } });
assert.equal(identity.status, 200);
assert.equal(identity.headers.get("content-encoding"), null);
assert.equal(await identity.text(), await script.text());
const missing = await fetch(new URL("/assets/missing-12345678.js", web));
assert.equal(missing.status, 404);
assert.doesNotMatch(missing.headers.get("cache-control") ?? "", /immutable/);
// Check copied public assets as well as the generated JS. A fallback HTML
// page can also return 200 when a manifest or icon is missing.
for (const file of readdirSync("apps/web/public", { withFileTypes: true })) {
  if (!file.isFile() || file.name.startsWith(".")) continue;
  const asset = await get(web, "/" + encodeURIComponent(file.name));
  const bytes = Buffer.from(await asset.arrayBuffer());
  assert.ok(bytes.equals(readFileSync("apps/web/public/" + file.name)), file.name);
}
console.log("Packaged frontend, API and proxy passed");
JS
"${compose[@]}" run --rm --no-deps -T -e OTTE_WORKER_LEASE_POLL=false -e OTTE_WORKER_LEASE_ONCE=true worker |
  node --input-type=module -e '
    import { readFileSync } from "node:fs";
    const { status } = JSON.parse(readFileSync(0, "utf8"));
    if (!["idle", "succeeded"].includes(status)) throw new Error("Packaged worker failed its lease check");
    console.log("Packaged worker lease check passed:", status);
  '
