import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { mkdtemp, mkdir, readFile, readdir, rm, stat, symlink, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, expect, it } from "vitest";
import { localTableDirectory, openLocalProfile, setLocalEnvironment } from "./local-profile.js";

const temporary: string[] = [];
async function folder() {
  const path = await mkdtemp(join(tmpdir(), "otte-local-table-"));
  temporary.push(path);
  return path;
}

afterEach(async () => {
  for (const path of temporary.splice(0)) await rm(path, { recursive: true, force: true });
});

it("uses a stable per-user path and only accepts explicit absolute overrides", () => {
  expect(localTableDirectory([])).toBe(join(homedir(), ".opentabletop", "table"));
  const custom = resolve(tmpdir(), "a different table");
  expect(localTableDirectory(["--data-dir", custom])).toBe(custom);
  expect(localTableDirectory(["--help"])).toBeUndefined();
  expect(() => localTableDirectory(["--data-dir", "../other"])).toThrow("absolute path");
  expect(() => localTableDirectory(["--host", "0.0.0.0"])).toThrow();
  expect(() => localTableDirectory(["--data-dir"])).toThrow();
  if (process.platform !== "win32") expect(() => localTableDirectory(["--data-dir", "/a\\b"])).toThrow("backslashes");
});

it("requires a fully qualified Windows path so changing checkout drives cannot change the profile", () => {
  const windows = (path: string) => localTableDirectory(["--data-dir", path], "win32");
  for (const path of ["/tables/game", "\\tables\\game"]) {
    expect(() => windows(path)).toThrow("drive letter");
  }
  expect(() => windows("D:tables\\game")).toThrow("absolute path");
  expect(windows("D:/Local tables/game")).toBe("D:\\Local tables\\game");
  expect(windows("\\\\server\\share\\game")).toBe("\\\\server\\share\\game");
});

it("checks the requested location before a build could empty it and skips the build for help", async () => {
  const base = await folder();
  const cli = join(base, "pnpm.cjs");
  await writeFile(cli, 'console.log(process.argv.slice(2).join(" ")); process.exit(17);');
  const entry = fileURLToPath(new URL("../../../scripts/start-table.mjs", import.meta.url));
  const run = (executable: string, ...args: string[]) => {
    const result = spawnSync(process.execPath, [entry, ...args], {
      cwd: base, encoding: "utf8", env: { ...process.env, npm_execpath: executable },
    });
    if (result.error) throw result.error;
    return result;
  };
  const target = fileURLToPath(new URL("../../web/.table-dist/existing-table", import.meta.url));
  const blocked = run(cli, "--data-dir", target);
  expect(blocked.status).toBe(1);
  expect(blocked.stderr).toContain("private --data-dir");
  const help = run(cli, "--help");
  expect(help.status).toBe(0);
  expect(help.stdout).toContain("pnpm table [--data-dir");
  const failedBuild = run(cli, "--data-dir", join(base, "my table"));
  expect(failedBuild.stdout.trim()).toBe("run table:build");
  expect(failedBuild.status).toBe(17);
  expect(await readdir(base)).toEqual(["pnpm.cjs"]);

  // Standalone pnpm points npm_execpath at a native executable. Use node
  // itself as that executable, with a tiny file to handle its "run" argument.
  await writeFile(join(base, "run"), 'console.log(process.argv[2]); process.exit(19);');
  const standalone = run(process.execPath, "--data-dir", join(base, "other table"));
  expect(standalone.stdout.trim()).toBe("table:build");
  expect(standalone.status).toBe(19);
}, 20_000);

