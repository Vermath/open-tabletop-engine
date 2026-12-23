import { Check, ChevronLeft, ChevronRight, KeyRound, LockKeyhole, Mail, Map as MapIcon, Send, Shield, UserPlus, Users } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { acceptInviteSession, ApiError, bootstrapOwnerSession, confirmPasswordResetSession, consumeSsoRedirect, getSessionToken, loadBootstrapStatus, loadOidcConfig, loginSession, loginPasswordSession, registerSession, requestPasswordReset, startOidcLogin } from "./api.js";
import { seededDemoLoginErrorMessage, seededDemoUnavailableMessage } from "./seeded-demo-access.js";
import { InvitePreview, useInvitePreview } from "./invite-preview.js";
import { VaultInvitation } from "./vault-invitation.js";
import { clearJoinUrl, clearResetUrl, initialInviteToken, initialResetMode, initialResetToken, mfaCredential } from "./startup-state.js";
import { baseUrl as apiBase } from "./api.js";
import { tableMount } from "./table-path.js";
import { TemporaryNotebookWarning, temporaryNotebookWarningId } from "./notebook-session-warning.js";
import { useSessionCredentials } from "./use-session-credentials.js";
import { useAppendMutations } from "./use-append-mutations.js";
import { defaultCampaignSetupDraft } from "./campaign-setup-state.js";
import { t } from "./i18n.js";
import { LanguagePicker } from "./language-picker.js";

export function apiOfflineStatus(detail?: unknown): string {
  if (import.meta.env.PROD) {
    if (window.otteDesktop) return "Table unavailable. Restart the desktop host and try again.";
    if (tableMount) return "Table unavailable. Check your connection and ask the host whether the table is still shared.";
    return "Table unavailable. Check your connection and try again. If the problem continues, ask the host to check the server.";
  }
  const message = (typeof detail === "string" ? detail : detail instanceof Error ? detail.message : detail == null ? "" : String(detail)).trim();
  const suffix = message ? `: ${message}` : "";
  return `API offline at ${apiBase || "http://127.0.0.1:4000"}${suffix}. Start it with pnpm --filter @open-tabletop/api dev.`;
}

export interface SessionLaunch {
  kind: "restore" | "login" | "register" | "reset" | "bootstrap" | "invite" | "demo" | "blank" | "vault";
  campaignId?: string;
  sceneId?: string;
}

/** The entry screen and the People drawer share one cancellable invite attempt.
 * Only a committed credential (or an explicit local demo) can launch the workspace. */
