import { useEffect, useRef, useState } from "react";
import { apiGet, apiPatch } from "./api.js";
import { browserUuid } from "./browser-uuid.js";
import { t } from "./i18n.js";

interface AiModelChoices {
  models: Array<{ id: string; name: string; description: string; isDefault: boolean }>;
  /** What this campaign picked. Nothing means it follows OpenAI's recommendation. */
  selectedModel: string | null;
  activeModel: string | null;
  audio?: { codexSound: boolean };
}

/** Says which model answers, and lets a campaign editor pick another. */
export function AiModelPicker(props: { campaignId: string; campaignUpdatedAt?: string; canChange: boolean; onChanged(): void; onCodexSound?(available: boolean): void }) {
  const [choices, setChoices] = useState<AiModelChoices>();
  const [failure, setFailure] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [readIssue, setReadIssue] = useState<"initial" | "saved">();
  const lifetime = useRef<AbortController | null>(null);
  const path = `/api/v1/campaigns/${encodeURIComponent(props.campaignId)}`;

  async function readModels(signal: AbortSignal, reason: "initial" | "saved") {
    try {
      const next = await apiGet<AiModelChoices>(`${path}/ai/models`, { signal });
      if (signal.aborted) return;
      setChoices(next);
      setReadIssue(undefined);
    } catch {
      if (!signal.aborted) setReadIssue(reason);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    setChoices(undefined);
    setReadIssue(undefined);
    setFailure(undefined);
    setSaving(false);
    void readModels(controller.signal, "initial");
    return () => controller.abort();
  }, [path]);

  const { onCodexSound } = props;
  useEffect(() => onCodexSound?.(choices?.audio?.codexSound === true), [choices?.audio?.codexSound, onCodexSound]);

  const refreshList = async () => {
    const signal = lifetime.current?.signal;
    if (!signal || signal.aborted || saving) return;
    setSaving(true);
    await readModels(signal, readIssue ?? "initial");
    if (!signal.aborted) setSaving(false);
  };

  const pick = async (model: string) => {
    const signal = lifetime.current?.signal;
    if (!signal || signal.aborted || saving) return;
    setSaving(true);
    setFailure(undefined);
    setReadIssue(undefined);
    let saved: { aiModel?: string };
    try {
      saved = await apiPatch(path, { aiModel: model || null, expectedUpdatedAt: props.campaignUpdatedAt },
        { idempotencyKey: `ai-model:${browserUuid()}`, signal });
    } catch (error) {
      if (!signal.aborted) {
        setFailure(t("The model wasn't changed: {0}", error instanceof Error ? error.message : String(error)));
        setSaving(false);
      }
      return;
    }
    if (signal.aborted) return;
    // The campaign write is authoritative even if the provider's model list is offline.
    setChoices(current => current && { ...current, selectedModel: saved.aiModel ?? null, activeModel: saved.aiModel ?? null });
    props.onChanged();
    await readModels(signal, "saved");
    if (!signal.aborted) setSaving(false);
  };

  const recommended = choices?.models.find((model) => model.isDefault);
  const active = choices?.models.find((model) => model.id === choices.activeModel);
  const picked = choices?.selectedModel && choices.models.some((model) => model.id === choices.selectedModel) ? choices.selectedModel : "";
  const automatic = recommended ? t("Latest from OpenAI ({0})", recommended.name) : t("Latest from OpenAI");
  return (
    <div className="ai-studio-control ai-model-picker">
      <label>
        <span>{t("AI model")}</span>
        <select value={picked} disabled={!props.canChange || saving || !choices?.models.length} aria-busy={saving || (!choices && !readIssue)} onChange={(event) => void pick(event.target.value)}>
          <option value="">{choices ? automatic : readIssue ? t("Models unavailable") : t("Loading models…")}</option>
          {choices?.models.filter((model) => model.id !== recommended?.id || picked === model.id).map((model) => <option key={model.id} value={model.id}>{model.name}</option>)}
        </select>
      </label>
      {readIssue ? <>
        <small role="alert">{readIssue === "saved" ? t("Model saved. The model list couldn't refresh.") : t("The model list couldn't load.")}</small>
        <button type="button" disabled={saving} onClick={() => void refreshList()}>{t("Refresh models")}</button>
      </> : failure ? <small role="alert">{failure}</small>
        : <small>{active && !active.isDefault ? t("AI model: {0}", active.description) : t("AI model: OpenAI's flagship, always up to date")}</small>}
    </div>
  );
}