it("keeps deployment and sample overrides out of the host process", () => {
  const env = { OTTE_WEB_ORIGIN: "https://example.com", OTTE_SQLITE_PATH: "other.sqlite", OTTE_DEMO_SEED: "true",
    otte_email_webhook_url: "https://example.org", Otte_Admin_User_Ids: "other", OTTE_PUBLIC_REGISTRATION: "true", NODE_ENV: "test", HOME: "home" };
  setLocalEnvironment(env);
  expect(env).toEqual({
    NODE_ENV: "production", OTTE_PUBLIC_REGISTRATION: "false", HOME: "home",
    OTTE_SESSION_COOKIE_SECURE: "false", OTTE_ALLOW_INSECURE_LOCAL_SESSION_COOKIE: "true",
  });
});

it("checks the original address and signing key on resume and leaves database recovery to SQLite", async () => {
  const base = await folder();
  const root = join(base, "data folder");
  const open = () => openLocalProfile(root, join(base, "web", ".table-dist"));
  const { paths, existing } = await open();
  expect(existing).toBe(false);
  if (process.platform !== "win32") expect((await stat(root)).mode & 0o077).toBe(0);
  const marker = await readFile(join(root, "local-table"), "utf8");
  await mkdir(paths.dataDir);
  for (const name of ["desktop-web-port", "data/asset-url-signing.key"]) {
    await expect(open()).rejects.toThrow(name);
    await writeFile(join(root, name), "");
    await expect(open()).rejects.toThrow(name);
    await writeFile(join(root, name), name);
  }
  expect(await open()).toEqual({ paths, existing: true });
  await expect(stat(paths.sqlitePath)).rejects.toMatchObject({ code: "ENOENT" });
  await writeFile(paths.sqlitePath, "existing table");
  expect(await open()).toEqual({ paths, existing: true });
  expect(await readFile(join(root, "local-table"), "utf8")).toBe(marker);
  expect(await readFile(paths.sqlitePath, "utf8")).toBe("existing table");
});

it.each([".table-dist", ".sample-dist", ".perf-dist", "dist", "public"])("never writes profiles in %s, including through a directory alias", async name => {
  const base = await folder();
  const webRoot = join(base, ".table-dist");
  const protectedDir = join(base, name);
  const alias = join(base, "alias");
  await mkdir(protectedDir);
  await symlink(protectedDir, alias, "junction");
  for (const directory of [protectedDir, alias]) {
    await expect(openLocalProfile(directory, webRoot)).rejects.toThrow("private --data-dir");
    await expect(openLocalProfile(join(directory, "new", "profile"), webRoot)).rejects.toThrow("private --data-dir");
  }
  expect(await readdir(protectedDir)).toEqual([]);
  const sibling = join(base, name + "-private", "profile");
  await expect(openLocalProfile(sibling, webRoot)).resolves.toMatchObject({ existing: false });
});

it("protects a public folder before it exists and when it points elsewhere", async () => {
  const base = await folder();
  const webRoot = join(base, ".table-dist");
  const assets = join(base, "assets");
  const publicDir = join(base, "public");
  await expect(openLocalProfile(join(publicDir, "table"), webRoot)).rejects.toThrow("private --data-dir");
  expect(await readdir(base)).toEqual([]);
  await mkdir(assets);
  await symlink(assets, publicDir, "junction");
  await expect(openLocalProfile(join(assets, "table"), webRoot)).rejects.toThrow("private --data-dir");
  expect(await readdir(assets)).toEqual([]);
});

it("leaves other profiles and unknown versions alone, including their filenames", async () => {
  const root = await folder();
  const webRoot = join(root, "web", ".table-dist");
  const saved = join(root, "existing.sqlite");
  await writeFile(saved, "existing");
  await expect(openLocalProfile(root, webRoot)).rejects.toThrow("Unrecognized");
  expect(await readdir(root)).toEqual(["existing.sqlite"]);
  const marker = join(root, "local-table");
  await writeFile(marker, "newer format");
  await expect(openLocalProfile(root, webRoot)).rejects.toThrow("Unrecognized");
  expect(await readFile(marker, "utf8")).toBe("newer format");
  expect(await readFile(saved, "utf8")).toBe("existing");
});
