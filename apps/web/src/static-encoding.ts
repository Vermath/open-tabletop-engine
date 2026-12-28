export const precompressionMinBytes = 1024;

/** Vite fingerprinted text only. The offline shell hashes the original files. */
export function isCompressibleAsset(relativePath: string): boolean {
  return /^assets\/[^/]+-[\w-]{8,}\.(?:m?js|css)$/.test(relativePath);
}

type Encoding = "br" | "gzip" | "identity";

/** Explicit weights beat wildcards. Implicit identity is the fallback unless excluded. */
export function acceptedEncodings(header: string | undefined): Encoding[] {
  if (!header) return ["identity"];
  const weights = new Map<string, number>();
  for (const part of header.toLowerCase().split(",")) {
    const [name, ...parameters] = part.trim().split(/\s*;\s*/);
    if (!name) continue;
    const quality = parameters.length ? /^q\s*=\s*(0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/.exec(parameters.join(";")) : undefined;
    weights.set(name, quality ? Number(quality[1]) : parameters.length ? 0 : 1);
  }
  const wildcard = weights.get("*");
  const weight = (name: Encoding) => weights.get(name) ?? (name === "identity" ? 0 : wildcard ?? 0);
  const ordered = (["br", "gzip", "identity"] as const)
    .filter(name => weight(name) > 0)
    .sort((a, b) => weight(b) - weight(a));
  if (!weights.has("identity") && wildcard !== 0) ordered.push("identity");
  return ordered;
}
