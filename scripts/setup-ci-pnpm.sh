#!/usr/bin/env bash
set -euo pipefail

# setup-node needs pnpm on PATH to restore the store. Install the checkout's
# exact version once, without a global install or a different pnpm's shims.
: "${RUNNER_TEMP:?}" "${GITHUB_PATH:?}"
spec=$(node -p 'require("./package.json").packageManager')
if [[ ! $spec =~ ^pnpm@[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "Expected package.json to pin an exact pnpm version" >&2
  exit 1
fi
npm install --prefix "$RUNNER_TEMP/pnpm" --ignore-scripts --no-save --no-fund --no-audit "$spec"
# Use native separators for Windows runners, even under Git Bash.
node -p 'require("node:path").join(process.env.RUNNER_TEMP, "pnpm", "node_modules", ".bin")' >> "$GITHUB_PATH"
