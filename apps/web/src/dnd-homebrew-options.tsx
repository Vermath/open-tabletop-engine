import { useEffect, useState } from "react";
import type { CharacterOriginsInfo } from "./character-creator-dialog.js";
import { apiGet } from "./api.js";
import { parseList } from "./dnd-builder-inputs.js";

export type HomebrewOrigins = Pick<CharacterOriginsInfo, "skills" | "classSkillChoices">;

export function useHomebrewOrigins(campaignId: string, needed: boolean) {
  const [origin, setOrigin] = useState<HomebrewOrigins>();
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!needed || origin) return;
    const controller = new AbortController();
    setError("");
    apiGet<HomebrewOrigins>("/api/v1/campaigns/" + encodeURIComponent(campaignId) + "/systems/dnd-5e-srd/character-origins",
      { signal: controller.signal }).then(({ skills, classSkillChoices }) => {
        if (!controller.signal.aborted) setOrigin({ skills, classSkillChoices });
      }).catch(() => {
        if (!controller.signal.aborted) setError("Could not load class and skill options.");
      });
    return () => controller.abort();
  }, [needed, campaignId, origin, retry]);

  const notice = needed && !origin && (error
    ? <div className="inline-error" role="alert">{error} <button type="button" className="ghost-button small" onClick={() => setRetry((count) => count + 1)}>Try again</button></div>
    : <small role="status">Loading class and skill options…</small>);
  return { origin, notice };
}

export function optionList(value: unknown) {
  if (typeof value === "string") return parseList(value);
  return Array.isArray(value) ? value.filter((row): row is string => typeof row === "string") : [];
}

export function skillId(value: string) {
  return value.trim().replace(/([a-z])([A-Z])/g, "$1-$2").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

export function skillOptions(origin?: HomebrewOrigins) {
  return origin?.skills.map(({ id, label }) => ({ value: id, label })) ?? [];
}
