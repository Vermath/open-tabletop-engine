# Spells at the table

Open **Actors → Spellbook** on a private D&D character sheet. The header shows slots left, including Pact Magic. Check each class’s spell attack bonus and save DC, then find a spell by name, school, level or damage type. On a phone, choose a spell to read its details and use **All spells** to return to your search.

## Cast a spell

1. Choose the action you need. An attack and its damage can be separate rolls. Review the base dice, casting time, range and concentration.
2. Choose an available resource. A higher slot can increase dice or targets. The sheet keeps an empty base slot selected until you choose what to spend. A prepared ritual, or a Wizard’s eligible unprepared ritual in their spellbook, can take 10 extra minutes to cast without a slot. Track the time and materials at the table.
3. Select **Preview in Actions** and check the target, final formula and resource use. The preview spends nothing. **Spend on use** and **Apply to target** are separate. A healing roll can spend a slot without changing HP. For supported spells, **Cast on map** opens the separate [map review](area-spells.md).

New SRD copies of **Healing Word** heal 2d4 plus the casting modifier at level 1. **Cure Wounds** uses 2d8. Add the same dice again for each higher slot level. Existing sheets keep their saved formulas, so check the preview on older characters.

For a Life Domain Cleric, **Disciple of Life** adds 2 plus the slot level to a spell that restores HP. A free use of **Magic Initiate** keeps its own casting ability and costs no slot, so it gets no bonus. Temporary HP also receive no bonus.

A spell can be recorded without an automatic action. The GM handles those effects and costs manually.

## Spells that change the sheet

Apply one of these spells to a target and its later rolls, Armor Class or speed change by themselves:

- **Rolls:** Bane, Beacon of Hope, Bless, Enhance Ability, Enlarge/Reduce, Foresight, Guidance and Holy Aura
- **Armor Class or attacks against the target:** Barkskin, Blur, Faerie Fire, Mage Armor and Shield of Faith
- **Speed:** Haste, Longstrider and Slow. Haste and Slow also change Armor Class and Dexterity saves.
- **More than one:** Aid raises maximum HP. Warding Bond adds 1 to Armor Class and saves.

Guidance, Enhance Ability and Enlarge/Reduce ask for the skill, ability or size first. Two castings of one spell don't add together. Spells with a save only apply after a failed save.

The target's **Loadout** lists each effect. Concentration spells end with the caster's concentration. The sheet's owner or a GM can end the others there. In combat, an effect ends after its last round. Parts of these spells that the sheet can't judge, such as Haste's extra action or Warding Bond's shared damage and resistance, stay with the table.

## When two sources grant the same spell

Check the source next to the spell and the casting ability in its details. A Wizard might learn Ray of Sickness with Intelligence and also receive it from a Tiefling legacy with Charisma. The new character builder keeps separate entries when abilities or free uses differ. Choose the entry you want before picking a slot or a free use. A future lineage spell unlocks at its listed level. A spell you already know through Magic Initiate remains available in the meantime.

If an older sheet combined grants and the Spellbook shows a warning, use the listed ability and cost for automatic rolls. Ask the GM to resolve the other lineage cast and track its use separately. Opening the sheet leaves existing entries and spent resources intact.

## Change prepared spells

Select **Prepare spells** in Spellbook or open **Loadout**. Choose when the change was earned. The editor does not perform the rest or level gain.

- After a Long Rest, a Cleric or Druid can change multiple spells. A Paladin or Ranger can replace one. Browse the class list to add a new eligible spell, then uncheck an old one if you are at capacity.
- A Wizard prepares spells from the recorded spellbook. For classes that change spells on a class level, use [advancement](character-progression.md) to acquire new ones.
- Each class has its own capacity and spell level limit. Cantrips and always-prepared spells use no preparation capacity. A high shared slot alone does not allow a higher-level choice.
- When you add Ranger or Druid, choose the full number of ordinary spells. Advancement adds **Hunter’s Mark** for a Ranger or **Speak with Animals** for a Druid. Both stay prepared. A Ranger can spend a Favored Enemy use to cast Hunter’s Mark without a slot.

Select **Preview preparation**. Resolve any blockers, check the exact additions and removals, then confirm and choose **Apply prepared spells**. A newly added spell stays on your sheet when you unprepare it. An incomplete imported or custom spell may need GM review.

If your campaign requires GM approval, adding a new spell to your sheet changes the approved build. Swapping two spells you already own retains a current approval. An older approval that recorded the exact prepared list can require a new review after a swap.

## Client integration

Use the private actor path `/api/v1/campaigns/{campaignId}/systems/dnd-5e-srd/actors/{actorId}`. Preparation requires update authority, private read access and a separate `Idempotency-Key` for each request. Reuse the same key only when retrying the same request.

- `GET sheet` can include `spellClasses` with limits, timing and `canChooseClassSpells`. Use the current quick roll’s `metadata.ritualSource` and `metadata.pactSlotLevel` to offer eligible casting choices.
- `POST spell-preparation/preview` accepts `expectedActorUpdatedAt`, `expectedItemUpdatedAt` for every owned spell, `timing` (`long-rest` or `class-level`) and `selectedSpellIds` for the complete desired list of ordinary owned spells. Optional `newClassSpells` contains `{ className, compendiumEntryId }` pairs from allowed Long Rest lists. New entries appear under `changes[].grant`. They have no stored item revision yet.
- `POST spell-preparation/apply` takes only `preparedPreviewKey` and the same expected revisions. The server rechecks eligibility, timing, capacity and the precise changes before updating the character and spell items together. If revisions conflict, fetch the updated sheet and preview again.
- For `POST roll`, send one eligible casting choice per action. Use `spellSlotLevel` for a slot, `usePactSlot` for a separate Pact Magic pool, `useFreeResource` for a feature cast, or `ritualCast` for a ritual. A single-class Warlock uses the fixed Pact Magic level automatically. Reviewed actions bind the choice before final confirmation.
