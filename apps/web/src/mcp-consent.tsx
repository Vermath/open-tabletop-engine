import type { McpConsentPreview, McpConsentRequest } from "@open-tabletop/api-contracts";
import { Cable } from "lucide-react";
import { useEffect, useState } from "react";
import { ApiError, apiPost } from "./api.js";
import "./mcp-consent.css";

const path = "/api/v1/auth/mcp/authorize";
const invalid = "This connection request is invalid or expired. Start again from the MCP client.";

function readRequest() {
  if (!window.isSecureContext || window.top !== window) return;
  const query = new URLSearchParams(window.location.search);
  if (Array.from(query.keys()).some(key => query.getAll(key).length !== 1)) return;
  const fields = ["response_type", "client_id", "redirect_uri", "code_challenge", "code_challenge_method", "state", "resource", "scope"];
  return Object.fromEntries([...query].filter(([key]) => fields.includes(key)));
}

export function McpConsent({ signIn }: { signIn(): void }) {
  const [parameters] = useState(readRequest);
  const [preview, setPreview] = useState<McpConsentPreview>();
  const [administration, setAdministration] = useState(false);
  const [hours, setHours] = useState(24);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!parameters) { setError(invalid); return; }
    const controller = new AbortController();
    const { signal } = controller;
    void apiPost<McpConsentPreview>(path, { parameters, decision: "preview" } satisfies McpConsentRequest, { signal })
      .then(info => { if (!signal.aborted) setPreview(info); })
      .catch(err => {
        if (signal.aborted) return;
        if (err instanceof ApiError && err.status === 401) signIn();
        else setError(invalid);
      });
    return () => controller.abort();
  }, [parameters, signIn]);

  async function decide(decision: "approve" | "deny") {
    if (!parameters || !preview || pending) return;
    setPending(true);
    try {
      const { redirect } = await apiPost<{ redirect: string }>(path, {
        decision, parameters, expectedSessionId: preview.sessionId, expectedOrganizationId: preview.organizationId,
        lifetimeHours: hours, administration: administration ? preview.administration : undefined,
      } satisfies McpConsentRequest);
      const destination = new URL(redirect);
      const callback = new URL(preview.redirectUri);
      if (destination.origin !== callback.origin || destination.pathname !== callback.pathname) throw new Error("Changed callback");
      window.location.replace(destination.href);
    } catch {
      setError("The connection could not be completed. Check the account and available connections before starting again.");
      setPending(false);
    }
  }

  return <main className="auth-shell">
    <section className="reset-panel mcp-consent" aria-labelledby="mcp-title">
      <div className="reset-heading">
        <div className="reset-mark" aria-hidden="true"><Cable size={22} /></div>
        <div><div className="eyebrow">Open Tabletop Engine</div><h1 id="mcp-title">Connect an agent</h1></div>
      </div>
      {error ? <>
        <p role="alert">{error}</p><a className="ghost-button" href="/">Return to the table</a>
      </> : !preview ? <p role="status">Checking the connection request…</p> : <>
        <div className="account-summary">
          <strong>{preview.clientName}</strong>
          <span>Requested callback</span><code dir="ltr">{preview.redirectUri}</code>
        </div>
        <p>This client can act as <strong>{preview.userName}</strong> across all your campaigns in <strong>{preview.organizationName || "this workspace"}</strong>. It can read private information you can see and change or delete records you control.</p>
        <p>Only allow access if you started this request and trust the client and callback.</p>
        <label>Expires after
          <select value={hours} disabled={pending} onChange={event => setHours(Number(event.target.value))}>
            <option value="1">1 hour</option><option value="24">1 day</option><option value="168">7 days</option><option value="720">30 days</option>
          </select>
        </label>
        {preview.administration && <label className="mcp-privilege">
          <input type="checkbox" checked={administration} disabled={pending} onChange={event => setAdministration(event.target.checked)} />
          {preview.administration === "server" ? "Include workspace and server administration" : "Include workspace administration"}
        </label>}
        <p className="status">Access ends when you sign out or your session expires on {new Date(preview.sessionExpiresAt).toLocaleString()}. You can revoke it in Account under Agent connections.</p>
        <div className="mcp-decisions">
          <button type="button" className="ghost-button" disabled={pending} onClick={() => void decide("deny")}>Deny</button>
          <button type="button" className="primary-button" disabled={pending} onClick={() => void decide("approve")}>Allow access</button>
        </div>
      </>}
    </section>
  </main>;
}
