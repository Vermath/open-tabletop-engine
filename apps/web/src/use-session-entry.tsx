import { Check, ChevronLeft, ChevronRight, Dices, KeyRound, LockKeyhole, Mail, Map as MapIcon, Send, Shield, UserPlus, Users } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { acceptInviteSession, ApiError, bootstrapOwnerSession, confirmPasswordResetSession, consumeSsoRedirect, getSessionToken, loadBootstrapStatus, loadOidcConfig, loginPasswordSession, registerSession, requestPasswordReset, startOidcLogin } from "./api.js";
import { seededDemoLoginErrorMessage, seededDemoUnavailableMessage } from "./blank-canvas-demo.js";
import { type InspectorTab } from "./workspace-navigation.js";
import { errorMessage } from "./sheet-format.js";
import { InvitePreview } from "./invite-preview.js";
import { clearJoinUrl, clearResetUrl, initialInviteToken, initialResetMode, initialResetToken, mfaCredential } from "./startup-state.js";
import { isSessionAuthError } from "./ai-agent-event-utils.js";
import { type WorkspaceMode } from "./workspace-types.js";
import { baseUrl as apiBase } from "./api.js";
import { tableMount } from "./table-path.js";
import type { SessionCredentials } from "./use-session-credentials.js";
import type { RefreshWorkspace, SelectWorkspace, WorkspaceRequests } from "./use-workspace-requests.js";

function apiOfflineStatus(detail?: unknown): string {
  if (import.meta.env.PROD) {
    if (window.otteDesktop) return "Table unavailable. Restart the desktop host and try again.";
    if (tableMount) return "Table unavailable. Check your connection and ask the host whether the table is still shared.";
    return "Table unavailable. Check your connection and try again. If the problem continues, ask the host to check the server.";
  }
  const message = (typeof detail === "string" ? detail : detail instanceof Error ? detail.message : detail == null ? "" : String(detail)).trim();
  const suffix = message ? `: ${message}` : "";
  return `API offline at ${apiBase || "http://127.0.0.1:4000"}${suffix}. Start it with pnpm --filter @open-tabletop/api dev.`;
}

interface SessionEntryOptions {
  credentials: Pick<SessionCredentials, "sessionCredentialCommitQueueRef" | "commitDeferredCredential" | "syncSessionTransportState">;
  requests: Pick<WorkspaceRequests, "beginAppendMutation" | "completeAppendMutation">;
  campaignId: string;
  sceneId: string;
  newCampaignSystemId: string;
  blankCanvasDemoOpen: boolean;
  setStatus(text: string): void;
  setSnapshotReady(ready: boolean): void;
  refresh: RefreshWorkspace;
  selectWorkspaceContext: SelectWorkspace;
  resetWorkspaceNavigation(mode?: WorkspaceMode, nextTab?: InspectorTab): void;
  requireInteractiveSignIn(message: string): void;
}

interface DemoActions {
  startBlankCanvasDemo(): void;
  startDemoGmSession(): Promise<void>;
}

