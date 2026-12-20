# Hide and Search

Select your D&D token on the map and open **Hide & Search** on its character panel. The character owner and authorized GMs can see its checks. The dialog keeps rolls out of public chat and ordinary dice history.

- **Hide** rolls Dexterity (Stealth). Get the GM’s agreement that you’re heavily obscured or behind three-quarters or total cover, out of enemy sight. A total of 15 or higher sets the DC to find you.
- **Search** rolls Wisdom (Perception). Tell the GM how you’re searching. The GM decides what you learn.
- Both buttons roll without spending an action. On the piece’s turn, open **Spend an action with a check** to record the cost as well. A level 2 or higher Rogue can spend a Bonus Action to Hide. Clearing a check never refunds the cost.

Each roll replaces the last of that kind. The host saves the latest checks in its campaign database. A campaign export or copy leaves live checks behind. Changes to the piece, its actor or its owner can invalidate stored results. **End Hide** and **Clear Search** retire the respective results.

## Running a hidden threat

1. Select the hiding piece. Roll **Hide** or use **Stage a hidden threat** to set a fixed DC from 1 to 40. Only a GM can change a fixed DC. A player who owns the piece can see its DC.
2. Review **Other observers**. A passive score or fresh Search equal to the DC meets it. A new Hide or a change to either token expires the earlier Search for this comparison. Selecting an observer instead shows the hiding pieces whose DC it meets.
3. Check each creature’s senses, distance, walls, lighting and cover. The five sample lines indicate sight, not a rules determination of cover. A player’s map may combine the vision of several pieces. The review considers up to 48 other conscious D&D pieces, prioritizing player characters.
4. Decide what to tell each player. A DC match never reveals a token. **Reveal on map** requires confirmation and shows the piece to everyone who has map visibility. Moving a piece off the GM layer is separate. **Hide on map** also conceals it from its owner.

Passive Perception uses 10 plus the flat Perception modifier, with +5 for Advantage or −5 for Disadvantage. Opposite sources cancel. The same skill calculations drive the sheet and private checks, including Stealth penalties from worn armor. A formula override replaces an active roll. A numeric passive override sets the final score. The review includes the override source and reason.

Apply situational rulings yourself, including dim light or checks that require sight or hearing. The dialog never applies or removes a condition. For a successful Hide, use **Stats** to apply **Invisible** if appropriate. The condition affects initiative and attacks. Adjudicate exceptions for creatures that can still see the subject. End Hide if an enemy finds the creature, it makes a sound louder than a whisper, makes an attack roll or casts a spell with a verbal component. Keep Invisible if another effect still grants it.

## API

Use `GET /api/v1/campaigns/{campaignId}/tokens/{tokenId}/detection` for the private review. Send a `POST` to the same path with its `revision`, an `Idempotency-Key` header and one of `hide`, `search`, `endHide`, `endSearch` or `setDc` in `action`. Include `dc` for a fixed DC. For a paid check supply `spend` as `action` or, where eligible, `bonusAction`. Retry an uncertain write with the same key and body. Read the review again for current results. A stale revision requires a fresh review.

The SRD rules are described in the [content notice](../../packages/system-sdk/CONTENT_NOTICE.md).
