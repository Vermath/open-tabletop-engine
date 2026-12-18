import { mkdtemp, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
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
  const root = join(await folder(), "data folder");
  const { paths, existing } = await openLocalProfile(root);
  expect(existing).toBe(false);
  if (process.platform !== "win32") expect((await stat(root)).mode & 0o077).toBe(0);
  const marker = await readFile(join(root, "local-table"), "utf8");
  await mkdir(paths.dataDir);
  for (const name of ["desktop-web-port", "data/asset-url-signing.key"]) {
    await expect(openLocalProfile(root)).rejects.toThrow(name);
    await writeFile(join(root, name), "");
    await expect(openLocalProfile(root)).rejects.toThrow(name);
    await writeFile(join(root, name), name);
  }
  expect(await openLocalProfile(root)).toEqual({ paths, existing: true });
  await expect(stat(paths.sqlitePath)).rejects.toMatchObject({ code: "ENOENT" });
  await writeFile(paths.sqlitePath, "existing table");
  expect(await openLocalProfile(root)).toEqual({ paths, existing: true });
  expect(await readFile(join(root, "local-table"), "utf8")).toBe(marker);
  expect(await readFile(paths.sqlitePath, "utf8")).toBe("existing table");
});

it("leaves other profiles and unknown versions alone, including their filenames", async () => {
  const root = await folder();
  const saved = join(root, "existing.sqlite");
  await writeFile(saved, "existing");
  await expect(openLocalProfile(root)).rejects.toThrow("Unrecognized");
  expect(await readdir(root)).toEqual(["existing.sqlite"]);
  const marker = join(root, "local-table");
  await writeFile(marker, "newer format");
  await expect(openLocalProfile(root)).rejects.toThrow("Unrecognized");
  expect(await readFile(marker, "utf8")).toBe("newer format");
  expect(await readFile(saved, "utf8")).toBe("existing");
});
