import type { AiContextScope } from "@open-tabletop/core";
import { Check, ChevronRight, Circle, Copy, ExternalLink, Link, LoaderCircle, Sparkles, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CodexAuthStart } from "./ai-agent-event-utils.js";
import { aiPolicyChanged } from "./ai-readiness.js";
import { AiSignInCode, useAiSignInWait } from "./ai-sign-in.js";
import { ApiError, apiGet, apiPatch, apiPost, type InviteCreateInfo } from "./api.js";
import { browserUuid } from "./browser-uuid.js";
import { t } from "./i18n.js";
import type { SetupStep } from "./setup-wizard-state.js";
import { absoluteInviteUrl } from "./startup-state.js";
import { WizardRoom, WizardStage, WizardStatus } from "./wizard-stage.js";

interface InstallationPolicy {
  enabled: boolean;
  contextScopes: AiContextScope[];
  retentionDays: number;
  providerTransmissionDisclosure: string;
  environmentEnabled: boolean | null;
  revision: number;
}

interface EffectivePolicy {
  enabled: boolean;
  contextScopes: AiContextScope[];
  readinessIssues: string[];
  installation: InstallationPolicy;
  campaign: { revision: number };
  provider?: { status: "configured" | "unavailable" };
}

export interface SetupWizardProps {
  campaignId: string;
  campaignName: string;
  /** A server admin can switch AI on for the server and sign it in. Any other GM decides for their table. */
  admin: boolean;
  /** Table sounds are off, so he starts out silent too. */
  quiet?: boolean;
  step: SetupStep;
  onStep(step: SetupStep): void;
  onClose(): void;
}

const message = (error: unknown) => error instanceof Error ? error.message : String(error);
const total = 4;

export default function SetupWizard(props: SetupWizardProps) {
  const { campaignId, step, onStep, onClose } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const [policy, setPolicy] = useState<EffectivePolicy>();
  const [signedIn, setSignedIn] = useState(false);
  const [links, setLinks] = useState<string[]>([]);
  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  return <dialog ref={dialog} className="setup-wizard-dialog" aria-labelledby="setup-wizard-title" aria-modal="true" onKeyDown={(event) => event.stopPropagation()}
    onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <div className="setup-wizard"><WizardRoom quiet={props.quiet}>
      {step === "ai" && <AiStep {...props} policy={policy} onPolicy={setPolicy} />}
      {step === "openai" && <OpenAiStep campaignId={campaignId} admin={props.admin} onSignedIn={() => setSignedIn(true)} onNext={() => onStep("party")} />}
      {step === "party" && <PartyStep campaignId={campaignId} links={links} onLinks={setLinks} onNext={() => onStep("done")} />}
      {step === "done" && <DoneStep {...props} aiOn={policy?.enabled} gmNotes={policy?.contextScopes.includes("gm_private")} signedIn={signedIn} invited={links.length} onNext={onClose} />}
      <button className="setup-wizard-close" type="button" aria-label={t("Close setup")} onClick={() => onClose()}><X size={20} aria-hidden="true" /></button>
    </WizardRoom></div>
  </dialog>;
}

