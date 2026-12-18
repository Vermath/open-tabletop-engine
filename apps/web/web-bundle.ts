import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Plugin } from "vite";

export interface BuildChunkBudgetInput {
  fileName: string;
  type: string;
  isEntry?: boolean;
  facadeModuleId?: string | null;
  code?: string;
  imports?: readonly string[];
}

/** Budget and offline caching must follow the same static import edges, including cycles. */
export function staticImports(chunks: BuildChunkBudgetInput[], from: readonly string[]) {
  const byFileName = new Map(chunks.map(chunk => [chunk.fileName, chunk]));
  const visited = new Set<BuildChunkBudgetInput>();
  function visit(fileName: string) {
    const chunk = byFileName.get(fileName);
    if (!chunk || chunk.type !== "chunk" || visited.has(chunk)) return;
    visited.add(chunk);
    chunk.imports?.forEach(visit);
  }
  from.forEach(visit);
  return Array.from(visited);
}

export function offlineFiles(chunks: BuildChunkBudgetInput[], html: string) {
  const files = new Set(["offline.html", "favicon.svg", "tabletop.webmanifest", "tabletop-192.png", "tabletop-512.png"]);
  const linked = Array.from(html.matchAll(/(?:href|src)="\/(assets\/[\w.-]+\.(?:js|css))"/g), match => match[1]!);
  if (!linked.some(filename => filename.endsWith(".js"))) throw new Error("Missing offline client entry.");
  linked.forEach(file => files.add(file));
  for (const { fileName } of staticImports(chunks, linked)) files.add(fileName);
  for (const { fileName } of chunks) {
    if (/^assets\/(?:figtree|alegreya)-[\w.-]+\.woff2$/.test(fileName)) files.add(fileName);
  }
  return Array.from(files).sort();
}

export function offlineShell(projectDir: string): Plugin {
  return {
    name: "tabletop-offline-shell",
    apply: "build",
    writeBundle({ dir }, bundle) {
      const root = resolve(projectDir, dir ?? "dist");
      const files = offlineFiles(Object.values(bundle), readFileSync(resolve(root, "offline.html"), "utf8"));
      const assets = JSON.stringify(Object.fromEntries(files.map(file => [
        "/" + file, "sha256-" + createHash("sha256").update(readFileSync(resolve(root, file))).digest("base64")
      ])));
      const source = readFileSync(resolve(projectDir, "table-worker.js"), "utf8");
      const version = createHash("sha256").update(source).update(assets).digest("hex").slice(0, 20);
      writeFileSync(resolve(root, "table-worker.js"), `const version = "${version}";\nconst assets = ${assets};\n${source}`);
    }
  };
}
