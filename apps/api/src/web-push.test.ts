import { createPublicKey, verify } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createPushSenderKey, encryptPushMessage, isPushEndpoint, pushAuthorization, validPushKeys } from "./web-push.js";

// RFC 8291, appendix A.
const receiver = { p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", auth: "BTBZMqHH6r4Tts7J_aSIgg" };
const senderPrivate = "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw";
const senderPublic = "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8";

describe("web push", () => {
  it("encrypts the published RFC 8291 example byte for byte", () => {
    const body = encryptPushMessage("When I grow up, I want to be a watermelon", receiver,
      { privateKey: Buffer.from(senderPrivate, "base64url"), salt: Buffer.from("DGv6ra1nlYgDCS1FRnbzlw", "base64url") });
    expect(body.toString("base64url")).toBe("DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN");
  });

  it("signs a sender token that the push service can check", () => {
    const key = createPushSenderKey(senderPrivate);
    expect(key).toEqual({ publicKey: senderPublic, privateKey: senderPrivate });
    const now = Date.parse("2026-01-01T00:00:00Z");
    const [, token, sent] = /^vapid t=([^,]+), k=(.+)$/.exec(pushAuthorization("https://fcm.googleapis.com/fcm/send/abc", key, "https://table.example", now))!;
    expect(sent).toBe(senderPublic);
    const [header, claims, signature] = token!.split(".");
    expect(JSON.parse(Buffer.from(claims!, "base64url").toString())).toEqual({ aud: "https://fcm.googleapis.com", exp: now / 1_000 + 12 * 3_600, sub: "https://table.example" });
    const point = Buffer.from(senderPublic, "base64url");
    const publicKey = createPublicKey({ format: "jwk", key: { kty: "EC", crv: "P-256", x: point.subarray(1, 33).toString("base64url"), y: point.subarray(33).toString("base64url") } });
    expect(verify("sha256", Buffer.from(`${header}.${claims}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(signature!, "base64url"))).toBe(true);
  });

  it("accepts browser push services and refuses every other destination", () => {
    for (const url of ["https://fcm.googleapis.com/fcm/send/a", "https://updates.push.services.mozilla.com/wpush/v2/a", "https://web.push.apple.com/a", "https://wns2-by3p.notify.windows.com/w/?token=a"]) expect(isPushEndpoint(url), url).toBe(true);
    for (const url of ["http://fcm.googleapis.com/a", "https://fcm.googleapis.com:8443/a", "https://user@fcm.googleapis.com/a", "https://fcm.googleapis.com.evil.example/a", "https://evilnotify.windows.com/a", "https://169.254.169.254/latest", "https://localhost/a", "nonsense"]) expect(isPushEndpoint(url), url).toBe(false);
  });

  it("refuses keys that are not a point on the curve", () => {
    expect(validPushKeys(receiver)).toBe(true);
    expect(validPushKeys({ ...receiver, auth: "short" })).toBe(false);
    expect(validPushKeys({ ...receiver, p256dh: Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 1)]).toString("base64url") })).toBe(false);
  });
});
