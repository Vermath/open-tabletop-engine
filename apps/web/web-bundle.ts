import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import { isCompressibleAsset, precompressionMinBytes } from "./src/static-encoding.js";
import type { Plugin } from "vite";

const assetNotice = "assets/THIRD_PARTY_NOTICES.txt";

export function bundledAssetNotices(projectDir: string): string {
  const packages = ["@fontsource-variable/alegreya", "@fontsource-variable/figtree", "@3d-dice/dice-box-threejs"];
  const notices = packages.map(name => {
    const folder = resolve(projectDir, "node_modules", name);
    const { version, license } = JSON.parse(readFileSync(resolve(folder, "package.json"), "utf8"));
    const text = readFileSync(resolve(folder, "LICENSE"), "utf8");
    if (!version || !license || !text.trim()) throw new Error(`Incomplete bundled asset license for ${name}`);
    return `${name}@${version} (${license})\n\n${text}`;
  });
  const art = readFileSync(resolve(projectDir, "../api/demo-art/NOTICE"), "utf8");
  const audio = "Tabletop effects and Ember Vault hero voices\n\n" +
    "These original effects and fictional voices were generated for OpenTabletop Engine using OpenAI Sound, " +
    "edited and encoded as MP3 for distribution under the repository’s AGPL-3.0-only license.";
  return ["OpenTabletop bundled fonts, dice and demo artwork", ...notices, art, audio].join("\n\n");
}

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
  const files = new Set(["offline.html", "favicon.svg", "tabletop.webmanifest", "tabletop-192.png", "tabletop-512.png", assetNotice]);
  const linked = Array.from(html.matchAll(/(?:href|src)="\/(assets\/[\w.-]+\.(?:js|css))"/g), match => match[1]!);
  if (!linked.some(filename => filename.endsWith(".js"))) throw new Error("Missing offline client entry.");
  linked.forEach(file => files.add(file));
  for (const { fileName } of staticImports(chunks, linked)) files.add(fileName);
  for (const { fileName } of chunks) {
    if (/^assets\/(?:figtree|alegreya)-[\w.-]+\.woff2$/.test(fileName)) files.add(fileName);
  }
  return Array.from(files).sort();
}

/** Use the finalized bytes on disk, leaving URLs, integrity hashes and chunk budgets unchanged. */
export function compressAssets(projectDir: string): Plugin {
  return {
    name: "tabletop-precompress-assets",
    apply: "build",
    writeBundle({ dir }, bundle) {
      const root = resolve(projectDir, dir ?? "dist");
      for (const { fileName } of Object.values(bundle)) {
        if (!isCompressibleAsset(fileName)) continue;
        const path = resolve(root, fileName);
        const data = readFileSync(path);
        if (data.length < precompressionMinBytes) continue;
        const br = brotliCompressSync(data, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } });
        const gzip = gzipSync(data);
        if (br.length < data.length) writeFileSync(path + ".br", br);
        if (gzip.length < data.length) writeFileSync(path + ".gz", gzip);
      }
    }
  };
}

export function offlineShell(projectDir: string): Plugin {
  return {
    name: "tabletop-offline-shell",
    apply: "build",
    generateBundle() {
      this.emitFile({ type: "asset", fileName: assetNotice, source: bundledAssetNotices(projectDir) });
    },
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
