import type { SceneAnnotation, SceneAnnotationLayer } from "@open-tabletop/core";
import type { ComponentProps } from "react";
import { annotationToolLabel, defaultAnnotationLayer } from "./board-drawing.js";
import { annotationLayers, type useMapToolPreferences } from "./map-tool-preferences.js";
import { formatNumber, titleCaseLabel } from "./sheet-format.js";
import { brushFromArea, type TemplateBrush } from "./templates/aim.js";
import type { useTemplateCopy } from "./templates/copy.js";
import type { SceneToolOptions } from "./use-scene-tools.js";
import type { ActiveAnnotationTool, AnnotationTool } from "./workspace-types.js";
import { DrawingPalette } from "./sketch/palette.js";
import { DrawingEditor } from "./sketch/drawing-editor.js";
import { GroupPanel } from "./sketch/groups.js";
import { templateActions, type TemplateActionOptions } from "./templates/actions.js";
import { TemplatePalette } from "./templates/palette.js";
import { TemplateReview, type TemplateActions } from "./templates/review.js";

export interface AnnotationPanelActions extends Pick<TemplateActions, "setTokenTargets"> {
  templateOptions: TemplateActionOptions;
  selectedOverlay: { type: "annotation" | "wall" | "light"; id: string } | null;
}

interface AnnotationSettingsProps {
  options: SceneToolOptions;
  actions: AnnotationPanelActions;
  tool: AnnotationTool;
  preferences: ReturnType<typeof useMapToolPreferences>;
  ink: ComponentProps<typeof DrawingPalette>["style"];
  terrain: ComponentProps<typeof DrawingPalette>["terrain"];
  copy: ReturnType<typeof useTemplateCopy>;
  templateBrush: TemplateBrush;
  showDetails: boolean;
  groupLabel: string;
  groupColor: string;
  setGroupLabel(label: string): void;
  setLayerVisible(layer: SceneAnnotationLayer, visible: boolean): void;
  setVisibility(annotation: SceneAnnotation, audience: "public" | "gm"): Promise<void>;
  editMark(annotation: SceneAnnotation, action: "text" | "refresh", patch: Partial<SceneAnnotation>): Promise<boolean>;
  write: ComponentProps<typeof GroupPanel>["write"];
  undo(): Promise<void>;
  toggleTool(kind: ActiveAnnotationTool): void;
}

