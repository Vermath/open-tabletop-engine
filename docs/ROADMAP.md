# Roadmap

Updated 22 December 2026. The dated audits in this folder are records of earlier revisions. This page is the current list.

## What works today

- **Run a table.** Scenes with floors, walls, light and fog, tokens, chat, dice, cards, sound, handouts, journals, combat and session scheduling.
- **Play D&D 5e from the SRD.** Guided characters from level 1 to 20, reviewed attacks and damage, reactions, conditions and spells with their targets, slots and concentration. [See what is automated](DND_RULES_AUDIT.md).
- **Play Stellar Frontiers.** The built-in science-fiction rules include crew, ships, attacks against defense and recovery. [Read the rules module](system-sdk/stellar-frontiers.md).
- **Host from your computer.** A shared table keeps its address after a dropped connection or a restart. [Set up sharing](deployment/desktop-hosting.md).
- **Check the dice.** The GM can see rolls that were reviewed but never used, and a player can't reroll by asking again. [How it works](api/dice-fairness.md).
- **Hear about your turn.** Phones and browsers can receive [notifications](api/push-notifications.md) for turns, checks and sessions.
- **Read the player screens in Spanish.** [Add another language](engineering/translations.md).

## Next in code

1. Translate the GM preparation and administration panels, then messages from the server.
2. Add spells whose effects need a new map or turn behavior. The cast preview names what it doesn't resolve.
3. Split the web app's largest components the way the API routes are now split.
4. Move the D&D runtime in `packages/system-sdk` into smaller modules. The line budget in `module-boundaries.test.ts` only goes down.

## Needs people or hosting

These can't be finished in the repository.

| Work | Done when |
| --- | --- |
| Relay release | The updated relay Worker is deployed, and a share survives a host restart on the public address. |
| Separate table origins | The relay's operator adds wildcard DNS, a certificate and a route, then sets `PUBLIC_TABLE_ORIGIN`. |
| Hosted recovery drill | A backup with campaigns and assets is restored to a clean host, upgraded and rolled back. |
| Capacity on the chosen host | The capacity gate passes behind HTTPS and the real proxy. |
| Physical devices | Screen reader, keyboard and touch tasks pass on real phones, tablets and computers. |
| Notifications on phones | Delivery is confirmed on an iPhone Home Screen app and an Android phone. |
| Independent reviews | Security and content licensing are reviewed by someone outside the project. |
| AI providers | Quality, privacy and failure tests pass with each provider the host offers. |

## Commitments

- Both AI modes stay: reviewed proposals and automatic execution.
- Campaign archives from `0.1.0` onward keep importing.
- Plugins act through typed, permission-checked commands.
- No proprietary D&D content, copied marketplace data or scraping.
