// electron-builder creates a fresh package, but tsc leaves output from renamed
// and deleted sources in dist. Filter those files without changing the build
// tree that another command or a running desktop process may be using.
import { existsSync, readdirSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";

function staleOutput(folder, prefix) {
  const dist = join(folder, "dist");
  if (!existsSync(dist)) return [];
  const exclusions = [];
  for (const file of readdirSync(dist, { recursive: true, withFileTypes: true })) {
    if (file.isDirectory()) continue;
    const path = relative(dist, join(file.parentPath, file.name));
    const source = path.replace(/(?:\.d\.ts|\.js)$/, ".ts");
    if (source !== path && existsSync(join(folder, "src", source))) continue;
    // The matcher expands braces before parsing classes, even in [{]a,b[}].
    // Keep each brace pair together so stale paths cannot hide live siblings.
    const literal = path.split(sep).join("/").replace(/[*?{}()[\]]/g,
      (char) => char === "{" || char === "}" ? "[{}]" : "[" + char + "]");
    exclusions.push("!" + prefix + "dist/" + literal);
  }
  return exclusions;
}

export default function runtimeFiles({ projectDir }) {
  // The web build already empties its output before emitting the static app.
  const packages = resolve(projectDir, "../../packages");
  const modules = readdirSync(packages, { withFileTypes: true }).filter((entry) => entry.isDirectory());
  return {
    files: [
      "dist/**/*.js",
      "package.json",
      "!dist/**/*.{test,spec}.js",
      "!**/node_modules/@open-tabletop/*/!(dist|package.json|LICENSE|*NOTICE*|demo-art|node_modules)",
      "!**/node_modules/@open-tabletop/*/dist/**/{*.test.*,*.spec.*,fixtures,test-fixtures.*,test-fixture-lifecycle.*,test-resource-diagnostics.*,vitest.setup.*}",
      "!**/node_modules/@open-tabletop/web/dist/!(server)",
      ...staleOutput(projectDir, ""),
      ...staleOutput(resolve(projectDir, "../api"), "**/node_modules/@open-tabletop/api/"),
      ...modules.flatMap(({ name }) => staleOutput(join(packages, name), `**/node_modules/@open-tabletop/${name}/`)),
    ],
  };
}