export function useSessionEntry() {
  const [launch, setLaunch] = useState<SessionLaunch>();
  const [localRun, setLocalRun] = useState(0);
  const [status, setStatus] = useState("Loading campaign");
  const credentials = useSessionCredentials();
  const { sessionCredentialCommitQueueRef, commitDeferredCredential, syncSessionTransportState } = credentials;
  const { beginAppendMutation, completeAppendMutation } = useAppendMutations();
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
  const invitation = useInvitePreview(authRequired && joinFormOpen && !resetMode && !bootstrapRequired ? joinToken : "");

  function cancelInviteAcceptance() {
    inviteAcceptSequenceRef.current += 1;
    inviteAcceptAbortRef.current?.abort();
    inviteAcceptAbortRef.current = null;
    inviteAcceptBusyRef.current = false;
    setIsAcceptingInvite(false);
  }

  useEffect(() => () => { inviteAcceptAbortRef.current?.abort(); }, []);

  useEffect(() => {
    if (launch || resetMode) return;
    let cancelled = false;
    loadBootstrapStatus()
      .then(async (bootstrap) => {
        if (cancelled) return;
        setBootstrapRequired(bootstrap.required);
        setPublicRegistration(bootstrap.publicRegistration);
        if (bootstrap.required) {
          setStatus(t("Owner setup required"));
          setBootstrapStatus(t("Create the first owner account"));
          return;
        }
        loadOidcConfig()
          .then((config) => setSsoEnabled(config.enabled))
          .catch(() => setSsoEnabled(false));
        const ssoUserId = await consumeSsoRedirect();
        if (cancelled) return;
        if (ssoUserId) syncSessionTransportState();
        if (!ssoUserId && !getSessionToken()) {
          setAuthRequired(true);
          setStatus(t("Sign in required"));
          setAuthStatus(bootstrap.publicRegistration ? "" : t("Sign in or use an invite link to join the beta"));
          return;
        }
        setLaunch({ kind: "restore" });
      })
      .catch((error) => {
        if (!cancelled) setStatus(apiOfflineStatus(error));
      });
    return () => {
      cancelled = true;
    };
  }, [launch, resetMode]);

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
    await commitDeferredCredential(login, credentialTicket, () => true, () => {
      setLaunch({ kind: "login" });
      setAuthRequired(false);
      setLoginPassword("");
      setLoginMfaCode("");
      setAuthStatus(t("Signed in"));
      setStatus(t("Signed in"));
    });
  }

  async function submitRegister() {
    cancelInviteAcceptance();
    const credentialTicket = sessionCredentialCommitQueueRef.current.begin();
    const login = await registerSession({
      email: registerEmail.trim(),
      displayName: registerName.trim(),
      password: registerPassword
    }, { persist: false });
    await commitDeferredCredential(login, credentialTicket, () => true, () => {
      setLaunch({ kind: "register" });
      setAuthRequired(false);
      setRegisterPassword("");
      setAuthStatus(t("Account created"));
      setStatus(t("Account created"));
    });
  }

  async function startSso() {
    const login = await startOidcLogin();
    window.location.href = login.authorizationUrl;
  }

  async function submitResetRequest() {
    await requestPasswordReset(resetEmail.trim());
    setResetStatus(t("If that email has an account, a reset link is on its way. If nothing arrives, this server may not send email. Ask whoever runs it."));
  }

  async function submitResetConfirm() {
    if (resetPassword !== resetPasswordConfirm) {
      setResetStatus(t("Passwords do not match"));
      return;
    }
    const credentialTicket = sessionCredentialCommitQueueRef.current.begin();
    const login = await confirmPasswordResetSession({
      token: resetToken.trim(),
      password: resetPassword
    }, { persist: false });
    await commitDeferredCredential(login, credentialTicket, () => true, () => {
      setLaunch({ kind: "reset" });
      setResetToken("");
      setResetPassword("");
      setResetPasswordConfirm("");
      setResetMode(false);
      setAuthRequired(false);
      clearResetUrl();
      setStatus(t("Password reset complete"));
    });
  }

  async function submitBootstrapOwner() {
    const credentialTicket = sessionCredentialCommitQueueRef.current.begin();
    const login = await bootstrapOwnerSession({
      email: bootstrapEmail.trim(),
      displayName: bootstrapName.trim(),
      password: bootstrapPassword,
      campaignName: bootstrapCampaignName.trim(),
      defaultSystemId: defaultCampaignSetupDraft().systemId
    }, { persist: false });
    await commitDeferredCredential(login, credentialTicket, () => true, () => {
      setLaunch({ kind: "bootstrap", campaignId: login.campaign.id, sceneId: login.scene.id });
      setBootstrapPassword("");
      setBootstrapRequired(false);
      setAuthRequired(false);
      setBootstrapStatus(t("Owner account ready"));
      setStatus(t("Owner setup complete"));
    });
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
        result = await acceptInviteSession(payload, {
          persist: false,
          signal: controller.signal,
          idempotencyKey: attempt.idempotencyKey,
          expectedUpdatedAt: invitation.current?.preview?.expectedUpdatedAt
        });
        completeAppendMutation(scope, attempt);
      } catch (error) {
        if (controller.signal.aborted || requestSequence !== inviteAcceptSequenceRef.current) return;
        if (error instanceof ApiError && [403, 404, 409, 410, 412].includes(error.status)) invitation.refresh();
        const body = error instanceof ApiError && typeof error.body === "object" && error.body !== null ? error.body as { mfaRequired?: unknown } : undefined;
        if (body?.mfaRequired === true) {
          setJoinMfaRequired(true);
          setAuthStatus(t("Enter your MFA or recovery code to accept this invite"));
          setStatus(t("Enter your MFA or recovery code to accept this invite"));
          return;
        }
        throw error;
      }
      if (requestSequence !== inviteAcceptSequenceRef.current) return;
      await commitDeferredCredential(result, credentialTicket, () => !controller.signal.aborted && requestSequence === inviteAcceptSequenceRef.current, () => {
        setLaunch({ kind: "invite", campaignId: result.campaign.id, sceneId: "" });
        setAuthRequired(false);
        setJoinToken("");
        setJoinFormOpen(false);
        setJoinEmail("");
        setJoinName("");
        setJoinPassword("");
        setJoinMfaCode("");
        setJoinMfaRequired(false);
        clearJoinUrl();
        setStatus(t("Invite accepted"));
      });
    } finally {
      if (inviteAcceptAbortRef.current === controller) inviteAcceptAbortRef.current = null;
      if (requestSequence === inviteAcceptSequenceRef.current) {
        inviteAcceptBusyRef.current = false;
        setIsAcceptingInvite(false);
      }
    }
  }

  async function startDemoSession(seat: "gm" | "player" = "gm") {
    cancelInviteAcceptance();
    const credentialTicket = sessionCredentialCommitQueueRef.current.begin();
    const login = await loginSession(seat === "gm" ? "usr_demo_gm" : "usr_demo_player", { persist: false });
    await commitDeferredCredential(login, credentialTicket, () => true, () => {
      setAuthRequired(false);
      setAuthStatus(t("Seeded demo signed in"));
      setStatus(t("Seeded demo signed in"));
      setLaunch({ kind: "demo", campaignId: "camp_demo", sceneId: "scn_vault_entry" });
    });
  }

  function startLocalDemo(kind: "blank" | "vault") {
    cancelInviteAcceptance();
    sessionCredentialCommitQueueRef.current.invalidate();
    setAuthRequired(false);
    setLocalRun(run => run + 1);
    setLaunch({ kind });
  }

  function leaveLocalDemo() {
    sessionCredentialCommitQueueRef.current.invalidate();
    syncSessionTransportState();
    setLaunch(undefined);
    setAuthRequired(true);
    setStatus(t("Sign in required"));
    setAuthStatus(publicRegistration ? "" : t("Sign in or use an invite link to join the beta"));
  }

  function renderSessionEntry() {
    if (import.meta.env.MODE === "table-sample" && authRequired && !joinFormOpen && !resetMode) {
      const busy = authStatus === t("Opening the table…");
      function enter(seat: "gm" | "player") {
        setAuthStatus(t("Opening the table…"));
        void startDemoSession(seat).catch(error => setAuthStatus(seededDemoLoginErrorMessage(error)));
      }
      return <main className="auth-shell entry-shell">
        <VaultInvitation onPlay={() => startLocalDemo("vault")} />
        <section className="reset-panel auth-panel" aria-labelledby="sample-title">
          <div className="reset-heading">
            <div className="reset-mark" aria-hidden="true"><Users size={22} /></div>
            <div>
              <div className="eyebrow">{t("Shared demo")}</div>
              <h1 id="sample-title">{t("Choose a seat")}</h1>
            </div>
          </div>
          <div className="account-summary">
            <strong>{t("Explore the Ember Vault together.")}</strong>
            <span>{t("Run the encounter as the GM or play as Valen. Open another browser profile to see both sides at once.")}</span>
          </div>
          <button type="button" className="primary-button wide" disabled={busy} onClick={() => enter("gm")}>
            {t("Run as GM")} <ChevronRight size={17} aria-hidden="true" />
          </button>
          <button type="button" className="ghost-button wide" disabled={busy} onClick={() => enter("player")}>
            {t("Join as player")}
          </button>
          <div className="account-summary">
            <span>{t("Use fictional details. This game resets when the server restarts. Export your personal notes before then to keep them.")}</span>
          </div>
          {authStatus && <div className="status reset-status" role="status">{authStatus}</div>}
        </section>
      </main>;
    }
    if (resetMode) {
      return (
        <main className="auth-shell">
          <section className="reset-panel" aria-labelledby="reset-title">
            <div className="reset-heading">
              <div className="reset-mark" aria-hidden="true"><LockKeyhole size={22} /></div>
              <div>
                <div className="eyebrow">{t("Account")}</div>
                <h1 id="reset-title">{t("Reset Password")}</h1>
              </div>
            </div>
            <form
              className="reset-form"
              onSubmit={(event) => {
                event.preventDefault();
                submitResetRequest().catch((error) => setResetStatus(error instanceof Error ? error.message : String(error)));
              }}
            >
              <label>
                <span>{t("Email")}</span>
                <input aria-label={t("Reset email")} type="email" autoComplete="email" required value={resetEmail} placeholder={t("player@example.com")} onChange={(event) => setResetEmail(event.target.value)} />
              </label>
              <button className="ghost-button wide" type="submit" disabled={!resetEmail.trim()}>
                <Send size={16} /> {t("Send")}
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
                <span>{t("Token")}</span>
                <input aria-label={t("Reset token")} autoComplete="one-time-code" required value={resetToken} placeholder={t("opr_...")} onChange={(event) => setResetToken(event.target.value)} />
              </label>
              <label>
                <span>{t("New Password")}</span>
                <input aria-label={t("New password")} type="password" autoComplete="new-password" minLength={8} required value={resetPassword} onChange={(event) => setResetPassword(event.target.value)} />
              </label>
              <label>
                <span>{t("Confirm Password")}</span>
                <input aria-label={t("Confirm password")} type="password" autoComplete="new-password" minLength={8} required value={resetPasswordConfirm} onChange={(event) => setResetPasswordConfirm(event.target.value)} />
              </label>
              <button className="primary-button wide" type="submit" disabled={!resetToken.trim() || resetPassword.length < 8 || !resetPasswordConfirm}>
                <Check size={16} /> {t("Reset")}
              </button>
            </form>
            <div className="status reset-status" role="status">{resetStatus}</div>
            <button
              className="ghost-button wide"
              type="button"
              onClick={() => {
                setResetMode(false);
                setResetStatus(t("Ready"));
                clearResetUrl();
              }}
            >
              <ChevronLeft size={16} /> {t("Back to sign in")}
            </button>
          </section>
        </main>
      );
    }

    if (bootstrapRequired) {
      return (
        <main className="auth-shell">
          <section className="reset-panel" aria-labelledby="bootstrap-title">
            <div className="reset-heading">
              <div className="reset-mark" aria-hidden="true"><Shield size={22} /></div>
              <div>
                <div className="eyebrow">{t("First Run")}</div>
                <h1 id="bootstrap-title">{t("Create Owner")}</h1>
              </div>
            </div>
            <form
              className="reset-form"
              onSubmit={(event) => {
                event.preventDefault();
                submitBootstrapOwner().catch((error) => setBootstrapStatus(error instanceof Error ? error.message : String(error)));
              }}
            >
              <label>
                <span>{t("Email")}</span>
                <input aria-label={t("Owner email")} type="email" autoComplete="email" required value={bootstrapEmail} placeholder={t("gm@example.com")} onChange={(event) => setBootstrapEmail(event.target.value)} />
              </label>
              <label>
                <span>{t("Name")}</span>
                <input aria-label={t("Owner display name")} autoComplete="name" required value={bootstrapName} placeholder={t("Game Master")} onChange={(event) => setBootstrapName(event.target.value)} />
              </label>
              <label>
                <span>{t("Password")}</span>
                <input aria-label={t("Owner password")} type="password" autoComplete="new-password" minLength={8} required value={bootstrapPassword} onChange={(event) => setBootstrapPassword(event.target.value)} />
              </label>
              <label>
                <span>{t("Campaign")}</span>
                <input aria-label={t("Initial campaign name")} required value={bootstrapCampaignName} onChange={(event) => setBootstrapCampaignName(event.target.value)} />
              </label>
              <button className="primary-button wide" type="submit" disabled={!bootstrapEmail.trim() || !bootstrapName.trim() || bootstrapPassword.length < 8 || !bootstrapCampaignName.trim()}>
                <Check size={16} /> {t("Create")}
              </button>
            </form>
            <div className="status reset-status" role="status">{bootstrapStatus}</div>
          </section>
        </main>
      );
    }

    if (authRequired) {
      return (
        <main className="auth-shell entry-shell">
          <VaultInvitation onPlay={joinFormOpen ? undefined : () => startLocalDemo("vault")} />
          <section className="reset-panel auth-panel" aria-labelledby="auth-title">
            <div className="reset-heading">
              <div className="reset-mark" aria-hidden="true"><KeyRound size={22} /></div>
              <div>
                <div className="eyebrow">{t("Account")}</div>
                <h1 id="auth-title">{joinFormOpen ? t("Accept Invite") : authMode === "login" || !publicRegistration ? t("Sign In") : t("Register")}</h1>
              </div>
            </div>
            {!joinFormOpen && (
              <button className="ghost-button wide invite-entry-toggle" type="button" onClick={() => setJoinFormOpen(true)}>
                <UserPlus size={16} /> {t("Have an invite token?")}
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
                {joinToken.trim() && <InvitePreview current={invitation.current} />}
                <label>
                  <span>{t("Invite Token")}</span>
                  <input aria-label={t("Public invite token")} value={joinToken} placeholder={t("oti_...")} disabled={isAcceptingInvite} onChange={(event) => setJoinToken(event.target.value)} />
                </label>
                <label>
                  <span>{t("Email")}</span>
                  <input aria-label={t("Join email")} type="email" autoComplete="email" required value={joinEmail} placeholder={t("player@example.com")} disabled={isAcceptingInvite} onChange={(event) => setJoinEmail(event.target.value)} />
                </label>
                <label>
                  <span>{t("Name")} <small>{t("(new accounts)")}</small></span>
                  <input aria-label={t("Display name")} autoComplete="name" value={joinName} placeholder={t("Defaults to your email name")} disabled={isAcceptingInvite} onChange={(event) => setJoinName(event.target.value)} />
                </label>
                <label>
                  <span>{t("Password")}</span>
                  <input aria-label={t("Join password")} type="password" autoComplete="current-password" minLength={8} required value={joinPassword} placeholder={t("Existing or new password")} disabled={isAcceptingInvite} onChange={(event) => setJoinPassword(event.target.value)} />
                </label>
                {(joinMfaRequired || joinMfaCode) && (
                  <label>
                    <span>{t("MFA or Recovery Code")}</span>
                    <input aria-label={t("Invite MFA code or recovery code")} autoComplete="one-time-code" value={joinMfaCode} placeholder={t("6-digit code or recovery code")} disabled={isAcceptingInvite} onChange={(event) => setJoinMfaCode(event.target.value)} />
                  </label>
                )}
                <button className="primary-button wide" type="submit" disabled={isAcceptingInvite || !joinToken.trim() || !joinEmail.trim() || joinPassword.length < 8 || (joinMfaRequired && !joinMfaCode.trim())}>
                  <UserPlus size={16} /> {isAcceptingInvite ? t("Accepting Invite...") : t("Accept Invite")}
                </button>
                <button className="ghost-button wide" type="button" onClick={() => { cancelInviteAcceptance(); setJoinFormOpen(false); setJoinMfaRequired(false); setJoinMfaCode(""); }}>
                  <ChevronLeft size={16} /> {t("Use sign in instead")}
                </button>
              </form>
            )}
            {!joinFormOpen && (
              <>
            <div className="auth-mode-tabs" role="group" aria-label={t("Account mode")}>
              <button className={authMode === "login" ? "tab active" : "tab"} type="button" aria-pressed={authMode === "login"} onClick={() => setAuthMode("login")}>
                <KeyRound size={15} /> {t("Login")}
              </button>
              {publicRegistration && (
                <button className={authMode === "register" ? "tab active" : "tab"} type="button" aria-pressed={authMode === "register"} onClick={() => setAuthMode("register")}>
                  <UserPlus size={15} /> {t("Register")}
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
                  <span>{t("Email")}</span>
                  <input aria-label={t("Login email")} type="email" autoComplete="email" required value={loginEmail} placeholder={t("player@example.com")} onChange={(event) => setLoginEmail(event.target.value)} />
                </label>
                <label>
                  <span>{t("Password")}</span>
                  <input aria-label={t("Login password")} type="password" autoComplete="current-password" required value={loginPassword} onChange={(event) => setLoginPassword(event.target.value)} />
                </label>
                {(Boolean(loginMfaCode) || /mfa/i.test(authStatus)) && (
                  <label>
                    <span>{t("MFA or Recovery Code")}</span>
                    <input aria-label={t("Login MFA code or recovery code")} autoComplete="one-time-code" value={loginMfaCode} placeholder={t("6-digit code or recovery code")} onChange={(event) => setLoginMfaCode(event.target.value)} />
                  </label>
                )}
                <button className="primary-button wide" type="submit" disabled={!loginEmail.trim() || !loginPassword}>
                  <KeyRound size={16} /> {t("Login")}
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
                  <span>{t("Email")}</span>
                  <input aria-label={t("Register email")} type="email" autoComplete="email" required value={registerEmail} placeholder={t("player@example.com")} onChange={(event) => setRegisterEmail(event.target.value)} />
                </label>
                <label>
                  <span>{t("Name")}</span>
                  <input aria-label={t("Register display name")} autoComplete="name" required value={registerName} placeholder={t("Display name")} onChange={(event) => setRegisterName(event.target.value)} />
                </label>
                <label>
                  <span>{t("Password")}</span>
                  <input aria-label={t("Register password")} type="password" autoComplete="new-password" minLength={8} required value={registerPassword} onChange={(event) => setRegisterPassword(event.target.value)} />
                </label>
                <button className="primary-button wide" type="submit" disabled={!registerEmail.trim() || !registerName.trim() || registerPassword.length < 8}>
                  <UserPlus size={16} /> {t("Register")}
                </button>
              </form>
            )}
            <LanguagePicker />
            <div className="auth-actions">
              <div className="auth-actions-heading">{t("Explore without setup")}</div>
              {import.meta.env.DEV && (
                <button className="ghost-button wide" type="button" hidden={authStatus === seededDemoUnavailableMessage} onClick={() => startDemoSession().catch((error) => setAuthStatus(seededDemoLoginErrorMessage(error)))}>
                  <Users size={16} /> {t("Explore demo")}
                </button>
              )}
              <button className="ghost-button wide" type="button" onClick={() => startLocalDemo("blank")}>
                <MapIcon size={16} /> {t("Try Blank Canvas")}
              </button>
              <div className="auth-actions-heading">{t("Account help")}</div>
              {ssoEnabled && (
                <button className="ghost-button wide" type="button" onClick={() => startSso().catch((error) => setAuthStatus(error instanceof Error ? error.message : String(error)))}>
                  <Shield size={16} /> {t("SSO")}
                </button>
              )}
              <button
                className="ghost-button wide"
                type="button"
                onClick={() => {
                  setResetMode(true);
                  setResetStatus(t("Ready"));
                }}
              >
                <Mail size={16} /> {t("Forgot password?")}
              </button>
            </div>
              </>
            )}
            {authStatus && <div className="status reset-status" role="status">{authStatus}</div>}
          </section>
        </main>
      );
    }

    return null;
  }

  function renderJoinDrawer(reportError: (error: unknown) => void, temporaryNotebook: boolean) {
    return (
        <details className="account-box create-drawer">
          <summary><UserPlus size={15} /> {t("Join with an invite token")}</summary>
        <form
          className="create-drawer-form"
          aria-busy={isAcceptingInvite}
          onSubmit={(event) => {
            event.preventDefault();
            acceptInvite().catch((error) => reportError(error));
          }}
        >
          <div className="section-title">{t("Join")}</div>
          {temporaryNotebook && <TemporaryNotebookWarning action="Accepting an invitation" />}
          <input aria-label={t("Invite token")} value={joinToken} placeholder={t("oti_...")} disabled={isAcceptingInvite} onChange={(event) => setJoinToken(event.target.value)} />
          <input aria-label={t("Join email")} type="email" autoComplete="email" value={joinEmail} placeholder={t("player@example.com")} disabled={isAcceptingInvite} onChange={(event) => setJoinEmail(event.target.value)} />
          <input aria-label={t("Display name")} autoComplete="name" value={joinName} placeholder={t("Name for new accounts (optional)")} disabled={isAcceptingInvite} onChange={(event) => setJoinName(event.target.value)} />
          <input aria-label={t("Password")} type="password" autoComplete="current-password" minLength={8} value={joinPassword} placeholder={t("Existing or new password")} disabled={isAcceptingInvite} onChange={(event) => setJoinPassword(event.target.value)} />
          {(joinMfaRequired || joinMfaCode) && (
            <input aria-label={t("Invite MFA code or recovery code")} autoComplete="one-time-code" value={joinMfaCode} placeholder={t("6-digit code or recovery code")} disabled={isAcceptingInvite} onChange={(event) => setJoinMfaCode(event.target.value)} />
          )}
          <button className="ghost-button wide" type="submit" aria-describedby={temporaryNotebook ? temporaryNotebookWarningId : undefined}
            disabled={isAcceptingInvite || !joinToken.trim() || !joinEmail.trim() || joinPassword.length < 8 || (joinMfaRequired && !joinMfaCode.trim())}>
            <ChevronRight size={16} /> {isAcceptingInvite ? t("Joining...") : t("Join")}
          </button>
        </form>
        </details>
    );
  }

  return {
    authRequired, setAuthRequired, setAuthMode, setAuthStatus, setBootstrapRequired, publicRegistration,
    credentials, launch, status, setStatus, screen: renderSessionEntry(),
    localRun, restartVault: () => startLocalDemo("vault"), leaveLocalDemo,
    ssoEnabled, startSso, cancelInviteAcceptance, renderJoinDrawer
  };
}

export type SessionEntry = ReturnType<typeof useSessionEntry>;
