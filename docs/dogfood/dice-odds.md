# Dice odds

Open **Chat** and choose **Odds** in the dice tray. If the tray is hidden, select **Show dice** in full chat first. The explorer starts with the formula in your tray. All calculations run on your device. Editing, comparing and moving the target leave your chat, roll history and tray untouched.

## Compare two rolls

1. Enter `1d20+5` in **Formula A** and set **At least** to **15**. Eleven faces on a d20 meet that target with the bonus, so the chance is **11/20**, or **55%**.
2. Select **Compare**. For a leading d20 check, the explorer offers **Normal**, **Advantage** and **Disadvantage** and keeps your other dice and bonuses. With `adv+5`, the chance is **319/400**, or **79.75%**, an increase of **24.75 percentage points**.
3. Try **Exactly** or **At most**. Select a bar, focus the chart and use the arrow keys, or type a whole number. Both formulas use the same condition and target. The brighter area shows which results count toward success.
4. Expand **All totals and exact odds** to check individual results or set the target from a row. Percentages and averages are rounded for display. The fractions give the exact probabilities.
5. Press **Escape** or close the dialog to keep the original formula. **Use A in tray** or **Use B in tray** copies only the chosen formula. Check the audience in the tray and press **Roll dice** when ready.

The comparison concerns the final numeric total. Your game may apply additional rules to a natural 1 or 20. A high target can be impossible, and a low one can be guaranteed. A chart with many possible totals groups nearby values for display. The target and the exact table still use individual totals.

## Examples

| Formula | What it measures |
| --- | --- |
| `2d6` and `1d12` | Compare a sum with a single die. Exactly 7 is twice as likely on 2d6. |
| `4d6dl1` | Drop the lowest die. A total of 18 has probability 7/432. |
| `3d8kh2-1d4+2` | Keep the two highest d8s, subtract a d4 and add two. |
| `d%` | Roll a percentile die with equal chances of 1 through 100. |
| `1d6r3` | Reroll each 3. Each other face has probability 1/5 on completed rolls. |

## Limits

The explorer shares the roller’s parser. It supports signed dice, whole-number modifiers, `kh`, `kl`, `dh`, `dl`, `adv`, `dis` and single-face rerolls. Replace unresolved sheet fields with their current numbers. Remove an active explosion marker (`!`) to inspect a finite alternative. You can close the dialog to keep the original exploding formula in the roller.

Each chart allows at most 128 dice, 1,000 sides per die and a span of 2,048 integer totals. Large keep/drop combinations can also reach the calculation budget. In that case the explorer explains how to simplify the formula. It never substitutes simulated results.

## Using the dice engine

```ts
import { diceChance, probabilityDistribution } from "@open-tabletop/dice-engine";

const distribution = probabilityDistribution("adv+5");
const { favorable, outcomes } = diceChance(distribution, 15, "atLeast");
// favorable === 319n, outcomes === 400n
```

`counts[i]` gives the number of equally likely completed combinations for total `min + i`. Impossible totals inside the range have count zero. Divide `weightedSum` by `outcomes` as a rational number for the mean. Counts use `bigint`, so convert them to decimal strings before JSON serialization. `diceChance` accepts `atLeast`, `exactly` and `atMost`. Both functions leave the random generator untouched.
