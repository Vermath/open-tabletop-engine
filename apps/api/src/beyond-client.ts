/**
 * Copies the content a GM's own D&D Beyond account can use, one time.
 *
 * D&D Beyond has no official interface for this. The addresses and the sign-in exchange are the ones that DDB Importer
 * by MrPrimate (https://github.com/mrprimate/ddb-importer, MIT) uses for Foundry. This is a separate, smaller client.
 *
 * It asks one thing at a time, says who it is, and stops when D&D Beyond says no. It never tries to look like a browser.
 */
import type { DndCustomContentKind } from "@open-tabletop/api-contracts";
import { isRecord } from "./route-input.js";

type Fields = Record<string, unknown>;

/** One entry as D&D Beyond sent it, without pictures and empty fields. */
export interface BeyondRecord {
  kind: DndCustomContentKind;
  name: string;
  /** The class of a subclass. */
  parent?: string;
  /** The classes that can learn a spell. */
  classes?: string[];
  data: Fields;
}
export interface BeyondPull {
  books: Map<number, { name: string; records: BeyondRecord[] }>;
  names: Fields;
  missing: DndCustomContentKind[];
  problem?: string;
}

/** Ends the copy, with a reason the GM can act on. */
export class BeyondStopped extends Error {}

const service = "https://character-service.dndbeyond.com/character/v5/game-data/";
const monsterService = "https://monster-service.dndbeyond.com/v1/Monster";
const signInService = "https://auth-service.dndbeyond.com/v1/cobalt-token";
const namesAddress = "https://www.dndbeyond.com/api/config/json";
const monstersAtOnce = 100;
/** DDB Importer leaves this source out as well. */
const leftOutSource = 39;
export const homebrewSource = 0;

const signInRefused = "D&D Beyond didn’t accept that sign-in. Sign in on dndbeyond.com again and paste a fresh cookie.";
const unavailable = "D&D Beyond isn’t answering right now. Try again in a while.";
const refused = "D&D Beyond turned this server away. It may block servers like this one. Wait a while and try again, or make the copy in the desktop app at home and load its file here.";

/** Takes the cookie out of whatever was pasted. Anything that couldn't be one is refused before it is sent anywhere. */
export function beyondCookie(pasted: string): string | undefined {
  const value = (/CobaltSession\s*[=:]\s*"?([^;\s"]+)/i.exec(pasted)?.[1] ?? pasted).trim().replace(/^"|"$/g, "");
  return /^[\x21\x23-\x2b\x2d-\x3a\x3c-\x5b\x5d-\x7e]{16,6000}$/.test(value) ? value : undefined;
}

function tidy(value: unknown, depth = 0): unknown {
  if (Array.isArray(value)) return value.map((entry) => tidy(entry, depth + 1));
  if (!isRecord(value) || depth > 12) return value;
  return Object.fromEntries(Object.entries(value).flatMap(([key, entry]) =>
    entry === null || entry === "" || /url$/i.test(key) || (Array.isArray(entry) && !entry.length) ? [] : [[key, tidy(entry, depth + 1)]]));
}
const rows = (value: unknown): Fields[] => Array.isArray(value) ? value.filter(isRecord) : [];
const nameOf = (row: Fields) => String(row.fullName ?? row.name ?? "").replace(/\s+/g, " ").trim().slice(0, 160);
const wait = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  const stop = () => { clearTimeout(timer); reject(signal.reason as Error); };
  const timer = setTimeout(() => { signal.removeEventListener("abort", stop); resolve(); }, ms);
  signal.addEventListener("abort", stop, { once: true });
});

// Only successful responses are read. Cleanup must never delay or change a retry or refusal.
async function discardBody(response: Response): Promise<void> {
  try { await response.body?.cancel(); } catch { /* Best effort, including a body already closed by abort. */ }
}

