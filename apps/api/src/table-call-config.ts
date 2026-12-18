import { createHmac } from "node:crypto";
import type { CallIceServer, TableCallMode } from "@open-tabletop/core";

export interface TableCallConfig {
  mode: TableCallMode;
  hosts: string[];
  servers(id: string): CallIceServer[];
}

export function tableCallConfig(env: Record<string, string | undefined>): TableCallConfig | undefined {
  const mode = env.OTTE_TABLE_CALLS?.trim();
  if (mode !== "direct" && mode !== "relay") return;
  const urls = (env.OTTE_TABLE_CALL_ICE_URLS ?? "").split(",").map((text) => text.trim()).filter(Boolean);
  const secret = env.OTTE_TABLE_CALL_TURN_SECRET?.trim();
  if (urls.length > 8) return;
  const hosts = new Set<string>();
  const stun: string[] = [];
  const turn: string[] = [];
  for (const url of urls) {
    // ICE URLs have no "//", user info, paths or fragments. Supply only
    // short-lived relay credentials to an authorized participant on join.
    const parts = /^(stuns?|turns?):([a-zA-Z0-9.-]{1,253}|\[[0-9a-fA-F:]{2,45}\])(?::([0-9]{1,5}))?(\?transport=(?:udp|tcp))?$/.exec(url);
    if (!parts || (parts[3] && (Number(parts[3]) < 1 || Number(parts[3]) > 65535))) return;
    const relay = parts[1]!.startsWith("turn");
    if (!relay && (parts[4] || mode === "relay")) return;
    hosts.add(parts[2]!);
    (relay ? turn : stun).push(url);
  }
  if ((mode === "relay" && !turn.length) || (turn.length && (!secret || secret.length < 32))) return;
  return {
    mode, hosts: [...hosts],
    servers(id) {
      const servers: CallIceServer[] = [];
      if (stun.length) servers.push({ urls: stun });
      if (turn.length && secret) {
        // coturn REST authentication. The suffix is a one-room participant id.
        const username = Math.floor(Date.now() / 1000 + 3600) + ":" + id;
        const credential = createHmac("sha1", secret).update(username).digest("base64");
        servers.push({ urls: turn, username, credential });
      }
      return servers;
    },
  };
}
