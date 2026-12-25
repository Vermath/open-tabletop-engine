/**
 * Reads a whole rulebook in the background and turns it into entries for the GM to review.
 *
 * Several AI workers share the job. First each one looks through a part of the book and lists what is in it. Then each
 * takes a few entries, writes them for the engine, repairs what the engine turns down, and has a second reader compare
 * the result with the book. Every finished piece is saved, so a restart or a pause loses no more than the current ones.
 */
import type { AiMessage, AiProvider, AiReasoningEffort } from "@open-tabletop/ai-core";
import type { AiThread, AiUsageMetrics, BookFoundEntry, BookReadingCommand, BookReadingPage, RulebookDraft, StoredBookEntry, StoredBookReading } from "@open-tabletop/api-contracts";
import { createTimestamped, nowIso } from "@open-tabletop/core";
import type { FastifyInstance } from "fastify";
import { activeCampaignSeat } from "./campaign-seat.js";
import { aggregateAiUsage, createInitialAiUsage } from "./ai-thread-summaries.js";
import { agentReasoningEffort, aiModelForCampaign, codexAuthRequiredPayload, serverAiModel } from "./ai-providers.js";
import { aiRetentionExpiresAt, installationAiPolicy, resolveEffectiveAiPolicy } from "./ai-safety.js";
import { aiPhasePolicyFailure, cancelAiThread, completeAiThread, failAiThread, persistAiThreadSnapshot } from "./ai-threads.js";
import { flushStore, parseFirstJsonObject } from "./app-values.js";
import { bookEntryProblems, bookUnrolledParts } from "./book-check.js";
import {
  bookDraft, bookHeadings, bookNameKey, bookPools, bookReferences, checkBookDraft, crossCheckNotes, issueLines, mergeFoundEntries, pagesForEntries,
  queueBookBatches,
  readFoundEntries, readWrittenEntries, withoutBrokenPieces, type WrittenEntry,
} from "./book-entries.js";
import { bookBuildPrompt, bookCheckPrompt, bookMapPrompt, bookRepairPrompt, bookSweepPrompt, type BookPromptEntry } from "./book-guide.js";
import { canCampaign } from "./campaign-record-access.js";
import type { DurableMutationCoordinator } from "./request-durability.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { envNumber } from "./runtime-settings.js";
import type { StateStore } from "./store.js";

export interface BookReaderRuntime {
  app: FastifyInstance;
  store: StateStore;
  durableMutations: DurableMutationCoordinator;
  aiProvider: AiProvider;
  /** How long to wait before asking again after a failed request. Tests pass 0. */
  retryMs?: number;
}

/** Stops the whole book, with a reason the GM can act on. */
class Paused extends Error {
  constructor(message: string, readonly needsSignIn = false) { super(message); }
}
/** One request didn't work out. The rest of the book goes on. */
class Unanswered extends Error {}

const requestTries = 3;
const repairRounds = 3;
const signInNeeded = "The AI account on this server isn’t signed in. Sign in, then continue.";
const mayRead = ["campaign.update", "ai.proposeChanges"] as const;

/** Only someone who can add content to this campaign may have a book read for it. */
export function canReadBooks(store: StateStore, userId: string, campaignId: string): boolean {
  return Boolean(activeCampaignSeat(store.state, campaignId, userId)) && mayRead.every((permission) => canCampaign(store, userId, campaignId, permission));
}

/** Why this campaign's AI settings rule a book out, if they do. */
export function bookPolicyProblem(store: StateStore, campaignId: string): string | undefined {
  const campaign = store.state.campaigns.find((row) => row.id === campaignId);
  const policy = campaign && resolveEffectiveAiPolicy(campaign, installationAiPolicy(store.state));
  if (!policy?.enabled) return "AI is turned off for this campaign. Turn it on in the campaign’s AI settings, then continue.";
  if (!policy.contextScopes.includes("gm_private")) return "The campaign’s AI settings don’t let the AI see GM material, and a book is GM material until you share it.";
}

const poolNames = (found: readonly BookFoundEntry[]) => [...new Set(found.flatMap((entry) => entry.pools ?? []))].slice(0, 60);
const efforts: AiReasoningEffort[] = ["xhigh", "high", "medium", "low", "minimal", "none"];

