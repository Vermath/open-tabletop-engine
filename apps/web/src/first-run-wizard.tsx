import { ChevronLeft, ChevronRight, Eye, EyeOff, Sparkles } from "lucide-react";
import { useRef, useState } from "react";
import vault from "../../api/demo-art/previews/ember-vault-thumbnail.webp?url";
import { t } from "./i18n.js";
import { LanguagePicker } from "./language-picker.js";
import { WizardRoom, WizardStage, WizardStatus } from "./wizard-stage.js";

export interface FirstOwner {
  email: string;
  displayName: string;
  password: string;
  campaignName: string;
  starterAdventure?: "ember-vault";
}

/** A new server's first screens. Nothing is saved until the last one. */
export default function FirstRunWizard({ emailDelivery, onCreate }: { emailDelivery: boolean; onCreate(owner: FirstOwner): Promise<void> }) {
  const [step, setStep] = useState<"hello" | "owner" | "table">("hello");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  // He greets a finished name, not every letter of it.
  const [greeted, setGreeted] = useState("");
  const [password, setPassword] = useState("");
  const [shown, setShown] = useState(false);
  const [vaultMap, setVaultMap] = useState(true);
  const [typedCampaign, setTypedCampaign] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submitting = useRef(false);
  const campaign = typedCampaign ?? (vaultMap ? t("The Ember Vault") : t("First Campaign"));

  async function create() {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      await onCreate({ email: email.trim(), displayName: name.trim(), password, campaignName: campaign.trim(), ...(vaultMap ? { starterAdventure: "ember-vault" as const } : {}) });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      setBusy(false);
    } finally {
      submitting.current = false;
    }
  }

  return <main className="setup-wizard"><WizardRoom>
    {step === "hello" && <WizardStage mood="greeting" step={1} steps={3} title={t("Welcome to your new table")}
      says={t("Well met! I'm Thistlewick, wizard of setup. Yes, an actual wizard. Answer a few questions and I'll conjure the rest.")}>
      <p>{t("First your account, then your first adventure. After that I can switch on AI and invite your players.")}</p>
      <LanguagePicker />
      <button className="primary-button" type="button" onClick={() => setStep("owner")}>{t("Let's begin")} <ChevronRight size={18} aria-hidden="true" /></button>
    </WizardStage>}

    {step === "owner" && <WizardStage mood="thinking" step={2} steps={3} title={t("Create your account")}
      says={greeted ? t("{0}! A fine name. It has excellent runes.", greeted) : t("Every table needs a keeper. What shall I call you?")}>
      <form onSubmit={(event) => { event.preventDefault(); setError(""); setStep("table"); }}>
        <label className="wizard-field">{t("Name")}
          <input aria-label={t("Owner display name")} autoComplete="name" required maxLength={80} pattern=".*\S.*" value={name} placeholder={t("Game Master")} onChange={(event) => setName(event.target.value)} onBlur={() => setGreeted(name.trim())} />
        </label>
        <label className="wizard-field">{t("Email")}
          <input aria-label={t("Owner email")} type="email" autoComplete="email" required value={email} placeholder={t("gm@example.com")} onChange={(event) => setEmail(event.target.value)} />
        </label>
        <div className="wizard-field"><label htmlFor="first-owner-password">{t("Password (at least 8 characters)")}</label>
          <div className="wizard-password">
            <input id="first-owner-password" aria-label={t("Owner password")} type={shown ? "text" : "password"} autoComplete="new-password" minLength={8} required value={password} onChange={(event) => setPassword(event.target.value)} />
            <button type="button" aria-label={shown ? t("Hide password") : t("Show password")} onClick={() => setShown(!shown)}>{shown ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}</button>
          </div>
        </div>
        {!emailDelivery && <p className="wizard-note"><strong>{t("Save this password somewhere safe.")}</strong> {t("This server can't send email yet, so it can't mail you a reset link.")}</p>}
        <div className="wizard-actions">
          <button type="button" onClick={() => setStep("hello")}><ChevronLeft size={18} aria-hidden="true" /> {t("Back")}</button>
          <button className="primary-button" type="submit">{t("Continue")} <ChevronRight size={18} aria-hidden="true" /></button>
        </div>
      </form>
    </WizardStage>}

    {step === "table" && <WizardStage mood={busy ? "casting" : "greeting"} step={3} steps={3} title={t("Pick your first adventure")}
      says={busy ? t("Stand back. Maps can be ticklish while they unroll...") : t("Now for the good bit. I have a vault with a sentry in it, or a clean sheet of parchment.")}>
      <form aria-busy={busy} onSubmit={(event) => { event.preventDefault(); void create(); }}>
        <fieldset disabled={busy}>
          <legend>{t("Start with")}</legend>
          <label className="wizard-choice" data-map="">
            <input type="radio" name="first-map" checked={vaultMap} onChange={() => setVaultMap(true)} />
            <strong>{t("The Ember Vault")}</strong>
            <small>{t("Ready to play, with a map, two heroes and monsters.")}</small>
            <img src={vault} alt="" />
          </label>
          <label className="wizard-choice">
            <input type="radio" name="first-map" checked={!vaultMap} onChange={() => setVaultMap(false)} />
            <strong>{t("An empty map")}</strong>
            <small>{t("Bring your own map and characters.")}</small>
          </label>
          <label className="wizard-field">{t("Campaign name")}
            <input aria-label={t("Initial campaign name")} required maxLength={80} pattern=".*\S.*" value={campaign} onChange={(event) => setTypedCampaign(event.target.value)} />
          </label>
        </fieldset>
        <WizardStatus error={error}>{busy ? t("Making your table...") : ""}</WizardStatus>
        <div className="wizard-actions">
          <button type="button" disabled={busy} onClick={() => { setError(""); setStep("owner"); }}><ChevronLeft size={18} aria-hidden="true" /> {t("Back")}</button>
          <button className="primary-button" type="submit" disabled={busy}><Sparkles size={18} aria-hidden="true" /> {t("Make my table")}</button>
        </div>
      </form>
    </WizardStage>}
  </WizardRoom></main>;
}
