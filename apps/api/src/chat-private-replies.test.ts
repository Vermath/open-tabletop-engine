import { randomUUID } from "node:crypto";
import type { ChatMessage } from "@open-tabletop/core";
import { expect, it } from "vitest";
import { buildApp } from "./app.js";
import { MemoryStateStore } from "./store.js";

const gm = "usr_demo_gm", player = "usr_demo_player";
const assistant = "usr_guide", owl = "usr_owl", fox = "usr_fox";
const url = "/api/v1/chat/messages";
const campaignId = "camp_demo";

it("keeps private replies with their original audience and the normal moderators, including queued requests", async () => {
  const store = new MemoryStateStore();
  for (const userId of [owl, fox, assistant]) {
    store.state.users.push({ ...store.state.users[1]!, id: userId, email: userId + "@example.test" });
    store.state.members.push({ ...store.state.members[1]!, id: "mem_" + userId, userId, role: userId === assistant ? "assistant_gm" : "player" });
    store.state.organizationMembers.push({ ...store.state.organizationMembers[1]!, id: "orgmem_" + userId, userId });
  }
  store.save();
  store.flush();
  const app = await buildApp({ store });
  const send = (from: string, data: Partial<ChatMessage>, key: string = randomUUID()) => app.inject({
    method: "POST", url, headers: { "x-user-id": from, "idempotency-key": key },
    payload: { campaignId, body: "A trail of feathers", ...data },
  });
  async function inbox(from: string) {
    const list = await app.inject({ method: "GET", url: url + "?campaignId=" + campaignId, headers: { "x-user-id": from } });
    expect(list.statusCode).toBe(200);
    return list.json<ChatMessage[]>().map((row) => row.id);
  }
  try {
    const root = await send(player, { visibility: "whisper", recipientUserIds: [owl] });
    expect(root.statusCode, root.body).toBe(200);
    const replyToMessageId = root.json<ChatMessage>().id;
    const whisper: Partial<ChatMessage> = { type: "whisper", replyToMessageId, recipientUserIds: [player] };
    const post = () => send(owl, whisper, "private-reply");
    const first = await post();
    expect(first.statusCode, first.body).toBe(200);
    const reply = first.json<ChatMessage>();
    expect(reply).toMatchObject({ visibility: "whisper", replyToMessageId, recipientUserIds: [player] });
    expect((await post()).headers["idempotency-replayed"]).toBe("true");
    for (const userId of [owl, player, gm]) expect((await inbox(userId)).filter((id) => id === reply.id)).toEqual([reply.id]);
    for (const userId of [fox, assistant]) expect(await inbox(userId)).not.toContain(reply.id);

    const count = store.state.chat.length;
    for (const attempt of [
      () => send(owl, { replyToMessageId }),
      () => send(owl, { replyToMessageId, visibility: "gm_only" }),
      () => send(owl, { ...whisper, recipientUserIds: [player, fox] }),
      () => send(fox, whisper),
      () => send(gm, { ...whisper, recipientUserIds: [fox] }),
    ]) expect((await attempt()).statusCode).toBe(403);
    expect(store.state.chat).toHaveLength(count);

    const note = await send(player, { visibility: "gm_only" });
    const noteId = note.json<ChatMessage>().id;
    const direct = await send(gm, { type: "whisper", replyToMessageId: noteId, recipientUserIds: [player] });
    expect(direct.statusCode, direct.body).toBe(200);
    const internal = await send(gm, { visibility: "gm_only", replyToMessageId: noteId });
    expect(internal.statusCode).toBe(200);
    expect(await inbox(player)).toContain(direct.json().id);
    expect(await inbox(player)).not.toContain(internal.json().id);
    expect(await inbox(assistant)).toContain(internal.json().id);
    expect(await inbox(assistant)).not.toContain(direct.json().id);
    expect((await send(gm, { replyToMessageId: noteId })).statusCode).toBe(403);
    expect((await send(gm, { ...whisper, replyToMessageId: noteId, recipientUserIds: [fox] })).statusCode).toBe(403);

    const publicRoot = await send(gm, {});
    const publicId = publicRoot.json<ChatMessage>().id;
    expect((await send(player, { replyToMessageId: publicId })).statusCode).toBe(200);
    expect((await send(player, { replyToMessageId: publicId, visibility: "whisper", recipientUserIds: [fox] })).statusCode).toBe(200);
    store.state.organizationMembers = store.state.organizationMembers.filter((row) => row.userId !== owl);
    const pending = await send(player, { replyToMessageId, visibility: "whisper", recipientUserIds: [owl], body: "Queued note" });
    expect(pending.statusCode).toBe(400);
    expect(store.state.chat.some((message) => message.body === "Queued note")).toBe(false);
  } finally {
    await app.close();
  }
});