const askForToken = (cookie: string): RequestInit => ({ method: "POST", headers: { "Content-Type": "application/json", Cookie: `CobaltSession=${cookie}` }, body: "{}" });
const tokenOf = (answer: unknown) => {
  const value = isRecord(answer) ? answer.token : undefined;
  return typeof value === "string" && /^[\w.~+/=-]+$/.test(value) ? value : undefined;
};

/** False only when D&D Beyond says that nobody is signed in with this cookie. The copy itself reports any other problem. */
export async function beyondSignInWorks(cookie: string, send: typeof fetch = fetch): Promise<boolean> {
  if (!beyondCookie(cookie)) return false;
  try {
    const init = askForToken(cookie);
    const response = await send(signInService, { ...init, redirect: "manual", headers: { Accept: "application/json", "User-Agent": "OpenTabletop", ...init.headers }, signal: AbortSignal.timeout(20_000) });
    if (!response.ok) {
      void discardBody(response);
      return response.status !== 401;
    }
    return Boolean(tokenOf(await response.json()));
  } catch { return true; }
}

export interface BeyondPullOptions {
  cookie: string;
  signal: AbortSignal;
  onStep(step: string, done: number, total: number): void;
  fetch?: typeof fetch;
  /** The breather between two requests. Tests pass 0. */
  pauseMs?: number;
}

