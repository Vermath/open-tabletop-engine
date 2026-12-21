import type { CalculationFieldExplanation, RulesSupportBoundary } from "@open-tabletop/core";
import type { ReactNode } from "react";

export const actionRuleSource = "D&D 5e SRD server resolver";

interface ActionBoundaryInput {
  rollId?: string;
  effects?: { type: string }[];
  resourceConsumption?: { amount: number }[];
  blocked?: { code: string; reason: string; supportStatus?: "automated" | "manual" | "unsupported" };
  pendingChoice?: { reason: string };
  pendingSaves?: Array<{ reason: string; requiredForCommit?: boolean }>;
  pendingReactions?: Array<{ reason: string }>;
  manualResolutionRequired?: { reason: string; supportStatus?: "manual" | "unsupported" };
  rolls?: Array<{ rollId?: string; advantageSources?: string[]; disadvantageSources?: string[] }>;
  weaponMastery?: { capability: "automatic" | "choice" | "manual"; status: "awaiting-roll" | "applied" | "not-triggered" | "choice-required" | "manual-step"; message: string; source?: string };
}

export function rulesBoundaryFromCalculation(field: CalculationFieldExplanation): RulesSupportBoundary {
  const sources = unique(field.terms.map((term) => `${term.source.name}${term.source.version ? ` ${term.source.version}` : ""}`));
  const explanation = field.flags.reasons.join(" ");
  if (field.flags.unsupported) {
    return boundary("unsupported", explanation || `${field.label} is outside the supported calculation model.`, sources);
  }
  if (field.flags.manual || field.flags.ambiguous) {
    return boundary("manual", explanation || `${field.label} needs a documented DM decision.`, sources);
  }
  return boundary("automated", `${field.label} is calculated by the server from the ordered sources shown below.`, sources);
}

export function rulesBoundaryFromAction(input: ActionBoundaryInput | undefined, supportsEffect: boolean, applyEffect: boolean): RulesSupportBoundary {
  const sources = unique([
    actionRuleSource,
    ...(input?.rolls ?? []).flatMap((roll) => [...(roll.advantageSources ?? []), ...(roll.disadvantageSources ?? [])]),
    ...(input?.weaponMastery?.source ? [input.weaponMastery.source] : []),
  ]);
  const manualReason = input?.manualResolutionRequired?.reason ? "Manual resolution required: " + input.manualResolutionRequired.reason : "";
  if (applyEffect && !supportsEffect) return boundary("unsupported", manualReason || "Roll the action and resolve its effect at the table.", sources);
  if (manualReason && input?.manualResolutionRequired?.supportStatus === "unsupported") return boundary("unsupported", manualReason, sources);
  if (input?.blocked?.supportStatus === "unsupported") return boundary("unsupported", input.blocked.reason, sources);
  if (manualReason) return boundary("manual", manualReason, sources);
  if (input?.weaponMastery?.status === "choice-required" || input?.weaponMastery?.status === "manual-step" || (input?.weaponMastery?.capability === "manual" && input.weaponMastery.status === "awaiting-roll")) {
    return boundary("manual", input.weaponMastery.message, sources);
  }
  const requiredSave = input?.pendingSaves?.find((save) => save.requiredForCommit)?.reason;
  const pendingReason = input?.pendingChoice?.reason ?? requiredSave ?? input?.pendingReactions?.[0]?.reason;
  if (pendingReason) return boundary("manual", pendingReason, sources);
  if (input?.blocked) return boundary("automated", input.blocked.reason, sources);
  // A healing or damage roll can spend a slot or points even with target changes off.
  // Read the selected action, never a translated spell name or an attack's rider.
  const roll = input?.rollId ?? input?.rolls?.[0]?.rollId;
  if (!applyEffect && supportsEffect && !input?.effects?.length && roll && /-(healing|damage)$/.test(roll)) {
    const cost = input?.resourceConsumption?.some((row) => row.amount > 0);
    return boundary("automated", cost
      ? "Apply to target is off. This spends the listed resources without changing HP."
      : "Apply to target is off. This records the result without changing HP.", sources);
  }
  return boundary("automated", applyEffect ? "The server applies the reviewed effects on use." : "The server records the roll on use.", sources);
}

export function rulesBoundaryFromSpell(input: { supported: boolean; automation: "preview_only" | "schedule_template" | "manual"; manualSteps: string[]; warnings: string[]; source: string }): RulesSupportBoundary {
  if (!input.supported) return boundary("unsupported", input.warnings[0] ?? "This spell helper is outside the supported typed rules model.", [input.source]);
  if (input.automation !== "schedule_template" || input.manualSteps.length > 0) {
    return boundary("manual", input.manualSteps[0] ?? "The preview is supported, but a DM must resolve the remaining outcome.", [input.source]);
  }
  return boundary("automated", "The server produced a typed effect schedule from this reviewed spell helper.", [input.source]);
}

export function RulesSupportBoundaryNotice(props: { boundary: RulesSupportBoundary; blocked?: boolean; children?: ReactNode }) {
  const label = props.blocked ? "Blocked" : props.boundary.label;
  return (
    <div className={`rules-support-boundary rules-support-${props.boundary.status}`} data-blocked={props.blocked || undefined} role="note" aria-label={`Rules support: ${label}`}>
      <div className="combatant-header">
        <strong>{label}</strong>
      </div>
      <p>{props.boundary.explanation}</p>
      {props.boundary.sources.length > 0 && <small>Source{props.boundary.sources.length === 1 ? "" : "s"}: {props.boundary.sources.join(", ")}</small>}
      {props.boundary.nextAction && <p>{props.boundary.nextAction}</p>}
      {props.children}
    </div>
  );
}

function boundary(status: RulesSupportBoundary["status"], explanation: string, sources: string[]): RulesSupportBoundary {
  if (status === "manual") return { status, label: "DM decision", explanation, nextAction: "Record the DM’s ruling and complete any required choices.", sources };
  if (status === "unsupported") return { status, label: "Unsupported", explanation, nextAction: "No automatic mutation will be made. Resolve it with a documented manual ruling or supported homebrew override.", sources };
  return { status, label: "Automated", explanation, sources };
}

function unique(values: string[]): string[] {
  return values.map((value) => value.trim()).filter((value, index, all) => Boolean(value) && all.indexOf(value) === index);
}
