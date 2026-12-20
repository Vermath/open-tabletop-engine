import type { Item } from "@open-tabletop/api-contracts";
import { dnd5eInventoryItem } from "@open-tabletop/api-contracts/dnd-gear";
import { dnd5eSrdActorIsDead } from "./dnd-condition-lifecycle.js";
import type { Dnd5eSrdActionResolutionInput, RulesResolutionBlocked } from "./index.js";

/** A pure roll is still allowed. A dose applied to a sheet must come out of the source stack. */
export function consumableProblem(
  { actor, options, roll, targets }: Dnd5eSrdActionResolutionInput, item?: Item,
): RulesResolutionBlocked | undefined {
  if (!item || item.data.consumable !== true || !dnd5eInventoryItem(item) || !roll.id.startsWith("item-")) return;
  const drink = item.data.magicItemCategory === "potion" || roll.id === "item-" + item.id + "-healing";
  // A weapon's on-hit continuation already spent its source on the attack.
  if (!drink && roll.id !== "item-" + item.id + "-effect") return;
  if (options?.applyEffect && !options.consumeResources) {
    return { code: "consumable_cost", reason: "Spend one dose to apply this effect, or roll without applying it." };
  }
  if (!drink || !options?.consumeResources) return;
  if (options.applyEffect && (targets?.length ?? 0) > 1) {
    return { code: "single_dose", reason: "One dose can affect only one creature." };
  }
  const hp = actor.data.hp;
  if (dnd5eSrdActorIsDead(actor) || (hp && typeof hp === "object" && "current" in hp && typeof hp.current === "number" && hp.current <= 0)) {
    return { code: "cannot_drink", reason: "This creature cannot take or administer a dose. Another creature can help." };
  }
}
