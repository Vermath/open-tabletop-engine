# D&D equipment and supplies

Open **Actors → Loadout** for a D&D character. On a phone, open **Sheet → Loadout**. The host stores quantities, packed contents, weapon links, remaining uses, attunements, and spent ammunition with the campaign. Another reader of the same sheet can see the changes. A public character without shared sheet access does not grant access to this inventory.

## Open a shop

In a D&D campaign, choose **Shops** in the live table toolbar. On small screens, use the storefront icon. You can also open **Manage shops** from **Loadout**.

1. Name the shop and write a greeting. Add a shelf of **Supplies**, **Arms** or **Remedies**, search priced compendium items, or add a custom good. Prices are in gp. Stock counts sale units, so a row labeled **Arrows × 20** sells packs. Leave stock blank for unlimited supply or enter 0 for sold out.
2. Set **Shopkeeper DC** (1–40) and a base discount (0–50%). With **Reward higher rolls** enabled, set **Bonus per point** and **Maximum (%)**. The preview updates as you edit. Turn off the checkbox for one flat discount, or set the discount to zero for fixed prices. The till is optional. If you enter a starting balance, purchases add to it and buybacks spend it.
3. Use **Save closed** to prepare privately. **Open shop** makes the storefront available to the whole campaign. Players can shop independently. The GM sees remaining stock, the tracked till and a list of results. **Shop for a hero** performs real transactions and spends that hero’s attempt.
4. **Close shop** stops trading and ends discounts and buybacks, even if someone has a basket open. It keeps prices, stock and the till. Edit the terms and restock before reopening to grant fresh attempts. Dismissing the window alone leaves the shop open.

New shops in the live table start at DC 15 with a 10% base discount, 2 extra percentage points per point above the DC and a 30% maximum. Existing flat discounts stay flat until you enable scaling. Use the **total** after applying the character’s Persuasion modifier.

| Persuasion total | Discount | Price of a 1 gp rope |
| --- | --- | --- |
| 14 or less | None | 1 gp |
| 15 | 10% | 9 sp |
| 18 | 16% | 8 sp 4 cp |
| 20 | 20% | 8 sp |
| 25 or more | 30% | 7 sp |

Players see the discount range before rolling. The DC and bonus rate stay on the GM screen, alongside the discount each shopper earned. The roll also reprices items already in the basket.

Players choose a shop and their character. **Haggle** makes one private Charisma (Persuasion) check using the current sheet. Meeting the hidden DC earns the discount for that hero until closing. A miss keeps the list price. Each opening allows one attempt per player and per hero. Changing heroes, reconnecting or spending Heroic Inspiration cannot grant another attempt. Another player can still try for their own character.

Add goods to the basket and review the total and remaining funds. **Buy** pays for the entire order and adds the items to that hero’s inventory. If another player reaches the counter first, the shop can retry a rejected check or order while the same terms, hero and stock still cover it. This never rerolls a settled check. If someone gets the last item first, adjust the basket and try again. The failed order costs nothing. At 10% off, two 1 gp arrow packs and a 1 gp rope cost **2 gp 7 sp** and add **40 arrows and one rope**.

If the connection drops, the shop asks for the original receipt without repeating the roll or purchase. If it cannot confirm payment it clears the basket. Check the hero’s purse and inventory after reconnecting before placing another order.

**Buy back purchases** is off by default. If enabled, a hero can return eligible goods they bought at this shop since opening. The rate defaults to 50% of list, capped at the lowest possible discounted price. Only whole ammunition packs qualify. Containers, attuned gear and partially used kits need manual handling. A player cannot increase the allowed return count by editing or restocking the sheet.

Merchants created before this feature stay available with their existing prices and sales rules until a GM saves them with shop settings. These controls govern the merchant. Existing sheet editing, compendium grants and character creation permissions are unchanged.

## Pack and move

