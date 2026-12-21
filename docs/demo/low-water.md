# The Bell at Low Water

A ferry is heading for a reef in the fog. Four drowned watchmen guard the signal bell. Someone you love is aboard. Who is it, and what did they promise to bring home?

[Download the campaign for the GM](low-water.ottx.json) to play a four-round rescue for four level 3 heroes. The file contains the map, eight illustrated pieces, character sheets, equipment and the GM’s private notes. Send players invitations so they can discover the story in play.

For a new level 1 character in your own campaign, skip to the twelve editable plans below.

## Open the adventure

On a [local table](../deployment/self-hosting.md#run-a-persistent-local-table), run `pnpm table` after installing dependencies. Open the printed address and create the owner account and first campaign if needed. For a solo rehearsal you can play all four heroes as GM. The default local address works on the host computer only.

- In `Manage → Archives`, choose `New independent campaign` under Destination. Click `Choose archive to review` and open `low-water.ottx.json`. From GitHub, use the file’s Download raw file button to save the JSON.
- Check the title and destination in the preview. Choose `Apply reviewed import`. Your original campaign stays in the switcher. Import again to start a fresh run.
- For a group, use `Manage → People` to [invite each player](../dogfood/invite-session-guide.md) to the new campaign. Choose the Player role. In `Live Table → Choose your character` each player claims one hero and the matching map piece. The GM can run the remaining heroes.
- In Journal, read `The pilot’s card` aloud. Players can open `Four hands on deck` for suggested first moves. The GM has two more entries with the check for freeing the bell, monster abilities and both endings.

## Play four rounds

The party wins by freeing the chain and ringing twice before the end of round four. One hero can free the chain and another can ring. The GM judges the chain check, clever alternatives and whether the warning came in time.

All six optional rules are disabled on import. Once everyone has claimed a hero, open `Table tools → Rules → Saved rules`. Select a rule, check its preview, choose `Arm rule`, then `Back to rules`. Repeat for the ones you want and choose `Resume rules` once before combat.

- The four Ferry rules each prompt at the start of their round. Choose `Approve and run` to advance the shared clock and post one line to Chat. A full clock means the party still has this last round.
- Rimewake gives Kest’s Greatsword a homebrew power. Once per turn, a qualifying hit can deal an extra `1d6` cold damage and slow the target by 10 feet until the start of Kest’s next turn.
- When the heroes succeed, select `Ring the bell → Run now` once for the chime and closing line. If time runs out, use the other ending in `Running the crossing`.

Open `Combat → Review combatants → Select all`. Leave server initiative on for the enemies, check `Roll for characters without totals` and choose `Start combat (8)`. If you armed the Ferry rules, look for the first prompt immediately.

On Kest’s turn, open `Actions`, choose the Greatsword attack against Siltjaw and check range and cover. Select `On-hit damage` and `Savage Attacker`. On a hit, compare the two weapon rolls in the final review. After the player commits and the GM confirms, resolve the separate Rimewake prompt before changing turns or editing either sheet. To reverse both effects, undo Rimewake first. Replaying it uses the original die.

## Start a level 1 character

These separate plans cover all twelve SRD classes. Pick one for a level 1 campaign. Each includes standard-array scores, a background, starting gear and class choices. You can change the name and every selection before play.

- [Halla Crag · Goliath Barbarian](characters/barbarian.json)
- [Orris Pye · Halfling Bard](characters/bard.json)
- [Enna Tallow · Dwarf Cleric](characters/cleric.json)
- [Merren Osier · Elf Druid](characters/druid.json)
- [Garrick Fell · Orc Fighter](characters/fighter.json)
- [Sena Knott · Human Monk](characters/monk.json)
- [Tovan Brass · Dragonborn Paladin](characters/paladin.json)
- [Noll Thicket · Elf Ranger](characters/ranger.json)
- [Tess Rook · Halfling Rogue](characters/rogue.json)
- [Vessa Kiln · Dragonborn Sorcerer](characters/sorcerer.json)
- [Iven Sedge · Tiefling Warlock](characters/warlock.json)
- [Pella Quire · Gnome Wizard](characters/wizard.json)

Open `Find tools` with `Ctrl+K` and choose `Plan a character` as a player or `Create a character` as GM. At the Class step, choose `Load plan` and select one of the small JSON files. If you already have a draft, save a copy before replacing it.

Your draft stays in this browser until you choose `Send to GM`. The GM can request changes or approve the plan and create your sheet. Follow [From a new character to the first encounter](../dogfood/character-to-combat.md) to try the approval, a first strike and a shared rest.

## Credits

The story, battle map and token artwork were created for OpenTabletop Engine and distributed with it under AGPL-3.0-only. Rimewake and the bell challenge are original table rules.

This work includes material from the [System Reference Document 5.2.1](https://media.dndbeyond.com/compendium-images/srd/5.2/SRD_CC_v5.2.1.pdf) by Wizards of the Coast LLC, licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). That material was adapted into character choices, completed sheets, equipment and monster records. OpenTabletop Engine is an independent project unaffiliated with Wizards of the Coast LLC.
