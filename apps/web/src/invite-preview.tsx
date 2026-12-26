import { useEffect, useState } from "react";
import { loadInvitePreview, type InvitePreviewInfo } from "./api.js";
import { t } from "./i18n.js";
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
