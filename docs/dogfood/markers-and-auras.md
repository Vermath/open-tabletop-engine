# Conditions, markers and auras

## Apply a rules condition

Select a character on the board and open **Actors → Stats**. Choose a common condition or expand **More conditions & effects** to see the rest of the game system’s list. Select a condition again to remove it. A check mark identifies an active condition. The character’s permission checks and immunity rules apply. Use **Custom conditions & rulings** for a table-specific ruling.

## Mark a piece

Select a token and open **Token settings**. Under **Map markers**, choose a label such as **Leader** or **Objective**. Add a custom label with **Add marker** or Enter. Choose a selected label again to remove it. You can mark tokens without character sheets.

Map markers help people recognize a token. They leave character rules and rolls unchanged. Each token supports up to 20 labels. Anyone who sees the token can see its labels and auras, so keep secret notes elsewhere.

At small map scales, a count below the piece replaces the individual status badges. Select the token for the full list. Its nameplate shows the number of auras in a dashed circle.

## Add a clue to a token

In **Token settings → Shared token notes**, type a clue such as “The lock bears a silver crest.” Table members who can see the token can read its saved notes. The projector omits notes. Use [Journal → My notes](../api/table-tools.md#taking-personal-notes) for your own reminders.

- An editor’s unfinished text stays in the browser. Changing focus or reloading does not publish it. **Save token notes** writes up to 2,000 characters to the host. A longer paste remains editable, with local draft storage for up to 20,000 characters. Watch for a warning if the browser cannot save it.
- If storage fails or another tab changes the draft, your text stays in this open table while you check **Player view** or switch panels. Copy the text before reloading, leaving the campaign or signing out.
- If someone else edited the token, compare the current notes with your draft. **Use current notes** discards your changes. **Keep my draft** leaves your text in the editor for a further review. Save separately to share it.
- Erase all the text and choose **Clear token notes** to remove the saved notes. **Discard draft** only removes your unfinished changes.
- To remove a character link, select **Actor → Unlinked**. To clear custom art, select **Image → Default marker**. This leaves the character and the original image in the campaign.

## Draw a measured aura

1. Choose **Add aura** and name it, for example **Beacon**.
2. Set the radius using the number field or a preset. Pick an outline. The five preset colors have distinct line patterns. A custom color has its own dashed pattern.
3. Check the small diagram and the list of visible neighbors, then choose **Save aura**. Other players see the ring when they can see the source.
4. Use the pencil to change its name, size or outline. You can keep up to ten auras on one token.

The ring follows the piece as it moves or changes size. On a grid, each cell represents 5 feet. Gridless maps use map pixels. Distance runs from the edge of the source’s round footprint to the center of another token. A wide or tall piece uses a rounded footprint that spans the long side. A center exactly on the line counts as inside. Changing zoom leaves the measurement unchanged.

## Target the group

Each saved aura lists the other visible pieces inside it. Choose **Target** to add the listed neighbors to your targets. **Clear** removes your targets inside that aura. This leaves other players’ selections and your targets elsewhere alone. Moving the source updates the list. It never changes existing targets automatically.

The list excludes the source, hidden tokens, the GM and map layers, and other scenes. Fog and roofs follow each viewer’s normal access. The guide measures across the map. Check elevation, cover, intervening walls and any effect-specific rules before applying a result.

## Paste several entries

Open **Paste marker lists** to use existing text lists. Enter labels such as `Marked, Blessed` or auras such as `Guard:15:#38bdf8; Beacon:10`. The color is optional. Leaving a field replaces that whole list. Clearing it removes all entries in that field.

If a marker name contains a comma, use `\,` to keep it inside the name. For a semicolon inside an aura name, use `\;`. The single-item controls handle this automatically.
