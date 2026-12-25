import type { AdvancementSkillPool } from "@open-tabletop/api-contracts/character-progression";
import type { Actor, Dnd5eSrdPendingAdvancement } from "@open-tabletop/core";
import { ChevronRight, Plus, RefreshCw, Swords, Upload, UserPlus } from "lucide-react";
import { CampaignPluginMarketplace, type CampaignPluginMarketplaceProps } from "./campaign-plugin-marketplace.js";
import { dnd5eSrdArcaneRecoverySelection } from "./actor-sheet-model.js";
import type { CharacterTemplateInfo, SystemRuntimeInfo } from "./api.js";
import { DeclarativeSystemControls, type SystemManagementContext } from "./declarative-system-controls.js";
import { SheetBuilderLauncher } from "./sheet-builder-launcher.js";
import { formatNumber } from "./sheet-format.js";
import { systemRollId, systemRollLabel, type AdvancementOptionInfo } from "./system-actions.js";
import { AdvancementFlow, type AdvancementChoicePayload, type AdvancementFeatInfo, type AdvancementMulticlassOption, type AdvancementPreviewEnvelope, type AdvancementSubclassOption, type AdvancementWeaponMasteryInfo } from "./advancement-flow.js";
import type { AdvancementSpellPathInfo } from "./advancement-spell-choices.js";
import { HitDiceRestCard, type ActorRestOptions, type RestPreviewEnvelope } from "./hit-dice-rest-card.js";
export { initialPluginInstallPermissions, pluginInstallActionLabel, pluginVersionReview } from "./campaign-plugin-marketplace.js";

export { DeclarativeSystemControls, type SystemManagementContext };