function AiStep({ campaignId, campaignName, admin, policy, onPolicy, onStep }: SetupWizardProps & { policy?: EffectivePolicy; onPolicy(policy: EffectivePolicy): void }) {
  const [choice, setChoice] = useState<"notes" | "public" | "off">();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const path = `/api/v1/campaigns/${encodeURIComponent(campaignId)}/ai/policy`;
  const saved = useRef(onPolicy);
  useLayoutEffect(() => { saved.current = onPolicy; });
  useEffect(() => {
    const controller = new AbortController();
    apiGet<EffectivePolicy>(path, { signal: controller.signal }).then(
      (next) => { if (!controller.signal.aborted) saved.current(next); },
      (failure) => { if (!controller.signal.aborted) setError(message(failure)); },
    );
    return () => controller.abort();
  }, [path, attempt]);

  async function save() {
    if (choice === "off") return onStep("party");
    if (!policy || !choice || busy) return;
    setBusy(true);
    setError("");
    const contextScopes: AiContextScope[] = choice === "notes" ? ["public", "gm_private"] : ["public"];
    let { installation } = policy;
    const terms = () => ({ enabled: true, retentionDays: installation.retentionDays, providerTransmissionDisclosure: installation.providerTransmissionDisclosure });
    try {
      // Other tables keep what they already had: the server's own setting only ever grows here.
      const wanted = [...new Set([...(installation.enabled ? installation.contextScopes : []), ...contextScopes])];
      if (admin && (!installation.enabled || wanted.length > installation.contextScopes.length)) {
        installation = await apiPatch<InstallationPolicy>("/api/v1/admin/ai/policy", { ...terms(), contextScopes: wanted, expectedRevision: installation.revision }, { idempotencyKey: browserUuid() });
      }
      const next = await apiPatch<EffectivePolicy>(path, { ...terms(), contextScopes, expectedRevision: policy.campaign.revision }, { idempotencyKey: browserUuid() });
      onPolicy(next);
      aiPolicyChanged();
      if (next.enabled) onStep("openai");
      else setError(next.readinessIssues.join(" ") || t("AI is still off for this table."));
    } catch (failure) {
      setError(message(failure));
      setAttempt(attempt + 1); // Someone else may have changed it, or half of this may have been saved.
    } finally {
      setBusy(false);
    }
  }

  const title = t("Turn on AI?");
  const stage = { title, step: 1, steps: total };
  const later = <button className="primary-button" type="button" onClick={() => onStep("party")}>{t("Continue")} <ChevronRight size={18} aria-hidden="true" /></button>;
  if (!policy) return <WizardStage {...stage} mood="thinking" says={t("One moment. I'm consulting the scrolls.")}>
    <WizardStatus error={error}>{t("Checking this server's AI settings...")}</WizardStatus>
    {error && <div className="wizard-actions"><button type="button" onClick={() => { setError(""); setAttempt(attempt + 1); }}>{t("Try again")}</button>{later}</div>}
  </WizardStage>;
  if (policy.provider?.status !== "configured") return <WizardStage {...stage} mood="thinking" says={t("Hm. My crystal ball isn't plugged in.")}>
    <p>{t("This server has no AI provider, so there is nothing to turn on. Everything else works without it.")}</p>{later}
  </WizardStage>;
  if (policy.enabled) return <WizardStage {...stage} mood="delighted" says={t("Somebody has already lit this lantern. Splendid.")}>
    <p>{t("AI is on for {0}. You can change what it sees in AI Studio, under Ops.", campaignName)}</p>
    <button className="primary-button" type="button" onClick={() => onStep("openai")}>{t("Continue")} <ChevronRight size={18} aria-hidden="true" /></button>
  </WizardStage>;
  if (policy.installation.environmentEnabled === false) return <WizardStage {...stage} mood="thinking" says={t("There's a ward on this door, and it isn't one of mine.")}>
    <p>{t("The server's own settings keep AI off. Remove OTTE_AI_ENABLED from them and restart the server, and I can turn it on here.")}</p>{later}
  </WizardStage>;
  if (!admin && !policy.installation.enabled) return <WizardStage {...stage} mood="thinking" says={t("This one needs a bigger hat than either of ours.")}>
    <p>{t("AI is off for the whole server. Ask a server admin to turn it on, then open me again.")}</p>{later}
  </WizardStage>;
  return <WizardStage {...stage} mood={busy ? "casting" : "greeting"} says={t("I can call up a spirit that drafts encounters, paints maps and keeps your notes. It only sees what you show it.")}>
    <form aria-busy={busy} onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <fieldset disabled={busy}>
        <legend>{t("What may AI read in {0}?", campaignName)}</legend>
        <label className="wizard-choice"><input type="radio" name="ai-choice" required checked={choice === "notes"} onChange={() => setChoice("notes")} />
          <strong>{t("Everything, including my GM notes")}</strong><small>{t("Best for planning. Your secrets are sent to OpenAI too.")}</small></label>
        <label className="wizard-choice"><input type="radio" name="ai-choice" checked={choice === "public"} onChange={() => setChoice("public")} />
          <strong>{t("Only what players can see")}</strong><small>{t("Hidden notes, monsters and secrets stay on this server.")}</small></label>
        <label className="wizard-choice"><input type="radio" name="ai-choice" checked={choice === "off"} onChange={() => setChoice("off")} />
          <strong>{t("No AI for now")}</strong><small>{t("Nothing is sent. You can turn it on later.")}</small></label>
      </fieldset>
      <p>{t("What AI reads is sent to OpenAI, which keeps it under its own rules. This server deletes its own AI history after {0} days.", policy.installation.retentionDays)}</p>
      <WizardStatus error={error}>{busy ? t("Turning on AI...") : ""}</WizardStatus>
      <button className="primary-button" type="submit" disabled={busy || !choice}><Sparkles size={18} aria-hidden="true" /> {choice === "off" ? t("Continue without AI") : t("Turn on AI")}</button>
    </form>
  </WizardStage>;
}

type SignIn = { kind: "starting" | "in" | "failed" | "ask" } | { kind: "code"; auth: CodexAuthStart };

