import type { FastifyRequest } from "fastify";
import { trustedProxyHopsFromEnv } from "./auth-security.js";

export function configuredBrowserOrigins(): string[] {
  const configured = [process.env.OTTE_WEB_ORIGIN, ...(process.env.OTTE_CORS_ALLOWED_ORIGINS?.split(",") ?? [])];
  if (process.env.NODE_ENV !== "production") {
    configured.push("http://localhost:5173", "http://127.0.0.1:5173");
  }
  return [...new Set(configured.map(normalizedBrowserOrigin).filter((value): value is string => Boolean(value)))];
}

function normalizedBrowserOrigin(value: string | undefined): string | undefined {
  if (!value?.trim()) return undefined;
  try {
    const url = new URL(value.trim());
    if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password || url.pathname !== "/" || url.search || url.hash)
      return undefined;
    return url.origin;
  } catch {
    return undefined;
  }
}

function singleForwardedHeader(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value) && value.length !== 1) return undefined;
  const candidate = (Array.isArray(value) ? value[0] : value)?.trim();
  return candidate && !candidate.includes(",") ? candidate : undefined;
}

function requestAddress(headers: Record<string, string | string[] | undefined>) {
  const trustsProxy = trustedProxyHopsFromEnv() > 0;
  const host = trustsProxy
    ? (singleForwardedHeader(headers["x-forwarded-host"]) ?? singleForwardedHeader(headers.host))
    : singleForwardedHeader(headers.host);
  const protocol = trustsProxy ? singleForwardedHeader(headers["x-forwarded-proto"])?.toLowerCase() : undefined;
  return { host, protocol: protocol === "https" || protocol === "http" ? protocol : undefined };
}

export function requestBrowserOrigins(request: FastifyRequest): string[] {
  const { host, protocol } = requestAddress(request.headers);
  if (!host || /[\s/@\\]/.test(host)) return [];
  const origin = normalizedBrowserOrigin(`${protocol ?? request.protocol}://${host}`);
  return origin ? [origin] : [];
}

export function requestBaseUrl(headers: Record<string, string | string[] | undefined>): string {
  const configured = normalizedBrowserOrigin(process.env.OTTE_PUBLIC_URL);
  if (configured) return configured;
  const { host, protocol } = requestAddress(headers);
  return normalizedBrowserOrigin(host ? `${protocol ?? "http"}://${host}` : undefined) ?? "http://localhost:4000";
}
