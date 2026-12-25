import { randomUUID } from "node:crypto";
import type { CardDeckAction, CardDeckRound, CardDeckRoundAction, CardFace, StoredCardGame } from "@open-tabletop/core";

type StoredRound = NonNullable<StoredCardGame["round"]>;
type Move = { ok: true; message?: string } | { ok: false; status: 400 | 404 | 409; message: string };
const conflict = (message: string): Move => ({ ok: false, status: 409, message });

export function isCardRoundAction(action: CardDeckAction): action is CardDeckRoundAction {
  return action.type.startsWith("round.");
}

export function privateCardChoice(action: CardDeckAction) {
  return action.type === "round.choose" || action.type === "round.withdraw";
}

export function cardRoundView(round: StoredRound, faces: readonly CardFace[], participant?: string): CardDeckRound {
  const { phase, prompt } = round;
  if (phase === "choosing") {
    const mine = round.choices.find((row) => row.userId === participant);
    return {
      phase, prompt, answerCount: round.choices.filter((row) => row.cardId).length,
      ...(participant && { choiceUpdatedAt: mine?.updatedAt ?? round.startedAt }),
      ...(mine?.cardId && { selectedCardId: mine.cardId }),
    };
  }
  const winner = round.answers.find((row) => row.id === round.winnerId);
  return {
    phase, prompt,
    answers: round.answers.map(({ id, position }) => ({ id, face: faces[position]! })),
    ...(winner && { winner: { answerId: winner.id, userId: winner.userId } }),
  };
}

/** A private choice reserves a card in its existing hand. Only a reveal
 * moves cards, so withdrawal and cancellation never need to restore them. */
export function applyCardRound(game: StoredCardGame, action: CardDeckRoundAction, context: {
  userId: string; updatedAt: string; faces: CardFace[]; eligible(userId: string): boolean; shuffle<T>(cards: T[]): void;
}): Move {
  const { userId, updatedAt, eligible, faces } = context;
  const { round } = game;
  switch (action.type) {
    case "round.start": {
      if (round) return conflict("Finish the current round first.");
      const prompt = action.prompt.trim();
      if (!prompt || prompt.length > 180 || /[\r\n]/.test(prompt)) return { ok: false, status: 400, message: "Use one line up to 180 characters." };
      if (!game.hands.some((hand) => hand.cards.length && eligible(hand.userId))) return conflict("Deal some cards before starting a blind round.");
      game.round = { phase: "choosing", prompt, startedAt: updatedAt, choices: [] };
      return { ok: true, message: "Blind round · " + prompt };
    }
    case "round.choose":
    case "round.withdraw": {
      if (round?.phase !== "choosing") return conflict("This round is closed to answers.");
      const previous = round.choices.find((row) => row.userId === userId);
      if (action.type === "round.withdraw") {
        if (!previous?.cardId) return conflict("You have no answer to withdraw.");
        delete previous.cardId;
        previous.updatedAt = updatedAt;
      } else {
        const hand = game.hands.find((row) => row.userId === userId);
        if (!hand?.cards.some((card) => card.id === action.cardId)) return { ok: false, status: 404, message: "Card unavailable" };
        if (previous?.cardId === action.cardId) return conflict("You have already chosen this card.");
        const choice = { userId, updatedAt, cardId: action.cardId };
        if (previous) Object.assign(previous, choice);
        else round.choices.push(choice);
      }
      return { ok: true };
    }
    case "round.reveal": {
      if (round?.phase !== "choosing") return conflict("No answers are waiting to be revealed.");
      const answers: Array<{ id: string; userId: string; position: number }> = [];
      for (const choice of round.choices) {
        if (!choice.cardId || !eligible(choice.userId)) continue;
        const hand = game.hands.find((row) => row.userId === choice.userId);
        const card = hand?.cards.find((row) => row.id === choice.cardId);
        if (!hand || !card) return conflict("An answer changed. Cancel the round and try again.");
        hand.cards = hand.cards.filter((row) => row !== card);
        answers.push({ id: randomUUID(), userId: choice.userId, position: card.position });
      }
      if (!answers.length) return conflict("No eligible answers yet. Wait for a card or cancel the round.");
      game.hands = game.hands.filter((hand) => hand.cards.length);
      context.shuffle(answers);
      game.round = { phase: "revealed", prompt: round.prompt, answers };
      return { ok: true, message: "Revealed " + answers.length + (answers.length === 1 ? " answer" : " answers") };
    }
    case "round.award": {
      if (round?.phase !== "revealed" || round.winnerId) return conflict("A round can have one favorite after the reveal.");
      const winner = round.answers.find((row) => row.id === action.answerId);
      if (!winner || !eligible(winner.userId)) return { ok: false, status: 404, message: "Answer unavailable" };
      const scores = game.scores ??= [];
      const score = scores.find((row) => row.userId === winner.userId);
      if (score) score.points++;
      else if (scores.length < 200) scores.push({ userId: winner.userId, points: 1 });
      else return conflict("The score list is full. End the round and reset scores before playing again.");
      round.winnerId = winner.id;
      return { ok: true, message: "Favorite · " + faces[winner.position]!.name };
    }
    case "round.close": {
      if (!round) return conflict("No round is open.");
      if (round.phase === "revealed") {
        for (const { position } of round.answers) game.discard.push({ id: randomUUID(), position, faceDown: false });
      }
      delete game.round;
      return { ok: true, ...(round.phase === "choosing" && { message: "Blind round cancelled. All hands kept their cards." }) };
    }
    case "round.resetScores":
      if (round) return conflict("Finish the current round before clearing scores.");
      if (!game.scores?.length) return conflict("There are no scores to clear.");
      delete game.scores;
      return { ok: true };
  }
}