export async function pullBeyond({ cookie, signal, onStep, fetch: send = fetch, pauseMs = 500 }: BeyondPullOptions): Promise<BeyondPull> {
  let token = "", renewAt = 0;

  async function request(url: string, init: RequestInit): Promise<Response> {
    for (let attempt = 0; ; attempt++) {
      await wait(pauseMs, signal);
      let response: Response;
      try {
        response = await send(url, { ...init, redirect: "manual", headers: { Accept: "application/json", "User-Agent": "OpenTabletop", ...init.headers }, signal: AbortSignal.any([signal, AbortSignal.timeout(90_000)]) });
      } catch (error) {
        signal.throwIfAborted();
        if (attempt >= 2) throw new BeyondStopped(unavailable, { cause: error });
        await wait(pauseMs * 4 ** (attempt + 1), signal);
        continue;
      }
      if (!response.ok) void discardBody(response);
      // The sign-in never follows a redirect to another address.
      if (response.status >= 300 && response.status < 400) throw new BeyondStopped(refused);
      if (response.status === 429) {
        const seconds = Number(response.headers.get("retry-after") ?? 30);
        if (attempt || !(seconds <= 120)) throw new BeyondStopped(refused);
        await wait(Math.min(seconds * 1_000, pauseMs * 240), signal);
        continue;
      }
      if (response.status >= 500 && attempt < 2) { await wait(pauseMs * 4 ** (attempt + 1), signal); continue; }
      return response;
    }
  }
  async function body(response: Response): Promise<unknown> {
    const text = await response.text();
    // A page instead of data is how a site asks whether a person is there. This isn't one, so it stops.
    try { return JSON.parse(text) as unknown; } catch { throw new BeyondStopped(refused); }
  }

  async function signIn() {
    const response = await request(signInService, askForToken(cookie));
    if (response.status === 401) throw new BeyondStopped(signInRefused);
    if (response.status === 403) throw new BeyondStopped(refused);
    if (!response.ok) throw new BeyondStopped(unavailable);
    const answer = await body(response);
    const value = tokenOf(answer);
    if (!value) throw new BeyondStopped(signInRefused);
    const seconds = isRecord(answer) && typeof answer.ttl === "number" ? answer.ttl : 300;
    token = value;
    renewAt = Date.now() + Math.max(30, Math.min(seconds - 30, 240)) * 1_000;
  }

  async function get(url: string): Promise<Fields> {
    for (let attempt = 0; ; attempt++) {
      if (!token || Date.now() > renewAt) await signIn();
      const response = await request(url, { headers: { Authorization: `Bearer ${token}` } });
      if (response.status === 401 && !attempt) { token = ""; continue; }
      if (response.status === 401) throw new BeyondStopped(signInRefused);
      if (response.status === 403) throw new BeyondStopped(refused);
      if (!response.ok) throw new Error(`D&D Beyond answered with ${response.status}.`);
      const answer = await body(response);
      if (!isRecord(answer) || answer.success === false) throw new Error("D&D Beyond sent an answer that couldn’t be read.");
      return answer;
    }
  }
  const list = async (path: string) => {
    const { data } = await get(service + path);
    if (!Array.isArray(data)) throw new Error("D&D Beyond sent an answer that couldn’t be read.");
    return rows(data);
  };

  const books: BeyondPull["books"] = new Map();
  const bookNames = new Map<number, string>();
  let names: Fields = {};
  const missing: DndCustomContentKind[] = [];
  let problem: string | undefined;

  function keep(record: BeyondRecord) {
    const { data } = record;
    const from = rows(data.sources).map((source) => source.sourceId);
    if (typeof data.sourceId === "number") from.push(data.sourceId);
    const known = [...new Set(from.filter((id): id is number => typeof id === "number" && Number.isInteger(id) && id > 0))];
    if (known.length && known.every((id) => id === leftOutSource)) return;
    for (const id of known.length ? known.filter((entry) => entry !== leftOutSource) : [homebrewSource]) {
      const book = books.get(id) ?? { name: id === homebrewSource ? "Homebrew and extras" : bookNames.get(id) ?? "Source " + id, records: [] };
      book.records.push(record);
      books.set(id, book);
    }
  }
  const add = (kind: DndCustomContentKind, row: Fields, more: Pick<BeyondRecord, "parent" | "classes"> = {}) => {
    const name = nameOf(row);
    if (name) keep({ kind, name, ...more, data: tidy(row) as Fields });
  };

  let classes: Fields[] = [];
  /** One list that fails doesn't cost the others. */
  async function lists(kind: DndCustomContentKind, path: string): Promise<Fields[]> {
    try { return await list(path); }
    catch (error) {
      if (error instanceof BeyondStopped || signal.aborted) throw error;
      if (!missing.includes(kind)) missing.push(kind);
      return [];
    }
  }
  const total = 7;
  const steps: Array<{ label: string; kinds: DndCustomContentKind[]; run(say: (detail: string) => void): Promise<void> }> = [
    { label: "Classes", kinds: ["class", "subclass"], async run(say) {
      classes = await list("classes");
      for (const row of classes) add("class", row);
      const seen = new Set<unknown>();
      for (const [index, row] of classes.entries()) {
        say(`${index + 1} of ${classes.length}`);
        const own = new Set(rows(row.classFeatures).map((feature) => feature.id));
        for (const subclass of await lists("subclass", `subclasses?sharingSetting=2&baseClassId=${Number(row.id)}`)) {
          if (seen.has(subclass.id)) continue;
          seen.add(subclass.id);
          // D&D Beyond lists the features of the class with those of the subclass.
          add("subclass", { ...subclass, classFeatures: rows(subclass.classFeatures).filter((feature) => !own.has(feature.id)) }, { parent: nameOf(row) });
        }
      }
    } },
    { label: "Species", kinds: ["species"], async run() { for (const row of await list("races")) add("species", row); } },
    { label: "Backgrounds", kinds: ["background"], async run() { for (const row of await list("backgrounds")) add("background", row); } },
    { label: "Feats", kinds: ["feat"], async run() { for (const row of await list("feats")) add("feat", row); } },
    { label: "Spells", kinds: ["spell"], async run(say) {
      const casters = classes.filter((row) => row.canCastSpells === true || typeof row.spellCastingAbilityId === "number");
      if (!casters.length) throw new Error("The classes are needed to find the spells.");
      const found = new Map<unknown, { row: Fields; classes: Set<string> }>();
      try {
        for (const [index, caster] of casters.entries()) {
          say(`${index + 1} of ${casters.length} classes`);
          for (const path of ["spells", "always-known-spells"]) {
            for (const { definition } of await lists("spell", `${path}?classId=${Number(caster.id)}&classLevel=20&sharingSetting=2`)) {
              if (!isRecord(definition)) continue;
              const spell = found.get(definition.id) ?? { row: definition, classes: new Set<string>() };
              spell.classes.add(nameOf(caster));
              found.set(definition.id, spell);
            }
          }
        }
      } finally {
        // A refusal halfway keeps the spells that already came.
        for (const spell of found.values()) add("spell", spell.row, { classes: [...spell.classes].sort() });
      }
    } },
    { label: "Items", kinds: ["item"], async run() { for (const row of await list("items?sharingSetting=2")) add("item", row); } },
    { label: "Monsters", kinds: ["monster"], async run(say) {
      const seen = new Set<unknown>();
      for (const own of ["f", "t"]) {
        for (let skip = 0, end = 1; skip < end; skip += monstersAtOnce) {
          const { data, pagination } = await get(`${monsterService}?search=&skip=${skip}&take=${monstersAtOnce}&showHomebrew=${own}`);
          const page = rows(data);
          if (!Array.isArray(data)) throw new Error("D&D Beyond sent an answer that couldn’t be read.");
          end = isRecord(pagination) && typeof pagination.total === "number" ? pagination.total : page.length;
          say(`${Math.min(end, skip + monstersAtOnce)} of ${end}`);
          for (const row of page) {
            // Monsters from books this account doesn't have come without rules.
            if (seen.has(row.id) || !(row.isReleased === true || row.isHomebrew === true) || !rows(row.stats).length) continue;
            seen.add(row.id);
            add("monster", row);
          }
          if (!page.length) break;
        }
      }
    } },
  ];

  onStep("Signing in", 0, total);
  await signIn();
  const namesResponse = await request(namesAddress, {});
  const answer = namesResponse.ok ? await body(namesResponse) : undefined;
  if (!isRecord(answer) || !Array.isArray(answer.sources)) throw new BeyondStopped(refused);
  for (const source of rows(answer.sources)) if (typeof source.id === "number") bookNames.set(source.id, String(source.description || source.name || "Source " + source.id).trim().slice(0, 200));
  names = tidy(beyondNames(answer)) as Fields;

  for (const [index, step] of steps.entries()) {
    onStep(step.label, index, total);
    const lost = () => { for (const kind of step.kinds) if (!missing.includes(kind)) missing.push(kind); };
    if (problem) { lost(); continue; }
    try { await step.run((detail) => onStep(step.label + ": " + detail, index, total)); }
    catch (error) {
      signal.throwIfAborted();
      lost();
      // What is already here stays useful, so a refusal in the middle doesn't throw it away.
      if (error instanceof BeyondStopped) problem = error.message;
    }
  }
  if (!books.size) throw new BeyondStopped(problem ?? "D&D Beyond sent nothing that could be used. Try again later.");
  return { books, names, missing, ...(problem && { problem }) };
}

/** The lists that turn numbers in a record into words. */
function beyondNames(config: Fields): Fields {
  const list = (key: string, ...fields: string[]) => rows(config[key]).map((row) => Object.fromEntries(["id", "name", ...fields].map((field) => [field, row[field]])));
  return {
    creatureSizes: list("creatureSizes"), monsterTypes: list("monsterTypes"), monsterSubTypes: list("monsterSubTypes"), alignments: list("alignments"),
    challengeRatings: list("challengeRatings", "value", "proficiencyBonus"), damageAdjustments: list("damageAdjustments", "type"), languages: list("languages"),
    senses: list("senses"), movements: list("movements"), abilitySkills: list("abilitySkills", "stat"),
    conditions: rows(config.conditions).flatMap(({ definition }) => isRecord(definition) ? [{ id: definition.id, name: definition.name }] : []),
  };
}
