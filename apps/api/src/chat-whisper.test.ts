import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ChatMessage, DiceRoll } from "@open-tabletop/core";
import { expect, it } from "vitest";
import { buildApp } from "./app.js";
import { SqliteStateStore } from "./sqlite-store.js";

it("keeps a group whisper and its roll with the selected players after restart, including narrower replies", async () => {
  const dir = mkdtempSync(join(tmpdir(), "otte-whisper-"));
  const path = join(dir, "chat.sqlite");
  const campaignId = "camp_demo", sender = "usr_demo_player", gm = "usr_demo_gm";
  const one = "usr_owl", two = "usr_fox", other = "usr_ash";
  let store = new SqliteStateStore(path, { seedDemo: true });
  const player = store.state.users.find((user) => user.id === sender)!;
  const member = store.state.members.find((seat) => seat.userId === sender)!;
  const organization = store.state.organizationMembers.find((seat) => seat.userId === sender)!;
  for (const userId of [one, two, other]) {
    store.state.users.push({ ...player, id: userId, displayName: userId, email: userId + "@example.test" });
    store.state.members.push({ ...member, id: "mem_" + userId, userId });
    store.state.organizationMembers.push({ ...organization, id: "orgmem_" + userId, userId });
  }
  store.save();
  store.flush();
  let app = await buildApp({ store });
  function send(userId: string, recipientUserIds: string[], replyToMessageId?: string, key: string = randomUUID()) {
    return app.inject({
      method: "POST", url: "/api/v1/chat/messages", headers: { "x-user-id": userId, "idempotency-key": key },
      payload: { campaignId, body: "Follow [[1d6]] tracks", type: "whisper", visibility: "whisper",
        expectedUserId: userId, recipientUserIds, replyToMessageId, inlineRoll: true },
    });
  }
  async function sees(userId: string, message: ChatMessage, expected: boolean) {
    const response = await app.inject({ method: "GET", url: "/api/v1/campaigns/" + campaignId + "/snapshot", headers: { "x-user-id": userId } });
    expect(response.statusCode, response.body).toBe(200);
    const { chat, rolls } = response.json<{ chat: ChatMessage[]; rolls: DiceRoll[] }>();
    expect(chat.some((row) => row.id === message.id), userId).toBe(expected);
    expect(rolls.some((row) => row.id === message.rollId), userId).toBe(expected);
  }
  try {
    const post = () => send(sender, [one, two, one, sender], undefined, "whisper-retry");
    const result = await post();
    expect(result.statusCode, result.body).toBe(200);
    const message = result.json<ChatMessage>();
    expect(message).toMatchObject({ recipientUserIds: [one, two], visibility: "whisper", rollId: expect.any(String) });
    await app.close();
    store.close();
    store = new SqliteStateStore(path, { seedDemo: false });
    app = await buildApp({ store });

    const replay = await post();
    expect(replay.headers["idempotency-replayed"]).toBe("true");
    expect(replay.json()).toEqual(message);
    for (const user of [gm, sender, one, two, other]) await sees(user, message, user !== other);
    const reply = await send(one, [two], message.id);
    expect(reply.statusCode, reply.body).toBe(200);
    for (const user of [gm, sender, one, two, other]) await sees(user, reply.json<ChatMessage>(), user !== other && user !== sender);
    const before = [store.state.chat.length, store.state.rolls.length];
    expect((await send(two, [one, other], message.id)).statusCode).toBe(403);
    expect((await send(sender, [one, "missing"])).statusCode).toBe(400);
    store.state.organizationMembers = store.state.organizationMembers.filter((seat) => seat.userId !== one);
    store.save();
    store.flush();
    expect((await send(sender, [one, two])).statusCode).toBe(400);
    expect([store.state.chat.length, store.state.rolls.length]).toEqual(before);
  } finally {
    await app.close();
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
