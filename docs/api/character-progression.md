# Plan and review D&D levels

Open a character you can edit and choose **Stats → Plan levels**. You can look ahead through total level 20 before you have enough XP. Pick a class at the first level you want to change. The planner continues with that class until your next explicit choice. Use **Clear level** to remove a single decision. The first unfinished or incompatible level remains marked as you look further ahead.

For example, take a Monk with Dexterity 16, Wisdom 14 and Intelligence 10. Choosing Wizard at level 2 shows the missing Intelligence prerequisite. Choose Druid instead. Total level 2 now includes Monk 1 and Druid 1, with Druid spell slots and Wisdom for casting. Continue Druid to see a subclass at character level 4 and a feat or Ability Score Improvement at character level 5. Increasing Constitution can change the maximum HP for **every** character level.

**Your plan stays in this browser for this seat and character.** It saves class, subclass, Fighting Style, feat and ability choices by level. Look for the saved notice before closing. Another tab can change the local copy. Reopen the planner before using conflicting choices. A change in the character's actual class levels or subclasses prompts you to keep future choices or discard the plan. Changes such as an XP award update the estimates without deleting choices. Discarding a plan has no effect on the shared sheet or a pending advancement on the host.

**Use level choices** opens the next level for review once the XP threshold is met. Choose fixed HP or a server roll. Finish any training, Weapon Mastery and spell selections. Review the proposed changes, confirm and submit. This changes just one level. A prepared review is shared on the host and can be resumed from **Level Up**. Resolve an existing pending advancement there before using another plan.

## What the planner models

- Total level determines XP, proficiency and Constitution adjustments. Class levels determine features, class resource limits, Hit Dice, subclasses and feat opportunities. Extra Attack uses the best class allowance.
- Adding a new class checks each held class and the new class against its ability requirements. Continuing a class you already hold does not require requalifying. A new class grants its multiclass training. The starting saving throw proficiencies stay with the character.
- The planner offers a Fighting Style when you first take Fighter, reach Paladin or Ranger 2, or reach Champion 7. It excludes styles already learned or chosen earlier in the plan. Choosing **Review with GM** leaves the benefit unapplied. Handle Blessed Warrior, Druidic Warrior and style replacements with your GM.
- Spell slots combine caster levels, rounding up each Paladin or Ranger contribution. Pact Magic stays separate. Each class has its own spell level limit, casting ability and prepared spells. A higher shared slot can support upcasting without granting access to higher-level spells.
- HP estimates use fixed increases. They include Dwarven Toughness, Draconic Resilience and supported feat or class score increases. The estimates omit gear, temporary effects, future dice results and manual overrides. A level with incomplete choices can affect later estimates.
- Campaign classes and subclasses use the profiles attached to this character. The planner labels campaign feats and table options separately from SRD choices. Have the GM review custom spell grants, custom Pact Magic, subclass-specific casting tables and benefits described only in text. Replacing existing cantrips, special order grants and additional class feature selections outside the offered controls also need GM review.

## API

Use the actor path `/api/v1/campaigns/{campaignId}/systems/dnd-5e-srd/actors/{actorId}`. Reads require access to that private sheet and `actor.read`. Preparing or committing also needs update authority.

1. `GET advancement` returns available next steps. Set `?include=progression` to include the read-only `progression` schedules, scores and current class levels. Check `progression.actorUpdatedAt` against the selected actor before projecting. This request sends no build decisions.
2. `POST rules-preview` with `operation: "advancement"`, `prepare: true`, an `Idempotency-Key` header and the chosen fields creates a reviewed result or reports blockers. Use `className` for a different class, `multiclassSkillId` and `multiclassToolId` for offered training choices, and `hitPointMode` of `fixed` or `roll`. The host supplies a prepared Hit Die result. An incomplete choice can produce a saved draft. A ready result includes a proposed diff and a preparation key.
3. `POST advance` with a new `Idempotency-Key`, the `preparedPreviewKey` and `expectedUpdatedAt` commits the reviewed level. If the actor or relevant spell items changed, load the current sheet and review again. Retry uncertain requests with their original keys and unchanged bodies.

For an eligible Fighting Style, send `fightingStyle` with one of `archery`, `defense`, `great-weapon-fighting` or `two-weapon-fighting`. Check `progression.learnedFightingStyles` before offering a choice. The host rejects repeats and choices at other levels. Omit this field for manual handling. See the [attack and armor effects](../dogfood/actor-actions.md).

For caster levels, submit the complete `classPreparedSpellChoices` for this class. The path lists the current spells, any replacement limit and free grants. Wizard spellbooks need six `wizardSpellbookAdditions` on entry and two at subsequent Wizard levels. The optional `classCantripChoices` is **only the newly gained set** at class entry, 4 or 10 where offered. Submit the exact number from `cantrips.options`, or omit it for manual handling. These grants stay ready outside regular preparation limits and the Wizard spellbook.

The rules reference is [SRD 5.2.1](https://www.dndbeyond.com/srd), especially *Character Creation* (multiclassing, pp. 24–26), the class advancement tables and *Feats*.