export function SdkPanel(props: CampaignPluginMarketplaceProps & { systems: SystemRuntimeInfo[]; characterTemplates: CharacterTemplateInfo[]; actor?: Actor; advancementOptions: AdvancementOptionInfo[]; advancementGrantsFeat: boolean; advancementFeats: AdvancementFeatInfo[]; multiclassOptions: AdvancementMulticlassOption[]; skillPool?: AdvancementSkillPool; advancementClassName?: string; nextClassLevel?: number; requiresSubclass?: boolean; subclassOptions: AdvancementSubclassOption[]; weaponMastery?: AdvancementWeaponMasteryInfo; spellAdvancementPaths?: AdvancementSpellPathInfo[]; pendingAdvancement?: Dnd5eSrdPendingAdvancement; importedActor?: Actor; createdMonster?: Actor; onInstallSystem(system: SystemRuntimeInfo): void; onCreateCharacter(template: CharacterTemplateInfo): void; onOpenCharacterCreator(): void; onImportCharacter(): void; onCreateMonster(): void; onPreviewActor(optionId: string | undefined, choices: AdvancementChoicePayload, idempotencyKey: string): Promise<AdvancementPreviewEnvelope>; onAdvanceActor(optionId?: string, choices?: AdvancementChoicePayload): void | Promise<void>; onCancelPendingAdvancement?(pending: Dnd5eSrdPendingAdvancement): void | Promise<void>; onPreviewRestActor(restType: "short" | "long", options: ActorRestOptions, idempotencyKey: string): Promise<RestPreviewEnvelope>; onRestActor(restType: "short" | "long", options?: ActorRestOptions): void | Promise<void>; onSystemRoll(): void; canInstallSystem: boolean; canCreateActor: boolean; canImportActor: boolean; canAdvanceActor: boolean; canRestActor: boolean; canRollSystem: boolean }) {
  const activeSystem = props.systems.find((system) => system.active) ?? props.systems[0];
  const rollLabel = systemRollLabel(props.actor?.systemId);
  const actorUsesBundledRules = Boolean(props.actor && systemRollId(props.actor.systemId));
  const arcaneRecovery = props.actor ? dnd5eSrdArcaneRecoverySelection(props.actor) : undefined;
  const systemEntrypointLabel = (system: SystemRuntimeInfo) => {
    const entrypoints = [system.entrypoints?.client ? "client" : undefined, system.entrypoints?.server ? "server" : undefined].filter(Boolean);
    return entrypoints.length > 0 ? entrypoints.join("/") : "none";
  };
  const systemSchemaLabel = (system: SystemRuntimeInfo) => {
    const schemas = [system.schemas?.actor ? "actor" : undefined, system.schemas?.item ? "item" : undefined].filter(Boolean);
    return schemas.length > 0 ? schemas.join("/") : "none";
  };
  return (
    <div className="panel-stack">
      <div className="section-title">Runtime SDK</div>
      {props.systemManagement && <SheetBuilderLauncher key={JSON.stringify([props.systemManagement.campaign.id, props.systemManagement.currentUserId])}
        context={props.systemManagement} systems={props.systems} canManage={props.canInstallSystem} canCreate={props.canCreateActor} />}
      <CampaignPluginMarketplace key={JSON.stringify([props.systemManagement?.campaign.id, props.systemManagement?.currentUserId, props.canInstall])} {...props} />
      <div className="metric-row">
        <span>Active System</span>
        <strong>{activeSystem?.name ?? "No system"}</strong>
      </div>
      <div className="section-title">System Registry</div>
      {props.systemManagement?.canRegisterSystem && <DeclarativeSystemControls context={props.systemManagement} canManage={props.canInstallSystem} canCreate={props.canCreateActor} />}
      {props.systems.map((system) => (
        <article className="proposal" key={system.id}>
          <span>{system.active ? "active system" : "available system"}</span>
          <h3>{system.name}</h3>
          <p>{system.source === "api" ? "Installed rules manifest" : "Bundled rules manifest"} - v{system.version}</p>
          <div className="admin-meta">
            {system.definition?.kind !== "declarative-v1" && <span>Compendium: {system.id.includes("dnd") ? "SRD entries" : "starter entries"}</span>}
            <span>Core: {system.compatibleCore ?? "unspecified"}</span>
            <span>Entrypoints: {systemEntrypointLabel(system)}</span>
            <span>Schemas: {systemSchemaLabel(system)}</span>
            <span>Permissions: {formatNumber(system.permissions?.length ?? 0)}</span>
            <span>{system.definition?.kind === "declarative-v1" ? "Version changes validate existing character and item data" : "Migration: no campaign migration required"}</span>
            <span>Activation impact: campaign default rules system</span>
          </div>
          {system.definition?.kind === "declarative-v1" && props.systemManagement && <DeclarativeSystemControls context={props.systemManagement} system={system} canManage={props.canInstallSystem} canCreate={props.canCreateActor} />}
          {!system.active && system.definition?.kind !== "declarative-v1" && (
            <button className="ghost-button" onClick={() => props.onInstallSystem(system)} disabled={!props.canInstallSystem}>
              <Plus size={15} /> Activate
            </button>
          )}
        </article>
      ))}
      <button className="ghost-button wide" type="button" onClick={() => props.onOpenCharacterCreator()} disabled={!props.canCreateActor}>
        <UserPlus size={15} /> Open character creator
      </button>
      {props.characterTemplates.map((template) => (
        <article className="proposal" key={template.id}>
          <span>{template.actorType === "character" ? "character template" : template.actorType === "ship" ? "ship" : "opponent"}</span>
          <h3>{template.name}</h3>
          <p>{template.summary}</p>
          <button className="ghost-button" onClick={() => props.onCreateCharacter(template)} disabled={!props.canCreateActor}>
            <Plus size={15} /> Quick create
          </button>
        </article>
      ))}
      <div className="metric-row">
        <span>Sheet Actor</span>
        <strong>{props.actor?.name ?? "No actor"}</strong>
      </div>
      {actorUsesBundledRules && <AdvancementFlow actor={props.actor} advancementOptions={props.advancementOptions} advancementGrantsFeat={props.advancementGrantsFeat} advancementFeats={props.advancementFeats} multiclassOptions={props.multiclassOptions} skillPool={props.skillPool} advancementClassName={props.advancementClassName} nextClassLevel={props.nextClassLevel} requiresSubclass={props.requiresSubclass} subclassOptions={props.subclassOptions} weaponMastery={props.weaponMastery} spellAdvancementPaths={props.spellAdvancementPaths} pendingAdvancement={props.pendingAdvancement} onPreviewActor={props.onPreviewActor} onAdvanceActor={props.onAdvanceActor} onCancelPendingAdvancement={props.onCancelPendingAdvancement} canAdvanceActor={props.canAdvanceActor} />}
      <button className="ghost-button wide" onClick={props.onImportCharacter} disabled={!activeSystem || !props.canImportActor}>
        <Upload size={16} /> Import Character
      </button>
      {props.importedActor && (
        <div className="metric-row">
          <span>Imported Character</span>
          <strong>{props.importedActor.name}</strong>
        </div>
      )}
      <button className="ghost-button wide" onClick={props.onCreateMonster} disabled={!activeSystem || activeSystem.id !== "dnd-5e-srd" || !props.canCreateActor}>
        <Swords size={16} /> Create Monster
      </button>
      {props.createdMonster && (
        <div className="metric-row">
          <span>Created Monster</span>
          <strong>{props.createdMonster.name}</strong>
        </div>
      )}
      {actorUsesBundledRules && (props.actor?.systemId === "dnd-5e-srd" ? (
        <HitDiceRestCard actor={props.actor} canRest={props.canRestActor} onPreviewRest={props.onPreviewRestActor} onRest={props.onRestActor} />
      ) : (
        <>
          <button className="ghost-button wide" onClick={() => props.onRestActor("short", { hitDice: [] })} disabled={!props.actor || !props.canRestActor}>
            <RefreshCw size={16} /> Short Rest (no hit dice)
          </button>
          {arcaneRecovery && (
            <button className="ghost-button wide" onClick={() => props.onRestActor("short", { hitDice: [], arcaneRecovery })} disabled={!props.actor || !props.canRestActor}>
              <RefreshCw size={16} /> Arcane Recovery (no hit dice)
            </button>
          )}
          <button className="ghost-button wide" onClick={() => props.onRestActor("long")} disabled={!props.actor || !props.canRestActor}>
            <RefreshCw size={16} /> Long Rest
          </button>
        </>
      ))}
      <button className="primary-button wide" onClick={actorUsesBundledRules ? props.onSystemRoll : () => { if (props.actor) props.systemManagement?.onOpenActorSheet(props.actor); }} disabled={!props.actor || (actorUsesBundledRules ? !props.canRollSystem : !props.systemManagement)}>
        <ChevronRight size={16} /> {rollLabel}
      </button>
    </div>
  );
}
