import { KeyRound, Plus, Shield, UserX } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { changePasswordSession, confirmTotpMfa, createOrganizationWorkspace, disableTotpMfa, enrollTotpMfa, loadMfaStatus, switchOrganization, type MfaInfo, type Snapshot } from "./api.js";
import { errorMessage, formatNumber, titleCaseLabel } from "./sheet-format.js";
import { TemporaryNotebookWarning, temporaryNotebookWarningId } from "./notebook-session-warning.js";
import { mfaCredential } from "./startup-state.js";
import type { SessionCredentials } from "./use-session-credentials.js";
import type { RefreshWorkspace, SelectWorkspace, WorkspaceRequests } from "./use-workspace-requests.js";
import { t } from "./i18n.js";
import { LanguagePicker } from "./language-picker.js";

interface AccountSettingsOptions {
  credentials: Pick<SessionCredentials, "sessionToken" | "sessionTransportEpoch" | "sessionCredentialCommitQueueRef" | "commitDeferredCredential">;
  requests: Pick<WorkspaceRequests, "runWorkspaceBoundAction" | "workspaceBoundRequestIsCurrent" | "beginAppendMutation" | "completeAppendMutation">;
  snapshot: Pick<Snapshot, "session" | "organizations">;
  authRequired: boolean;
  accountOpen: boolean;
  campaignId: string;
  blankCanvasDemoOpen: boolean;
  sceneId: string;
  setStatus(text: string): void;
  refresh: RefreshWorkspace;
  selectWorkspaceContext: SelectWorkspace;
  blockCampaignSetupNavigation(action: string): boolean;
  blockUnsavedSceneDraft(action: string): boolean;
  cancelInviteAcceptance(): void;
}

interface AccountPanelData {
  currentUserId: string;
  activeOrganizationId: string;
  activeOrganization?: Snapshot["organizations"][number];
  temporaryNotebook: boolean;
  onSso?: () => void;
  submitLogout(): Promise<void>;
}