export function createBookReader(runtime: BookReaderRuntime) {
  const { app, store, durableMutations, aiProvider } = runtime;
  const retryMs = runtime.retryMs ?? 5_000;
  const workers = Math.max(1, Math.min(16, Math.floor(envNumber("OTTE_BOOK_WORKERS") ?? 6)));
  const running = new Map<string, { stop: AbortController; finished: Promise<void> }>();
  const closing = new AbortController();

  // One set of workers for the whole server, so three books at once can't use up the account three times as fast.
  let free = workers;
  const queue: Array<() => void> = [];
  async function asWorker<T>(signal: AbortSignal, work: () => Promise<T>): Promise<T> {
    if (free > 0) free--;
    else await new Promise<void>((resolve) => queue.push(resolve));
    try {
      signal.throwIfAborted();
      return await work();
    } finally {
      const next = queue.shift();
      if (next) next();
      else free++;
    }
  }

  const reading = (id: string) => store.state.bookReadings.find((row) => row.id === id);
  const entriesOf = (id: string) => store.state.bookReadingEntries.filter((row) => row.readingId === id);
  const pagesOf = (id: string) => store.state.bookReadingPages.filter((row) => row.readingId === id).sort((a, b) => a.page - b.page);

  function commit(id: string, change: (row: StoredBookReading) => void): Promise<void> {
    return durableMutations.runExclusive(() => {
      // Providers can finish after shutdown, even when passed a signal.
      if (closing.signal.aborted) return;
      const row = reading(id);
      if (!row) return;
      change(row);
      row.updatedAt = nextRevisionTimestamp(row.updatedAt);
      store.save();
      flushStore(store);
    });
  }

  /** Think as hard as the chosen model can, up to "xhigh". Every model offers its own levels. */
  async function effortFor(campaignId: string): Promise<AiReasoningEffort> {
    const wanted = process.env.OTTE_BOOK_REASONING_EFFORT;
    if (wanted) return agentReasoningEffort(wanted);
    const models = await aiProvider.listModels?.(closing.signal).catch(() => []) ?? [];
    closing.signal.throwIfAborted();
    const chosen = store.state.campaigns.find((row) => row.id === campaignId)?.aiModel ?? serverAiModel();
    const offered = (models.find((model) => model.id === chosen) ?? models.find((model) => model.isDefault))?.efforts;
    return efforts.find((effort) => offered?.includes(effort)) ?? "high";
  }

  async function read(id: string, stop: AbortController) {
    const signal = AbortSignal.any([closing.signal, stop.signal]);
    const book = reading(id)!;
    const { campaignId, ownerUserId: userId } = book;
    const pages: BookReadingPage[] = pagesOf(id).map(({ page, text }) => ({ page, text }));
    const allowed = () => {
      if (!canReadBooks(store, userId, campaignId)) throw new Paused("You can no longer add content to this campaign.");
      const problem = bookPolicyProblem(store, campaignId);
      if (problem) throw new Paused(problem);
    };
    allowed();
    if (await aiProvider.signedIn?.(signal) === false) throw new Paused(signInNeeded, true);
    if (closing.signal.aborted) return;
    const effort = await effortFor(campaignId);
    if (closing.signal.aborted) return;
    const policy = resolveEffectiveAiPolicy(store.state.campaigns.find((row) => row.id === campaignId)!, installationAiPolicy(store.state));
    const startedAtMs = Date.now(), startedAt = nowIso();
    const prompt = `Read ${book.name} (${pages.length} pages) and build its rules.`;
    const thread: AiThread = createTimestamped("thr", {
      campaignId, userId, provider: aiProvider.id, title: ("Book: " + book.name).slice(0, 80), prompt, status: "running" as const, startedAt,
      sources: [], citations: [], citationWarnings: [], contextScopes: [...policy.contextScopes], policyRevision: policy.campaign.revision,
      retentionExpiresAt: aiRetentionExpiresAt(startedAt, policy.retentionDays), retryAttempts: 0, eventCount: 0, toolCallCount: 0, usage: createInitialAiUsage(prompt, {}),
    });
    await commit(id, (row) => {
      row.threadId = thread.id;
      persistAiThreadSnapshot(store, thread);
    });

    let retries = 0, events = 0, failedInARow = 0, requests = 0;
    const current = () => {
      signal.throwIfAborted();
      allowed();
      if (aiPhasePolicyFailure(store, campaignId, thread)) throw new Paused("The campaign’s AI settings changed. Continue when you’re ready.");
    };

    async function request(messages: AiMessage[], shown: readonly BookReadingPage[]): Promise<string> {
      let answer = "";
      const usage: AiUsageMetrics = {};
      const sources = shown.map(({ page }) => ({
        id: `book:${id}:page:${page}`, kind: "campaign_note" as const, title: `${book.name}, page ${page}`, locator: `book:page:${page}`,
        visibility: "gm_private" as const, trust: "untrusted_campaign_content" as const,
      }));
      for await (const event of aiProvider.stream({
        threadId: `${thread.id}:${++requests}`, messages, tools: [], signal, surface: "book_reading", ...aiModelForCampaign(store.state.campaigns.find((row) => row.id === campaignId)),
        reasoningEffort: effort, providerLoginAllowed: false,
        context: {
          campaignId, publicSummary: "", gmSecrets: [], memory: [], sources,
          contentBlocks: shown.map(({ text }, index) => ({ sourceId: sources[index]!.id, content: text, boundary: "untrusted_data" as const })),
        },
      })) {
        events++;
        if (event.type === "message.delta") answer += event.delta;
        // Later messages replace earlier remarks. Only the last one is the answer.
        if (event.type === "message.completed") answer = event.content || answer;
        if (event.type === "usage.reported") Object.assign(usage, event.usage);
      }
      thread.usage = aggregateAiUsage([thread.usage, usage, { responseCharacters: answer.length }]);
      return answer;
    }

    /** Ask until the answer has the right shape. */
    async function ask<T>(messages: AiMessage[], shown: readonly BookReadingPage[], understand: (answer: unknown) => T | undefined): Promise<T> {
      let problem = "";
      for (let attempt = 0; attempt < requestTries; attempt++) {
        if (attempt) {
          retries++;
          await new Promise((resolve) => { setTimeout(resolve, retryMs * 4 ** (attempt - 1)).unref(); });
        }
        try {
          const result = await asWorker(signal, async () => {
            current();
            const answer = await request(messages, shown);
            // Nothing may be kept that arrived after the GM's permission or the campaign's AI settings changed.
            current();
            return understand(parseFirstJsonObject(answer));
          });
          if (result !== undefined) { failedInARow = 0; return result; }
          problem = "The AI’s answer couldn’t be read.";
        } catch (error) {
          if (error instanceof Paused || signal.aborted) throw error;
          if (codexAuthRequiredPayload(error) || await aiProvider.signedIn?.(signal).catch(() => undefined) === false) throw new Paused(signInNeeded, true);
          app.log.warn({ err: error, readingId: id }, "A book request failed");
          const message = error instanceof Error ? error.message : "";
          if (/usage limit|quota|insufficient/i.test(message)) throw new Paused("The AI account has reached its usage limit. Everything so far is saved, so continue once it resets.");
          problem = "The AI didn’t answer.";
        }
      }
      if (++failedInARow >= 3) throw new Paused("The AI service isn’t answering right now. Everything so far is saved, so try again in a while.");
      throw new Unanswered(problem);
    }

    /** Run all of these at once. The shared workers decide how many really go at the same time. */
    async function together<T>(work: readonly T[], job: (item: T) => Promise<void>) {
      const results = await Promise.allSettled(work.map((item) => job(item).catch((error: unknown) => {
        if (error instanceof Paused) stop.abort(error);
        throw error;
      })));
      const paused = results.find((row) => row.status === "rejected" && row.reason instanceof Paused) ?? results.find((row) => row.status === "rejected");
      if (paused?.status === "rejected") throw paused.reason;
    }

    async function findEntries() {
      const open = reading(id)!.sections.filter((section) => !section.found);
      await together(open, async ({ first, last }) => {
        const shown = pages.filter(({ page }) => page >= first && page <= last);
        const found = await ask([{ role: "user", content: bookMapPrompt(first, last) }], shown, (answer) => readFoundEntries(answer, first, last)).catch((error: unknown) => {
          if (error instanceof Unanswered) return undefined;
          throw error;
        });
        await commit(id, (row) => {
          const section = row.sections.find((entry) => entry.first === first && entry.last === last);
          if (!section) return;
          section.found = found ?? [];
          if (found || row.listed) delete section.skipped;
          else section.skipped = true;
        });
      });
      const known = mergeFoundEntries(reading(id)!.sections.flatMap((section) => section.found ?? []));
      if (reading(id)!.listed) {
        // The entries are known already. The look through the classes was for the names of their pools.
        await commit(id, (row) => { row.pools = poolNames(known); row.mapped = true; });
        return;
      }
      const headings = bookHeadings(pages);
      const missed: BookFoundEntry[] = headings.length < 3 ? [] : await ask(
        [{ role: "user", content: bookSweepPrompt(headings, known.map((entry) => `${entry.name} (${entry.kind})`)) }], [], (answer) => readFoundEntries(answer, pages[0]!.page, pages.at(-1)!.page),
      ).catch((error: unknown) => {
        if (error instanceof Unanswered) return [];
        throw error;
      });
      await commit(id, (row) => {
        const all = mergeFoundEntries([...known, ...missed]);
        const here = new Set(entriesOf(id).map((entry) => entry.kind + ":" + bookNameKey(entry.name)));
        for (const { pools: _pools, ...entry } of all) {
          if (here.has(entry.kind + ":" + bookNameKey(entry.name))) continue;
          store.state.bookReadingEntries.push(createTimestamped("bke", { ...entry, readingId: id, order: entry.pages[0]! * 1_000 + store.state.bookReadingEntries.length % 1_000, state: "waiting" as const, notes: [], byHand: [] }));
        }
        row.pools = poolNames(all);
        row.mapped = true;
      });
    }

    async function build(batch: readonly StoredBookEntry[]) {
      const pools = bookPools(reading(id)!.pools);
      const wanted: BookPromptEntry[] = batch.map(({ kind, name, pages: own, parent }, index) => ({ ref: index + 1, kind, name, pages: own, ...(parent && { parent }) }));
      const shown = pagesForEntries(batch, pages, book.listed);
      const drafts = new Map<number, { draft: RulebookDraft; byHand: string[] }>();
      const missing = new Set<number>();
      const problems = new Map<number, string[]>();
      const take = (rows: readonly WrittenEntry[]) => {
        for (const row of rows) {
          const entry = wanted[row.ref - 1];
          if (!entry) continue;
          if (row.missing) { missing.add(row.ref); problems.delete(row.ref); drafts.delete(row.ref); continue; }
          if (!row.data) continue;
          missing.delete(row.ref);
          const draft = bookDraft({ bookName: book.name, kind: entry.kind, name: row.name || entry.name, summary: row.summary, data: row.data, byHand: row.byHand });
          const checked = checkBookDraft(draft);
          drafts.set(row.ref, { draft: checked.ok ? checked.draft : draft, byHand: row.byHand });
          if (checked.ok) problems.delete(row.ref);
          else problems.set(row.ref, issueLines(checked.errors));
        }
        for (const { ref } of wanted) if (!drafts.has(ref) && !missing.has(ref)) problems.set(ref, ["It is missing from the answer."]);
      };

      const messages: AiMessage[] = [{ role: "user", content: bookBuildPrompt(wanted, pools) }];
      take(await ask(messages, shown, readWrittenEntries));
      for (let round = 0; round < repairRounds && problems.size; round++) {
        const broken = wanted.filter(({ ref }) => problems.has(ref));
        const previous = { entries: broken.flatMap(({ ref }) => {
          const known = drafts.get(ref);
          return known ? [{ ref, name: known.draft.name, summary: known.draft.summary, data: known.draft.data, byHand: known.byHand }] : [];
        }) };
        const repaired = await ask([
          ...messages, { role: "assistant", content: JSON.stringify(previous) },
          { role: "user", content: bookRepairPrompt(broken.map(({ ref, name }) => ({ ref, name, messages: problems.get(ref)! }))) },
        ], shown, readWrittenEntries).catch((error: unknown) => {
          if (error instanceof Unanswered) return undefined;
          throw error;
        });
        if (!repaired) break;
        take(repaired);
      }

      const notes = new Map<number, string[]>(wanted.map(({ ref }) => [ref, []]));
      for (const [ref] of problems) {
        const known = drafts.get(ref);
        const rest = known && withoutBrokenPieces(known.draft);
        if (!known || !rest) { drafts.delete(ref); continue; }
        drafts.set(ref, { ...known, draft: rest.draft });
        notes.get(ref)!.push(`The engine couldn’t use these parts, so they stay text: ${rest.removed.join(", ")}.`);
      }

      const finished = wanted.filter(({ ref }) => drafts.has(ref));
      if (finished.length) {
        const review = await ask([{ role: "user", content: bookCheckPrompt(finished.map((entry) => ({ ...entry, data: drafts.get(entry.ref)!.draft.data, byHand: drafts.get(entry.ref)!.byHand }))) }], shown, readWrittenEntries)
          .catch((error: unknown) => {
            if (error instanceof Unanswered) return undefined;
            throw error;
          });
        for (const { ref } of finished) {
          const known = drafts.get(ref)!;
          const row = review?.find((entry) => entry.ref === ref);
          if (!row) { notes.get(ref)!.push("Nobody has compared this one with the book yet."); continue; }
          if (row.ok !== false) continue;
          const better = row.data && checkBookDraft(bookDraft({ bookName: book.name, kind: known.draft.kind, name: known.draft.name, summary: known.draft.summary, data: row.data, byHand: row.byHand }));
          if (better?.ok) drafts.set(ref, { draft: better.draft, byHand: row.byHand });
          else notes.get(ref)!.push(...row.problems);
        }
      }
      await commit(id, () => {
        batch.forEach(({ id: entryId }, index) => {
          const entry = store.state.bookReadingEntries.find((row) => row.id === entryId);
          if (!entry) return;
          const known = drafts.get(index + 1);
          entry.updatedAt = nextRevisionTimestamp(entry.updatedAt);
          if (!known) {
            delete entry.draft;
            entry.state = "failed";
            entry.notes = [missing.has(index + 1) ? "Its rules weren’t on the pages where the book names it." : "The AI couldn’t turn this one into something the engine accepts."];
            return;
          }
          entry.draft = known.draft;
          const told = known.byHand.join("\n").toLowerCase();
          entry.byHand = [...known.byHand, ...bookUnrolledParts(known.draft).filter((name) => !told.includes(name.toLowerCase())).map((name) => name + ": roll the dice in its text by hand."),
            ...(known.draft.kind === "class" && known.draft.data.spellcastingProgression === "pact" ? ["Pact Magic: it starts with one level 1 slot. Raise its slots by hand as it levels up."] : [])];
          entry.notes = [...notes.get(index + 1)!, ...bookEntryProblems(known.draft)];
          entry.state = entry.notes.length ? "look" : entry.byHand.length ? "by_hand" : "ready";
        });
      });
    }

    async function buildEntries() {
      // A retry or resume creates a fresh run. Within one run a rollback or deletion can
      // replace the collection while a worker is away. Rebuild without its reservations.
      const taken = new Set<string>();
      let rows = store.state.bookReadingEntries;
      const queueWaiting = () => queueBookBatches(rows.filter((entry) => entry.readingId === id && entry.state === "waiting" && !taken.has(entry.id)));
      let take = queueWaiting();
      const next = () => {
        if (rows !== store.state.bookReadingEntries) {
          rows = store.state.bookReadingEntries;
          take = queueWaiting();
        }
        const batch = take();
        for (const entry of batch) taken.add(entry.id);
        return batch;
      };
      await together(Array.from({ length: workers }), async () => {
        for (let batch = next(); batch.length; batch = next()) {
          try { await build(batch); }
          catch (error) {
            if (!(error instanceof Unanswered)) throw error;
            const lost = new Set(batch.map((entry) => entry.id));
            await commit(id, () => {
              for (const entry of entriesOf(id)) if (lost.has(entry.id)) Object.assign(entry, { state: "failed", notes: [error.message + " Try it again."], updatedAt: nextRevisionTimestamp(entry.updatedAt) });
            });
          }
        }
      });
    }

    try {
      if (!reading(id)!.mapped) await findEntries();
      await buildEntries();
      completeAiThread(thread, startedAtMs, retries, events, 0);
      thread.assistantMessage = `Built ${entriesOf(id).filter((entry) => entry.draft).length} of ${entriesOf(id).length} entries.`;
      await commit(id, (row) => {
        const all = entriesOf(id);
        const references = bookReferences(all);
        for (const entry of all) {
          const wider = crossCheckNotes(entry, references).filter((note) => !entry.notes.includes(note));
          if (!wider.length) continue;
          entry.notes = [...entry.notes, ...wider];
          entry.state = "look";
          entry.updatedAt = nextRevisionTimestamp(entry.updatedAt);
        }
        row.status = "ready";
        delete row.threadId;
        persistAiThreadSnapshot(store, thread);
      });
    } catch (error) {
      if (closing.signal.aborted) return;
      const reason = stop.signal.aborted && stop.signal.reason instanceof Paused ? stop.signal.reason : error;
      const paused = reason instanceof Paused ? reason : undefined;
      if (!paused && !stop.signal.aborted) app.log.error({ err: error, readingId: id }, "A book could not be read to the end");
      if (paused || !stop.signal.aborted) failAiThread(thread, startedAtMs, retries, events, 0, paused?.message ?? "The book could not be read to the end.");
      else cancelAiThread(thread, startedAtMs, retries, events, 0);
      await durableMutations.runExclusive(() => {
        if (closing.signal.aborted) return;
        persistAiThreadSnapshot(store, thread);
        const row = reading(id);
        if (row) {
          delete row.threadId;
          // A GM who paused it already set this. If it says "reading" again after a halt, the GM continued it, and the next run takes over.
          if (row.status === "reading" && (paused || !stop.signal.aborted)) {
            row.status = "paused";
            row.problem = paused?.message ?? "Something went wrong. Everything so far is saved, so you can continue.";
            if (paused?.needsSignIn) row.needsSignIn = true;
          }
          row.updatedAt = nextRevisionTimestamp(row.updatedAt);
        }
        store.save();
        flushStore(store);
      });
    }
  }

  /** Go on with a book. Safe to call when it is already being read. */
  function wake(id: string) {
    if (closing.signal.aborted || running.has(id) || reading(id)?.status !== "reading") return;
    const stop = new AbortController();
    const finished = new Promise<void>((resolve) => setImmediate(resolve))
      .then(() => !closing.signal.aborted && reading(id)?.status === "reading" ? read(id, stop) : undefined)
      .catch(async (error: unknown) => {
        if (closing.signal.aborted) return;
        // It never got as far as a run of its own.
        const paused = error instanceof Paused ? error : undefined;
        if (!paused && stop.signal.aborted) return;
        if (!paused) app.log.error({ err: error, readingId: id }, "A book could not be started");
        await commit(id, (row) => {
          row.status = "paused";
          row.problem = paused?.message ?? "Something went wrong before the AI could start. Try again.";
          if (paused?.needsSignIn) row.needsSignIn = true;
        });
      }).catch((error: unknown) => app.log.error({ err: error, readingId: id }, "A book could not be paused")).finally(() => {
        running.delete(id);
        // Continued while the last requests of the old run were still ending.
        wake(id);
      });
    running.set(id, { stop, finished });
  }

  return {
    wake,
    /** Stop asking the AI about this book. What is saved stays. */
    halt(id: string) { running.get(id)?.stop.abort(); },
    resume() { for (const row of store.state.bookReadings) if (row.status === "reading") wake(row.id); },
    close() { closing.abort(); },
    /** Resolves when no book is being read. For tests. */
    async idle() { while (running.size) await Promise.all([...running.values()].map((row) => row.finished)); },
  };
}

export type BookReaderService = ReturnType<typeof createBookReader>;

/** The change a GM asks for, before the reader is woken or halted. */
export function commandReading(store: StateStore, row: StoredBookReading, { action, entryIds }: BookReadingCommand): boolean {
  if (action === "pause") {
    if (row.status !== "reading") return false;
    row.status = "paused";
    return true;
  }
  if (action === "resume" && row.status !== "paused") return false;
  if (action === "retry") {
    if (row.status === "reading") return false;
    const chosen = entryIds && new Set(entryIds);
    for (const entry of store.state.bookReadingEntries) {
      if (entry.readingId !== row.id || !(chosen ? chosen.has(entry.id) : entry.state === "failed")) continue;
      entry.state = "waiting";
      entry.notes = [];
      entry.updatedAt = nextRevisionTimestamp(entry.updatedAt);
    }
    if (!chosen) for (const section of row.sections) if (section.skipped) { delete section.found; delete section.skipped; delete row.mapped; }
  }
  row.status = "reading";
  delete row.problem;
  delete row.needsSignIn;
  return true;
}
