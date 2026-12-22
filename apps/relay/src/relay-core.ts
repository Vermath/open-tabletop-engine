export const relayLimits = {
  // A new address must be claimed by its host within this window.
  tableTtlMs: 12 * 60 * 60 * 1000,
  // A claimed address belongs to its host until it goes unused this long.
  claimedTableTtlMs: 90 * 24 * 60 * 60 * 1000,
  // Rewrite the stored expiry at most this often while a host stays connected.
  renewIntervalMs: 60 * 60 * 1000,
  hostPingIntervalMs: 30_000,
  // Three missed answers mean the host is gone, even if TCP has not noticed.
  hostSilenceMs: 90_000,
  clientMessageWindowMs: 10_000,
  maxClientMessagesPerWindow: 600,
  maxRequestBodyBytes: 8 * 1024 * 1024,
  maxBufferedHttpRequestBytesPerTable: 64 * 1024 * 1024,
  maxHttpResponseBodyBytes: 64 * 1024 * 1024,
  maxBufferedHttpResponseBytesPerTable: 64 * 1024 * 1024,
  maxPendingHttpRequestsPerTable: 64,
  maxClientWebSocketMessageBytes: 1024 * 1024,
  maxClientWebSocketsPerTable: 64,
  maxHttpWaitMs: 30_000,
  rateLimitWindowMs: 60_000,
  maxRequestsPerWindow: 120,
  // A returning seat loads the campaign, call state, character claims and worlds.
  maxSyncReadsPerWindow: 120,
  // A cold table loads roughly 90 hashed scripts, styles and fonts per seat.
  // Several seats can join from one household and reload during that minute.
  maxClientFilesPerWindow: 1024
} as const;

export interface RelayTableRecord {
  slug: string;
  hostToken: string;
  publicUrl: string;
  expiresAt: string;
}

export interface RelayTableStatus {
  slug: string;
  hostConnected: boolean;
  expired: boolean;
  expiresAt: string;
}

/** A table label is a DNS name, so the slug's underscore becomes a hyphen. */
export function tableOriginLabel(slug: string): string {
  return slug.replace("_", "-");
}

/**
 * An isolated deployment gives every table its own browser origin, for example
 * `https://{table}.play.example`. Without a template, tables share one origin
 * and are told apart by path.
 */
export function tablePublicUrl(slug: string, publicBaseUrl: string, originTemplate?: string): string {
  if (!originTemplate) return `${publicBaseUrl.replace(/\/+$/, "")}/t/${slug}`;
  if (originTemplate.split("{table}").length !== 2) throw new Error("PUBLIC_TABLE_ORIGIN must contain {table} once");
  const url = new URL(originTemplate.replace("{table}", tableOriginLabel(slug)));
  if (url.pathname !== "/" || url.search || url.hash || url.username || url.password || !url.hostname.startsWith(tableOriginLabel(slug) + ".")) {
    throw new Error("PUBLIC_TABLE_ORIGIN must be an origin whose first label is {table}");
  }
  return url.origin;
}

/** The table named by an isolated host name, or undefined when the request is for the relay itself. */
export function tableSlugFromHost(host: string, originTemplate?: string): string | undefined {
  const suffix = originTemplate?.split("{table}")[1]?.replace(/\/+$/, "");
  if (!suffix || !host.toLowerCase().endsWith(suffix.toLowerCase())) return undefined;
  const label = host.slice(0, host.length - suffix.length).toLowerCase();
  return /^tbl-[a-f0-9]{36}$/.test(label) ? label.replace("-", "_") : undefined;
}

/**
 * Lets a host tell players apart for sign-in limits without learning their
 * addresses. The table's own secret keeps the value useless anywhere else.
 */
export async function relayClientId(ip: string, tableSecret: string): Promise<string> {
  // One IPv6 household or phone normally controls a whole /64.
  const network = ip.includes(":") ? ipv6Network(ip) : ip;
  return (await hostTokenHash(`relay-client:${tableSecret}:${network}`)).slice(0, 22);
}

function ipv6Network(ip: string): string {
  const [head = "", tail] = ip.toLowerCase().split("%")[0]!.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return groups.slice(0, 4).map((group) => group.replace(/^0+(?=.)/, "")).join(":");
}

