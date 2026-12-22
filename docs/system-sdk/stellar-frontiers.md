# Stellar Frontiers

Stellar Frontiers is an original science-fiction ruleset that ships with the engine. Its rules and content are MIT licensed. Activate it in **Runtime SDK → System Registry**.

## Characters

Choose a crew role in the character creator: Freighter Pilot, Ship Tech, Breach Marine, Field Medic or Envoy. Each has five aptitudes, starting gear and talents.

- **Checks** roll 1d20 plus Combat, Tech, Pilot, Science or Charm. Initiative uses Pilot.
- **Defense** is 10 + Pilot, plus one suit of armor and any conditions. Hover over it to see each part. Set `equipped` to `false` on armor that was taken off.
- **Vitality** is stored as HP and takes damage. **Strain** pays for talents. Characters made before vitality was added keep taking damage as strain until you give them an `hp` pool.

## Actions

Pick a target before rolling an attack or contest. The result says **Hits** or **Misses** and never shows the target's Defense. A natural 20 always hits and a natural 1 always misses. Players can only target a creature whose sheet or token they can see.

Damage is a separate roll. It spends the grenade or torpedo, so the attack costs nothing. **Apply action effect** on a contest such as Suppressing Fire adds its condition only when the roll lands. Changing another creature's sheet needs permission to edit it, as with other systems.

| Condition | Effect | Ends |
| --- | --- | --- |
| Locked In | +1d6 to checks | Breather |
| Jammed | Disadvantage on checks | Breather |
| Pinned | Disadvantage on Combat and Pilot | Breather |
| Stunned | Disadvantage on checks, −2 Defense | Breather |
| Shielded, In Cover | +2 Defense | Breather |
| Fatigued | −1d4 to checks | Downtime |
| Vacuum Exposed | GM ruling | Downtime |

## Rest and ranks

A breather restores 2 strain, 2 + rank vitality and short-rest charges. Downtime restores everything. Each new rank adds 1 to an aptitude you choose (up to 6), 4 vitality and 1 strain. Pick a talent from the compendium at every odd rank.

## Opponents and ships

GMs can quick-create a Boarding Drone, Void Raider, Corsair Ace or Patrol Cutter from the System Registry. They use the same sheet and actions as the crew. The encounter builder budgets all four. On a ship, vitality is the hull and strain is the reactor.

Critical damage, movement, range and reactions stay with the table.
