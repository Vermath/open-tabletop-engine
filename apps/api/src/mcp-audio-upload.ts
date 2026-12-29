import { isRecord } from "./route-input.js";

export const audioUploadAction = "postCampaignsCampaignIdAssetsUpload";
// Leave room for the JSON-RPC envelope within the standard 1 MiB request.
const maxBase64Length = 960 * 1024;
const maxNameLength = 180;

export const audioUploadBody = {
  type: "object",
  additionalProperties: false,
  required: ["name", "mimeType", "base64"],
  properties: {
    name: { type: "string", maxLength: maxNameLength, description: "A filename ending in .mp3 or .wav, without a path." },
    mimeType: { type: "string", enum: ["audio/mpeg", "audio/wav"] },
    base64: { type: "string", minLength: 4, maxLength: maxBase64Length, description: "Standard padded base64 audio bytes without a data URL prefix or whitespace." },
  },
};

// Restrict the adapter to audio files. This signature check is in addition
// to the ordinary upload route's scanner, size checks and storage quotas.
function mp3Frame(bytes: Buffer): boolean {
  let start = 0;
  if (bytes.toString("latin1", 0, 3) === "ID3") {
    if (bytes.length < 10) return false;
    // ID3v2 stores the tag length as four seven-bit values.
    let size = 0;
    for (const part of bytes.subarray(6, 10)) {
      if (part > 127) return false;
      size = size * 128 + part;
    }
    start = size + 10 + (bytes[3] === 4 && (bytes[5]! & 0x10) ? 10 : 0);
  }
  if (bytes.length <= start + 4) return false;
  const header = bytes.readUInt16BE(start);
  // Frame sync, Layer III, a defined MPEG version, bitrate and sample rate.
  const rates = bytes[start + 2]!;
  return (header & 0xffe6) === 0xffe2 && (header & 0x18) !== 0x08 &&
    (rates & 0xf0) !== 0xf0 && (rates & 0x0c) !== 0x0c;
}

export function decodeAudioUpload(body: unknown) {
  if (!isRecord(body) || Object.keys(body).length !== 3) return;
  const { name, mimeType, base64 } = body;
  if (typeof name !== "string" || name.length > maxNameLength || !name.trim() || name.trim() !== name ||
      /[\\/\x00-\x1f\x7f\ud800-\udfff]/u.test(name) ||
      typeof base64 !== "string" || !base64.length || base64.length > maxBase64Length || base64.length % 4) return;
  const payload = Buffer.from(base64, "base64");
  if (payload.toString("base64") !== base64) return;
  if (mimeType === "audio/mpeg") {
    if (!/\.mp3$/i.test(name) || !mp3Frame(payload)) return;
  } else if (mimeType === "audio/wav") {
    if (!/\.wav$/i.test(name) || payload.length < 44 || payload.toString("latin1", 0, 4) !== "RIFF" ||
      payload.toString("latin1", 8, 12) !== "WAVE") return;
  } else return;
  return { payload, headers: {
    "content-type": mimeType, "x-asset-name": encodeURIComponent(name), "x-asset-folder": "audio", "x-asset-tags": "audio",
  } };
}
