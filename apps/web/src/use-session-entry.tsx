import { ArrowRight, BookOpen, Check, ChevronDown, ChevronLeft, ChevronRight, Eye, EyeOff, Globe2, KeyRound, LayoutGrid, LockKeyhole, Send, Shield, UserPlus, Users } from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { acceptInviteSession, ApiError, bootstrapOwnerSession, confirmPasswordResetSession, consumeSsoRedirect, getSessionToken, loadBootstrapStatus, loadOidcConfig, loginSession, loginPasswordSession, registerSession, requestPasswordReset, startOidcLogin } from "./api.js";
import { seededDemoLoginErrorMessage, seededDemoUnavailableMessage } from "./seeded-demo-access.js";
import { InvitePreview, useInviteAccount, useInvitePreview } from "./invite-preview.js";
import { VaultInvitation } from "./vault-invitation.js";
import { clearJoinUrl, clearResetUrl, initialInviteToken, initialResetMode, initialResetToken, mfaCredential, rememberSsoSetup, takeSsoSetup, type HostSetup } from "./startup-state.js";
import { baseUrl as apiBase } from "./api.js";
import { inviteCode, tableMount, tableRoot } from "./table-path.js";
import { TemporaryNotebookWarning, temporaryNotebookWarningId } from "./notebook-session-warning.js";
import { useSessionCredentials } from "./use-session-credentials.js";
import { useAppendMutations } from "./use-append-mutations.js";
import { defaultCampaignSetupDraft } from "./campaign-setup-state.js";
import { t } from "./i18n.js";
import { LanguagePicker } from "./language-picker.js";
import { Wordmark } from "./wordmark.js";
import { DeferredPanelErrorBoundary } from "./deferred-panel-boundary.js";
import type { FirstOwner } from "./first-run-wizard.js";
import { WorkspaceLoading } from "./workspace-states.js";

const FirstRunWizard = lazy(() => import("./first-run-wizard.js"));
const inviteAttemptScope = "campaign-invite:accept";

function EntryHeader() {
  return <header className="entry-header">
    <Wordmark />
    <div className="entry-language">
      <Globe2 size={17} aria-hidden="true" />
      <LanguagePicker />
      <ChevronDown size={15} aria-hidden="true" />
    </div>
  </header>;
}

function LoginPassword(props: { value: string; disabled: boolean; onChange(value: string): void }) {
  const [visible, setVisible] = useState(false);
  return <div className="entry-secret">
    <input id="login-password" aria-label={t("Login password")} disabled={props.disabled}
      type={visible ? "text" : "password"} autoComplete="current-password" required
      value={props.value} onChange={event => props.onChange(event.target.value)} />
    <button type="button" aria-label={visible ? t("Hide password") : t("Show password")}
      disabled={props.disabled} onClick={() => setVisible(!visible)}>
      {visible ? <EyeOff size={18} /> : <Eye size={18} />}
    </button>
  </div>;
}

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
  setup?: { kind: HostSetup; userId: string };
}

function hostingAvailable(publicRegistration: boolean) {
  return import.meta.env.MODE !== "table-sample" && !tableMount && (publicRegistration || Boolean(window.otteDesktop));
}

/** The entry screen and the Manage drawer share one cancellable invite attempt.
 * Only a committed credential (or an explicit local demo) can launch the workspace. */
