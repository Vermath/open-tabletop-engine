import { useRef, useState } from "react";
import { activateDeferredSession } from "./api.js";
import { clearSession, getSessionToken, getSessionTransportEpoch, logoutSession, storeSession, type SessionLoginInfo } from "./api.js";
import { SessionCredentialCommitQueue } from "./session-credential-commit.js";

/** Serialize credential activation across sign-in, invitations and password changes. */
export function useSessionCredentials() {
  const [sessionToken, setSessionToken] = useState(getSessionToken());
  const [sessionTransportEpoch, setSessionTransportEpoch] = useState(getSessionTransportEpoch());
  function syncSessionTransportState() {
    setSessionToken(getSessionToken());
    setSessionTransportEpoch(getSessionTransportEpoch());
  }
  const sessionSwitchSeqRef = useRef(0);
  const sessionSwitchAbortRef = useRef<AbortController | undefined>(undefined);
  const sessionCredentialCommitQueueRef = useRef(new SessionCredentialCommitQueue());

  function invalidatePendingSessionSwitch() {
    sessionSwitchSeqRef.current += 1;
    sessionSwitchAbortRef.current?.abort();
    sessionSwitchAbortRef.current = undefined;
    sessionCredentialCommitQueueRef.current.invalidate();
  }

  async function discardStaleCredentialActivation() {
    try {
      await logoutSession();
    } catch {
      clearSession();
    }
    syncSessionTransportState();
  }

  async function commitDeferredCredential(login: SessionLoginInfo, ticket: number, eligible: () => boolean, commit: () => void): Promise<boolean> {
    const result = await sessionCredentialCommitQueueRef.current.run(ticket, async (credentialIsCurrent) => {
      if (!credentialIsCurrent() || !eligible()) return false;
      await activateDeferredSession(login, { persist: false });
      if (!credentialIsCurrent() || !eligible()) {
        await discardStaleCredentialActivation();
        return false;
      }
      storeSession(login);
      syncSessionTransportState();
      commit();
      return true;
    });
    return result === true;
  }

  return {
    sessionToken, setSessionToken, sessionTransportEpoch, syncSessionTransportState,
    sessionSwitchSeqRef, sessionSwitchAbortRef, sessionCredentialCommitQueueRef,
    invalidatePendingSessionSwitch, commitDeferredCredential
  };
}

export type SessionCredentials = ReturnType<typeof useSessionCredentials>;