function OpenAiStep({ campaignId, admin, onSignedIn, onNext }: { campaignId: string; admin: boolean; onSignedIn(): void; onNext(): void }) {
  const [state, setState] = useState<SignIn>({ kind: "starting" });
  const [attempt, setAttempt] = useState(0);
  const told = useRef(onSignedIn);
  useLayoutEffect(() => { told.current = onSignedIn; });
  useEffect(() => {
    const controller = new AbortController();
    const settle = (next: SignIn) => {
      if (controller.signal.aborted) return;
      setState(next);
      if (next.kind === "in") told.current();
    };
    const asked = admin
      ? apiPost<{ signedIn: boolean; codexAuth?: CodexAuthStart }>("/api/v1/admin/ai/sign-in", {}, { signal: controller.signal })
      : apiGet<{ signedIn: boolean; codexAuth?: CodexAuthStart }>(`/api/v1/campaigns/${encodeURIComponent(campaignId)}/ai/sign-in`, { signal: controller.signal });
    asked.then(({ signedIn, codexAuth }) => settle(signedIn ? { kind: "in" } : codexAuth ? { kind: "code", auth: codexAuth } : { kind: "ask" }), () => settle({ kind: "failed" }));
    return () => controller.abort();
  }, [admin, campaignId, attempt]);
  const again = () => { setState({ kind: "starting" }); setAttempt(attempt + 1); };
  const signedIn = () => { setState({ kind: "in" }); onSignedIn(); };

  const stage = { title: t("Sign in to OpenAI"), step: 2, steps: total };
  const later = <button type="button" onClick={onNext}>{t("Do this later")}</button>;
  if (state.kind === "code") return <WizardStage {...stage} mood="greeting" says={t("Say the magic word on OpenAI's page. I'll wait here and pretend not to watch.")}>
    <CodeWait key={state.auth.userCode ?? state.auth.loginId} campaignId={campaignId} auth={state.auth} onSignedIn={signedIn} onAgain={again} />
    <div className="wizard-actions">{later}</div>
  </WizardStage>;
  if (state.kind === "in") return <WizardStage {...stage} mood="delighted" says={t("It answered! It says hello, and that it likes your dice.")}>
    <p role="status">{t("This server is signed in to OpenAI. AI is ready.")}</p>
    <button className="primary-button" type="button" onClick={onNext}>{t("Continue")} <ChevronRight size={18} aria-hidden="true" /></button>
  </WizardStage>;
  if (state.kind === "ask") return <WizardStage {...stage} mood="thinking" says={t("So close. This last lock isn't yours to open.")}>
    <p>{t("AI features here use the server's ChatGPT account, and it is signed out. Ask a server admin to sign in.")}</p>
    <button className="primary-button" type="button" onClick={onNext}>{t("Continue")} <ChevronRight size={18} aria-hidden="true" /></button>
  </WizardStage>;
  if (state.kind === "failed") return <WizardStage {...stage} mood="thinking" says={t("Bother. The spirit isn't picking up.")}>
    <p role="alert">{t("The server couldn't start its AI program. Its log says why. You can carry on and try again later.")}</p>
    <div className="wizard-actions">{later}<button className="primary-button" type="button" onClick={again}>{t("Try again")}</button></div>
  </WizardStage>;
  return <WizardStage {...stage} mood="casting" says={t("Knocking on OpenAI's door. The first knock takes the longest.")}>
    <p className="ai-sign-in-wait" role="status"><LoaderCircle size={15} aria-hidden="true" /> {t("Asking OpenAI for a code...")}</p>
    <div className="wizard-actions">{later}</div>
  </WizardStage>;
}

function CodeWait({ campaignId, auth, onSignedIn, onAgain }: { campaignId: string; auth: CodexAuthStart; onSignedIn(): void; onAgain(): void }) {
  const expired = useAiSignInWait(campaignId, onSignedIn);
  const url = auth.authUrl ?? auth.verificationUrl;
  if (expired) return <>
    <p role="status">{t("This sign-in has expired.")}</p>
    <button className="primary-button" type="button" onClick={onAgain}>{t("Start again")}</button>
  </>;
  return <>
    <p>{t("AI here uses one ChatGPT account for the whole server. Sign in once and everyone you allow can use it.")}</p>
    {auth.userCode && <AiSignInCode className="wizard-code" code={auth.userCode} />}
    {url && <a className="primary-button" href={url} target="_blank" rel="noopener noreferrer"><ExternalLink size={18} aria-hidden="true" /> {t("Go to OpenAI sign-in")}</a>}
    <p className="ai-sign-in-wait" role="status"><LoaderCircle size={15} aria-hidden="true" /> {t("Waiting for you to sign in")}</p>
  </>;
}