export function useAccountSettings(options: AccountSettingsOptions) {
  const {
    credentials, requests, snapshot, authRequired, blankCanvasDemoOpen, sceneId,
    setStatus, refresh, selectWorkspaceContext, blockCampaignSetupNavigation, blockUnsavedSceneDraft, cancelInviteAcceptance
  } = options;
  const { sessionToken, sessionCredentialCommitQueueRef, commitDeferredCredential } = credentials;
  const { runWorkspaceBoundAction, workspaceBoundRequestIsCurrent, beginAppendMutation, completeAppendMutation } = requests;
  const [accountStatus, setAccountStatus] = useState("Account ready");
  const [newWorkspaceName, setNewWorkspaceName] = useState("");
  const [passwordCurrent, setPasswordCurrent] = useState("");
  const [passwordNext, setPasswordNext] = useState("");
  const mfaScope = options.accountOpen && !blankCanvasDemoOpen && !authRequired && sessionToken && snapshot.session?.user.id
    ? JSON.stringify([credentials.sessionTransportEpoch, snapshot.session.user.id, snapshot.session.organization?.id, options.campaignId])
    : undefined;
  const mfaRead = useRef<AbortController | undefined>(undefined);
  const [mfaStatus, setMfaStatus] = useState<{ scope: string; info: MfaInfo | null }>();
  const mfaInfo = mfaStatus?.scope === mfaScope ? mfaStatus?.info : undefined;
  const [mfaPassword, setMfaPassword] = useState("");
  const [mfaCode, setMfaCode] = useState("");
  const [mfaSecret, setMfaSecret] = useState("");
  const [mfaRecoveryCodes, setMfaRecoveryCodes] = useState<string[]>([]);

  function clearAccountSecurityState() {
    setPasswordCurrent("");
    setPasswordNext("");
    mfaRead.current?.abort();
    setMfaStatus(undefined);
    setMfaPassword("");
    setMfaCode("");
    setMfaSecret("");
    setMfaRecoveryCodes([]);
    setAccountStatus(t("Account ready"));
  }

  function readMfaStatus() {
    mfaRead.current?.abort();
    setMfaStatus(undefined);
    if (!mfaScope) return;
    void runWorkspaceBoundAction(
      (request) => {
        mfaRead.current = request.controller;
        return loadMfaStatus({ signal: request.controller.signal }).catch(() => null);
      },
      (info) => setMfaStatus({ scope: mfaScope, info })
    );
  }

  useEffect(() => {
    readMfaStatus();
    return () => mfaRead.current?.abort();
  }, [mfaScope]);

  function setMfaInfo(info: MfaInfo) {
    // An enrollment or confirmation can finish during a read after reopening.
    mfaRead.current?.abort();
    if (mfaScope) setMfaStatus({ scope: mfaScope, info });
  }

  async function switchActiveOrganization(organizationId: string) {
    if (blockCampaignSetupNavigation("switching workspaces")) return;
    if (blockUnsavedSceneDraft("switching workspaces")) return;
    cancelInviteAcceptance();
    const organization = snapshot.organizations.find((item) => item.id === organizationId);
    setStatus(t("Switching to {0}", organization?.name ?? organizationId));
    setAccountStatus(t("Switching workspace to {0}", organization?.name ?? organizationId));
    await switchOrganization(organizationId);
    selectWorkspaceContext("", "");
    await refresh("", "", { syncStatus: false });
    setStatus(t("Workspace switched to {0}", organization?.name ?? organizationId));
    setAccountStatus(t("Workspace switched to {0}", organization?.name ?? organizationId));
  }

  async function createWorkspace() {
    if (blockCampaignSetupNavigation("creating a workspace")) return;
    if (blockUnsavedSceneDraft("creating a workspace")) return;
    cancelInviteAcceptance();
    const name = newWorkspaceName.trim();
    setStatus(t("Creating workspace {0}", name));
    setAccountStatus(t("Creating workspace {0}", name));
    const scope = "organization:create";
    const attempt = beginAppendMutation(scope, { name });
    const result = await createOrganizationWorkspace({ name }, { idempotencyKey: attempt.idempotencyKey });
    completeAppendMutation(scope, attempt);
    setNewWorkspaceName("");
    selectWorkspaceContext("", "");
    await refresh("", "", { syncStatus: false });
    setStatus(t("Workspace created: {0}", result.organization.name));
    setAccountStatus(t("Workspace created: {0}", result.organization.name));
  }

  async function submitPasswordChange() {
    cancelInviteAcceptance();
    const credentialTicket = sessionCredentialCommitQueueRef.current.begin();
    await runWorkspaceBoundAction(
      (request) => changePasswordSession({
        currentPassword: passwordCurrent,
        newPassword: passwordNext
      }, { persist: false, signal: request.controller.signal }),
      async (login, request) => {
        if (login.user.id !== request.userId) throw new Error("Password change returned a different user");
        const committed = await commitDeferredCredential(login, credentialTicket, () => workspaceBoundRequestIsCurrent(request), () => {
          setPasswordCurrent("");
          setPasswordNext("");
          setAccountStatus(t("Password changed"));
        });
        if (!committed) return;
        await refresh(request.campaignId, sceneId);
      }
    );
  }

  async function startMfaEnrollment() {
    await runWorkspaceBoundAction(
      (request) => enrollTotpMfa({ currentPassword: mfaPassword }, { signal: request.controller.signal }),
      (result) => {
        setMfaInfo(result.mfa);
        setMfaSecret(result.secret);
        setMfaRecoveryCodes([]);
        setAccountStatus(t("Scan or enter the TOTP secret, then confirm"));
      }
    );
  }

  async function confirmMfaEnrollment() {
    await runWorkspaceBoundAction(
      (request) => confirmTotpMfa({ code: mfaCode.trim() }, { signal: request.controller.signal }),
      (result) => {
        setMfaInfo(result.mfa);
        setMfaRecoveryCodes(result.recoveryCodes ?? []);
        setMfaPassword("");
        setMfaCode("");
        setMfaSecret("");
        setAccountStatus(t("MFA enabled"));
      }
    );
  }

  async function disableMfa() {
    await runWorkspaceBoundAction(
      (request) => disableTotpMfa({
        currentPassword: mfaPassword,
        ...mfaCredential(mfaCode)
      }, { signal: request.controller.signal }),
      (result) => {
        setMfaInfo(result.mfa);
        setMfaPassword("");
        setMfaCode("");
        setMfaSecret("");
        setMfaRecoveryCodes([]);
        setAccountStatus(t("MFA disabled"));
      }
    );
  }

  function reportAccountError(error: unknown) {
    setAccountStatus(errorMessage(error));
  }

  function renderAccountSettings({ currentUserId, activeOrganizationId, activeOrganization, temporaryNotebook, onSso, submitLogout }: AccountPanelData) {
    const mfaPending = mfaInfo?.totpPending;
    const mfaCodeRequired = mfaInfo?.totpEnabled || mfaPending;
    const notebookWarningId = temporaryNotebook ? temporaryNotebookWarningId : undefined;
    return (
        <section className="account-box">
          <div className="section-title">{t("Account")}</div>
          <div className="account-summary">
            <strong>{snapshot.session?.user.displayName ?? currentUserId}</strong>
            <span>{snapshot.session?.user.email ?? currentUserId}</span>
            {snapshot.session?.serverAdmin && <span>{t("Server admin")}</span>}
          </div>
          <LanguagePicker />
          {snapshot.organizations.length > 0 && (
            <label className="mini-form">
              <span>{t("Workspace")}</span>
              <select aria-label={t("Active organization workspace")} value={activeOrganizationId} onChange={(event) => switchActiveOrganization(event.target.value).catch(reportAccountError)}>
                {snapshot.organizations.map((organization) => (
                  <option key={organization.id} value={organization.id}>
                    {organization.name}
                  </option>
                ))}
              </select>
              {activeOrganization && <small className="mini-form-meta">{t("{0} - {1} campaigns", titleCaseLabel(activeOrganization.role), formatNumber(activeOrganization.campaignCount))}</small>}
            </label>
          )}
          <form
            className="mini-form"
            onSubmit={(event) => {
              event.preventDefault();
              createWorkspace().catch(reportAccountError);
            }}
          >
            <input aria-label={t("New workspace name")} value={newWorkspaceName} placeholder={t("New workspace")} onChange={(event) => setNewWorkspaceName(event.target.value)} />
            <button className="ghost-button wide" type="submit" disabled={!newWorkspaceName.trim()}>
              <Plus size={16} /> {t("Workspace")}
            </button>
          </form>
          {temporaryNotebook && <TemporaryNotebookWarning action={onSso
            ? "Signing out, starting SSO or changing your password"
            : "Signing out or changing your password"} />}
          {onSso && (
            <button className="ghost-button wide" type="button" onClick={onSso} aria-describedby={notebookWarningId}>
              <Shield size={16} /> {t("SSO")}
            </button>
          )}
          <button className="ghost-button wide" type="button" aria-describedby={notebookWarningId} onClick={() => submitLogout().catch(reportAccountError)}>
            <UserX size={16} /> {t("Logout")}
          </button>
          <form
            className="mini-form"
            onSubmit={(event) => {
              event.preventDefault();
              submitPasswordChange().catch(reportAccountError);
            }}
          >
            <input aria-label={t("Current password")} type="password" autoComplete="current-password" value={passwordCurrent} placeholder={t("Current password")} onChange={(event) => setPasswordCurrent(event.target.value)} />
            <input aria-label={t("New password")} type="password" autoComplete="new-password" minLength={8} value={passwordNext} placeholder={t("New password")} onChange={(event) => setPasswordNext(event.target.value)} />
            <button className="ghost-button wide" type="submit" aria-describedby={notebookWarningId} disabled={!passwordCurrent || passwordNext.length < 8}>
              <KeyRound size={16} /> {t("Password")}
            </button>
          </form>
          {mfaInfo === undefined ? (
            <p className="account-summary" role="status">{t("Checking MFA status…")}</p>
          ) : mfaInfo === null ? (
            <div className="account-summary" role="alert">
              <span>{t("MFA status unavailable")}</span>
              <button type="button" className="ghost-button" onClick={readMfaStatus}>{t("Retry MFA status")}</button>
            </div>
          ) : <form
            className="mini-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (mfaInfo.totpEnabled) {
                disableMfa().catch(reportAccountError);
              } else if (mfaPending) {
                confirmMfaEnrollment().catch(reportAccountError);
              } else {
                startMfaEnrollment().catch(reportAccountError);
              }
            }}
          >
            <div className="account-summary">
              <span>MFA {mfaInfo.totpEnabled ? t("enabled") : mfaPending ? t("pending") : t("off")}</span>
              {mfaInfo.recoveryCodeCount ? <span>{t("{0} recovery codes", mfaInfo.recoveryCodeCount)}</span> : null}
            </div>
            <input aria-label={t("MFA password")} type="password" autoComplete="current-password" value={mfaPassword} placeholder={t("Current password")} onChange={(event) => setMfaPassword(event.target.value)} />
            {mfaCodeRequired && <input aria-label={mfaInfo?.totpEnabled ? t("MFA code or recovery code") : t("MFA code")} inputMode={mfaInfo?.totpEnabled ? undefined : "numeric"} autoComplete="one-time-code" value={mfaCode} placeholder={mfaInfo?.totpEnabled ? t("6-digit code or recovery code") : t("6-digit MFA code")} onChange={(event) => setMfaCode(event.target.value)} />}
            {mfaPending && mfaSecret && <input aria-label={t("MFA secret")} readOnly value={mfaSecret} onFocus={(event) => event.currentTarget.select()} />}
            <button className="ghost-button wide" type="submit" disabled={!mfaPassword || (mfaCodeRequired && !mfaCode.trim())}>
              <Shield size={16} /> {mfaInfo?.totpEnabled ? t("Disable MFA") : mfaPending ? t("Confirm MFA") : t("Enable MFA")}
            </button>
            {mfaInfo.totpEnabled && mfaRecoveryCodes.length > 0 && <textarea aria-label={t("MFA recovery codes")} readOnly value={mfaRecoveryCodes.join("\n")} onFocus={(event) => event.currentTarget.select()} />}
          </form>}
          <div className="status">{accountStatus}</div>
        </section>
    );
  }

  return { clearAccountSecurityState, renderAccountSettings };
}
