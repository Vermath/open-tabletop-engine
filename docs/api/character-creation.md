# Build a level 1 character

In a D&D SRD 5.2.1 campaign, open **Actors**, or tap **Sheet** on a phone. Choose **Create a character** if your campaign allows direct creation. Otherwise, choose **Open character planner** to send a build for GM review. You can find both actions in the command palette when available.

The creator has one page per decision: **Class**, **Species**, **Background**, **Abilities**, **Skills**, **Spells** (only for characters who cast), **Equipment** and **Finish**. The list of steps shows your pick on each page and what is still open. Open any page at any time. A live sheet beside the choices shows Armor Class, Hit Points, saves, attacks and skills, and uses suggestions for anything you haven’t chosen. On a small screen, choose **Preview stats and actions**.

Pick a class and choose **Quick build** for a playable character with standard scores, starting gear, proficiencies and any spells the class or origin grants. A GM creating a character directly can choose **Played by** and select **Create character**.

For your own build, choose **Next**. Species, background and scores start on a pick that suits the class, until you choose your own. **Fill choices** fills gaps and replaces conflicting picks. Check the suggestions on **Finish** or use **Undo suggestions** to return to your previous picks. Expand **Actions and rolls**, **How the stats work** or **Starting gear** to see how the build plays.

If the build includes weapons, one starts equipped. **Quick build** pairs a Ranger’s Longbow or a Rogue’s Shortbow with its mastery when available. **Fill choices** keeps the masteries you already picked. Open **Actors → Loadout** after creation to switch weapons or check ammunition before [your first attack](weapon-targeting.md).

## Use classes and origins from your books

