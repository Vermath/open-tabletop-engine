import type { FileHandle } from "node:fs/promises";
import { isMapVideoMetadata, mapVideoLimits, type AssetVideoMetadata } from "@open-tabletop/core";

type VideoType = "video/mp4" | "video/webm";
interface Element { id: string | number; start: number; end: number }
type Source = Buffer | FileHandle;

function check(condition: unknown): asserts condition {
  if (!condition) throw new RangeError("Invalid video container");
}

function one(list: Element[], id: Element["id"]): Element {
  const matches = list.filter((item) => item.id === id);
  check(matches.length === 1);
  return matches[0]!;
}

/** EBML's first set bit marks the byte length. All-ones sizes denote streaming segments. */
function vint(bytes: Buffer, offset: number, identifier = false) {
  const first = bytes.readUInt8(offset);
  const length = Math.clz32(first) - 23;
  check(length <= (identifier ? 4 : 8));
  const mask = 0xff >> length;
  let value = identifier ? first : first & mask;
  let unknown = !identifier && value === mask;
  for (let i = 1; i < length; i++) {
    const next = bytes.readUInt8(offset + i);
    unknown &&= next === 255;
    value = value * 256 + next;
  }
  check(unknown || Number.isSafeInteger(value));
  return { value: unknown ? -1 : value, length };
}

/**
 * Inspect a small, fixed hierarchy of ISO BMFF boxes or WebM elements without
 * decoding frames, invoking a codec process or following container references.
 * Archive restores seek over frame data using a single 64 KiB staging window.
 */
class VideoReader {
  private window = Buffer.alloc(0);
  private windowStart = 0;
  private remainingElements = 65_536;

  constructor(private source: Source, private length: number, private type: VideoType) {}

  async bytes(element: Element, count: number, offset = 0): Promise<Buffer> {
    const start = element.start + offset;
    check(offset >= 0 && count > 0 && count <= 1024 && start + count <= element.end);
    if (Buffer.isBuffer(this.source)) return this.source.subarray(start, start + count);
    if (start < this.windowStart || start + count > this.windowStart + this.window.length) {
      const next = Buffer.allocUnsafe(Math.min(64 * 1024, this.length - start));
      const { bytesRead } = await this.source.read(next, 0, next.length, start);
      check(bytesRead >= count);
      this.window = next.subarray(0, bytesRead);
      this.windowStart = start;
    }
    return this.window.subarray(start - this.windowStart, start - this.windowStart + count);
  }

  async children(parent: Element, skip = 0): Promise<Element[]> {
    const entries: Element[] = [];
    for (let cursor = parent.start + skip; cursor < parent.end;) {
      check(--this.remainingElements >= 0);
      const header = await this.bytes(parent, Math.min(16, parent.end - cursor), cursor - parent.start);
      let item: Element;
      if (this.type === "video/mp4") {
        const size = header.readUInt32BE();
        const end = size === 0 ? parent.end : cursor + (size === 1 ? Number(header.readBigUInt64BE(8)) : size);
        item = { id: header.toString("latin1", 4, 8), start: cursor + (size === 1 ? 16 : 8), end };
      } else {
        const id = vint(header, 0, true);
        const size = vint(header, id.length);
        const start = cursor + id.length + size.length;
        check(size.value !== -1 || id.value === 0x18538067 || id.value === 0x1f43b675);
        item = { id: id.value, start, end: size.value === -1 ? parent.end : start + size.value };
      }
      check(item.start <= item.end && item.end <= parent.end);
      entries.push(item);
      cursor = item.end;
    }
    return entries;
  }

  async unsigned(element: Element) {
    const length = element.end - element.start;
    check(length <= 6);
    return (await this.bytes(element, length)).readUIntBE(0, length);
  }

  async duration(header: Element) {
    const version = (await this.bytes(header, 1))[0];
    check(version === 0 || version === 1);
    const clock = await this.bytes(header, version ? 12 : 8, version ? 20 : 12);
    const units = version ? Number(clock.readBigUInt64BE(4)) : clock.readUInt32BE(4);
    const durationMs = Math.round(1000 * units / clock.readUInt32BE());
    check(durationMs > 0 && durationMs <= mapVideoLimits.durationMs);
    return durationMs;
  }
}