export function useSessionEntry() {
  const [launch, setLaunch] = useState<SessionLaunch>();
  const [resumeLaunch, setResumeLaunch] = useState<SessionLaunch>();
  const [localRun, setLocalRun] = useState(0);
  const [status, setStatus] = useState("Loading campaign");
  const credentials = useSessionCredentials();
  const { sessionCredentialCommitQueueRef, commitDeferredCredential, syncSessionTransportState } = credentials;
  const { beginAppendMutation, completeAppendMutation, discardAppendMutation } = useAppendMutations();
  const inviteAcceptAbortRef = useRef<AbortController | null>(null);
  const inviteAcceptSequenceRef = useRef(0);
  const inviteAcceptBusyRef = useRef(false);
  const [joinInput, setJoinInput] = useState(initialInviteToken);
  const joinToken = inviteCode(joinInput);
  const [joinFormOpen, setJoinFormOpen] = useState(() => Boolean(initialInviteToken()));
  const [inviteDrawerOpen, setInviteDrawerOpen] = useState(false);
  const [joinMode, setJoinMode] = useState<"existing" | "new" | { userId: string }>();
  const [hostSetup, setHostSetup] = useState<HostSetup>();
  const entryTitle = useRef<HTMLHeadingElement>(null);
  const focusEntry = useRef(false);
  const forgotButton = useRef<HTMLButtonElement>(null);
  const returnToForgot = useRef(false);
  const [joinEmail, setJoinEmail] = useState("");
  const [joinName, setJoinName] = useState("");
  const [joinPassword, setJoinPassword] = useState("");
  const [joinMfaCode, setJoinMfaCode] = useState("");
  const [joinMfaRequired, setJoinMfaRequired] = useState(false);
  const [isAcceptingInvite, setIsAcceptingInvite] = useState(false);
  const [ssoEnabled, setSsoEnabled] = useState(false);
  const [authRequired, setAuthRequired] = useState(false);
  const connectingAgent = new URLSearchParams(window.location.search).get("mcp-authorize") === "1";
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const accountAttempt = useRef<number>(undefined);
  const [accountBusy, setAccountBusy] = useState(false);
  const [publicRegistration, setPublicRegistration] = useState(false);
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
  const [resetMfaCode, setResetMfaCode] = useState<string>();
  const [resetPasswordConfirm, setResetPasswordConfirm] = useState("");
  const [resetStatus, setResetStatus] = useState("Ready");
  const [bootstrapRequired, setBootstrapRequired] = useState(false);
  const [emailDelivery, setEmailDelivery] = useState(true);
  const canHost = hostingAvailable(publicRegistration);
  const showInvite = authRequired || resumeLaunch ? joinFormOpen : inviteDrawerOpen && launch?.kind !== "blank" && launch?.kind !== "vault";
  const activeInvite = showInvite && !resetMode && !bootstrapRequired;
  const invitation = useInvitePreview(activeInvite ? joinToken : "");
  const preview = invitation.current?.preview;
  const account = useInviteAccount(activeInvite && Boolean(resumeLaunch || inviteDrawerOpen || ssoEnabled), credentials.sessionTransportEpoch);
  const signedIn = account.user;
  const staleChoice = typeof joinMode === "object" && signedIn?.id !== joinMode.userId;
  const missingCredentials = typeof joinMode === "string" &&
    (!joinEmail.trim() || joinPassword.length < 8 || (joinMfaRequired && !joinMfaCode.trim()));
  const cannotJoin = isAcceptingInvite || !joinMode || !joinToken || staleChoice || missingCredentials ||
    preview?.invite.status !== "pending" || !preview.expectedUpdatedAt;

  function clearInviteSecrets() {
    discardAppendMutation(inviteAttemptScope);
    setJoinPassword("");
    setJoinMfaCode("");
    setJoinMfaRequired(false);
  }

  function clearInvitation() {
    setResumeLaunch(undefined);
    setJoinInput("");
    setJoinFormOpen(false);
    setInviteDrawerOpen(false);
    setJoinMode(undefined);
    setJoinEmail("");
    setJoinName("");
    clearInviteSecrets();
    clearJoinUrl();
  }

  function enterAccount(kind: "login" | "register" | "reset", userId: string) {
    setLaunch({ kind, setup: canHost && hostSetup ? { kind: hostSetup, userId } : undefined });
    setHostSetup(undefined);
    setAuthMode("login");
    setAuthRequired(false);
    clearInvitation();
    setLoginPassword("");
    setLoginMfaCode("");
    setRegisterPassword("");
  }

  function cancelInviteAcceptance() {
    abortInviteAttempt();
    clearInvitation();
  }

  // Only attach while open. Leaving the section unmounts the drawer without
  // firing a toggle event. Closing it must also release the retry fingerprint.
  const openDrawerRef = useCallback((node: HTMLDetailsElement | null) => {
    if (node) return cancelInviteAcceptance;
  }, []);

  function abortInviteAttempt() {
    inviteAcceptSequenceRef.current += 1;
    inviteAcceptAbortRef.current?.abort();
    inviteAcceptAbortRef.current = null;
    inviteAcceptBusyRef.current = false;
    setIsAcceptingInvite(false);
  }

  useEffect(() => () => { inviteAcceptAbortRef.current?.abort(); }, []);

  useLayoutEffect(() => {
    if (returnToForgot.current && forgotButton.current) {
      returnToForgot.current = false;
      forgotButton.current.focus();
    } else if (focusEntry.current && entryTitle.current) {
      focusEntry.current = false;
      entryTitle.current.focus();
    }
  });

  useEffect(() => {
    if (launch || resetMode) return;
    let cancelled = false;
    loadBootstrapStatus()
      .then(async (bootstrap) => {
        if (cancelled) return;
        setBootstrapRequired(bootstrap.required);
        setEmailDelivery(bootstrap.emailDelivery !== false);
        setPublicRegistration(bootstrap.publicRegistration);
        if (!hostingAvailable(bootstrap.publicRegistration)) setHostSetup(undefined);
        if (bootstrap.required) {
          setStatus(t("Owner setup required"));
          return;
        }
        loadOidcConfig()
          .then((config) => setSsoEnabled(config.enabled))
          .catch(() => setSsoEnabled(false));
        const ssoUserId = await consumeSsoRedirect();
        if (cancelled) return;
        if (ssoUserId) syncSessionTransportState();
        // A different tab may have signed in during local play. A deliberate
        // handoff still needs a host choice before leaving this setup screen.
        // If consent found an expired cookie, stay on sign-in even when
        // the browser still has its local session hint.
        if (!ssoUserId && (hostSetup || !getSessionToken() || (connectingAgent && authRequired))) {
          setAuthRequired(true);
          setStatus(t("Sign in required"));
          setAuthStatus(bootstrap.publicRegistration ? "" : t("Sign in or use an invite link to join the beta"));
          return;
        }
        const setup = ssoUserId ? takeSsoSetup() : undefined;
        const restore: SessionLaunch = { kind: "restore", setup: setup && ssoUserId && hostingAvailable(bootstrap.publicRegistration) ? { kind: setup, userId: ssoUserId } : undefined };
        // Preview a direct invitation before mounting the saved workspace. Dismissing
        // it resumes the same session without making a credential or membership change.
        if (joinFormOpen) {
          setResumeLaunch(restore);
          setAuthStatus("");
        } else setLaunch(restore);
        setAuthRequired(false);
        setHostSetup(undefined);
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

  function cancelAccountAttempt() {
    sessionCredentialCommitQueueRef.current.invalidate();
    accountAttempt.current = undefined;
    setAccountBusy(false);
  }

  async function runAccountAttempt(run: (ticket: number) => Promise<void>, report: (message: string) => void) {
    if (accountAttempt.current !== undefined) return;
    abortInviteAttempt();
    const queue = sessionCredentialCommitQueueRef.current;
    const ticket = queue.begin();
    accountAttempt.current = ticket;
    setAccountBusy(true);
    try {
      await run(ticket);
    } catch (error) {
      if (queue.isCurrent(ticket)) report(error instanceof Error ? error.message : String(error));
    } finally {
      if (accountAttempt.current === ticket) {
        accountAttempt.current = undefined;
        setAccountBusy(false);
      }
    }
  }

  function submitAccount(mode: "login" | "register") {
    return runAccountAttempt(async (ticket) => {
      const login = mode === "login" ? await loginPasswordSession({
        email: loginEmail.trim(), password: loginPassword, ...mfaCredential(loginMfaCode)
      }, { persist: false }) : await registerSession({
        email: registerEmail.trim(), displayName: registerName.trim(), password: registerPassword
      }, { persist: false });
      await commitDeferredCredential(login, ticket, () => true, () => {
        enterAccount(mode, login.user.id);
        const message = mode === "login" ? t("Signed in") : t("Account created");
        setAuthStatus(message);
        setStatus(message);
      });
    }, setAuthStatus);
  }

  async function startSso() {
    cancelAccountAttempt();
    const queue = sessionCredentialCommitQueueRef.current;
    const ticket = queue.begin();
    try {
      const location = window.location;
      const login = await startOidcLogin(connectingAgent ? location.origin + location.pathname + location.search : undefined);
      if (!queue.isCurrent(ticket)) return;
      rememberSsoSetup(hostSetup);
      window.location.href = login.authorizationUrl;
    } catch (error) {
      if (queue.isCurrent(ticket)) throw error;
    }
  }

  function submitResetRequest() {
    return runAccountAttempt(async (ticket) => {
      await requestPasswordReset(resetEmail.trim());
      if (sessionCredentialCommitQueueRef.current.isCurrent(ticket)) {
        setResetStatus(t("If that email has an account, a reset link is on its way. If nothing arrives, this server may not send email. Ask whoever runs it."));
      }
    }, setResetStatus);
  }

  function leaveReset() {
    setResetMfaCode(undefined);
    setResetToken("");
    setResetPassword("");
    setResetPasswordConfirm("");
    setResetMode(false);
    setResetStatus(t("Ready"));
    clearResetUrl();
  }

  function submitResetConfirm() {
    if (resetPassword !== resetPasswordConfirm) {
      setResetStatus(t("Passwords do not match"));
      return;
    }
    return runAccountAttempt(async (ticket) => {
      const login = await confirmPasswordResetSession({
        token: resetToken.trim(),
        password: resetPassword,
        ...mfaCredential(resetMfaCode ?? "")
      }, { persist: false }).catch((error: unknown) => {
        if (error instanceof ApiError && (error.body as { mfaRequired?: boolean } | undefined)?.mfaRequired
          && sessionCredentialCommitQueueRef.current.isCurrent(ticket)) {
          setResetMfaCode("");
        }
        throw error;
      });
      await commitDeferredCredential(login, ticket, () => true, () => {
        enterAccount("reset", login.user.id);
        leaveReset();
        setStatus(t("Password reset complete"));
      });
    }, setResetStatus);
  }

  async function createFirstOwner(owner: FirstOwner) {
    const credentialTicket = sessionCredentialCommitQueueRef.current.begin();
    const login = await bootstrapOwnerSession({ ...owner, defaultSystemId: defaultCampaignSetupDraft().systemId }, { persist: false });
    await commitDeferredCredential(login, credentialTicket, () => true, () => {
      setLaunch({ kind: "bootstrap", campaignId: login.campaign.id, sceneId: login.scene.id });
      setBootstrapRequired(false);
      setAuthRequired(false);
      setStatus(t("Owner setup complete"));
    });
  }

  async function acceptInvite() {
    if (inviteAcceptBusyRef.current || cannotJoin || !joinMode) return;
    abortInviteAttempt();
    const requestSequence = inviteAcceptSequenceRef.current;
    const credentialTicket = sessionCredentialCommitQueueRef.current.begin();
    const controller = new AbortController();
    inviteAcceptAbortRef.current = controller;
    inviteAcceptBusyRef.current = true;
    setIsAcceptingInvite(true);
    try {
      let result: Awaited<ReturnType<typeof acceptInviteSession>>;
      try {
        const payload = typeof joinMode === "object" ? {
          token: joinToken, expectedUserId: joinMode.userId
        } : {
          token: joinToken,
          accountMode: joinMode,
          email: joinEmail.trim(),
          displayName: joinMode === "new" ? joinName.trim() || undefined : undefined,
          password: joinPassword,
          ...mfaCredential(joinMfaCode)
        };
        const attempt = beginAppendMutation(inviteAttemptScope, payload);
        result = await acceptInviteSession(payload, {
          persist: false,
          signal: controller.signal,
          idempotencyKey: attempt.idempotencyKey,
          expectedUpdatedAt: preview?.expectedUpdatedAt
        });
        completeAppendMutation(inviteAttemptScope, attempt);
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
        if (error instanceof ApiError && error.status === 401 && typeof joinMode === "object") {
          account.refresh();
          clearInviteSecrets();
          setJoinMode(undefined);
          throw new Error(t("Your session changed. Check the account and try again."));
        }
        if (error instanceof ApiError && error.status === 401) throw new Error(t("Could not join. Check the invitation, account choice and credentials."));
        throw error;
      }
      if (requestSequence !== inviteAcceptSequenceRef.current) return;
      await commitDeferredCredential(result, credentialTicket, () => !controller.signal.aborted && requestSequence === inviteAcceptSequenceRef.current, () => {
        setLaunch({ kind: "invite", campaignId: result.campaign.id, sceneId: "" });
        setAuthRequired(false);
        clearInvitation();
        setHostSetup(undefined);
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
    cancelAccountAttempt();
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
    cancelAccountAttempt();
    setHostSetup(undefined);
    setLoginPassword("");
    setLoginMfaCode("");
    setRegisterPassword("");
    setAuthRequired(false);
    setLocalRun(run => run + 1);
    setLaunch({ kind });
  }

  function leaveLocalDemo(setup?: HostSetup) {
    sessionCredentialCommitQueueRef.current.invalidate();
    syncSessionTransportState();
    focusEntry.current = Boolean(setup);
    setHostSetup(canHost ? setup : undefined);
    setAuthMode("login");
    setLaunch(undefined);
    setAuthRequired(true);
    setStatus(t("Sign in required"));
    setAuthStatus(publicRegistration ? "" : t("Sign in or use an invite link to join the beta"));
  }

  function chooseEntry(mode: "login" | "register" | "join", setup?: HostSetup) {
    focusEntry.current = true;
    cancelAccountAttempt();
    abortInviteAttempt();
    clearInviteSecrets();
    setHostSetup(setup);
    setAuthStatus("");
    setJoinFormOpen(mode === "join");
    if (mode !== "join") setAuthMode(mode);
    setLoginPassword("");
    setLoginMfaCode("");
    setRegisterPassword("");
  }

  function renderInviteFields() {
    const invalid = !joinToken && !"oti_".startsWith(joinInput.trim());
    return <>
      <label>
        <span>{t("Invite link or code")}</span>
        <input autoComplete="off" autoCapitalize="none" spellCheck={false} value={joinInput} placeholder={t("Paste a link or an oti_ code")}
          required disabled={isAcceptingInvite} aria-invalid={invalid} aria-describedby={invalid ? "invite-error" : undefined}
          onChange={(event) => {
            const value = event.target.value;
            setJoinInput(inviteCode(value) || value);
            clearInviteSecrets();
            setAuthStatus("");
          }} />
      </label>
      {invalid && <span id="invite-error" role="alert">{t("Use an invite link for this table or a code starting with oti_.")}</span>}
      {joinToken && <InvitePreview current={invitation.current} />}
      {invitation.current?.error && <button type="button" className="ghost-button" onClick={invitation.refresh}>{t("Retry preview")}</button>}
      <div className="auth-mode-tabs" role="group" aria-label={t("Account mode")}>
        {signedIn && <button type="button" className={typeof joinMode === "object" && !staleChoice ? "tab active invite-identity" : "tab invite-identity"}
          aria-pressed={typeof joinMode === "object" && !staleChoice} disabled={isAcceptingInvite}
          onClick={() => {
            clearInviteSecrets();
            setAuthStatus("");
            setJoinMode({ userId: signedIn.id });
          }}>{t("Use {0}", signedIn.email || signedIn.displayName || signedIn.id)}</button>}
        {(["new", "existing"] as const).map(mode => (
          <button key={mode} type="button" className={joinMode === mode ? "tab active" : "tab"} aria-pressed={joinMode === mode}
            disabled={isAcceptingInvite} onClick={() => {
              if (mode === joinMode) return;
              clearInviteSecrets();
              setAuthStatus("");
              setJoinMode(mode);
            }}>{mode === "new" ? t("New account") : t("Existing account")}</button>
        ))}
      </div>
      {ssoEnabled && joinFormOpen && !signedIn && !isAcceptingInvite && preview?.invite.status === "pending" && (
        <div className="account-summary">
          <a href={apiBase + "/api/v1/auth/oidc/start?returnTo=" + encodeURIComponent(window.location.origin + tableRoot)}
            target="_blank" rel="noreferrer noopener" onClick={() => {
              clearInviteSecrets();
              setJoinMode(undefined);
              setAuthStatus("");
            }}>{t("Sign in with SSO in a new tab")}</a>
          <span>{t("Come back here to choose your signed-in account and accept the invitation.")}</span>
        </div>
      )}
      {staleChoice && <span role="alert">{t("Your session changed. Check the account and try again.")}</span>}
      {!joinMode ? <span className="account-summary">{t("Choose how to join. Accounts are specific to this server.")}</span> : typeof joinMode === "string" && <>
        <label>
          <span>{t("Email")}</span>
          <input aria-label={t("Join email")} type="email" autoComplete="email" required value={joinEmail} placeholder={t("player@example.com")} disabled={isAcceptingInvite} onChange={(event) => {
            setJoinEmail(event.target.value);
            setJoinMfaCode("");
            setJoinMfaRequired(false);
          }} />
        </label>
        {joinMode === "new" && <label>
          <span>{t("Name")} <small>({t("Optional")})</small></span>
          <input aria-label={t("Display name")} autoComplete="name" maxLength={80} value={joinName} placeholder={t("Defaults to your email name")} disabled={isAcceptingInvite} onChange={(event) => setJoinName(event.target.value)} />
        </label>}
        <label>
          <span>{t("Password")}</span>
          <small id="join-password-hint">{joinMode === "new" ? t("Choose at least 8 characters. Accepting creates your account.") : t("Use your current password for this server.")}</small>
          <input key={joinMode} aria-label={t("Join password")} aria-describedby="join-password-hint" type="password" autoComplete={joinMode === "new" ? "new-password" : "current-password"} minLength={8} required value={joinPassword} disabled={isAcceptingInvite} onChange={(event) => setJoinPassword(event.target.value)} />
        </label>
        {(joinMfaRequired || joinMfaCode) && (
          <label>
            <span>{t("MFA or Recovery Code")}</span>
            <input aria-label={t("Invite MFA code or recovery code")} autoComplete="one-time-code" value={joinMfaCode} placeholder={t("6-digit code or recovery code")} disabled={isAcceptingInvite} onChange={(event) => setJoinMfaCode(event.target.value)} />
          </label>
        )}
      </>}
    </>;
  }

  function renderSessionEntry() {
    if (import.meta.env.MODE === "table-sample" && authRequired && !joinFormOpen && !resetMode) {
      const busy = authStatus === t("Opening the table…");
      function enter(seat: "gm" | "player") {
        setAuthStatus(t("Opening the table…"));
        void startDemoSession(seat).catch(error => setAuthStatus(seededDemoLoginErrorMessage(error)));
      }
      return <main className="auth-shell entry-shell">
        <EntryHeader />
        <div className="entry-split">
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
        </div>
      </main>;
    }
    if (resetMode) {
      return (
        <main key="reset" className="auth-shell">
          <EntryHeader />
          <section className="reset-panel" aria-labelledby="reset-title">
            <div className="reset-heading">
              <div className="reset-mark" aria-hidden="true"><LockKeyhole size={22} /></div>
              <div>
                <div className="eyebrow">{t("Account")}</div>
                <h1 id="reset-title" ref={entryTitle} tabIndex={-1}>{t("Reset Password")}</h1>
              </div>
            </div>
            <form
              className="reset-form"
              onSubmit={(event) => {
                event.preventDefault();
                void submitResetRequest();
              }}
            >
              <label>
                <span>{t("Email")}</span>
                <input aria-label={t("Reset email")} type="email" autoComplete="email" required value={resetEmail} placeholder={t("player@example.com")} onChange={(event) => setResetEmail(event.target.value)} />
              </label>
              <button className="ghost-button wide" type="submit" disabled={accountBusy || !resetEmail.trim()}>
                <Send size={16} /> {t("Send")}
              </button>
            </form>
            <form
              className="reset-form"
              onSubmit={(event) => {
                event.preventDefault();
                void submitResetConfirm();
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
              {resetMfaCode !== undefined && (
                <label>
                  <span>{t("MFA or Recovery Code")}</span>
                  <input autoFocus autoComplete="one-time-code" disabled={accountBusy} required value={resetMfaCode}
                    onChange={event => setResetMfaCode(event.target.value)} />
                </label>
              )}
              <button className="primary-button wide" type="submit" disabled={accountBusy || !resetToken.trim() || resetPassword.length < 8 || !resetPasswordConfirm}>
                <Check size={16} /> {t("Reset")}
              </button>
            </form>
            <div className="status reset-status" role="status">{resetStatus}</div>
            <button
              className="ghost-button wide"
              type="button"
              onClick={() => {
                cancelAccountAttempt();
                returnToForgot.current = authRequired;
                leaveReset();
              }}
            >
              <ChevronLeft size={16} /> {t("Back to sign in")}
            </button>
          </section>
        </main>
      );
    }

    if (bootstrapRequired) return (
      <DeferredPanelErrorBoundary label={t("setup wizard")}>
        <Suspense fallback={<WorkspaceLoading status={status} />}><FirstRunWizard emailDelivery={emailDelivery} onCreate={createFirstOwner} /></Suspense>
      </DeferredPanelErrorBoundary>
    );

    if (authRequired || resumeLaunch) {
      const welcome = !hostSetup && !joinFormOpen && !connectingAgent;
      const login = authMode === "login" || !publicRegistration;
      const heading = joinFormOpen ? t("Accept Invite")
        : hostSetup === "ember-vault" ? t("Run The Ember Vault with friends")
        : hostSetup ? t("Start a campaign")
        : connectingAgent && login ? t("Sign in to connect an agent")
        : login ? t("Sign In") : t("Register");
      const recovery = <button ref={forgotButton} className="entry-link" type="button" onClick={() => {
        cancelAccountAttempt();
        setLoginPassword("");
        setLoginMfaCode("");
        setRegisterPassword("");
        focusEntry.current = true;
        setResetMode(true);
        setResetStatus(t("Ready"));
      }}>{t("Forgot password?")}</button>;
      return (
        <main key={welcome ? "welcome" : joinFormOpen ? "join" : "host"} className={welcome ? "auth-shell entry-shell" : "auth-shell"}>
          <EntryHeader />
          <div className="entry-split">
            {welcome && <VaultInvitation onPlay={() => startLocalDemo("vault")} />}
            <section className="reset-panel auth-panel" aria-labelledby="auth-title">
              <div className="entry-heading">
                {joinFormOpen && <div className="eyebrow">{t("Join your party.")}</div>}
                <h1 id="auth-title" ref={entryTitle} tabIndex={-1}>{heading}</h1>
                {!joinFormOpen && publicRegistration && (
                  <div className="entry-switch" role="group" aria-label={t("Account mode")}>
                    {login && <span>{t("New here?")}</span>}
                    <button className="entry-link" type="button" onClick={() => chooseEntry(login ? "register" : "login", hostSetup)}>
                      {login ? <UserPlus size={16} aria-hidden="true" /> : <KeyRound size={16} aria-hidden="true" />}
                      {login ? t("New account") : t("Existing account")}
                    </button>
                  </div>
                )}
              </div>
              {connectingAgent && !joinFormOpen && <div className="account-summary">
                <span>{t("You’ll review the agent’s access before it can use your account.")}</span>
              </div>}
              {hostSetup && canHost && (
                <div className="account-summary" role="status">
                  <span>{publicRegistration ? t("Sign in or create an account to open campaign setup.") : t("Sign in as a host to open campaign setup.")}</span>
                  {hostSetup === "ember-vault" && <span>{t("Your group starts fresh. Solo rolls and changes stay local.")}</span>}
                  <button className="ghost-button" type="button" onClick={() => chooseEntry("login")}>
                    <ChevronLeft size={16} aria-hidden="true" /> {t("Cancel setup")}
                  </button>
                </div>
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
                  {renderInviteFields()}
                  <button className="primary-button wide" type="submit" disabled={cannotJoin}>
                    <UserPlus size={16} /> {isAcceptingInvite ? t("Accepting Invite...") : t("Accept Invite")}
                  </button>
                  {resumeLaunch ? (
                    <button className="ghost-button wide" type="button" disabled={isAcceptingInvite} onClick={() => {
                      cancelInviteAcceptance();
                      setLaunch(resumeLaunch);
                    }}>
                      <ChevronLeft size={16} /> {t("Return to my table")}
                    </button>
                  ) : (
                    <button className="ghost-button wide" type="button" onClick={() => chooseEntry("login")}>
                      <ChevronLeft size={16} /> {t("Use sign in instead")}
                    </button>
                  )}
                </form>
              )}
              {!joinFormOpen && (
                <>
                  {login ? (
                    <form
                      className="reset-form"
                      aria-busy={accountBusy}
                      onSubmit={(event) => {
                        event.preventDefault();
                        void submitAccount("login");
                      }}
                    >
                      <label>
                        <span>{t("Email")}</span>
                        <input aria-label={t("Login email")} disabled={accountBusy} type="email" autoComplete="email" required value={loginEmail} placeholder={t("player@example.com")} onChange={(event) => {
                          setLoginEmail(event.target.value);
                          setLoginMfaCode("");
                          if (/mfa/i.test(authStatus)) setAuthStatus("");
                        }} />
                      </label>
                      <div className="entry-password">
                        <label htmlFor="login-password">{t("Password")}</label>
                        <LoginPassword value={loginPassword} disabled={accountBusy} onChange={setLoginPassword} />
                        <div role="group" aria-label={t("Account help")}>
                          {recovery}
                        </div>
                      </div>
                      {(Boolean(loginMfaCode) || /mfa/i.test(authStatus)) && (
                        <label>
                          <span>{t("MFA or Recovery Code")}</span>
                          <input aria-label={t("Login MFA code or recovery code")} disabled={accountBusy} autoComplete="one-time-code" value={loginMfaCode} placeholder={t("6-digit code or recovery code")} onChange={(event) => setLoginMfaCode(event.target.value)} />
                        </label>
                      )}
                      <button className="primary-button wide" type="submit" disabled={accountBusy || !loginEmail.trim() || !loginPassword}>
                        {t("Login")} <ArrowRight size={17} aria-hidden="true" />
                      </button>
                    </form>
                  ) : (
                    <form
                      className="reset-form"
                      aria-busy={accountBusy}
                      onSubmit={(event) => {
                        event.preventDefault();
                        void submitAccount("register");
                      }}
                    >
                      <label>
                        <span>{t("Email")}</span>
                        <input aria-label={t("Register email")} disabled={accountBusy} type="email" autoComplete="email" required value={registerEmail} placeholder={t("player@example.com")} onChange={(event) => setRegisterEmail(event.target.value)} />
                      </label>
                      <label>
                        <span>{t("Name")}</span>
                        <input aria-label={t("Register display name")} disabled={accountBusy} autoComplete="name" required value={registerName} placeholder={t("Display name")} onChange={(event) => setRegisterName(event.target.value)} />
                      </label>
                      <label>
                        <span>{t("Password")}</span>
                        <small id="register-password-hint">{t("Use at least 8 characters.")}</small>
                        <input aria-label={t("Register password")} disabled={accountBusy} aria-describedby="register-password-hint" type="password" autoComplete="new-password" minLength={8} required value={registerPassword} onChange={(event) => setRegisterPassword(event.target.value)} />
                      </label>
                      <button className="primary-button wide" type="submit" disabled={accountBusy || !registerEmail.trim() || !registerName.trim() || registerPassword.length < 8}>
                        <UserPlus size={16} /> {t("Register")}
                      </button>
                    </form>
                  )}
                  {!login && recovery}
                  {ssoEnabled && (
                    <button className="ghost-button wide" type="button" onClick={() => startSso().catch((error) => setAuthStatus(error instanceof Error ? error.message : String(error)))}>
                      <Shield size={16} /> {t("SSO")}
                    </button>
                  )}
                </>
              )}
              {authStatus && <div className="status reset-status" role="status">{authStatus}</div>}
              {welcome && <nav className="entry-paths" aria-label={t("Explore without setup")}>
                <button type="button" onClick={() => chooseEntry("join")}>
                  <Users size={19} aria-hidden="true" /> {t("Join a game")} <ChevronRight size={16} aria-hidden="true" />
                </button>
                {canHost && (
                  <button type="button" onClick={() => chooseEntry("login", "campaign")}>
                    <BookOpen size={19} aria-hidden="true" /> {t("Start a campaign")} <ChevronRight size={16} aria-hidden="true" />
                  </button>
                )}
                <button type="button" onClick={() => startLocalDemo("blank")}>
                  <LayoutGrid size={19} aria-hidden="true" /> {t("Try Blank Canvas")} <ChevronRight size={16} aria-hidden="true" />
                </button>
                {import.meta.env.DEV && (
                  <button type="button" hidden={authStatus === seededDemoUnavailableMessage} onClick={() => startDemoSession().catch((error) => setAuthStatus(seededDemoLoginErrorMessage(error)))}>
                    <Users size={19} aria-hidden="true" /> {t("Explore demo")} <ChevronRight size={16} aria-hidden="true" />
                  </button>
                )}
              </nav>}
            </section>
          </div>
        </main>
      );
    }

    return null;
  }

  function renderJoinDrawer(reportError: (error: unknown) => void, temporaryNotebook: boolean) {
    const warningId = temporaryNotebook ? "invite-" + temporaryNotebookWarningId : undefined;
    return (
      <details className="account-box create-drawer" open={inviteDrawerOpen} ref={inviteDrawerOpen ? openDrawerRef : undefined}
        onToggle={event => setInviteDrawerOpen(event.currentTarget.open)}>
        <summary><UserPlus size={15} /> {t("Join a game")}</summary>
        <form
          className="create-drawer-form invite-accept-form"
          aria-busy={isAcceptingInvite}
          onSubmit={(event) => {
            event.preventDefault();
            acceptInvite().catch((error) => reportError(error));
          }}
        >
          <div className="section-title">{t("Join")}</div>
          {warningId && <TemporaryNotebookWarning id={warningId} action="Accepting an invitation" />}
          {renderInviteFields()}
          <button className="ghost-button wide" type="submit" aria-describedby={warningId}
            disabled={cannotJoin}>
            <ChevronRight size={16} /> {isAcceptingInvite ? t("Joining...") : t("Join")}
          </button>
        </form>
      </details>
    );
  }

  return {
    authRequired, connectingAgent, setAuthRequired, setAuthMode, setAuthStatus, setBootstrapRequired, publicRegistration,
    credentials, launch, status, setStatus, screen: renderSessionEntry(),
    localRun, restartVault: () => startLocalDemo("vault"), leaveLocalDemo, canHost,
    ssoEnabled, startSso, cancelInviteAcceptance, renderJoinDrawer
  };
}

export type SessionEntry = ReturnType<typeof useSessionEntry>;
