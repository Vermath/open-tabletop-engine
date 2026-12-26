# Run a session from the map

Use **Run session** to keep one private cue beside the live map. A step can open a tool, show a reminder or let you record a discovery for the recap. **Next**, **Back** and **Skip** move only your place in the plan. They never send a roll, change the live scene, start combat, reveal a handout or grant rewards.

## Before play

1. Open **Prep → Sessions**. On a smaller screen, look under **More**. Choose a plan or **Plan session**.
2. Write one item per line in the agenda. This is enough to run a session. Blank lines are ignored. After the agenda, the GM sees linked scenes and then linked encounters.
3. To add actions, expand **Run session steps**. Choose **Use agenda lines** to copy the text into steps, or **Add step** to start from scratch. Custom steps replace the automatic sequence during play. The original agenda stays intact. Include any links you want to visit in the new sequence.
4. Give each step a title, a private instruction if needed and an action. Use the arrows to change the order. Save and [check the table](./session-check.md) before starting.
5. Choose **Start session**, then **Run session** from the plan or the live banner. To begin at a particular saved step, expand it in the plan and choose **Run from here**.

Only members with campaign management permission can view the custom steps. The agenda and session notes follow their existing access rules. Keep surprises in private instructions. Copying an agenda line into a step leaves the original line in the agenda.

## Example at the table

| Moment | Step action | What the GM does |
| --- | --- | --- |
| The gate | Party roll | Choose Perception and DC 14. Put “Check the hinges” in the player instructions and “The third hinge is trapped” in the private instruction. Check the current recipients and DC visibility before choosing **Request roll**. |
| The bridge | Open scene | Open the linked map for inspection. Use the separate **Show … to players** control when the party arrives. |
| The sentry | Open encounter | Inspect the prepared roster in the encounter builder. Start combat there or skip this step if the party negotiates. |
| The vault | Show handout | Preview the saved map fragment. Select the people who should see it, then choose **Show selected players**. |
| The discovery | Private cue | Write a separate recap line in advance. If the players discover the clue, use **Mark for recap → Add to session notes**. Only that line is appended. |
| Treasure | Rewards | Choose the relevant battle and use the existing D&D reward controls to review the split. For a peaceful resolution, open character sheets to record the reward. |
| The aftermath | Session recap | Open [Session highlights](./session-highlights.md), prepare an AI recap for this session or open campaign memory. Each tool has its own save or submit action. |

Party rolls start with a GM-only DC. The private instruction and recap line are never used as player instructions. A changed character may need to be selected again. A sent step opens its own results. If the connection drops after you send, reopen that step on the same device and choose **Retry roll request**. The browser keeps your submitted instructions, difficulty and selected characters with the request key until confirmation. Retrying with the same key recovers a saved request without asking the players twice. Other checks and an unfinished regular roll request remain available through **Party rolls**.

A handout presentation lasts five minutes for connected recipients. It leaves the saved audience unchanged. Use **Manage saved audience** to grant lasting access. If somebody missed a presentation, open the handout to show it again.

Use **Check table** to catch missing scene, encounter and handout links in your steps. If a link becomes unavailable, check **Full plan** to replace it or skip the step. If you restrict recap battles with **Linked encounters**, include the encounters you intend to run there too. Access to each tool still depends on the current member’s permissions, the game system and available records.

## Resume and finish

**Hide session steps** returns to the live banner. **Run session** resumes on this device for this seat and session when browser storage is available. It saves step identifiers, skipped steps and references to sent rolls or handouts. Tabs for the same seat keep their own place while sharing sent roll and handout references. Other GMs can follow the same plan at their own pace. On a different device, check the table’s recent activity before sending something again.

If you have unsaved changes to this plan, choose **Full plan** to save or discard them before adding a recap line to the session notes or completing the session. You can still move between steps, hide the runner and resume it.

At the end, revisit skipped steps or wrap up. If you append steps to a live plan after reaching the end, return to **Run session** to pick up at the first addition. Opening AI Studio does not submit anything. **Use latest session** picks the most recent live or completed session, even if a future plan is newer. The normal approval preference applies when you submit. Auto-approved results appear in **Results** with **Undo** when available. **Complete session** asks for confirmation separately.

## API

Supply the optional `runSteps` array when creating a session with `POST /api/v1/campaigns/{campaignId}/sessions` or updating one with `PATCH /api/v1/campaign-sessions/{sessionId}`. On update, send the current `expectedUpdatedAt`. Omitting `runSteps` keeps the saved steps. Sending `[]` returns to the automatic sequence.

```json
{
  "title": "The river crossing",
  "runSteps": [
    {
      "id": "gate",
      "title": "The gate",
      "kind": "roll",
      "note": "The third hinge is trapped.",
      "rollId": "skill-perception",
      "dc": 14,
      "instruction": "Check the hinges"
    },
    {
      "id": "discovery",
      "title": "The route",
      "kind": "note",
      "recapNote": "The party learned about the river route."
    },
    { "id": "end", "title": "The aftermath", "kind": "recap" }
  ]
}
```

- Up to 50 ordered steps are allowed. Keep each `id` unique and stable across edits. IDs may contain up to 200 characters. Each step needs a `title` of up to 160 characters. Optional `note` and `recapNote` fields allow 1,200 and 400 characters respectively.
- `note`, `rewards` and `recap` need only the common fields. `scene`, `encounter` and `handout` can link to a campaign record by `targetId`. New links must refer to this campaign.
- `roll` requires `rollId` and supports an integer `dc` from 1 to 100, an `instruction` of up to 180 characters and up to 100 recipients. Each recipient contains `actorId` and `recipientVersion` from the party roll choices endpoint. Copied plans require a fresh recipient selection.
- `campaign.update` is required to read and write custom steps. The session step list is excluded from AI recap input. A line explicitly added to session notes can become part of that input.
