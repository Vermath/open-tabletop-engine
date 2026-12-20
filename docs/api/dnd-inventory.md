# D&D equipment and supplies

Open **Actors → Loadout** for a D&D character. On a phone, open **Sheet → Loadout**. The host stores quantities, packed contents, weapon links, remaining uses, attunements, and spent ammunition with the campaign. Another reader of the same sheet can see the changes. A public character without shared sheet access does not grant access to this inventory.

## Pack and move

- Drag an item onto a bag to pack it. Drop it on the direct-carry strip above the item list to unpack it. Drag a stack onto a compatible weapon to supply its attacks.
- With touch or a keyboard, open **Manage** on the item. Choose **Pack inside**, enter how many, then choose **Pack item**, **Unpack item**, or **Split stack**. For example, split 20 arrows from a stack of 40 into a quiver. Weapon links stay with the original stack. Use **Manage** on the bow to choose the quiver stack under **Ammunition for attacks**.
- **Move to** transfers the chosen count to another character you can edit or to the shared party stash. Dragging to an eligible character in the party rail moves the whole stack. The GM can withdraw from the stash. Check the destination before sharing. Other players can see stashed items.
- Containers travel with their contents. Unattune items before giving them away. If a linked weapon and its ammunition would end up in different inventories, move them together in a bag or first select **Track manually**. An item with a uses or charge counter cannot be divided.

The host rejects cycles, more than five levels of nesting, mismatched ammunition and overfilled quivers or bolt cases. Ordinary weight limits are advisory. **Manage** also accepts bag capacity and extradimensional storage. Extradimensional contents do not add to the carrier's weight. The GM handles volume, nesting hazards and any consequences of overload.

Carrying capacity uses Strength, size, supported traits such as Powerful Build and active equipped Strength-setting gear, or a manual character override. Fifty coins weigh one pound. The sheet shows the higher push, drag and lift limit when available. Pushing or dragging more than carrying capacity reduces speed to 5 feet. Apply that movement limit manually.

## Attunement and charges

**Equipped** and **Attune** are separate. Use **Attune** or **Unattune** after the required short rest. The host checks remaining slots, known prerequisites and repeated copies of the same catalog entry. Unknown prerequisites and exceptions require a GM ruling. Breaking a cursed bond requires an explicit documented ruling. The GM handles other ways a bond can end, including losing a prerequisite or spending too long away from an item.

Consumable actions spend a dose when resources are enabled. Supported activations with a fixed charge cost spend that cost. The preview shows the resource change before commitment. **Spend one**, **Add one**, **Restore 1** and the quantity field record manual use, replenishment or corrections. They do not roll an effect or deduct money. Use the purchase controls for a paid restock. Check the item's recovery schedule before restoring charges.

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
