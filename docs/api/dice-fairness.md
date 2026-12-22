# Dice that were already shown

A review shows the real dice before anything is spent. Those dice now belong to the character until an action uses them. Cancelling, changing the target or choosing another weapon brings back the same dice in the same order. The review says when an earlier review has already shown them.

Actions, damage, rests, advancement, area spells and opportunity attacks each hold their own dice. Undoing an action returns the dice it used.

## GM view

Search the command palette for **Dice record** to see:

- reviews that were never used, used after several looks, or returned by an undo
- Heroic Inspiration rerolls
- results someone set by hand, such as sheet edits, chosen saves, cover rulings and rejected actions

Choose **Release dice** so the next review rolls new ones, for example after a misclick. The release is recorded.

## API

Both routes need `combat.manage` and `actor.readPrivate`.

- `GET /api/v1/campaigns/{campaignId}/dice-fairness` returns up to 100 `reviews`, `rerolls` and `overrides` each, newest first, with the names of the people involved.
- `POST /api/v1/campaigns/{campaignId}/dice-fairness/{reviewId}/release` takes `expectedUpdatedAt` and an `Idempotency-Key`. It returns 409 if the dice changed since you looked.
