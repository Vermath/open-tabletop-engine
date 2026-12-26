// Corepack supplies a JavaScript entry point. Standalone pnpm supplies a binary.
export function pnpmCommand(cli, ...args) {
  return /\.[cm]?js$/i.test(cli) ? [process.execPath, [cli, ...args]] : [cli, args];
}
