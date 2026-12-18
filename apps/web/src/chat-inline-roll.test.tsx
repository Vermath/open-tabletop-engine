import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { blankCanvasChatMessage, blankCanvasTableRoll } from "./blank-canvas-demo.js";
import { ChatComposer, ChatMessageItem, RollMessageCard } from "./chat-rail.js";
import { inlineRollParts, inlineRollPreview } from "./chat-inline-roll.js";

const seat = { userId: "writer", campaignId: "c" };
const roll = { ...blankCanvasTableRoll({ ...seat, id: "r" }, "1d20+3", "whisper", "Inline roll"), total: 17 };
const message = blankCanvasChatMessage({ ...seat, id: "m" }, {
  visibility: "whisper", recipientUserIds: ["owl"], type: "emote", rollId: roll.id, body: "Lights 17 candles.", inlineRollAt: 7,
});

it("removes reply text when the source is no longer visible", () => {
  const row = (visible: boolean) => renderToStaticMarkup(<ChatMessageItem campaignId={seat.campaignId}
    memberNames={new Map()} message={{ ...message, id: "response", body: "I follow.", replyToMessageId: message.id }}
    replyMessage={visible ? message : undefined} />);
  expect(row(true)).toContain("Lights 17 candles.");
  expect(row(false)).not.toContain("candles");
});

it("offers a distinct roll action, audience and keyboard hint only for valid bracketed text", () => {
  const preview = (command: string) => renderToStaticMarkup(<ChatComposer
    command={command} setCommand={() => {}} currentUserId={seat.userId} onSubmitCommand={async () => {}} onClearReply={() => {}}
    memberNames={new Map([["owl", "Night Owl"]])} inlinePreview={inlineRollPreview(command, { visibility: "whisper", recipientUserIds: ["owl"] })} />);
  const ready = preview("Lights [[1d20+3]] candles.");
  expect(ready).toContain("Whisper to Night Owl");
  expect(ready).toContain("Moderators can read");
  expect(ready).toContain('aria-keyshortcuts="Control+Enter"');
  expect(ready).toContain("Roll and send");
  expect(ready).toContain("Enter sends text");
  expect(ready).toContain("<code>1d20+3</code>");
  const invalid = preview("[[2d6]] and [[3d6]]");
  expect(invalid).not.toContain("Roll and send");
  expect(invalid).toContain("Enclose one roll");
  expect(invalid).toContain("Enter sends text");
});

it("emphasizes only the recorded number in a correctly linked result", () => {
  const card = renderToStaticMarkup(<RollMessageCard campaignId={seat.campaignId} message={message} roll={roll} />);
  expect(card).toContain("Lights <strong>17</strong> candles.");
  expect(card).toContain('aria-label="Inline roll: rolled 1d20+3 for 17. Toggle breakdown."');
  for (const changed of [{ body: "[[1d20+3]]" }, { inlineRollAt: 1 }, { inlineRollAt: undefined }, { rollId: "other" },
    { campaignId: "elsewhere" }, { userId: "else" }, { visibility: "public" as const }]) {
    expect(inlineRollParts({ ...message, ...changed }, roll)).toBeUndefined();
  }
});

it("keeps totals out of emotes, reply previews and roll cards during a dice reveal", () => {
  for (const result of [roll, undefined]) {
    const pending = renderToStaticMarkup(<ChatMessageItem campaignId={seat.campaignId} memberNames={new Map()}
      message={message} roll={result} rollConcealed onReplyToMessage={() => {}} />);
    expect(pending).toContain("Roll result pending");
    expect(pending).not.toContain("candles");
    expect(pending).not.toContain("Reply to message");
  }
});