export function createRelayTable(input: { nowMs?: number; publicBaseUrl: string; originTemplate?: string }): RelayTableRecord {
  const nowMs = input.nowMs ?? Date.now();
  const slug = `tbl_${randomUrlToken(18)}`;
  return {
    slug,
    hostToken: `ott_host_${randomUrlToken(32)}`,
    publicUrl: tablePublicUrl(slug, input.publicBaseUrl, input.originTemplate),
    expiresAt: new Date(nowMs + relayLimits.tableTtlMs).toISOString()
  };
}

export function relayTableStatus(input: { slug: string; expiresAt: string; hostConnected: boolean }, nowMs = Date.now()): RelayTableStatus {
  return {
    slug: input.slug,
    hostConnected: input.hostConnected,
    expired: Date.parse(input.expiresAt) <= nowMs,
    expiresAt: input.expiresAt
  };
}

export async function verifyHostToken(provided: string, expected: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [providedHash, expectedHash] = await Promise.all([crypto.subtle.digest("SHA-256", encoder.encode(provided)), crypto.subtle.digest("SHA-256", encoder.encode(expected))]);
  return timingSafeEqual(new Uint8Array(providedHash), new Uint8Array(expectedHash));
}

export async function hostTokenHash(hostToken: string): Promise<string> {
  const encoder = new TextEncoder();
  const hash = await crypto.subtle.digest("SHA-256", encoder.encode(hostToken));
  return bytesToBase64Url(new Uint8Array(hash));
}

export async function verifyHostTokenHash(provided: string, expectedHash: string): Promise<boolean> {
  return timingSafeEqual(asciiBytes(await hostTokenHash(provided)), asciiBytes(expectedHash));
}

export function requestIp(request: Request): string {
  return request.headers.get("cf-connecting-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
}

export interface RateLimitDecision {
  allowed: boolean;
  remaining: number;
  retryAfterMs: number;
}

export class MemoryRateLimiter {
  private readonly buckets = new Map<string, { resetAt: number; count: number }>();
  private readonly maxBuckets: number;

  constructor(private readonly options: { windowMs: number; maxRequests: number; maxBuckets?: number }) {
    const configuredMaxBuckets = options.maxBuckets;
    this.maxBuckets = typeof configuredMaxBuckets === "number" && Number.isFinite(configuredMaxBuckets) && configuredMaxBuckets > 0 ? Math.floor(configuredMaxBuckets) : 10_000;
  }

  check(key: string, nowMs = Date.now()): RateLimitDecision {
    const current = this.buckets.get(key);
    if (!current || current.resetAt <= nowMs) {
      this.makeRoomForBucket(nowMs, key);
      this.buckets.set(key, { resetAt: nowMs + this.options.windowMs, count: 1 });
      return { allowed: true, remaining: this.options.maxRequests - 1, retryAfterMs: 0 };
    }
    current.count += 1;
    const remaining = Math.max(0, this.options.maxRequests - current.count);
    return {
      allowed: current.count <= this.options.maxRequests,
      remaining,
      retryAfterMs: Math.max(0, current.resetAt - nowMs)
    };
  }

  private makeRoomForBucket(nowMs: number, key: string): void {
    if (this.buckets.has(key) || this.buckets.size < this.maxBuckets) return;
    for (const [bucketKey, bucket] of this.buckets) {
      if (bucket.resetAt <= nowMs) this.buckets.delete(bucketKey);
    }
    while (this.buckets.size >= this.maxBuckets) {
      const oldestKey = this.buckets.keys().next().value as string | undefined;
      if (oldestKey === undefined) break;
      this.buckets.delete(oldestKey);
    }
  }
}

function randomUrlToken(bytes: number): string {
  const data = new Uint8Array(bytes);
  crypto.getRandomValues(data);
  return Array.from(data, (value) => value.toString(16).padStart(2, "0")).join("");
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function asciiBytes(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

function timingSafeEqual(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let index = 0; index < left.length; index += 1) diff |= left[index]! ^ right[index]!;
  return diff === 0;
}
