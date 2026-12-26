import { useEffect, useState } from "react";
import { getSessionToken, loadInvitePreview, readBrowserAccount, type InvitePreviewInfo } from "./api.js";
import { t } from "./i18n.js";
import { tableStorageKey } from "./table-path.js";
const inviteRoleLabels = { owner: "Owner", gm: "GM", assistant_gm: "Assistant GM", player: "Player", observer: "Observer", plugin: "Plugin", ai_assistant: "AI Assistant" };

export interface InvitePreviewState {
  token: string;
  preview?: InvitePreviewInfo;
  error?: string;
}

export function startInvitePreviewLoad(
  token: string,
  onChange: (state: InvitePreviewState) => void,
  load: typeof loadInvitePreview = loadInvitePreview
): () => void {
  const controller = new AbortController();
  if (token) {
    onChange({ token });
    void load(token, { signal: controller.signal }).then(
      (preview) => {
        if (!controller.signal.aborted) onChange({ token, preview });
      },
      (error: unknown) => {
        if (!controller.signal.aborted) onChange({ token, error: error instanceof Error ? error.message : String(error) });
      }
    );
  }
  return () => controller.abort();
}

export function useInvitePreview(value: string) {
  const token = value.trim();
  const [state, setState] = useState<InvitePreviewState>();
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!token) {
      setState(undefined);
      return;
    }
    return startInvitePreviewLoad(token, setState);
  }, [token, revision]);
  // Never show or submit another token's revision, even before effect cleanup.
  const current = token && state?.token === token ? state : undefined;
  return { current, refresh: () => setRevision((previous) => previous + 1) };
}

// Sign-in can finish in a separate tab. Keep the invitation in this tab and
// re-check the cookie, including when another tab changes the active account.
export function useInviteAccount(enabled: boolean, epoch: number) {
  const [user, setUser] = useState<Awaited<ReturnType<typeof readBrowserAccount>>>();
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!enabled) {
      setUser(undefined);
      setRevision(0);
      return;
    }
    let load: AbortController | undefined;
    function refresh() {
      load?.abort();
      const request = new AbortController();
      load = request;
      void readBrowserAccount(request.signal).then(
        account => { if (!request.signal.aborted) setUser(account); },
        () => { if (!request.signal.aborted) setUser(undefined); }
      );
    }
    function accountChanged(event: StorageEvent) {
      const transport = event.key === tableStorageKey("otte:sessionTransport");
      if (!event.key || (transport && !event.newValue)) {
        load?.abort();
        setUser(undefined);
      } else if (transport || event.key === tableStorageKey("otte:userId")) refresh();
    }
    // A tab that logged out ignores stored hints. After a rejected choice,
    // verify the cookie directly even if another tab completed sign-in.
    if (revision || getSessionToken()) refresh();
    window.addEventListener("focus", refresh);
    window.addEventListener("storage", accountChanged);
    return () => {
      load?.abort();
      window.removeEventListener("focus", refresh);
      window.removeEventListener("storage", accountChanged);
    };
  }, [enabled, epoch, revision]);
  return {
    user: enabled ? user : undefined,
    refresh() {
      setUser(undefined);
      setRevision(count => count + 1);
    },
  };
}

export function InvitePreview({ current }: { current?: InvitePreviewState }) {
  return (
    <section className="account-summary" aria-label={t("Invitation details")} aria-live="polite" aria-busy={!current?.preview && !current?.error}>
      {current?.preview ? (
        <>
          <strong>{current.preview.campaign.name}</strong>
          <span>{t("Invited as {0}", t(inviteRoleLabels[current.preview.invite.role]))}</span>
          {current.preview.invite.email && <span>{t("For {0}", current.preview.invite.email)}</span>}
          {current.preview.invite.status === "accepted" && <span>{t("Invitation accepted. Sign in with the account that joined.")}</span>}
          {current.preview.invite.status === "revoked" && <span>{t("Invitation revoked. Ask the GM for a new invitation.")}</span>}
          {current.preview.invite.status === "expired" && <span>{t("Invitation expired. Ask the GM for a new invitation.")}</span>}
        </>
      ) : current?.error ? (
        <span role="alert">{t("Could not load the invitation. Check the code or ask the GM for a new link.")}</span>
      ) : (
        <span>{t("Checking invitation...")}</span>
      )}
    </section>
  );
}