/** The entry screen and the People drawer share one cancellable invite attempt. */
export function useSessionEntry(options: SessionEntryOptions) {
  const {
    credentials, requests, campaignId, sceneId, newCampaignSystemId, blankCanvasDemoOpen,
    setStatus, setSnapshotReady, refresh, selectWorkspaceContext, resetWorkspaceNavigation, requireInteractiveSignIn
  } = options;
  const { sessionCredentialCommitQueueRef, commitDeferredCredential, syncSessionTransportState } = credentials;
  const { beginAppendMutation, completeAppendMutation } = requests;
  const inviteAcceptAbortRef = useRef<AbortController | null>(null);
  const inviteAcceptSequenceRef = useRef(0);
  const inviteAcceptBusyRef = useRef(false);
  const [joinToken, setJoinToken] = useState(initialInviteToken);
  const [joinFormOpen, setJoinFormOpen] = useState(() => Boolean(initialInviteToken()));
  const [joinEmail, setJoinEmail] = useState("");
  const [joinName, setJoinName] = useState("");
  const [joinPassword, setJoinPassword] = useState("");
  const [joinMfaCode, setJoinMfaCode] = useState("");
  const [joinMfaRequired, setJoinMfaRequired] = useState(false);
  const [isAcceptingInvite, setIsAcceptingInvite] = useState(false);
  const [ssoEnabled, setSsoEnabled] = useState(false);
  const [authRequired, setAuthRequired] = useState(false);
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [publicRegistration, setPublicRegistration] = useState(true);
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [loginMfaCode, setLoginMfaCode] = useState("");
  const [registerEmail, setRegisterEmail] = useState("");
  const [registerName, setRegisterName] = useState("");
  const [registerPassword, setRegisterPassword] = useState("");
  const [authStatus, setAuthStatus] = useState("Sign in required");
  const [resetMode, setResetMode] = useState(initialResetMode());
  const [resetEmail, setResetEmail] = useState("");
  const [resetToken, setResetToken] = useState(initialResetToken());
  const [resetPassword, setResetPassword] = useState("");
  const [resetPasswordConfirm, setResetPasswordConfirm] = useState("");
  const [resetStatus, setResetStatus] = useState("Ready");
  const [bootstrapRequired, setBootstrapRequired] = useState(false);
  const [bootstrapEmail, setBootstrapEmail] = useState("");
  const [bootstrapName, setBootstrapName] = useState("");
  const [bootstrapPassword, setBootstrapPassword] = useState("");
  const [bootstrapCampaignName, setBootstrapCampaignName] = useState("First Campaign");
  const [bootstrapStatus, setBootstrapStatus] = useState("Checking setup");

  function cancelInviteAcceptance() {
    inviteAcceptSequenceRef.current += 1;
    inviteAcceptAbortRef.current?.abort();
    inviteAcceptAbortRef.current = null;
    inviteAcceptBusyRef.current = false;
    setIsAcceptingInvite(false);
  }

  useEffect(() => () => { inviteAcceptAbortRef.current?.abort(); }, []);

  useEffect(() => {
    if (blankCanvasDemoOpen || resetMode) return;
    let cancelled = false;
    loadBootstrapStatus()
      .then(async (bootstrap) => {
        if (cancelled) return;
        setBootstrapRequired(bootstrap.required);
        setPublicRegistration(bootstrap.publicRegistration);
        if (bootstrap.required) {
          setStatus("Owner setup required");
          setBootstrapStatus("Create the first owner account");
          return;
        }
        loadOidcConfig()
          .then((config) => setSsoEnabled(config.enabled))
          .catch(() => setSsoEnabled(false));
        const ssoUserId = await consumeSsoRedirect();
        if (cancelled) return;
        if (ssoUserId) {
          selectWorkspaceContext(campaignId, sceneId, ssoUserId);
          syncSessionTransportState();
        }
        if (!ssoUserId && !getSessionToken()) {
          setAuthRequired(true);
          setStatus("Sign in required");
          setAuthStatus(bootstrap.publicRegistration ? "" : "Sign in or use an invite link to join the beta");
          return;
        }
        refresh().catch((error) => {
          if (cancelled) return;
          const message = errorMessage(error);
          if (isSessionAuthError(error)) {
            requireInteractiveSignIn(bootstrap.publicRegistration ? "Session expired - sign in again to continue." : "Session expired - use an invite link or sign in to continue.");
            return;
          }
          setStatus(apiOfflineStatus(message));
        });
      })
      .catch((error) => {
        if (!cancelled) setStatus(apiOfflineStatus(error));
      });
    return () => {
      cancelled = true;
    };
  }, [blankCanvasDemoOpen, resetMode]);

  useEffect(() => {
    if (!publicRegistration && authMode === "register") setAuthMode("login");
  }, [authMode, publicRegistration]);

  async function submitLogin() {
    cancelInviteAcceptance();
    const credentialTicket = sessionCredentialCommitQueueRef.current.begin();
    const login = await loginPasswordSession({
      email: loginEmail.trim(),
      password: loginPassword,
      ...mfaCredential(loginMfaCode)
    }, { persist: false });
    const committed = await commitDeferredCredential(login, credentialTicket, () => true, () => {
      resetWorkspaceNavigation();
      selectWorkspaceContext(campaignId, sceneId, login.user.id);
      setAuthRequired(false);
      setLoginPassword("");
      setLoginMfaCode("");
      setAuthStatus("Signed in");
      setSnapshotReady(false);
      setStatus("Signed in");
    });
    if (!committed) return;
    try {
      await refresh();
    } catch (error) {
      setStatus(`Campaign load failed: ${errorMessage(error)}`);
      throw error;
    }
  }

  async function submitRegister() {
    cancelInviteAcceptance();
    const credentialTicket = sessionCredentialCommitQueueRef.current.begin();
    const login = await registerSession({
      email: registerEmail.trim(),
      displayName: registerName.trim(),
      password: registerPassword
    }, { persist: false });
    const committed = await commitDeferredCredential(login, credentialTicket, () => true, () => {
      resetWorkspaceNavigation();
      selectWorkspaceContext(campaignId, sceneId, login.user.id);
      setAuthRequired(false);
      setRegisterPassword("");
      setAuthStatus("Account created");
      setSnapshotReady(false);
      setStatus("Account created");
    });
    if (!committed) return;
    try {
      await refresh();
    } catch (error) {
      setStatus(`Campaign load failed: ${errorMessage(error)}`);
      throw error;
    }
  }

  async function startSso() {
    const login = await startOidcLogin();
    window.location.href = login.authorizationUrl;
  }

  async function submitResetRequest() {
    await requestPasswordReset(resetEmail.trim());
    setResetStatus("Reset email queued");
  }

  async function submitResetConfirm() {
    if (resetPassword !== resetPasswordConfirm) {
      setResetStatus("Passwords do not match");
      return;
    }
    const credentialTicket = sessionCredentialCommitQueueRef.current.begin();
    const login = await confirmPasswordResetSession({
      token: resetToken.trim(),
      password: resetPassword
    }, { persist: false });
    const committed = await commitDeferredCredential(login, credentialTicket, () => true, () => {
      resetWorkspaceNavigation();
      selectWorkspaceContext(campaignId, sceneId, login.user.id);
      setResetToken("");
      setResetPassword("");
      setResetPasswordConfirm("");
      setResetMode(false);
      setAuthRequired(false);
      clearResetUrl();
      setSnapshotReady(false);
      setStatus("Password reset complete");
    });
    if (!committed) return;
    await refresh();
  }

  async function submitBootstrapOwner() {
    const credentialTicket = sessionCredentialCommitQueueRef.current.begin();
    const login = await bootstrapOwnerSession({
      email: bootstrapEmail.trim(),
      displayName: bootstrapName.trim(),
      password: bootstrapPassword,
      campaignName: bootstrapCampaignName.trim(),
      defaultSystemId: newCampaignSystemId
    }, { persist: false });
    const committed = await commitDeferredCredential(login, credentialTicket, () => true, () => {
      resetWorkspaceNavigation("prep", "content");
      selectWorkspaceContext(login.campaign.id, login.scene.id, login.user.id);
      setBootstrapPassword("");
      setBootstrapRequired(false);
      setAuthRequired(false);
      setSnapshotReady(false);
      setBootstrapStatus("Owner account ready");
      setStatus("Owner setup complete");
    });
    if (!committed) return;
    await refresh(login.campaign.id, login.scene.id);
  }

  async function acceptInvite() {
    if (inviteAcceptBusyRef.current) return;
    cancelInviteAcceptance();
    const requestSequence = inviteAcceptSequenceRef.current;
    const credentialTicket = sessionCredentialCommitQueueRef.current.begin();
    const controller = new AbortController();
    inviteAcceptAbortRef.current = controller;
    inviteAcceptBusyRef.current = true;
    setIsAcceptingInvite(true);
    try {
      let result: Awaited<ReturnType<typeof acceptInviteSession>>;
      try {
        const payload = {
          token: joinToken.trim(),
          email: joinEmail.trim(),
          displayName: joinName.trim() || undefined,
          password: joinPassword,
          ...mfaCredential(joinMfaCode)
        };
        const scope = "campaign-invite:accept";
        const attempt = beginAppendMutation(scope, payload);
        result = await acceptInviteSession(payload, { persist: false, signal: controller.signal, idempotencyKey: attempt.idempotencyKey });
        completeAppendMutation(scope, attempt);
      } catch (error) {
        if (controller.signal.aborted || requestSequence !== inviteAcceptSequenceRef.current) return;
        const body = error instanceof ApiError && typeof error.body === "object" && error.body !== null ? error.body as { mfaRequired?: unknown } : undefined;
        if (body?.mfaRequired === true) {
          setJoinMfaRequired(true);
          setAuthStatus("Enter your MFA or recovery code to accept this invite");
          setStatus("Enter your MFA or recovery code to accept this invite");
          return;
        }
        throw error;
      }
      if (requestSequence !== inviteAcceptSequenceRef.current) return;
      const committed = await commitDeferredCredential(result, credentialTicket, () => !controller.signal.aborted && requestSequence === inviteAcceptSequenceRef.current, () => {
        resetWorkspaceNavigation();
        selectWorkspaceContext(result.campaign.id, "", result.user.id);
        setAuthRequired(false);
        setJoinToken("");
        setJoinFormOpen(false);
        setJoinEmail("");
        setJoinName("");
        setJoinPassword("");
        setJoinMfaCode("");
        setJoinMfaRequired(false);
        clearJoinUrl();
        setSnapshotReady(false);
        setStatus("Invite accepted");
      });
      if (!committed) return;
      await refresh(result.campaign.id, "");
    } finally {
      if (inviteAcceptAbortRef.current === controller) inviteAcceptAbortRef.current = null;
      if (requestSequence === inviteAcceptSequenceRef.current) {
        inviteAcceptBusyRef.current = false;
        setIsAcceptingInvite(false);
      }
    }
  }

  function renderSessionEntry({ startBlankCanvasDemo, startDemoGmSession }: DemoActions) {
    if (resetMode) {
      return (
        <main className="auth-shell">
          <section className="reset-panel" aria-labelledby="reset-title">
            <div className="reset-mark">
              <LockKeyhole size={22} />
            </div>
            <div>
              <div className="eyebrow">Account</div>
              <h1 id="reset-title">Reset Password</h1>
            </div>
            <form
              className="reset-form"
              onSubmit={(event) => {
                event.preventDefault();
                submitResetRequest().catch((error) => setResetStatus(error instanceof Error ? error.message : String(error)));
              }}
            >
              <label>
                <span>Email</span>
                <input aria-label="Reset email" type="email" autoComplete="email" required value={resetEmail} placeholder="player@example.com" onChange={(event) => setResetEmail(event.target.value)} />
              </label>
              <button className="ghost-button wide" type="submit" disabled={!resetEmail.trim()}>
                <Send size={16} /> Send
              </button>
            </form>
            <form
              className="reset-form"
              onSubmit={(event) => {
                event.preventDefault();
                submitResetConfirm().catch((error) => setResetStatus(error instanceof Error ? error.message : String(error)));
              }}
            >
              <label>
                <span>Token</span>
                <input aria-label="Reset token" autoComplete="one-time-code" required value={resetToken} placeholder="opr_..." onChange={(event) => setResetToken(event.target.value)} />
              </label>
              <label>
                <span>New Password</span>
                <input aria-label="New password" type="password" autoComplete="new-password" minLength={8} required value={resetPassword} onChange={(event) => setResetPassword(event.target.value)} />
              </label>
              <label>
                <span>Confirm Password</span>
                <input aria-label="Confirm password" type="password" autoComplete="new-password" minLength={8} required value={resetPasswordConfirm} onChange={(event) => setResetPasswordConfirm(event.target.value)} />
              </label>
              <button className="primary-button wide" type="submit" disabled={!resetToken.trim() || resetPassword.length < 8 || !resetPasswordConfirm}>
                <Check size={16} /> Reset
              </button>
            </form>
            <div className="status reset-status">{resetStatus}</div>
            <button
              className="ghost-button wide"
              type="button"
              onClick={() => {
                setResetMode(false);
                setResetStatus("Ready");
                clearResetUrl();
              }}
            >
              <ChevronLeft size={16} /> Back to sign in
            </button>
          </section>
        </main>
      );
    }

    if (bootstrapRequired) {
      return (
        <main className="auth-shell">
          <section className="reset-panel" aria-labelledby="bootstrap-title">
            <div className="reset-mark">
              <Shield size={22} />
            </div>
            <div>
              <div className="eyebrow">First Run</div>
              <h1 id="bootstrap-title">Create Owner</h1>
            </div>
            <form
              className="reset-form"
              onSubmit={(event) => {
                event.preventDefault();
                submitBootstrapOwner().catch((error) => setBootstrapStatus(error instanceof Error ? error.message : String(error)));
              }}
            >
              <label>
                <span>Email</span>
                <input aria-label="Owner email" type="email" autoComplete="email" required value={bootstrapEmail} placeholder="gm@example.com" onChange={(event) => setBootstrapEmail(event.target.value)} />
              </label>
              <label>
                <span>Name</span>
                <input aria-label="Owner display name" autoComplete="name" required value={bootstrapName} placeholder="Game Master" onChange={(event) => setBootstrapName(event.target.value)} />
              </label>
              <label>
                <span>Password</span>
                <input aria-label="Owner password" type="password" autoComplete="new-password" minLength={8} required value={bootstrapPassword} onChange={(event) => setBootstrapPassword(event.target.value)} />
              </label>
              <label>
                <span>Campaign</span>
                <input aria-label="Initial campaign name" required value={bootstrapCampaignName} onChange={(event) => setBootstrapCampaignName(event.target.value)} />
              </label>
              <button className="primary-button wide" type="submit" disabled={!bootstrapEmail.trim() || !bootstrapName.trim() || bootstrapPassword.length < 8 || !bootstrapCampaignName.trim()}>
                <Check size={16} /> Create
              </button>
            </form>
            <div className="status reset-status">{bootstrapStatus}</div>
          </section>
        </main>
      );
    }

    if (authRequired) {
      return (
        <main className="auth-shell entry-shell">
          <div className="entry-brand">
            <div className="entry-eyebrow"><Dices size={22} aria-hidden="true" /> OpenTabletop</div>
            <h2>Your table, ready to play.</h2>
            <p>Build your world, gather your party, and bring the next session to life.</p>
          </div>
          <section className="reset-panel auth-panel" aria-labelledby="auth-title">
            <div className="reset-mark">
              <KeyRound size={22} />
            </div>
            <div>
              <div className="eyebrow">Account</div>
              <h1 id="auth-title">{joinFormOpen ? "Accept Invite" : authMode === "login" || !publicRegistration ? "Sign In" : "Register"}</h1>
            </div>
            {!joinFormOpen && (
              <button className="ghost-button wide invite-entry-toggle" type="button" onClick={() => setJoinFormOpen(true)}>
                <UserPlus size={16} /> Have an invite token?
              </button>
            )}
            {joinFormOpen && (
              <form
                className="reset-form invite-accept-form"
                aria-busy={isAcceptingInvite}
                onSubmit={(event) => {
                  event.preventDefault();
                  acceptInvite().catch((error) => setAuthStatus(error instanceof Error ? error.message : String(error)));
                }}
              >
                <InvitePreview token={joinToken} />
                <label>
                  <span>Invite Token</span>
                  <input aria-label="Public invite token" value={joinToken} placeholder="oti_..." disabled={isAcceptingInvite} onChange={(event) => setJoinToken(event.target.value)} />
                </label>
                <label>
                  <span>Email</span>
                  <input aria-label="Join email" type="email" autoComplete="email" required value={joinEmail} placeholder="player@example.com" disabled={isAcceptingInvite} onChange={(event) => setJoinEmail(event.target.value)} />
                </label>
                <label>
                  <span>Name <small>(new accounts)</small></span>
                  <input aria-label="Display name" autoComplete="name" value={joinName} placeholder="Defaults to your email name" disabled={isAcceptingInvite} onChange={(event) => setJoinName(event.target.value)} />
                </label>
                <label>
                  <span>Password</span>
                  <input aria-label="Join password" type="password" autoComplete="current-password" minLength={8} required value={joinPassword} placeholder="Existing or new password" disabled={isAcceptingInvite} onChange={(event) => setJoinPassword(event.target.value)} />
                </label>
                {(joinMfaRequired || joinMfaCode) && (
                  <label>
                    <span>MFA or Recovery Code</span>
                    <input aria-label="Invite MFA code or recovery code" autoComplete="one-time-code" value={joinMfaCode} placeholder="6-digit code or recovery code" disabled={isAcceptingInvite} onChange={(event) => setJoinMfaCode(event.target.value)} />
                  </label>
                )}
                <button className="primary-button wide" type="submit" disabled={isAcceptingInvite || !joinToken.trim() || !joinEmail.trim() || joinPassword.length < 8 || (joinMfaRequired && !joinMfaCode.trim())}>
                  <UserPlus size={16} /> {isAcceptingInvite ? "Accepting Invite..." : "Accept Invite"}
                </button>
                <button className="ghost-button wide" type="button" onClick={() => { cancelInviteAcceptance(); setJoinFormOpen(false); setJoinMfaRequired(false); setJoinMfaCode(""); }}>
                  <ChevronLeft size={16} /> Use sign in instead
                </button>
              </form>
            )}
            {!joinFormOpen && (
              <>
            <div className="auth-mode-tabs" role="group" aria-label="Account mode">
              <button className={authMode === "login" ? "tab active" : "tab"} type="button" aria-pressed={authMode === "login"} onClick={() => setAuthMode("login")}>
                <KeyRound size={15} /> Login
              </button>
              {publicRegistration && (
                <button className={authMode === "register" ? "tab active" : "tab"} type="button" aria-pressed={authMode === "register"} onClick={() => setAuthMode("register")}>
                  <UserPlus size={15} /> Register
                </button>
              )}
            </div>
            {authMode === "login" || !publicRegistration ? (
              <form
                className="reset-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  submitLogin().catch((error) => setAuthStatus(error instanceof Error ? error.message : String(error)));
                }}
              >
                <label>
                  <span>Email</span>
                  <input aria-label="Login email" type="email" autoComplete="email" required value={loginEmail} placeholder="player@example.com" onChange={(event) => setLoginEmail(event.target.value)} />
                </label>
                <label>
                  <span>Password</span>
                  <input aria-label="Login password" type="password" autoComplete="current-password" required value={loginPassword} onChange={(event) => setLoginPassword(event.target.value)} />
                </label>
                {(Boolean(loginMfaCode) || /mfa/i.test(authStatus)) && (
                  <label>
                    <span>MFA or Recovery Code</span>
                    <input aria-label="Login MFA code or recovery code" autoComplete="one-time-code" value={loginMfaCode} placeholder="6-digit code or recovery code" onChange={(event) => setLoginMfaCode(event.target.value)} />
                  </label>
                )}
                <button className="primary-button wide" type="submit" disabled={!loginEmail.trim() || !loginPassword}>
                  <KeyRound size={16} /> Login
                </button>
              </form>
            ) : (
              <form
                className="reset-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  submitRegister().catch((error) => setAuthStatus(error instanceof Error ? error.message : String(error)));
                }}
              >
                <label>
                  <span>Email</span>
                  <input aria-label="Register email" type="email" autoComplete="email" required value={registerEmail} placeholder="player@example.com" onChange={(event) => setRegisterEmail(event.target.value)} />
                </label>
                <label>
                  <span>Name</span>
                  <input aria-label="Register display name" autoComplete="name" required value={registerName} placeholder="Display name" onChange={(event) => setRegisterName(event.target.value)} />
                </label>
                <label>
                  <span>Password</span>
                  <input aria-label="Register password" type="password" autoComplete="new-password" minLength={8} required value={registerPassword} onChange={(event) => setRegisterPassword(event.target.value)} />
                </label>
                <button className="primary-button wide" type="submit" disabled={!registerEmail.trim() || !registerName.trim() || registerPassword.length < 8}>
                  <UserPlus size={16} /> Register
                </button>
              </form>
            )}
            <div className="auth-actions">
              <div className="auth-actions-heading">Explore without setup</div>
              {import.meta.env.DEV && (
                <button className="ghost-button wide" type="button" hidden={authStatus === seededDemoUnavailableMessage} onClick={() => startDemoGmSession().catch((error) => setAuthStatus(seededDemoLoginErrorMessage(error)))}>
                  <Users size={16} /> Explore demo
                </button>
              )}
              <button className="ghost-button wide" type="button" onClick={startBlankCanvasDemo}>
                <MapIcon size={16} /> Try Blank Canvas
              </button>
              <div className="auth-actions-heading">Account help</div>
              {ssoEnabled && (
                <button className="ghost-button wide" type="button" onClick={() => startSso().catch((error) => setAuthStatus(error instanceof Error ? error.message : String(error)))}>
                  <Shield size={16} /> SSO
                </button>
              )}
              <button
                className="ghost-button wide"
                type="button"
                onClick={() => {
                  setResetMode(true);
                  setResetStatus("Ready");
                }}
              >
                <Mail size={16} /> Forgot password?
              </button>
            </div>
              </>
            )}
            {authStatus && <div className="status reset-status">{authStatus}</div>}
          </section>
        </main>
      );
    }

    return null;
  }

  function renderJoinDrawer(reportError: (error: unknown) => void) {
    return (
        <details className="account-box create-drawer">
          <summary><UserPlus size={15} /> Join with an invite token</summary>
        <form
          className="create-drawer-form"
          aria-busy={isAcceptingInvite}
          onSubmit={(event) => {
            event.preventDefault();
            acceptInvite().catch((error) => reportError(error));
          }}
        >
          <div className="section-title">Join</div>
          <input aria-label="Invite token" value={joinToken} placeholder="oti_..." disabled={isAcceptingInvite} onChange={(event) => setJoinToken(event.target.value)} />
          <input aria-label="Join email" type="email" autoComplete="email" value={joinEmail} placeholder="player@example.com" disabled={isAcceptingInvite} onChange={(event) => setJoinEmail(event.target.value)} />
          <input aria-label="Display name" autoComplete="name" value={joinName} placeholder="Name for new accounts (optional)" disabled={isAcceptingInvite} onChange={(event) => setJoinName(event.target.value)} />
          <input aria-label="Password" type="password" autoComplete="current-password" minLength={8} value={joinPassword} placeholder="Existing or new password" disabled={isAcceptingInvite} onChange={(event) => setJoinPassword(event.target.value)} />
          {(joinMfaRequired || joinMfaCode) && (
            <input aria-label="Invite MFA code or recovery code" autoComplete="one-time-code" value={joinMfaCode} placeholder="6-digit code or recovery code" disabled={isAcceptingInvite} onChange={(event) => setJoinMfaCode(event.target.value)} />
          )}
          <button className="ghost-button wide" type="submit" disabled={isAcceptingInvite || !joinToken.trim() || !joinEmail.trim() || joinPassword.length < 8 || (joinMfaRequired && !joinMfaCode.trim())}>
            <ChevronRight size={16} /> {isAcceptingInvite ? "Joining..." : "Join"}
          </button>
        </form>
        </details>
    );
  }

  return {
    authRequired, setAuthRequired, setAuthMode, setAuthStatus, setBootstrapRequired, publicRegistration,
    ssoEnabled, startSso, cancelInviteAcceptance, renderSessionEntry, renderJoinDrawer
  };
}