- Drag an item onto a bag to pack it. Drop it on the direct-carry strip above the item list to unpack it. Drag a stack onto a compatible weapon to supply its attacks.
- With touch or a keyboard, open **Manage** on the item. Choose **Pack inside**, enter how many, then choose **Pack item**, **Unpack item**, or **Split stack**. For example, split 20 arrows from a stack of 40 into a quiver. Weapon links stay with the original stack. Use **Manage** on the bow to choose the quiver stack under **Ammunition for attacks**.
- **Move to** transfers the chosen count to another character you can edit or to the shared party stash. Dragging to an eligible character in the party rail moves the whole stack. The GM can withdraw from the stash. Check the destination before sharing. Other players can see stashed items.
- Containers travel with their contents. Unattune items before giving them away. If a linked weapon and its ammunition would end up in different inventories, move them together in a bag or first select **Track manually**. An item with a uses or charge counter cannot be divided.

The host rejects cycles, more than five levels of nesting, mismatched ammunition and overfilled quivers or bolt cases. Ordinary weight limits are advisory. **Manage** also accepts bag capacity and extradimensional storage. Extradimensional contents do not add to the carrier's weight. The GM handles volume, nesting hazards and any consequences of overload.

Carrying capacity uses Strength, size, supported traits such as Powerful Build and active equipped Strength-setting gear, or a manual character override. Fifty coins weigh one pound. The sheet shows the higher push, drag and lift limit when available. Pushing or dragging more than carrying capacity reduces speed to 5 feet. Apply that movement limit manually.

## Ready a weapon

Guided characters normally start with one weapon equipped and any spares carried. If the class package has no weapons, the creator checks the background equipment. Coin-only packages may leave you without a weapon.

Check **Equipped** on each weapon you want ready. **Ready carried gear** leaves weapons alone. When the same weapon appears twice, the action list shows each copy’s equipment status. [On-hit damage and Savage Attacker](weapon-targeting.md) require an equipped weapon.

**No equipment choice** means the sheet has no saved decision for that weapon. Passive bonuses can still apply, such as the +2 to AC from an attuned Staff of Power. Check **Equipped** to ready the weapon or choose **Stow** to turn off those bonuses while keeping attunement. Opening the sheet leaves saved equipment unchanged.

## Attunement and charges

**Equipped** and **Attune** are separate. Use **Attune** or **Unattune** after the required short rest. The host checks remaining slots, known prerequisites and repeated copies of the same catalog entry. Unknown prerequisites and exceptions require a GM ruling. Breaking a cursed bond requires an explicit documented ruling. The GM handles other ways a bond can end, including losing a prerequisite or spending too long away from an item.

Supported activations with a fixed charge cost spend that cost. The preview shows the resource change before commitment. **Spend one**, **Add one**, **Restore 1** and the quantity field record manual use, replenishment or corrections. They do not roll an effect or deduct money. Use the purchase controls for a paid restock. Check the item's recovery schedule before restoring charges.

## Drink or give a potion

Unpack the potion and find it in **Loadout**. **Drink now** spends one dose and applies the effect to your character. In combat it also uses the listed action on your turn. The host checks the sheet, stack and turn together. Routine drinks take one click. An extra cost or warning opens a review first.

- Healing potions show the dice and stop at maximum HP. The result shows the HP change and doses left. **Undo** restores the whole change if records still match and you have permission. Reversing a combat change requires combat management.
- For a Potion of Resistance, select the damage type agreed with the GM. A Potion of Invulnerability grants resistance to all supported damage types. A Potion of Invisibility adds the Invisible condition. The GM handles token visibility separately.
- To help someone else, choose **Administer to another → Recipient → Review dose**. Confirm they are willing or unconscious and within 5 feet. The host does not check consent or distance. In combat, a player can request help for an ally whose sheet they cannot edit. The GM must confirm before the dose or turn resource is spent. A character at 0 HP needs someone else to administer it.

For a roll without applying an effect or using a dose, use **Actions** with resource spending and target changes off. In combat, the action can still count against the turn limit. Applying a consumable healing or potion effect requires spending the dose. Supplying a dose does not grant access to the recipient's private sheet.

