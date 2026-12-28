# Success pools and Fate dice

In **Chat**, open **Odds** and choose **Pool**. The sample `6d10>=8` rolls six ten-sided dice. Each 8, 9 or 10 scores one success. Set **Target total** to 2 to see the chance of getting at least two successes. Compare with a seventh die or edit either formula. **Use in tray** copies your choice. Check the audience and roll when ready.

Choose **Fate** to try `4dF`. Each die has an equal chance of −1, 0 or +1. The four dice total between −4 and +4 before modifiers. Open the chat result to see the individual signed values and replay a recorded live roll.

| Formula | What counts |
| --- | --- |
| `6d10>=8` | Count each kept face of 8 or more. |
| `3d6<=2` | Count each kept 1 or 2. |
| `4d6kh3>=5` | Keep the highest three, then count 5s and 6s. |
| `5d10r1!>=8` | Reroll each 1. A 10 adds another die. Count each kept face of 8 or more, including extra rolls. |
| `6d6>=5-2d6<=2` | Subtract the second pool’s success count from the first. |
| `4dF+2` | Add 2 to the sum of four signed dice. |
| `4dFdl1` | Drop the lowest signed die and add the other three. |

Comparisons are inclusive. Both `>=` and `≥` mean at least, and both `<=` and `≤` mean at most. The target must be a face on that die. A bonus following a pool adjusts the final total. Fate dice support signs, keep, drop and additions. Use numbered dice for reroll, explosion and success rules.

The same notation works in [inline chat](inline-rolls.md), [macros](dice-macros.md), the command palette and hotbar. Try `/4dF+2`, `/gmroll 3d6<=2` or `I spot [[6d10>=8]] clues`. For the last example choose **Roll and send**. A d20 pool counts successes and cannot trigger a natural 20 highlight, a natural 1 highlight or a Heroic Inspiration die choice.

For a reusable pool with changing parameters, choose [Variable dice and pools](dice-macros.md#variable-dice-and-pools) in the macro editor. The default `{@ask.dice}d10>={@ask.target}` asks the roller for a count and a target before displaying the exact expression.

## Odds and records

The chart counts exact outcomes for bounded rolls. A rerolled face is excluded when computing the odds of a completed roll. Pools use the binomial distribution with the number of successful faces on each die. With keep or drop, the highest or lowest results are selected before computing the count. Explosions that can add more dice are playable but have no finite chart. The chart limits work for large formulas and does not consume randomness.

`POST /api/v1/dice/roll` accepts these formulas with the usual campaign permissions, visibility and idempotency key. Look at each returned `terms` entry to interpret it.

- A pool records `success` with `comparison` set to `atLeast` or `atMost` and an integer `target`. The `results` and `kept` arrays preserve actual faces. Count matching kept faces and apply the term’s sign.
- A Fate term records `fate: true` and `sides: 3`. The face arrays already contain signed outcomes. An ordinary `d3` has no Fate marker and still rolls 1, 2 or 3.
- `GET /api/v1/campaigns/:campaignId/rolls/:rollId/verify` recomputes the faces, scoring rule and total. A changed scoring rule fails verification even when the total happens to match. Replay checks consistency with the recorded seed. It does not establish a pre-roll host commitment.


## Writing expressions

Spaces around operators and dice notation are optional. Both `1 d 6 + 2` and `1d6+2` roll the same die. Separate numbers with an operator. The engine rejects `1d6 2`. For direct engine bindings, keep hyphens in names like `@str-mod` and space subtraction like `@level - 2`. The unspaced `@level-2` names one field. A roll requires a numeric value for every named field. A missing field produces an error before any die is rolled.

Die sizes, contributions and each running total must stay within the safe integer range. Ordinary rolls allow fractional modifiers with JavaScript floating-point precision. Exact probability charts require whole numbers. Verification can reproduce rolls recorded under the previous grammar.
