import { useEffect, useState } from "react";
import { apiGet } from "./api.js";
import { DeferredPanel, LazyCampaignCall } from "./deferred-panels.js";

/**
 * Optional voice and video. The server operator configures a provider; this
 * client shows a "Join call" control for it and embeds the provider's room in
 * a movable panel. Nothing from the provider is requested until the person
 * chooses to join, and the provider's frame is given no access to this page.
 */
export interface CampaignCall {
  provider: string;
  origin: string;
  host: string;
  url: string;
}

const maximumProviderNameLength = 40;
function isLoopbackHost(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
}

/**
 * Checks the server's answer before anything is embedded. The client frames a
 * URL only if it is HTTPS (or loopback HTTP in development), carries no
 * credentials, and belongs to the origin the server named.
 */
export function validatedCampaignCall(response: unknown): CampaignCall | null {
  if (!response || typeof response !== "object") return null;
  const { enabled, provider, origin, url } = response as Record<string, unknown>;
  if (enabled !== true || typeof url !== "string" || typeof origin !== "string") return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isLoopbackHost(parsed.hostname))) return null;
  if (parsed.username || parsed.password || parsed.origin !== origin) return null;
  const name = typeof provider === "string" ? provider.trim().slice(0, maximumProviderNameLength) : "";
  return { provider: name || parsed.hostname, origin: parsed.origin, host: parsed.host, url: parsed.href };
}

/** Loads the campaign's call room. Any failure means the feature is simply absent. */
export function useCampaignCall(campaignId: string, load: (campaignId: string, signal: AbortSignal) => Promise<unknown> = (id, signal) => apiGet(`/api/v1/campaigns/${encodeURIComponent(id)}/call`, { signal })): CampaignCall | null {
  const [call, setCall] = useState<CampaignCall | null>(null);
  useEffect(() => {
    setCall(null);
    if (!campaignId) return;
    const controller = new AbortController();
    load(campaignId, controller.signal).then(
      (response) => { if (!controller.signal.aborted) setCall(validatedCampaignCall(response)); },
      () => { if (!controller.signal.aborted) setCall(null); }
    );
    return () => controller.abort();
    // Reload only when the campaign changes; `load` is a stable request function.
  }, [campaignId]);
  return call;
}

/**
 * The call control for the rail's utilities, beside the AI Agent and the
 * Soundboard. It is mounted in every workspace mode so that switching modes
 * does not end a call. Renders nothing unless the operator has configured a
 * provider for this server.
 */
export function CampaignCallControl(props: { campaignId: string }) {
  const call = useCampaignCall(props.campaignId);
  return call ? <DeferredPanel label="call" compact>
    <LazyCampaignCall key={call.url} call={call} />
  </DeferredPanel> : null;
}
