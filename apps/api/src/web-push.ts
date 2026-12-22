import { createCipheriv, createECDH, createPrivateKey, hkdfSync, randomBytes, sign } from "node:crypto";

/** Web Push without a third-party client: RFC 8291 encryption and an RFC 8292 sender token. */

export interface PushSenderKey {
  publicKey: string;
  privateKey: string;
}

export interface PushTarget {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export type PushSendResult = "sent" | "gone" | "failed";
export type PushTransport = (target: PushTarget, message: string, options: { key: PushSenderKey; contact: string; ttlSeconds: number; topic?: string }) => Promise<PushSendResult>;

const timeoutMs = 8_000;
/** A record must fit in 4,096 bytes with its padding byte and tag. */
export const maxPushMessageBytes = 3_000;

/** Browsers hand out addresses on these services only. Anything else would let
 * a player point the server at a host of their choice. */
const pushServices = [
  /^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/,
  /^(?:[a-z0-9-]+\.)*push\.apple\.com$/, /^(?:[a-z0-9-]+\.)+notify\.windows\.com$/,
];

export function isPushEndpoint(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return url.protocol === "https:" && !url.port && !url.username && !url.password && pushServices.some((host) => host.test(url.hostname));
}

export function createPushSenderKey(privateKey?: string): PushSenderKey {
  const ecdh = createECDH("prime256v1");
  if (privateKey) ecdh.setPrivateKey(Buffer.from(privateKey, "base64url"));
  else ecdh.generateKeys();
  return { publicKey: ecdh.getPublicKey().toString("base64url"), privateKey: ecdh.getPrivateKey().toString("base64url").padStart(43, "A") };
}

/** An uncompressed P-256 point and a 16-byte secret, exactly as a browser sends them. */
export function validPushKeys({ p256dh, auth }: PushTarget["keys"]): boolean {
  const point = Buffer.from(p256dh, "base64url");
  if (point.length !== 65 || point[0] !== 4 || Buffer.from(auth, "base64url").length !== 16) return false;
  try {
    const probe = createECDH("prime256v1");
    probe.generateKeys();
    probe.computeSecret(point);
    return true;
  } catch { return false; }
}

const derive = (secret: Uint8Array, salt: Uint8Array, info: Uint8Array | string, length: number) => Buffer.from(hkdfSync("sha256", secret, salt, info, length));

export function encryptPushMessage(message: string, keys: PushTarget["keys"], fixed?: { privateKey: Buffer; salt: Buffer }): Buffer {
  const receiver = Buffer.from(keys.p256dh, "base64url");
  const sender = createECDH("prime256v1");
  if (fixed) sender.setPrivateKey(fixed.privateKey);
  else sender.generateKeys();
  const senderPublic = sender.getPublicKey();
  const salt = fixed?.salt ?? randomBytes(16);
  const info = Buffer.concat([Buffer.from("WebPush: info\0"), receiver, senderPublic]);
  const secret = derive(sender.computeSecret(receiver), Buffer.from(keys.auth, "base64url"), info, 32);
  const cipher = createCipheriv("aes-128-gcm", derive(secret, salt, "Content-Encoding: aes128gcm\0", 16), derive(secret, salt, "Content-Encoding: nonce\0", 12));
  const body = Buffer.concat([cipher.update(message, "utf8"), cipher.update(Buffer.from([2])), cipher.final(), cipher.getAuthTag()]);
  const header = Buffer.alloc(21);
  salt.copy(header);
  header.writeUInt32BE(4_096, 16);
  header.writeUInt8(senderPublic.length, 20);
  return Buffer.concat([header, senderPublic, body]);
}

export function pushAuthorization(endpoint: string, { publicKey, privateKey }: PushSenderKey, contact: string, now = Date.now()): string {
  const point = Buffer.from(publicKey, "base64url");
  const key = createPrivateKey({ format: "jwk", key: {
    kty: "EC", crv: "P-256", d: privateKey, x: point.subarray(1, 33).toString("base64url"), y: point.subarray(33).toString("base64url"),
  } });
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const token = part({ typ: "JWT", alg: "ES256" }) + "." + part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1_000) + 12 * 3_600, sub: contact });
  const signature = sign("sha256", Buffer.from(token), { key, dsaEncoding: "ieee-p1363" }).toString("base64url");
  return `vapid t=${token}.${signature}, k=${publicKey}`;
}

export const sendWebPush: PushTransport = async (target, message, { key, contact, ttlSeconds, topic }) => {
  // Stored addresses are checked again. An older allowlist can't outlive this one.
  if (!isPushEndpoint(target.endpoint)) return "gone";
  try {
    const response = await fetch(target.endpoint, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(timeoutMs), body: new Uint8Array(encryptPushMessage(message, target.keys)),
      headers: {
        authorization: pushAuthorization(target.endpoint, key, contact), "content-encoding": "aes128gcm", "content-type": "application/octet-stream",
        ttl: String(ttlSeconds), urgency: "high", ...(topic && { topic }),
      },
    });
    await response.body?.cancel();
    if (response.ok) return "sent";
    return response.status === 404 || response.status === 410 ? "gone" : "failed";
  } catch { return "failed"; }
};
