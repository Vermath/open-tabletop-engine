import { Volume2, VolumeX } from "lucide-react";
import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { devicePreferenceKey, useDevicePreference } from "./device-preference.js";
import { t } from "./i18n.js";
import { WizardFigure, type WizardMood } from "./wizard-figure.js";
import { useWizardSpeech } from "./wizard-voice.js";
import "./setup-wizard.css";

interface Line { mood: WizardMood; says: string }
const Speak = createContext<(line: Line) => void>(() => {});
const isBoolean = (value: unknown): value is boolean => typeof value === "boolean";

/** Thistlewick stays put while the questions beside him change, so he can finish a gesture. */
export function WizardRoom({ children, quiet = false }: { children: ReactNode; quiet?: boolean }) {
  const [line, setLine] = useState<Line>({ mood: "greeting", says: "" });
  return <>
    <WizardHost {...line} quiet={quiet} />
    <Speak value={setLine}>{children}</Speak>
  </>;
}

function WizardHost({ mood, says, quiet }: Line & { quiet: boolean }) {
  const [voiceOn, setVoiceOn] = useDevicePreference(devicePreferenceKey("wizard-voice", "device", "anyone"), !quiet, isBoolean);
  const { count, talking, mouthOpen, again } = useWizardSpeech(says, voiceOn);
  return <div className="wizard-host">
    <button className="wizard-poke" type="button" aria-label={t("Hear Thistlewick again")} onClick={again}>
      <WizardFigure mood={mood} talking={talking} mouthOpen={mouthOpen} />
      <span className="wizard-name" aria-hidden="true">Thistlewick</span>
    </button>
    <div className="wizard-speech">
      <p><span className="sr-only">{says}</span><span aria-hidden="true">{says.slice(0, count)}<span className="wizard-unsaid">{says.slice(count)}</span></span></p>
      <button type="button" aria-pressed={voiceOn} aria-label={t("Wizard voice")} title={voiceOn ? t("Mute the wizard") : t("Unmute the wizard")} onClick={() => setVoiceOn(!voiceOn)}>
        {voiceOn ? <Volume2 size={18} aria-hidden="true" /> : <VolumeX size={18} aria-hidden="true" />}
      </button>
    </div>
  </div>;
}

/** One question. The card alone has everything needed to answer it. */
export function WizardStage({ mood, says, title, step, steps, children }: Line & { title: string; step: number; steps: number; children: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const speak = useContext(Speak);
  useLayoutEffect(() => { speak({ mood, says }); }, [speak, mood, says]);
  useLayoutEffect(() => {
    // A dialog that is about to open moves focus itself, to whatever asks for it.
    heading.current?.setAttribute("autofocus", "");
    heading.current?.focus();
    heading.current?.closest(".setup-wizard")?.scrollTo(0, 0);
  }, [title]);
  return <section className="wizard-card" aria-labelledby="setup-wizard-title">
    <ol className="wizard-steps" aria-label={t("Step {0} of {1}", step, steps)}>
      {Array.from({ length: steps }, (_, index) => <li key={index} data-state={index + 1 < step ? "done" : index + 1 === step ? "now" : "next"} aria-current={index + 1 === step ? "step" : undefined} />)}
    </ol>
    <div className="wizard-step" key={title}>
      <h1 id="setup-wizard-title" ref={heading} tabIndex={-1}>{title}</h1>
      {children}
    </div>
  </section>;
}

/** Trouble is announced at once. Everything else waits its turn. */
export function WizardStatus({ error, children }: { error?: string; children?: ReactNode }) {
  return error ? <p className="wizard-status" role="alert">{error}</p> : <p className="wizard-status" role="status">{children}</p>;
}
