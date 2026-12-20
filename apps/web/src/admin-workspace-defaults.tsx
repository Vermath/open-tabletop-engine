import type { OrganizationWorkspace } from "@open-tabletop/core";
import { Check } from "lucide-react";
import { useState } from "react";
import { campaignPermissionTemplates } from "./admin-data.js";
import { formatDateTime } from "./sheet-format.js";

// Only editable fields belong in a draft. Keep identity, owner and revision metadata out.
export function workspaceDefaultFields(workspace?: OrganizationWorkspace) {
  return {
    name: workspace?.name ?? "",
    defaultSystemId: workspace?.defaultSystemId ?? "dnd-5e-srd",
    defaultCampaignVisibility: workspace?.defaultCampaignVisibility ?? "private",
    defaultPermissionTemplate: workspace?.defaultPermissionTemplate ?? "standard",
    defaultInviteRole: workspace?.defaultInviteRole ?? "player",
    defaultSceneName: workspace?.defaultSceneName ?? "Opening Scene",
    defaultSceneFolder: workspace?.defaultSceneFolder ?? "session-0",
    defaultSceneWidth: workspace?.defaultSceneWidth ?? 1200,
    defaultSceneHeight: workspace?.defaultSceneHeight ?? 800,
    defaultSceneGridSize: workspace?.defaultSceneGridSize ?? 50,
    onboardingTitle: workspace?.onboardingTitle ?? "Welcome to the Table",
    onboardingBody: workspace?.onboardingBody ?? ""
  } satisfies Partial<OrganizationWorkspace>;
}

type Fields = ReturnType<typeof workspaceDefaultFields>;

const labels: Record<keyof Fields, string> = {
  name: "Name",
  defaultSystemId: "Rules system",
  defaultCampaignVisibility: "Visibility",
  defaultPermissionTemplate: "Permission template",
  defaultInviteRole: "Invite role",
  defaultSceneName: "Scene name",
  defaultSceneFolder: "Scene folder",
  defaultSceneWidth: "Scene width",
  defaultSceneHeight: "Scene height",
  defaultSceneGridSize: "Grid size",
  onboardingTitle: "Onboarding title",
  onboardingBody: "Onboarding body",
};

interface Editor {
  draft?: { base: Fields; values: Fields };
  saving?: boolean;
  status: string;
}

// Workspace values arrive in new snapshots. Only fields the editor actually
// changed should be reapplied to a more recent copy or sent back to the host.
export function workspaceEdits(base: Fields, values: Fields) {
  return Object.fromEntries(changedKeys(base, values).map(key => [key, values[key]])) as Partial<Fields>;
}

function changedKeys(base: Fields, values: Fields) {
  return (Object.keys(base) as (keyof Fields)[]).filter(key => base[key] !== values[key]);
}

export function workspaceDefaultsSaved({ draft }: Editor, submitted: Fields, confirmed: Fields): Editor {
  const edits = draft && workspaceEdits(submitted, draft.values);
  const values = { ...confirmed, ...edits };
  if (changedKeys(confirmed, values).length) {
    return { draft: { base: confirmed, values }, status: "Workspace defaults saved. Your latest edits are unsaved." };
  }
  return { status: "Workspace defaults saved" };
}

interface Props {
  workspace?: OrganizationWorkspace;
  systemOptions: readonly string[];
  onSave(input: Partial<Fields>): Promise<OrganizationWorkspace | void>;
}

