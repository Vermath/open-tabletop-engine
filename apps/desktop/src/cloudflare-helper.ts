import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, open, rename, rm, stat } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import type { CloudflareSetup } from "./desktop-api.js";

// Cloudflare's release asset digests cover the downloads. The release notes
// give the executable digests, including the unpacked macOS binaries.
// https://github.com/cloudflare/cloudflared/releases/tag/2026.12.2
export const cloudflaredVersion = "2026.12.2";
interface Asset {
  name: string;
  bytes: number;
  sha256: string;
  unpacked?: string;
}
const assets: Record<string, Asset> = {
  "linux-x64": {
    name: "cloudflared-linux-amd64", bytes: 40733367,
    sha256: "758796d8fdea3c095a6899865e50a7a80b99d12d63a6e0e881ac14dcb1da51c2"
  },
  "linux-arm64": {
    name: "cloudflared-linux-arm64", bytes: 38129246,
    sha256: "4dcab96c353485a9b7f3919c2762f2875560553469460c821a696b6f16e2d947"
  },
  "win32-x64": {
    name: "cloudflared-windows-amd64.exe", bytes: 56006800,
    sha256: "6957105acaf646bd45a85f651057bde93738a7124dc41d6324f8abfe530a7264"
  },
  "darwin-x64": {
    name: "cloudflared-darwin-amd64.tgz", bytes: 22082726,
    sha256: "f64432dc7b116f78f70853900cc2bb2fd8bc2d9b38acd704b23dcdce2cacfa97",
    unpacked: "9baf2bba0c2d8e7cf4e78e7a452cd69a045d4c02d4b46e2267d2bb8e5230bbe7"
  },
  "darwin-arm64": {
    name: "cloudflared-darwin-arm64.tgz", bytes: 20120113,
    sha256: "9a01239dc2fbdb1af4b7ea7230db612069ae2e6a2ca4466ee70e18b04b7156e3",
    unpacked: "fc141a98e7ea45a691b9c5b72fde614b1e5f17bf4ae3e499084a8da6d6595082"
  }
};

export function cloudflaredAsset(platform: string, arch: string): Asset | undefined {
  // Windows on ARM64 supports x64 emulation.
  return assets[platform + "-" + (platform === "win32" && arch === "arm64" ? "x64" : arch)];
}

async function verify(file: string, expected: string) {
  const digest = createHash("sha256");
  for await (const chunk of createReadStream(file)) digest.update(chunk);
  if (digest.digest("hex") !== expected) throw new Error("Unexpected cloudflared checksum");
}

/** The renderer cannot choose a download URL, command, target, binary or arguments. */
export class CloudflareHelper {
  private readonly binary: string;
  private readonly folder: string;
  private installing?: Promise<void>;
  private problem?: string;
  private received = 0;

  constructor(
    profile: string,
    private readonly configured = process.env.OTTE_CLOUDFLARED_PATH?.trim(),
    private readonly asset = cloudflaredAsset(process.platform, process.arch)
  ) {
    this.folder = join(profile, "tools", cloudflaredVersion);
    this.binary = configured || join(this.folder, process.platform === "win32" ? "cloudflared.exe" : "cloudflared");
  }

  status(): CloudflareSetup {
    if (this.configured) {
      return !this.problem && isAbsolute(this.binary) && existsSync(this.binary)
        ? { state: "ready" }
        : { state: "unavailable", problem: "Check the absolute path in OTTE_CLOUDFLARED_PATH and restart the desktop app." };
    }
    if (!this.asset) return {
      state: "unavailable",
      problem: "Install cloudflared for this computer and set OTTE_CLOUDFLARED_PATH to its absolute path, or use the relay."
    };
    const state = this.installing ? "installing" : !this.problem && existsSync(this.binary) ? "ready" : "missing";
    return {
      state, version: cloudflaredVersion, downloadBytes: this.asset.bytes,
      receivedBytes: this.received, problem: this.problem
    };
  }

  async executable(): Promise<string> {
    if (this.status().state !== "ready") throw new Error("Set up cloudflared before sharing.");
    try {
      if (!(await stat(this.binary)).isFile()) throw new Error();
      if (!this.configured && this.asset) await verify(this.binary, this.asset.unpacked ?? this.asset.sha256);
      return this.binary;
    } catch {
      this.problem = "The cloudflared check failed. Reinstall the helper before sharing.";
      throw new Error(this.configured ? "Check the file in OTTE_CLOUDFLARED_PATH." : this.problem);
    }
  }

  install(): Promise<void> {
    if (this.installing) return this.installing;
    if (!this.asset || this.configured || this.status().state === "ready") return Promise.resolve();
    this.received = 0;
    this.problem = undefined;
    this.installing = this.download(this.asset).catch(() => {
      this.problem = "Could not download and verify cloudflared. Check internet access and disk space, then retry or use the relay.";
    }).finally(() => { this.installing = undefined; });
    return this.installing;
  }

  private async download(asset: Asset) {
    await mkdir(this.folder, { recursive: true, mode: 0o700 });
    const staging = await mkdtemp(join(this.folder, "download-"));
    try {
      const url = "https://github.com/cloudflare/cloudflared/releases/download/" + cloudflaredVersion + "/" + asset.name;
      const response = await fetch(url, { signal: AbortSignal.timeout(180_000), credentials: "omit" });
      if (response.status !== 200 || !response.body || !response.url.startsWith("https://")) throw new Error();
      const path = join(staging, asset.name);
      const file = await open(path, "wx", 0o600);
      const reader = response.body.getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          this.received += value.byteLength;
          if (this.received > asset.bytes) throw new Error();
          await file.writeFile(value);
        }
      } finally {
        await reader.cancel().catch(() => undefined);
        await file.close();
      }
      if (this.received !== asset.bytes) throw new Error();
      await verify(path, asset.sha256);
      const binary = asset.unpacked ? join(staging, "cloudflared") : path;
      if (asset.unpacked) {
        // Only the pinned Darwin archive is unpacked. Never extract arbitrary paths.
        await promisify(execFile)("/usr/bin/tar", ["-xzf", path, "-C", staging, "cloudflared"], { timeout: 30_000 });
        await verify(binary, asset.unpacked);
      }
      await chmod(binary, 0o700);
      await rename(binary, this.binary);
    } finally {
      await rm(staging, { recursive: true, force: true });
    }
  }
}