/** Keep the active brush and map commands usable while the editor loads. */
export default function AnnotationSettings({
  options, actions, tool, preferences, ink, terrain, copy, templateBrush, showDetails, groupLabel, groupColor,
  setGroupLabel, setLayerVisible, setVisibility, editMark, write, undo, toggleTool
}: AnnotationSettingsProps) {
  const { selectedOverlay } = actions;
  const { selectedScene, selectedCurrentAnnotations, hasPermission, setQuietStatus, reportError, snapshot } = options;
  const { layers, setLayers, annotationVisibility, setAnnotationVisibility, visibleAnnotationLayers, changeBrush, setTemplateBrush: rememberTemplate } = preferences;
  const canSave = hasPermission("scene.update");
  const layerKind = tool === "drawing" ? "drawing" : "template";
  const annotationLayer = layers[layerKind] ?? defaultAnnotationLayer(layerKind);
  const setTemplateBrush = (brush: TemplateBrush) => copy.current ? copy.update({ brush }) : rememberTemplate(brush);
  const sceneAnnotationHistory = [...(selectedScene?.annotationHistory ?? [])].sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  const annotationLayerCounts = selectedCurrentAnnotations.reduce<Record<string, number>>((counts, annotation) => {
    const layer = annotation.layer ?? defaultAnnotationLayer(annotation.kind);
    counts[layer] = (counts[layer] ?? 0) + 1;
    return counts;
  }, {});
  const templates = selectedCurrentAnnotations.filter((annotation) => annotation.kind === "template");
  const area = templates.find((entry) => selectedOverlay?.type === "annotation" && entry.id === selectedOverlay.id) ?? templates.at(-1);

  return <>
    {tool === "drawing" && <DrawingPalette style={ink} terrain={terrain} canSave={canSave} table={options.sketchTable}
      grid={selectedScene?.gridType !== "gridless"} onChange={changeBrush} />}
    {showDetails && <>
      {tool === "template" && selectedScene && <TemplatePalette scene={selectedScene} brush={templateBrush}
        picker={copy.picker} change={setTemplateBrush} replace={(next) => { copy.clear(); rememberTemplate(next); }} />}
      <div className="annotation-panel-grid">
        <select aria-label="Annotation layer" value={annotationLayer} onChange={(event) => setLayers({ ...layers, [layerKind]: event.target.value as SceneAnnotationLayer })}>
          <option value="measurement">Measurement</option>
          <option value="effects">Effects</option>
          <option value="drawings">Drawings</option>
          <option value="notes">Notes</option>
        </select>
        {hasPermission("token.reveal") && <label>Visible to <select aria-label="Annotation visibility" disabled={!!copy.current}
          value={copy.current?.audience ?? annotationVisibility} onChange={(event) => setAnnotationVisibility(event.target.value as "public" | "gm")}><option value="public">Everyone at the table</option><option value="gm">GM only</option></select></label>}
        <input aria-label="Annotation group label" value={copy.current?.group ?? groupLabel} placeholder="Group label"
          onChange={(event) => copy.current ? copy.update({ group: event.target.value }) : setGroupLabel(event.target.value)} />
        {tool === "template" && <input aria-label="Annotation group color" type="color" value={templateBrush.color}
          onChange={(event) => setTemplateBrush({ ...templateBrush, color: event.target.value })} />}
      </div>
      {hasPermission("token.reveal") && selectedOverlay?.type === "annotation" && selectedCurrentAnnotations.filter((annotation) => annotation.id === selectedOverlay.id).map((annotation) => (
        <label key={annotation.id}>Selected {annotationToolLabel(annotation.kind)} visible to
          <select aria-label="Selected annotation visibility" value={annotation.visibility ?? "public"} onChange={(event) => setVisibility(annotation, event.target.value as "public" | "gm").catch((error) => reportError(error))}>
            <option value="public">Everyone at the table</option>
            <option value="gm">GM only</option>
          </select>
        </label>
      ))}
      {tool === "drawing" && canSave && selectedScene && (options.mapSeat || options.localGeometry) &&
        <DrawingEditor annotations={selectedCurrentAnnotations} sceneId={selectedScene.id} visible={visibleAnnotationLayers}
          reveal={hasPermission("token.reveal")} selected={selectedOverlay?.type === "annotation" ? selectedOverlay.id : undefined}
          save={async (mark, changes) => {
            const saved = await editMark(mark, "text", changes);
            if (saved) setQuietStatus("Drawing updated");
            return saved;
          }} />}
      <details className="annotation-panel-section">
        <summary>Layer visibility</summary>
        <div className="asset-pressure-list" role="group" aria-label="Annotation layer visibility">
          {annotationLayers.map((layer) => (
            <label className="inline-check" key={layer}>
              <input type="checkbox" checked={visibleAnnotationLayers[layer]} onChange={(event) => setLayerVisible(layer, event.target.checked)} />
              <span>Show {titleCaseLabel(layer)} annotations</span>
            </label>
          ))}
        </div>
        <div className="asset-pressure-list" role="region" aria-label="Annotation layer summary">
          {Object.keys(annotationLayerCounts).length === 0 ? (
            <span className="panel-empty">No annotations yet</span>
          ) : (
            Object.entries(annotationLayerCounts).map(([layer, count]) => (
              <div className="operator-row tool-call-row" key={layer}>
                <span>{titleCaseLabel(layer)}</span>
                <strong>{formatNumber(count)}</strong>
              </div>
            ))
          )}
        </div>
      </details>
      {selectedScene && <GroupPanel options={options} scene={selectedScene} visible={visibleAnnotationLayers}
        color={copy.current ? undefined : groupColor} write={write} undo={undo} />}
      <details className="annotation-panel-section">
        <summary>History</summary>
        <div className="asset-pressure-list" role="region" aria-label="Annotation history">
          {sceneAnnotationHistory.length === 0 ? (
            <span className="panel-empty">No annotation history yet</span>
          ) : (
            sceneAnnotationHistory.slice(0, 3).map((entry) => (
              <div className="operator-row tool-call-row" key={entry.id}>
                <span>{titleCaseLabel(entry.action)} {annotationToolLabel(entry.kind)}{entry.visibility === "gm" ? " · GM only" : ""}</span>
                <strong>{entry.groupLabel ?? entry.groupId ?? titleCaseLabel(entry.layer ?? defaultAnnotationLayer(entry.kind))}</strong>
              </div>
            ))
          )}
        </div>
      </details>
      {!copy.current && (tool === "template" || area) && <details className="annotation-panel-section" open={tool === "template" && Boolean(area)}>
        <summary>Area template</summary>
        <div role="region" aria-label="Area template automation">
          {area && selectedScene ? <TemplateReview key={area.id + ":" + area.updatedAt} area={area} scene={selectedScene}
            reviewer={options.reviewer}
            tokens={snapshot.tokens} local={!!options.localGeometry} report={reportError}
            actions={{ setTokenTargets: actions.setTokenTargets, ...templateActions(actions.templateOptions) }}
            canRoll={hasPermission("dice.roll")} canApply={hasPermission("actor.update") || hasPermission("token.update")}
            refresh={async () => { await editMark(area, "refresh", { radius: area.radius }); }}
            reuse={() => {
              setTemplateBrush(brushFromArea(selectedScene, area));
              setAnnotationVisibility(area.visibility ?? "public");
              if (tool !== "template") toggleTool("template");
              setQuietStatus("Template ready. Aim on the map.");
            }} /> : <span className="panel-empty">Place a template to review affected figures.</span>}
        </div>
      </details>}
    </>}
  </>;
}