async function mp4(reader: VideoReader, root: Element[]) {
  const brand = (await reader.bytes(one(root, "ftyp"), 8)).toString("latin1", 0, 4);
  check(root[0]?.id === "ftyp" && /^(isom|iso[2-9]|mp4[12]|avc1|M4V |MSNV|dash)$/.test(brand));
  const dataSize = root.filter((item) => item.id === "mdat").reduce((total, box) => total + box.end - box.start, 0);
  check(dataSize > 0);
  const movie = await reader.children(one(root, "moov"));
  const durationMs = await reader.duration(one(movie, "mvhd"));
  let video: AssetVideoMetadata | undefined;
  for (const track of movie.filter((item) => item.id === "trak")) {
    const parts = await reader.children(track);
    const media = await reader.children(one(parts, "mdia"));
    if ((await reader.bytes(one(media, "hdlr"), 4, 8)).toString("latin1") !== "vide") continue;
    check(!video);
    await reader.duration(one(media, "mdhd"));
    const information = await reader.children(one(media, "minf"));
    const table = await reader.children(one(information, "stbl"));
    const descriptions = await reader.children(one(table, "stsd"), 8);
    const sample = descriptions[0];
    check(descriptions.length === 1 && sample && ["avc1", "avc3", "vp09", "av01", "hvc1", "hev1"].includes(String(sample.id)));
    const size = await reader.bytes(sample, 4, 24);
    const width = size.readUInt16BE();
    const height = size.readUInt16BE(2);
    const samples = one(table, "stsz");
    const header = await reader.bytes(samples, 8, 4);
    const count = header.readUInt32BE(4);
    const uniformSize = header.readUInt32BE();
    check(count > 0 && count <= dataSize && (uniformSize ? count * uniformSize <= dataSize : samples.end - samples.start >= 12 + count * 4));
    const trackHeader = one(parts, "tkhd");
    const matrix = await reader.bytes(trackHeader, 8, trackHeader.end - trackHeader.start - 44);
    const rotated = matrix.readInt32BE() === 0 && matrix.readInt32BE(4) !== 0;
    video = rotated ? { width: height, height: width, durationMs } : { width, height, durationMs };
  }
  return video;
}

async function webm(reader: VideoReader, root: Element[]) {
  const header = await reader.children(one(root, 0x1a45dfa3));
  const docType = one(header, 0x4282);
  check(root[0]?.id === 0x1a45dfa3 && docType.end - docType.start === 4 && (await reader.bytes(docType, 4)).toString("latin1") === "webm");
  const segment = await reader.children(one(root, 0x18538067));
  const info = await reader.children(one(segment, 0x1549a966));
  const scale = info.find((item) => item.id === 0x2ad7b1);
  const milliseconds = scale ? await reader.unsigned(scale) / 1e6 : 1;
  const duration = info.find((item) => item.id === 0x4489);
  let ticks = 0;
  if (duration) {
    const bytes = await reader.bytes(duration, duration.end - duration.start);
    check(bytes.length === 4 || bytes.length === 8);
    ticks = bytes.length === 4 ? bytes.readFloatBE() : bytes.readDoubleBE();
    check(Number.isFinite(ticks) && ticks > 0);
  }
  const tracks = await reader.children(one(segment, 0x1654ae6b));
  let number: number | undefined;
  let size: Element[] | undefined;
  for (const entry of tracks.filter((item) => item.id === 0xae)) {
    const fields = await reader.children(entry);
    if (await reader.unsigned(one(fields, 0x83)) !== 1) continue;
    check(!size);
    const codec = one(fields, 0x86);
    const value = (await reader.bytes(codec, codec.end - codec.start)).toString("latin1");
    check(["V_VP8", "V_VP9", "V_AV1"].includes(value));
    number = await reader.unsigned(one(fields, 0xd7));
    size = await reader.children(one(fields, 0xe0));
  }
  check(size && number);
  const width = await reader.unsigned(one(size, 0xb0));
  const height = await reader.unsigned(one(size, 0xba));
  // Some browser recordings omit Duration. Check the video timestamps, too,
  // so a header alone or an audio-only body can't pass as a map.
  let lastTick = -1;
  for (const cluster of segment.filter((item) => item.id === 0x1f43b675)) {
    const contents = await reader.children(cluster);
    const timestamp = await reader.unsigned(one(contents, 0xe7));
    for (const item of contents) {
      if (item.id !== 0xa3 && item.id !== 0xa0) continue;
      const block = item.id === 0xa3 ? item : one(await reader.children(item), 0xa1);
      const bytes = await reader.bytes(block, Math.min(12, block.end - block.start));
      const track = vint(bytes, 0);
      check(bytes.length > track.length + 3);
      if (track.value === number) lastTick = Math.max(lastTick, timestamp + bytes.readInt16BE(track.length));
    }
  }
  check(lastTick >= 0 && milliseconds > 0);
  return { width, height, durationMs: Math.round(Math.max(ticks, lastTick) * milliseconds) };
}

export async function inspectMapVideo(source: Source, type: VideoType): Promise<AssetVideoMetadata | undefined> {
  try {
    const length = Buffer.isBuffer(source) ? source.length : (await source.stat()).size;
    if (!length || length > mapVideoLimits.bytes) return;
    const reader = new VideoReader(source, length, type);
    const root = await reader.children({ id: "", start: 0, end: length });
    const metadata = type === "video/mp4" ? await mp4(reader, root) : await webm(reader, root);
    return isMapVideoMetadata(metadata) ? metadata : undefined;
  } catch (error) {
    if (error instanceof RangeError) return;
    throw error;
  }
}
