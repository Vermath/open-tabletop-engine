import type { Actor, DiceReviewPurpose, StoredDiceReview } from "@open-tabletop/core";
import { createTimestamped } from "@open-tabletop/core";
import { rollFormulaWithFairness } from "./fair-dice.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import type { StateStore } from "./store.js";

type FairRoll = ReturnType<typeof rollFormulaWithFairness>;
type DiceStore = Pick<StateStore, "state">;
type RolledRow = { formula: string; total: number };
interface Holder {
  actor: Pick<Actor, "id" | "name" | "campaignId">;
  purpose: DiceReviewPurpose;
}

const maxReviews = 50;
const maxClosedReviews = 300;
const maxSeeds = 200;

function heldReview(store: DiceStore, { actor, purpose }: Holder): StoredDiceReview | undefined {
  return store.state.diceReviews.find(row =>
    row.status === "held" && row.campaignId === actor.campaignId && row.actorId === actor.id && row.purpose === purpose);
}

/** Dice shown in a review belong to the character until an action uses them.
 * Cancelling, changing the target or picking another weapon reuses the same
 * seeds in order, so a new review can never fish for a better result. */
export function heldDice(store: DiceStore, holder: Holder) {
  const { actor, purpose } = holder;
  const seeds = [...heldReview(store, holder)?.seeds ?? []];
  const rolls: RolledRow[] = [];
  function roll(formula: string): FairRoll {
    const seed = seeds[rolls.length];
    const result = rollFormulaWithFairness(formula, seed === undefined ? {} : { serverSeed: seed });
    if (rolls.length < maxSeeds) seeds[rolls.length] = result.fairness.serverSeed;
    rolls.push({ formula, total: result.rolled.total });
    return result;
  }
  /** Keep the dice once the review is ready. The caller still saves the store. */
  function keep(userId: string, key: string, label: string): StoredDiceReview | undefined {
    if (!rolls.length) return;
    let row = heldReview(store, holder);
    if (!row) {
      row = createTimestamped("dicerev", {
        campaignId: actor.campaignId, actorId: actor.id, actorName: actor.name, purpose, status: "held" as const, seeds, reviews: [], reviewCount: 0,
      }) satisfies StoredDiceReview;
      store.state.diceReviews.push(row);
      trimClosed(store, actor.campaignId);
    }
    row.updatedAt = nextRevisionTimestamp(row.updatedAt);
    row.seeds = seeds;
    row.actorName = actor.name;
    row.reviewCount += 1;
    const review = { at: row.updatedAt, userId, key, label: label.slice(0, 200), rolls: rolls.slice(0, 40) };
    addReview(store, row, review);
    return row;
  }
  return { roll, keep };
}

/** The first review and the latest ones are the useful evidence. An older
 * review leaves the list, but it still settles these dice while its receipt
 * lets someone commit it. */
function addReview(store: DiceStore, row: StoredDiceReview, review: StoredDiceReview["reviews"][number]) {
  if (row.reviews.length < maxReviews) {
    row.reviews = [...row.reviews, review];
    return;
  }
  const [first, dropped, ...latest] = row.reviews;
  row.reviews = [first!, ...latest, review];
  const receipts = new Set(store.state.idempotencyRecords.map(receipt => receipt.userId + "\n" + receipt.key));
  row.olderReviews = [...row.olderReviews ?? [], { userId: dropped!.userId, key: dropped!.key }]
    .filter(older => receipts.has(older.userId + "\n" + older.key));
}

/** A withdrawn cast or reaction was already rolled. Hold those dice too. */
export function holdWithdrawnDice(
  store: DiceStore, holder: Holder, dice: ReadonlyArray<{ formula: string; total: number; fairness?: { serverSeed: string } }>,
  userId: string, key: string, label: string,
) {
  const seeds = dice.flatMap(roll => roll.fairness ? [roll.fairness.serverSeed] : []);
  if (!seeds.length || seeds.length !== dice.length) return;
  const held = heldReview(store, holder);
  const row = held ?? createTimestamped("dicerev", {
    campaignId: holder.actor.campaignId, actorId: holder.actor.id, actorName: holder.actor.name, purpose: holder.purpose,
    status: "held" as const, seeds: [], reviews: [], reviewCount: 0,
  }) satisfies StoredDiceReview;
  if (!held) store.state.diceReviews.push(row);
  row.updatedAt = nextRevisionTimestamp(row.updatedAt);
  row.seeds = [...seeds, ...row.seeds.slice(seeds.length)].slice(0, maxSeeds);
  row.reviewCount += 1;
  addReview(store, row, {
    at: row.updatedAt, userId, key, label: label.slice(0, 200), rolls: dice.slice(0, 40).map(({ formula, total }) => ({ formula, total })),
  });
  trimClosed(store, holder.actor.campaignId);
}

function reviewForKey(store: DiceStore, campaignId: string, userId: string, key: string) {
  return store.state.diceReviews.find(row => row.campaignId === campaignId &&
    [...row.reviews, ...row.olderReviews ?? []].some(review => review.key === key && review.userId === userId));
}

/** One set of dice settles one action. Two open reviews can share them, so
 * only the first to commit counts. */
export function heldDiceConflict(store: DiceStore, campaignId: string, userId: string, key: string): string | undefined {
  const row = reviewForKey(store, campaignId, userId, key);
  if (!row || row.status === "held") return;
  return row.status === "used" ? "Another action already used these dice. Review the action again."
    : "A GM released these dice. Review the action again.";
}

export function spendHeldDice(store: DiceStore, campaignId: string, userId: string, key: string) {
  const row = reviewForKey(store, campaignId, userId, key);
  if (row?.status === "held") close(store, row, "used", userId, key);
}

/** Casts and reactions finish on the server record, not a client's review key. */
export function spendActorDice(store: DiceStore, holder: Holder, userId: string) {
  const row = heldReview(store, holder);
  if (row) close(store, row, "used", userId, row.reviews.at(-1)?.key);
}

/** Undo returns the action, not a free reroll. */
export function restoreHeldDice(store: DiceStore, campaignId: string, key: string) {
  if (!key) return;
  const row = store.state.diceReviews.find(entry => entry.campaignId === campaignId && entry.status === "used" && entry.usedKey === key);
  if (!row || heldReview(store, { actor: { id: row.actorId, name: row.actorName, campaignId }, purpose: row.purpose })) return;
  row.status = "held";
  row.returned = (row.returned ?? 0) + 1;
  row.updatedAt = nextRevisionTimestamp(row.updatedAt);
  delete row.usedKey;
  delete row.closedByUserId;
}

export function releaseHeldDice(store: DiceStore, row: StoredDiceReview, userId: string) {
  close(store, row, "released", userId);
}

function close(store: DiceStore, row: StoredDiceReview, status: "used" | "released", userId: string, key?: string) {
  row.status = status;
  row.closedByUserId = userId;
  row.updatedAt = nextRevisionTimestamp(row.updatedAt);
  if (key) row.usedKey = key;
  trimClosed(store, row.campaignId);
}

function trimClosed(store: DiceStore, campaignId: string) {
  const closed = store.state.diceReviews.filter(row => row.campaignId === campaignId && row.status !== "held");
  if (closed.length <= maxClosedReviews) return;
  closed.sort((left, right) => left.updatedAt.localeCompare(right.updatedAt));
  const expired = new Set(closed.slice(0, closed.length - maxClosedReviews));
  store.state.diceReviews = store.state.diceReviews.filter(row => !expired.has(row));
}
