import { useEffect, useRef, useState } from "react";
import { registerWebMcp, webMcpHost } from "./webmcp.js";

interface Options {
  sessionId?: string;
  campaignId: string;
  epoch: number;
  organizationId: string;
  seatId?: string;
  permissions?: string[];
  archived?: boolean;
  refresh(): Promise<unknown>;
}

export function useWebMcp(options: Options) {
  const { sessionId, campaignId, epoch, organizationId, seatId, archived } = options;
  const key = sessionId && seatId ? JSON.stringify([sessionId, epoch, organizationId, seatId, campaignId]) : undefined;
  const [enabled, setEnabled] = useState<string>();
  const [administration, setAdministration] = useState<"workspace" | "server">();
  const [count, setCount] = useState<number | null>(0);
  const refresh = useRef(options.refresh);
  refresh.current = options.refresh;
  const permissions = options.permissions?.join(",");
  useEffect(() => {
    if (!enabled) return;
    const host = webMcpHost();
    if (enabled !== key || !host || !sessionId) {
      setEnabled(undefined);
      return;
    }
    setCount(0);
    const stop = registerWebMcp(host, { sessionId, campaignId, organizationId, epoch, administration }, () => {
      void refresh.current().catch(() => { /* The workspace shows sync failures. */ });
    }, setCount);
    // Prevent cached pages from keeping a previously authorized tool alive.
    const leave = () => { stop(); setEnabled(undefined); };
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      stop();
    };
  }, [enabled, key, permissions, administration, archived, sessionId, campaignId, organizationId, epoch]);
  return {
    supported: Boolean(key && webMcpHost()),
    enabled: Boolean(key && enabled === key), count,
    administration: key && enabled === key ? administration : undefined,
    toggle: (access?: "workspace" | "server") => {
      setAdministration(access);
      setEnabled(current => current === key ? undefined : key);
    },
  };
}
