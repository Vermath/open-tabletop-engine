import { useEffect, useState } from "react";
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
  const path = `/api/v1/campaigns/${encodeURIComponent(props.campaignId)}`;

  useEffect(() => {
    const controller = new AbortController();
    setChoices(undefined);
    apiGet<AiModelChoices>(`${path}/ai/models`, { signal: controller.signal }).then(setChoices, () => {
      // Work still runs on the recommended model when the list can't be read.
      if (!controller.signal.aborted) setChoices({ models: [], selectedModel: null, activeModel: null });
    });
    return () => controller.abort();
  }, [path]);

  const { onCodexSound } = props;
  useEffect(() => onCodexSound?.(choices?.audio?.codexSound === true), [choices?.audio?.codexSound, onCodexSound]);

  const pick = async (model: string) => {
    setSaving(true);
    setFailure(undefined);
    try {
      await apiPatch(path, { aiModel: model || null, expectedUpdatedAt: props.campaignUpdatedAt }, { idempotencyKey: `ai-model:${browserUuid()}` });
      setChoices(await apiGet<AiModelChoices>(`${path}/ai/models`));
      props.onChanged();
    } catch (error) {
      setFailure(t("The model wasn't changed: {0}", error instanceof Error ? error.message : String(error)));
    } finally {
      setSaving(false);
    }
  };

  const recommended = choices?.models.find((model) => model.isDefault);
  const active = choices?.models.find((model) => model.id === choices.activeModel);
  const picked = choices?.selectedModel && choices.models.some((model) => model.id === choices.selectedModel) ? choices.selectedModel : "";
  const automatic = recommended ? t("Latest from OpenAI ({0})", recommended.name) : t("Latest from OpenAI");
  return (
    <div className="ai-studio-control ai-model-picker">
      <label>
        <span>{t("AI model")}</span>
        <select value={picked} disabled={!props.canChange || saving || !choices?.models.length} aria-busy={saving || !choices} onChange={(event) => void pick(event.target.value)}>
          <option value="">{choices ? automatic : t("Loading models…")}</option>
          {choices?.models.filter((model) => model.id !== recommended?.id || picked === model.id).map((model) => <option key={model.id} value={model.id}>{model.name}</option>)}
        </select>
      </label>
      {failure ? <small role="alert">{failure}</small>
        : <small>{active && !active.isDefault ? t("AI model: {0}", active.description) : t("AI model: OpenAI's flagship, always up to date")}</small>}
    </div>
  );
}
