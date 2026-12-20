# Build a level 1 character

In a D&D SRD 5.2.1 campaign, open **Create a character**. Pick a class and choose **Quick build** for a playable character with standard scores, starting gear, proficiencies and any spells the class or origin grants. Review the sheet, edit the name and choose **Played by** before selecting **Create character**.

For your own build, choose **Next**. On **Origin** or **Background**, **Fill choices** fills gaps and replaces conflicting picks. Check the suggestions on **Finish** or use **Undo suggestions** to return to your previous picks. Expand **Actions and rolls**, **How the stats work** or **Starting gear** to see how the build plays.

## Choose scores on Background

| Method | Base scores before background boosts |
| --- | --- |
| Standard array | Use 15, 14, 13, 12, 10 and 8 once each. Choosing a score swaps it with the current holder. |
| Point buy | Start at 8 and spend up to 27 points. Scores from 8 to 15 cost 0, 1, 2, 3, 4, 5, 7 and 9 points respectively. |
| Rolled | Choose **Roll six scores** to roll four d6 six times and drop the lowest die in each group. Assign each result once, including ties. |
| Manual | Enter six whole numbers from 3 to 18, such as scores rolled at a physical table. |

**Recorded dice** require permission to roll. Each **Roll six scores** or **Roll again** posts one private roll in Chat visible to you and chat moderators. The sheet records the selected dice in its origin data. Closing the draft or choosing a different method leaves the Chat roll in place.

**Drafts** stay in the current browser for this campaign and seat. Watch for the saved indicator before leaving. If another tab changed the draft or storage failed, keep this tab open while you resolve it. Previews send rules choices to the host without the character name or owner. They create no characters or rolls.

## API

Under `/api/v1/campaigns/{campaignId}/systems/dnd-5e-srd`, use `GET character-templates` and `GET character-origins` for the available choices. `POST characters/preview` takes `templateId` and origin options. These reads require `actor.read`. A valid preview includes sheet stats and details for armor, initiative, actions and starting equipment. Check `preview.issues` for invalid choices.

Send `abilityScoreMethod` with one matching set of fields.

- `standard-array` uses `standardArrayAssignment`.
- `point-buy` and `manual` use `abilityScores`.
- `rolled` uses `abilityScores` and `scoreRoll` with `rollId` and six original four-die `dice` groups. The host verifies the creator’s recorded roll in this campaign and compares the assigned scores to those results. The formula is `4d6kh3+4d6kh3+4d6kh3+4d6kh3+4d6kh3+4d6kh3`.

Use `POST characters` with `actor.create`, an `Idempotency-Key` header, the chosen build, `creationMode` set to `level-one-srd`, a name and an active campaign member’s `ownerUserId`. The host validates the full build again. After an uncertain response, retry the exact request with the same key. Add `X-OTTE-Replay-Only: 1` to check for an existing character without creating one. Other systems retain their own template flow.