### End a potion effect

The recipient's **Loadout → Active potions** tracks these three SRD potions after use. The heading changes to **Active effects** or **Active spells** when [spells](live-spells.md#spells-that-change-the-sheet) are listed too. Carrying a bottle grants no protection. A short or long rest ends the effects. If you drink in combat, Invulnerability lasts 10 rounds and Resistance or Invisibility lasts 600 rounds in that combat. A different combat has its own round count.

Outside combat, track elapsed game time together. A sheet owner or GM can choose **End effect → Confirm end** after time passes or when a rule ends the benefit early. This leaves the dose and action spent and preserves other sources of the same benefit. Custom and older unmarked effects still require manual tracking.

Clients can send `PATCH /api/v1/actors/{actorId}` with an `Idempotency-Key`, `expectedUpdatedAt` and `endPotionEffect` alone. Supply the active effect's `id`, the current account's `expectedUserId` and `confirm` set to `true`. Include `expectedCombatUpdatedAt` inside `endPotionEffect` to clear the potion's Invisible marker from its active combat tracker. Refresh the sheet and tracker before retrying a stale revision.

## Shots and recovery

A new SRD ammunition purchase counts **packs**. The loadout counts **shots** and displays weight per shot. Two packs of arrows cost 2 gp and add 40 shots weighing 2 lb total. Unambiguous starting packages automatically link their weapon, ammunition and case. For an existing character, use **Manage** on the weapon to check or change its source.

Existing campaigns and imported character files keep their recorded quantities. Older tables may have recorded packs or counted individual shots manually. Before play, check the stack with the GM. Use **Manage → Quantity** and **Weight each** to correct it once. For arrows, a full pack is 20 shots at 0.05 lb each. Unpack an oversized stack before increasing its count, then split it as needed.

1. In **Actions**, select the attack, enable **Resources** and check the preview. Commitment spends a linked shot even on a miss. Rolling damage afterward does not spend a second shot. Empty linked stacks block spending. Unlinked weapons and rolls with resources off use manual tracking.
2. For a shot resolved outside that flow, use **Record manual shot** on the linked weapon. Do this once per shot. Generic count corrections do not add to the recovery tally.
3. After combat, search for one minute and choose **Recover** on the ammunition stack to restore half of the recorded shots, rounded down. Choose **Clear without recovery** if no search takes place or no shots are recoverable. Resolve this after each fight. The host does not time the search or separate encounters automatically.

The host clears the tally once. Splitting ammunition leaves all spent shots on the original stack. Settle the tally before transferring the last of a stack to another owner, including inside a bag.

## API details

See [inventory routes and permissions](rest.md#dd-inventory-commerce-and-typed-loot). Send each write with an idempotency key and the reviewed revisions. Retry the same request with the same key after an interrupted response. On a stale response, read the latest inventory and review again.

- The inventory overview includes private carrying and attunement details when queried with an authorized actor ID. The attunement command accepts `expectedItemUpdatedAt` alongside the actor revision.
- Item patches accept `adjustUses` for bounded counter changes or `ammunitionRecovery` of `recover` or `forfeit`. Send each separately from manual `quantity` changes.
- For a partial transfer within one actor, set both owner revisions to the actor's revision and supply `destinationParentItemId` as a container ID or `null` for direct carry. Omit this field when changing owners. The reply includes the new stack in `movedItems` and the original in `remainingItem` after a split.
- A merchant catalog using a compendium ammunition entry's default price counts packs for buying and stock. Existing catalogs and custom `unitPriceGp` entries count individual shots unless explicitly marked as selling bundles. A sale always specifies a shot count. For pack-priced ammunition the count must be a multiple of the pack size. The server calculates the total from whole packs and rounds the payment in copper.

- Each catalog price (including an explicit sell price) is rounded to the nearest whole copper per item or pack. Half a copper rounds up. Checkout multiplies that price by the quantity. Buyback applies the rate to the full line and rounds once, so five items priced at 5 copper return 13 copper at a 50% rate.