export function AdminWorkspaceDefaults({ workspace, systemOptions, onSave }: Props) {
  const [editor, setEditor] = useState<Editor>({ status: "No workspace defaults saved this session" });
  const saved = workspaceDefaultFields(workspace);
  const values = editor.draft?.values ?? saved;
  const changed = editor.draft && !editor.saving ? changedKeys(editor.draft.base, saved) : [];
  const disabled = !workspace || editor.saving || changed.length > 0 || !changedKeys(saved, values).length ||
    !values.name.trim() || !values.defaultSystemId.trim() || !values.defaultSceneName.trim() || !values.onboardingTitle.trim() ||
    values.defaultSceneWidth <= 0 || values.defaultSceneHeight <= 0 || values.defaultSceneGridSize <= 0;

  function edit(patch: Partial<Fields>) {
    setEditor((current) => {
      const base = current.draft?.base ?? saved;
      const next = { ...(current.draft?.values ?? saved), ...patch };
      if (!current.saving && !changedKeys(base, next).length) return { status: "No unsaved changes" };
      return {
        saving: current.saving,
        draft: { base, values: next },
        status: current.saving ? "Saving earlier changes. Your latest edits are unsaved." : "Unsaved changes"
      };
    });
  }

  function reapply() {
    if (!editor.draft) return;
    const next = { ...saved, ...workspaceEdits(editor.draft.base, values) };
    setEditor(changedKeys(saved, next).length
      ? { draft: { base: saved, values: next }, status: "Edits reapplied. Review before saving." }
      : { status: "Loaded current workspace defaults" });
  }

  async function save() {
    if (disabled) return;
    setEditor((current) => ({ ...current, saving: true, status: "Saving workspace defaults" }));
    try {
      const result = await onSave(workspaceEdits(saved, values));
      if (!result) throw new Error("The workspace changed before the save was confirmed.");
      const confirmed = workspaceDefaultFields(result);
      setEditor((current) => workspaceDefaultsSaved(current, values, confirmed));
    } catch (error) {
      setEditor((current) => ({ ...current, saving: false, status: error instanceof Error ? error.message : String(error) }));
    }
  }

  return (
    <section className="admin-section" aria-label="Organization workspace defaults">
      <div className="operator-heading">
        <div className="section-title">Workspace Defaults</div>
        <strong>{workspace ? formatDateTime(workspace.updatedAt) : "not loaded"}</strong>
      </div>
      <form className="operator-item admin-item admin-form" onSubmit={(event) => { event.preventDefault(); void save(); }}>
        <div className="operator-row">
          <span>{workspace?.id ?? "organization workspace"}</span>
          <strong>{values.defaultCampaignVisibility}</strong>
        </div>
        <div className="admin-form-grid">
          <label>
            <span>{labels.name}</span>
            <input aria-label="Workspace default name" value={values.name} onChange={(event) => edit({ name: event.target.value })} />
          </label>
          <label>
            <span>{labels.defaultSystemId}</span>
            <select aria-label="Workspace default rules system" value={values.defaultSystemId} onChange={(event) => edit({ defaultSystemId: event.target.value })}>
              {!systemOptions.includes(values.defaultSystemId) && <option>{values.defaultSystemId}</option>}
              {systemOptions.map((systemId) => (
                <option key={systemId} value={systemId}>{systemId}</option>
              ))}
            </select>
          </label>
          <label>
            <span>{labels.defaultCampaignVisibility}</span>
            <select aria-label="Workspace default campaign visibility" value={values.defaultCampaignVisibility} onChange={(event) => edit({ defaultCampaignVisibility: event.target.value as Fields["defaultCampaignVisibility"] })}>
              <option value="private">Private</option>
              <option value="invite_only">Invite only</option>
              <option value="public">Public</option>
            </select>
          </label>
          <label>
            <span>{labels.defaultPermissionTemplate}</span>
            <select aria-label="Workspace default permission template" value={values.defaultPermissionTemplate} onChange={(event) => edit({ defaultPermissionTemplate: event.target.value as Fields["defaultPermissionTemplate"] })}>
              {campaignPermissionTemplates.map((template) => (
                <option key={template.id} value={template.id}>{template.label}</option>
              ))}
            </select>
          </label>
          <label>
            <span>{labels.defaultInviteRole}</span>
            <select aria-label="Workspace default invite role" value={values.defaultInviteRole} onChange={(event) => edit({ defaultInviteRole: event.target.value as Fields["defaultInviteRole"] })}>
              <option value="player">Player</option>
              <option value="observer">Observer</option>
              <option value="assistant_gm">Assistant GM</option>
              <option value="gm">GM</option>
            </select>
          </label>
          <label>
            <span>{labels.defaultSceneName}</span>
            <input aria-label="Workspace default scene name" value={values.defaultSceneName} onChange={(event) => edit({ defaultSceneName: event.target.value })} />
          </label>
          <label>
            <span>{labels.defaultSceneFolder}</span>
            <input aria-label="Workspace default scene folder" value={values.defaultSceneFolder} onChange={(event) => edit({ defaultSceneFolder: event.target.value })} />
          </label>
          <label>
            <span>{labels.defaultSceneWidth}</span>
            <input aria-label="Workspace default scene width" type="number" min={1} value={values.defaultSceneWidth} onChange={(event) => edit({ defaultSceneWidth: Number(event.target.value) })} />
          </label>
          <label>
            <span>{labels.defaultSceneHeight}</span>
            <input aria-label="Workspace default scene height" type="number" min={1} value={values.defaultSceneHeight} onChange={(event) => edit({ defaultSceneHeight: Number(event.target.value) })} />
          </label>
          <label>
            <span>{labels.defaultSceneGridSize}</span>
            <input aria-label="Workspace default grid size" type="number" min={1} value={values.defaultSceneGridSize} onChange={(event) => edit({ defaultSceneGridSize: Number(event.target.value) })} />
          </label>
          <label>
            <span>{labels.onboardingTitle}</span>
            <input aria-label="Workspace default onboarding title" value={values.onboardingTitle} onChange={(event) => edit({ onboardingTitle: event.target.value })} />
          </label>
          <label>
            <span>{labels.onboardingBody}</span>
            <textarea aria-label="Workspace default onboarding body" value={values.onboardingBody} onChange={(event) => edit({ onboardingBody: event.target.value })} />
          </label>
        </div>
        {changed.length > 0 ? <>
          <p className="admin-status" role="alert">Workspace defaults changed elsewhere. Review the saved values before continuing.</p>
          <ul>
            {changed.map(key => (
              <li key={key}>
                {labels[key]} · <strong>{saved[key] || "(empty)"}</strong>
              </li>
            ))}
          </ul>
          <button className="ghost-button wide" type="button" onClick={reapply}>Reapply my edits for review</button>
          <button className="ghost-button wide" type="button" onClick={() => setEditor({ status: "Loaded current workspace defaults" })}>
            Discard edits and load current defaults
          </button>
        </> : <p className="admin-status" role="status">{editor.status}</p>}
        <button className="ghost-button wide" type="submit" disabled={disabled}>
          <Check size={14} /> Save workspace defaults
        </button>
      </form>
    </section>
  );
}
