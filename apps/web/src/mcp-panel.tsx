import type { McpGrant } from "@open-tabletop/api-contracts";
import { Cable, Copy, Unplug } from "lucide-react";
import { useEffect, useState } from "react";
import { apiDelete, apiGet, apiPost, baseUrl } from "./api.js";
import type { useWebMcp } from "./use-webmcp.js";
import "./mcp-panel.css";

interface Props {
  sessionId: string;
  organizationId: string;
  administration?: McpGrant["administration"];
  campaignName?: string;
  workspaceName?: string;
  browser: ReturnType<typeof useWebMcp>;
}

const grantsPath = "/api/v1/auth/mcp-grants";

export function McpPanel({ sessionId, organizationId, campaignName, workspaceName, browser, administration }: Props) {
  const [open, setOpen] = useState(false);
  const [grants, setGrants] = useState<McpGrant[]>([]);
  const [browserAdmin, setBrowserAdmin] = useState(false);
  const [externalAdmin, setExternalAdmin] = useState(false);
  const adminLabel = administration === "server" ? "Include workspace and server administration" : "Include workspace administration";
  const [name, setName] = useState("");
  const [hours, setHours] = useState(24);
  const [pending, setPending] = useState(false);
  const [issued, setIssued] = useState<{ grant: McpGrant; token: string }>();
  const [notice, setNotice] = useState("");
  const endpoint = new URL(baseUrl + "/api/v1/mcp", window.location.origin).href;

  useEffect(() => {
    if (!open) { setIssued(undefined); setExternalAdmin(false); return; }
    const controller = new AbortController();
    const { signal } = controller;
    setPending(true);
    setNotice("");
    void apiGet<McpGrant[]>(grantsPath, { signal }).then(rows => {
      if (!signal.aborted) setGrants(rows);
    }).catch(() => {
      if (!signal.aborted) setNotice("Couldn’t load agent connections. Reopen this panel to retry.");
    }).finally(() => { if (!signal.aborted) setPending(false); });
    return () => controller.abort();
  }, [open]);

  async function create() {
    setPending(true);
    setNotice("");
    try {
      const result = await apiPost<{ grant: McpGrant; token: string }>(grantsPath, {
        name: name.trim(), lifetimeHours: hours, expectedSessionId: sessionId,
        expectedOrganizationId: organizationId, administration: externalAdmin ? administration : undefined,
      });
      setGrants(current => [...current, result.grant]);
      setIssued(result);
      setExternalAdmin(false);
      setName("");
    } catch {
      setNotice("Couldn’t create a token. Check your session and active connections before retrying.");
    } finally { setPending(false); }
  }

  async function revoke(grant: McpGrant) {
    setPending(true);
    try {
      await apiDelete(grantsPath + "/" + encodeURIComponent(grant.id));
      setGrants(current => current.filter(row => row.id !== grant.id));
      if (issued?.grant.id === grant.id) setIssued(undefined);
      setNotice(grant.name + " disconnected.");
    } catch {
      setNotice("Couldn’t revoke access. Reopen this panel to check the connection.");
    } finally { setPending(false); }
  }

  async function copy(value: string) {
    try { await navigator.clipboard.writeText(value); setNotice("Copied to clipboard."); }
    catch { setNotice("Clipboard unavailable. Select the value and copy it manually."); }
  }

  return <details className="account-box mcp-panel" onToggle={event => {
    if (pending && !event.currentTarget.open) { event.currentTarget.open = true; return; }
    setOpen(event.currentTarget.open);
  }}>
    <summary><Cable size={18} aria-hidden="true" /> Agent connections {browser.enabled && <small>{browser.count === null ? "WebMCP unavailable" : browser.administration ? "WebMCP on with " + browser.administration + " administration" : "WebMCP on"}</small>}</summary>
    {open && <>
      <h3>WebMCP in this tab</h3>
      {browser.supported ? <>
        <p>A browser agent can read and change <strong>{campaignName}</strong> with your permissions. Access ends when you switch tables, sign out or reload.</p>
        {administration && !browser.enabled && <label className="mcp-privilege">
          <input type="checkbox" checked={browserAdmin} onChange={event => setBrowserAdmin(event.target.checked)} />{adminLabel} in this tab
        </label>}
        <button type="button" className="ghost-button" aria-pressed={browser.enabled} onClick={() => {
          browser.toggle(browserAdmin ? administration : undefined);
          setBrowserAdmin(false);
        }}>
          {browser.enabled ? "Turn off WebMCP" : "Turn on WebMCP"}
        </button>
        {browser.enabled && <p role="status">{browser.count === null ? "Registration failed. Turn WebMCP off and on to retry."
          : browser.count ? browser.count + " tools available in this tab." : "Connecting tools…"}</p>}
      </> : <p>{campaignName ? "WebMCP needs a supported browser in a secure, top-level tab." : "Open a campaign to use WebMCP."}</p>}

      <h3>External MCP client</h3>
      <p>Only connect agents you trust. A token lets an agent act as you across your campaigns in <strong>{workspaceName || "this workspace"}</strong>, including changing or deleting records you control. Signing out ends access.</p>
      <label>Server URL <input readOnly value={endpoint} onFocus={event => event.target.select()} /></label>
      {issued ? <div className="mcp-secret">
        <label>Bearer token for {issued.grant.name}<input readOnly type="password" autoComplete="off" value={issued.token} onFocus={event => event.target.select()} /></label>
        <p>Copy this token into your MCP client now. You won’t be able to retrieve it later.</p>
        <div><button type="button" className="ghost-button" onClick={() => void copy(issued.token)}><Copy size={16} /> Copy token</button>
          <button type="button" className="primary-button" onClick={() => { setIssued(undefined); setNotice(""); }}>Done</button></div>
      </div> : <form onSubmit={event => { event.preventDefault(); if (name.trim() && !pending) void create(); }}>
        <label>Agent name<input required maxLength={80} value={name} onChange={event => setName(event.target.value)} placeholder="My game assistant" /></label>
        <label>Expires after<select value={hours} onChange={event => setHours(Number(event.target.value))}>
          <option value="1">1 hour</option><option value="24">1 day</option><option value="168">7 days</option><option value="720">30 days</option>
        </select></label>
        {administration && <label className="mcp-privilege">
          <input type="checkbox" checked={externalAdmin} onChange={event => setExternalAdmin(event.target.checked)} />{adminLabel} for this token
        </label>}
        <button type="submit" className="primary-button" disabled={pending || !name.trim()}>Create token</button>
      </form>}
      <p role="status">{notice}</p>
      {grants.length > 0 && <h3>Active connections</h3>}
      {grants.map(grant => <div className="mcp-grant" key={grant.id}>
        <span>
          <strong>{grant.name}</strong>
          {grant.organizationId && <small>{grant.organizationId === organizationId ? workspaceName : "Workspace " + grant.organizationId}</small>}
          {grant.administration && <small>Includes {grant.administration} administration</small>}
          <small>Expires {new Date(grant.expiresAt).toLocaleString()}</small>
        </span>
        <button type="button" className="ghost-button" aria-label={"Revoke " + grant.name} disabled={pending} onClick={() => void revoke(grant)}><Unplug size={15} /> Revoke</button>
      </div>)}
    </>}
  </details>;
}