Classes, species, backgrounds and spells a GM added to the campaign, by hand or [from a book](dnd-homebrew.md#add-a-whole-book-from-a-pdf), appear next to the bundled choices with the name of their book. Players who can plan a character see them, with their descriptions, as soon as the GM turns the book on. They can pick them, but only a GM can add or change them.

- A book spell joins the list of every class it names, including the bundled ones.
- A book class starts with its own skills, saves, features, pools, spells and starting gear. If the book gives no starting gear, choose it with your GM. Gear that isn’t in the campaign or the bundled equipment is listed as “add yourself”.
- A book class with Pact Magic starts with one level 1 slot, which returns on a short rest. Raise its slots by hand as it levels up.
- A matching subclass from the book is ready when the character reaches its level.
- A class that chooses its subclass at level 1 stays in the [character workshop](dnd-homebrew.md), and so does an entry that shares its name with a bundled choice.

The new character gets copies. Later changes to the book don’t alter the sheet.

## Let players join with their own characters

**GM** — In **Compendium → Validation and DM approval**, choose **Optional review**. Under **First character** choose how players join.

- **Use existing permissions** keeps your campaign’s normal rules. Standard players send a plan for approval.
- **Players create their own** lets each player create a first character without waiting for approval. You can place their token later.
- **Create in an offered position** gives each new character a place on the board. In **Manage → People**, offer a reserve character with a visible token on the active scene. Keep all of its linked tokens on the player layer and out of active combat. Offer one character per available position.

Choose **Starting XP** and **Save policy**. The player starts with a level 1 sheet and enough XP for the selected level. They make the choices for each level-up. Requiring approval turns direct creation off. To turn it back on, explicitly enable it again.

**Player** — Choose **Create a character** on the live table, select a class and finish the guided choices. If you see **Starting position**, choose the name of a reserve character to take that spot. You keep your own class, gear and spells. Select **Create character** to start playing. The GM keeps the reserve sheet. The new hero takes over its tokens and party positions in prepared encounters. If someone else takes that spot, pick a different one. If you want to play a reserve character as written, use **Claim** instead.

## Share a plan with the GM

1. Review your name and choices on **Finish**. **Send to GM** stores one plan on the host, visible to you and the table’s GMs. They can edit your choices before creating your character.
2. GMs open **Party → Plans** or choose **Review character plans** in the command palette. Choose a player’s plan, then **Request changes** to send private feedback or **Approve and create** to add the character for that player. Edits during GM review are temporary. A separate campaign requirement for sheet approval still applies.
3. Open **Plan a character** again to read feedback. **Edit plan** and **Resend to GM** replace your previous submission. **Withdraw plan** removes it and the feedback. A stale review cannot create a character.
4. After approval, open your character in **Party**. If you’re viewing someone else’s private profile in **Actors**, you can switch directly to your own sheet there.

Accepting a new invitation as the same active player keeps the submitted plan and any GM feedback, even on another device. Your unsent edits stay in the browser where you made them. Changing roles or leaving the table invalidates the submitted plan.

If your connection drops while sending, check **Party** and your shared plan after reconnecting. The GM may have approved the character before your browser received confirmation. You can resume a saved draft without sending it. Send again only if the GM still needs it.

For a separate copy, **Download plan** on Finish saves the name and choices in a JSON file. From a fresh Class step choose **Load plan**. Choose the owner again when creating directly. Recorded rolls become manual scores in the file because the receipt belongs to the original seat. Share the file privately.

## Choose scores on Abilities

| Method | Base scores before background boosts |
| --- | --- |
| Standard array | Use 15, 14, 13, 12, 10 and 8 once each. Choosing a score swaps it with the current holder. |
| Point buy | Start at 8 and spend up to 27 points. Scores from 8 to 15 cost 0, 1, 2, 3, 4, 5, 7 and 9 points respectively. |
| Rolled | Choose **Roll six scores** to roll four d6 six times and drop the lowest die in each group. Assign each result once, including ties. |
| Manual | Enter six whole numbers from 3 to 18, such as scores rolled at a physical table. |

**Recorded dice** require permission to roll. Each **Roll six scores** or **Roll again** posts one private roll in Chat visible to you and chat moderators. The sheet records the selected dice in its origin data. Closing the draft or choosing a different method leaves the Chat roll in place.

**Interrupted rolls** can be recovered from a saved draft. Wait for the result before closing the creator. If the connection stalls, the form unlocks after 30 seconds. After a reload, choose **Resume saved draft** and return to **Abilities → Rolled**. **Retry score roll** asks for the original result. If the request never reached the host, the retry rolls once. Resuming alone never posts dice. After an interrupted reroll, **Keep previous scores** uses your last confirmed set. The recovery key stays in the draft and never goes into an exported plan.

A new sign-in or a removed Chat post can prevent recovery. Check Chat with your GM. If the first roll is unavailable, **Clear pending roll** removes only the retry request from this device. Your other choices stay in the draft. Enter the original values under **Manual** or choose **Roll six scores** to make a new roll.

**Drafts** stay in the current browser for this campaign and seat. Watch for the saved indicator before leaving. If another tab changed the draft or storage failed, keep this tab open while you resolve it. Previews send rules choices to the host without the character name or owner. They create no characters or rolls.

## API

Under `/api/v1/campaigns/{campaignId}/systems/dnd-5e-srd`, use `GET character-templates` and `GET character-origins` for the available choices. `POST characters/preview` takes `templateId` and origin options. These reads require `actor.read`. In a campaign with its own content, callers with `actor.create` or `actor.updateOwned` also get those entries in `character-origins`: IDs start with `campaign-item:`, classes are in `campaignTemplates` and their texts in `campaignGuides`. Use the IDs like any other, always with `creationMode` set to `level-one-srd`. A valid preview includes sheet stats and details for armor, initiative, actions and starting equipment. Check `preview.issues` for invalid choices.

`POST /api/v1/campaigns/{campaignId}/character-plans` requires an `Idempotency-Key`. Read `characterPlans` in your permission-filtered campaign snapshot after each write. Pending plans and feedback stay out of campaign archives.

- Players send `action` set to `send`, their `memberId` and `memberUpdatedAt`, `expectedUpdatedAt` set to null and `choices` containing the name, template ID and guided origin options. To replace a submission, include its ID in `replaces` and its exact timestamp in `expectedUpdatedAt`.
- Use `withdraw` as the sender or `return` as a GM, with the plan’s `id` and `expectedUpdatedAt`. Returning a plan requires `feedback` of 1–300 characters.
- GMs can include `sourcePlanId` in both preview and creation. The host accepts the exact player roll on that plan, checks the active sender and chosen owner again, validates the choices and consumes the plan only on successful creation.

Send `abilityScoreMethod` with one matching set of fields.

- `standard-array` uses `standardArrayAssignment`.
- `point-buy` and `manual` use `abilityScores`.
- `rolled` uses `abilityScores` and `scoreRoll` with `rollId` and six original four-die `dice` groups. The host verifies the creator’s recorded roll in this campaign and compares the assigned scores to those results. The formula is `4d6kh3+4d6kh3+4d6kh3+4d6kh3+4d6kh3+4d6kh3`.

For direct player creation, a campaign owner or GM with `campaign.update` can set the campaign policy with `PATCH /api/v1/campaigns/{campaignId}/dnd/character-review-policy`. Include an `Idempotency-Key`, the current `expectedCampaignUpdatedAt`, `mode` set to `optional` and a `playerCreation` object containing `startingLevel` (1–20) and `useOfferedPositions` (boolean). Send `playerCreation: null` to disable the option. Omitting the field preserves it while review remains optional.

A player using this option sends the same guided `POST characters` build with their own `ownerUserId` and the additional `playerCreation` field. It contains `memberId`, `memberUpdatedAt` and `policyUpdatedAt` from their active campaign membership and the campaign’s `characterReviewPolicy.updatedAt`. When the campaign uses offered positions, include `position` with `actorId` and `expectedUpdatedAt` from the chosen character offer. The host checks the offer, membership, rules, ownership and policy again before saving. A conflict leaves the offer and roster untouched. This option grants no general actor, journal or token editing permissions.

For normal campaign authoring use `POST characters` with `actor.create`, an `Idempotency-Key` header, the chosen build, `creationMode` set to `level-one-srd`, a name and an active campaign member’s `ownerUserId`. The host validates the full build again. After an uncertain response, retry the exact request with the same key. Add `X-OTTE-Replay-Only: 1` to check for an existing character without creating one. Other systems retain their own template flow.

## A picture for the token

The last step of the creator offers **Paint a portrait** with AI, or a file of your own. The picture goes on the sheet and on the character's token. Change it later from the camera mark on the portrait.

- `POST /api/v1/actors/{actorId}/art` takes the image itself as the body. The owner or anyone who can edit the character may send it. The server shrinks it to 1024 pixels and strips its metadata.
- `PUT /api/v1/actors/{actorId}/art` takes `imageAssetId`, or `null` to remove the picture.
- Tokens with a picture of their own keep it. A token placed later starts with the character's picture.