function PartyStep({ campaignId, links, onLinks, onNext }: { campaignId: string; links: string[]; onLinks(links: string[]): void; onNext(): void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
  async function invite() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const { acceptUrl } = await apiPost<InviteCreateInfo>(`/api/v1/campaigns/${encodeURIComponent(campaignId)}/invites`, { role: "player" }, { idempotencyKey: browserUuid() });
      onLinks([...links, absoluteInviteUrl(acceptUrl)]);
    } catch (failure) {
      setError(failure instanceof ApiError && failure.status === 403 ? t("Your account can't invite players to this table.") : message(failure));
    } finally {
      setBusy(false);
    }
  }
  const copy = (link: string) => void Promise.resolve(navigator.clipboard?.writeText(link) ?? Promise.reject(new Error("No clipboard")))
    .then(() => setCopied(link), () => setError(t("Copying is blocked here. Select the link instead.")));
  return <WizardStage title={t("Gather your party")} step={3} steps={total} mood={busy ? "casting" : links.length ? "delighted" : "greeting"}
    says={links.length ? t("One portal, freshly opened. Each lets a single adventurer through.") : t("A wizard is never early, but players are always late. Best invite them now.")}>
    <p>{t("Send each player their own link. It works once, and lets them make an account and join this table.")}</p>
    {links.length > 0 && <ul className="wizard-links">{links.map((link, index) => <li key={link}>
      <input readOnly aria-label={t("Invite link {0}", index + 1)} value={link} onFocus={(event) => event.target.select()} />
      <button type="button" onClick={() => copy(link)}><Copy size={16} aria-hidden="true" /> {copied === link ? t("Copied") : t("Copy")}</button>
    </li>)}</ul>}
    <button type="button" disabled={busy} onClick={() => void invite()}><Link size={18} aria-hidden="true" /> {links.length ? t("Make another link") : t("Make an invite link")}</button>
    <WizardStatus error={error}>{busy ? t("Making a link...") : ""}</WizardStatus>
    <button className="primary-button" type="button" onClick={onNext}>{links.length ? t("Continue") : t("Invite players later")} <ChevronRight size={18} aria-hidden="true" /></button>
  </WizardStage>;
}

function DoneStep({ campaignId, campaignName, aiOn, gmNotes, signedIn, invited, onNext }: SetupWizardProps & { aiOn?: boolean; gmNotes?: boolean; signedIn: boolean; invited: number; onNext(): void }) {
  // After a reload this step knows only what the server remembers.
  const [on, setOn] = useState(aiOn);
  const [ready, setReady] = useState(signedIn);
  useEffect(() => {
    if (on !== undefined && (ready || !on)) return;
    const controller = new AbortController();
    const base = `/api/v1/campaigns/${encodeURIComponent(campaignId)}/ai`;
    if (on === undefined) apiGet<EffectivePolicy>(`${base}/policy`, { signal: controller.signal }).then((policy) => { if (!controller.signal.aborted) setOn(policy.enabled); }, () => {});
    else apiGet<{ signedIn: boolean }>(`${base}/sign-in`, { signal: controller.signal }).then((state) => { if (!controller.signal.aborted) setReady(state.signedIn); }, () => {});
    return () => controller.abort();
  }, [campaignId, on, ready]);
  const row = (done: boolean, text: string) => <li data-later={done ? undefined : ""}>{done ? <Check size={18} aria-hidden="true" /> : <Circle size={18} aria-hidden="true" />} {text}</li>;
  return <WizardStage title={t("Your table is ready")} step={4} steps={total} mood="delighted" says={t("There! My finest work since the levitating soup. Go on, roll something.")}>
    <ul className="wizard-summary">
      {row(true, t("{0} is open", campaignName))}
      {!on ? row(false, t("AI is off"))
        : !ready ? row(false, t("AI is on, and still needs an OpenAI sign-in"))
        : row(true, gmNotes === false ? t("AI is on, without your GM notes") : t("AI is on and signed in"))}
      {invited ? row(true, invited === 1 ? t("1 invite link made") : t("{0} invite links made", invited)) : row(false, t("No invites yet. They live in Manage, under People."))}
    </ul>
    <p>{t("Need me again? Search for \"setup wizard\" from the table's search box.")}</p>
    <button className="primary-button" type="button" onClick={onNext}><Sparkles size={18} aria-hidden="true" /> {t("Open the table")}</button>
  </WizardStage>;
}
