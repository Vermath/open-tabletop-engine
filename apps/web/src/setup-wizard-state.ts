import { useEffect, useRef } from "react";
import { devicePreferenceKey, useDevicePreference } from "./device-preference.js";
import type { SessionLaunch } from "./use-session-entry.js";

export const setupSteps = ["ai", "openai", "party", "done"] as const;
export type SetupStep = typeof setupSteps[number];

const isStep = (value: unknown): value is SetupStep | "" => value === "" || setupSteps.includes(value as SetupStep);

/**
 * Where the owner is with Thistlewick. Kept on this device, because signing in to OpenAI
 * leaves the page and a phone may have to load the table again on the way back.
 */
export function useSetupWizard({ campaignId, userId, launch, ready }: { campaignId: string; userId: string; launch: SessionLaunch; ready: boolean }) {
  const [step, setStep] = useDevicePreference<SetupStep | "">(ready ? devicePreferenceKey("setup-wizard", campaignId, userId) : undefined, "", isStep);
  const greeted = useRef<SessionLaunch>(undefined);
  useEffect(() => {
    if (!ready || launch.kind !== "bootstrap" || launch.campaignId !== campaignId || greeted.current === launch) return;
    greeted.current = launch;
    setStep("ai");
  }, [ready, launch, campaignId, setStep]);
  return { step: ready ? step : "" as const, setStep };
}
