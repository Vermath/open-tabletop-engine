import { Copy, ExternalLink, KeyRound, LoaderCircle, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { codexAuthPromptFromError, type CodexAuthStart } from "./ai-agent-event-utils.js";
import { apiGet } from "./api.js";
import { t } from "./i18n.js";
import "./ai-sign-in.css";

const checkEveryMs = 4_000;
/** OpenAI's device codes stop working after about this long. */
const waitForMs = 15 * 60_000;

export interface AiSignIn {
  /** Opens the sign-in screen when that is what stopped an AI action. The action runs again once signed in. */
  handle(error: unknown, resume: () => void): boolean;
  open(auth: CodexAuthStart, resume: () => void): void;
  close(): void;
}

/** One sign-in screen for every AI action. A change of campaign or seat drops the action it was holding. */
export function useAiSignIn(campaignId: string, seat: string, onSignedIn: () => void) {
  const [waiting, setWaiting] = useState<{ auth: CodexAuthStart; resume: () => void }>();
  const close = useCallback(() => setWaiting(undefined), []);
  useEffect(() => close, [campaignId, seat, close]);
  const open = (auth: CodexAuthStart, resume: () => void) => setWaiting({ auth, resume });
  const signIn: AiSignIn = {
    open, close,
    handle(error, resume) {
      const auth = codexAuthPromptFromError(error);
      if (auth) open(auth, resume);
      return Boolean(auth);
    },
  };
  const again = () => { close(); waiting?.resume(); };
  const dialog = waiting && <AiSignInDialog key={waiting.auth.userCode ?? waiting.auth.loginId ?? "sign-in"} campaignId={campaignId} auth={waiting.auth}
    onClose={close} onRestart={again} onSignedIn={() => { onSignedIn(); again(); }} />;
  return { signIn, dialog };
}

interface AiSignInDialogProps {
  campaignId: string;
  auth: CodexAuthStart;
  onClose(): void;
  onRestart(): void;
  onSignedIn(): void;
}

/** Notices when the server's account is signed in. True once OpenAI's code has run out. */
export function useAiSignInWait(campaignId: string, onSignedIn: () => void): boolean {
  const [expired, setExpired] = useState(false);
  const finish = useRef(onSignedIn);
  useLayoutEffect(() => { finish.current = onSignedIn; });

  // Only asks whether the account is signed in. Repeating the AI action
  // instead would replace the code while someone is typing it.
  useEffect(() => {
    if (expired) return;
    const controller = new AbortController();
    const started = Date.now();
    let checking = false;
    const check = async () => {
      if (checking || controller.signal.aborted) return;
      if (Date.now() - started > waitForMs) return setExpired(true);
      checking = true;
      try {
        const { signedIn } = await apiGet<{ signedIn: boolean }>(`/api/v1/campaigns/${encodeURIComponent(campaignId)}/ai/sign-in`, { signal: controller.signal });
        if (signedIn && !controller.signal.aborted) {
          controller.abort();
          finish.current();
        }
      } catch {
        // A dropped connection is no answer. The next check asks again.
      } finally {
        checking = false;
      }
    };
    const timer = window.setInterval(() => void check(), checkEveryMs);
    // Phones pause timers while OpenAI's page is in front, so ask on the way back.
    const returned = () => { if (document.visibilityState === "visible") void check(); };
    document.addEventListener("visibilitychange", returned);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", returned);
    };
  }, [campaignId, expired]);
  return expired;
}

/** The code to type on OpenAI's page, with a button that copies it. */
export function AiSignInCode({ code, className = "ai-sign-in-code" }: { code: string; className?: string }) {
  const [copied, setCopied] = useState<boolean>();
  const copy = () => void Promise.resolve(navigator.clipboard?.writeText(code) ?? Promise.reject(new Error("No clipboard")))
    .then(() => setCopied(true), () => setCopied(false));
  return <div className={className}>
    <span>{t("Enter this code on OpenAI's page")}</span>
    <code>{code}</code>
    <button className="ghost-button" type="button" onClick={copy}><Copy size={15} aria-hidden="true" /> {copied ? t("Copied") : t("Copy")}</button>
    <small>{t("If OpenAI turns the code away, allow device codes in ChatGPT's security settings first.")}</small>
    {copied === false && <small role="status">{t("Copying is blocked here. Type the code instead.")}</small>}
  </div>;
}

export function AiSignInDialog({ campaignId, auth, onClose, onRestart, onSignedIn }: AiSignInDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const expired = useAiSignInWait(campaignId, onSignedIn);
  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  const url = auth.authUrl ?? auth.verificationUrl;
  return (
    <dialog ref={dialog} className="ai-sign-in" aria-labelledby="ai-sign-in-title" aria-modal="true" onKeyDown={(event) => event.stopPropagation()}
      onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <header>
        <KeyRound size={18} aria-hidden="true" />
        <h2 id="ai-sign-in-title">{t("Sign in to OpenAI")}</h2>
        <button className="icon-button" type="button" aria-label={t("Close")} onClick={onClose}><X size={18} aria-hidden="true" /></button>
      </header>
      {expired && url ? <>
        <p role="status">{t("This sign-in has expired.")}</p>
        <button className="primary-button" type="button" onClick={onRestart}>{t("Start again")}</button>
      </> : <>
        <p>{url ? t("AI features here use one ChatGPT account for the whole server. Sign in once and your request carries on by itself.")
          : t("AI features here use the server's ChatGPT account, and it is signed out. Ask a server admin to sign in.")}</p>
        {auth.userCode && <AiSignInCode code={auth.userCode} />}
        {url && <a className="primary-button" href={url} target="_blank" rel="noopener noreferrer">
          <ExternalLink size={16} aria-hidden="true" /> {t("Go to OpenAI sign-in")}
        </a>}
        {expired ? <button className="ghost-button" type="button" onClick={onRestart}>{t("Try again")}</button>
          : <p className="ai-sign-in-wait" role="status"><LoaderCircle size={15} aria-hidden="true" /> {url ? t("Waiting for you to sign in") : t("Waiting for a server admin")}</p>}
      </>}
    </dialog>
  );
}
