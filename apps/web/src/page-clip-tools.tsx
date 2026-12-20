import { ChevronLeft, ChevronRight, Crop, Eraser, Highlighter, LockKeyhole, PenLine, Redo2, RotateCcw, RotateCw, Type, Undo2 } from "lucide-react";
import { useState, type RefObject } from "react";
import { cropField, fullPage, inkColors, pageSize, rotatePage, type Box, type ClipTool, type PageEdit, type PageHistory, type Size } from "./page-clip-geometry.js";

export function PagePicker({ page, pages, go }: { page: number; pages: number; go(page: number): void }) {
  const [entry, setEntry] = useState(String(page));
  function move() {
    const n = Number(entry);
    if (Number.isInteger(n) && n > 0 && n <= pages && n !== page) go(n);
    else setEntry(String(page));
  }
  return <div className="page-clip-picker">
    <button type="button" className="icon-button" aria-label="Previous page" disabled={page === 1} onClick={() => go(page - 1)}><ChevronLeft size={16} /></button>
    <label>Page <input type="number" step={1} min={1} max={pages} value={entry} onChange={(event) => setEntry(event.target.value)}
      onKeyDown={(event) => { if (event.key === "Enter") move(); }} aria-label="Page number" /></label>
    <span>of {pages}</span>
    {Number(entry) === page ?
      <button type="button" className="icon-button" aria-label="Next page" disabled={page === pages} onClick={() => go(page + 1)}><ChevronRight size={16} /></button> :
      <button type="button" className="ghost-button" onClick={move}>Go</button>}
  </div>;
}

const controls = [
  ["crop", "Crop", Crop, "Drag around the part of the page you want to keep."],
  ["mask", "Cover", LockKeyhole, "Drag a solid block over private details. Check the edges in Preview."],
  ["highlight", "Highlight", Highlighter, "Drag across a passage to mark it in yellow."],
  ["ink", "Draw", PenLine, "Draw a line, underline a phrase or circle a clue."],
  ["label", "Label", Type, "Type a label and click where its top left corner belongs."],
] as const;

export type ToolSettings = { tool: ClipTool; color: string; weight: number; label: string };
export const firstTool: ToolSettings = { tool: "crop", color: inkColors.Ruby, weight: 4, label: "" };

function CropFields({ size, state, apply }: { size: Size; state: PageEdit; apply(state: PageEdit): void }) {
  const fields: Array<[keyof Box, string]> = [["x", "Left"], ["y", "Top"], ["width", "Width"], ["height", "Height"]];
  return <>
    <div className="page-clip-fields">
      {fields.map(([key, name]) => <label key={key}>{name}
        <input type="number" aria-label={"Crop " + name.toLowerCase()} min={key === "x" || key === "y" ? 0 : 1}
          max={key === "x" || key === "width" ? size.width : size.height} step={1} defaultValue={state.crop[key]} key={state.crop[key]}
          onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
          onBlur={(event) => {
            const input = event.currentTarget;
            const crop = cropField(state.crop, key, input.valueAsNumber, size);
            input.value = String(crop[key]);
            if (crop !== state.crop) apply({ ...state, crop });
          }} />
      </label>)}
    </div>
    <button type="button" className="ghost-button" disabled={state.crop.width === size.width && state.crop.height === size.height}
      onClick={() => apply({ ...state, crop: fullPage(size) })}>Use full page</button>
  </>;
}

type Props = {
  paper: Size;
  history: PageHistory;
  apply(state: PageEdit): void;
  undo(redo: boolean): void;
  settings: ToolSettings;
  setSettings(settings: ToolSettings): void;
  labelRef: RefObject<HTMLInputElement | null>;
};

export function PageClipTools({ paper, history, apply, undo, settings, setSettings, labelRef }: Props) {
  const { tool, weight, color, label } = settings;
  const state = history.now;
  const size = pageSize(paper, state.turns);
  const masks = state.marks.filter((mark) => mark.tool === "mask").length;
  return <section className="page-clip-tools" aria-label="Edit tools">
    <div className="page-clip-bar">
      <div className="page-clip-group">
        <button type="button" className="icon-button" aria-label="Rotate left" title="Rotate left" onClick={() => apply(rotatePage(paper, state, false))}><RotateCcw size={16} /></button>
        <button type="button" className="icon-button" aria-label="Rotate right" title="Rotate right" onClick={() => apply(rotatePage(paper, state, true))}><RotateCw size={16} /></button>
      </div>
      <div className="page-clip-group">
        <button type="button" className="icon-button" aria-label="Undo edit" title="Undo (Ctrl Z)" disabled={!history.prior.length} onClick={() => undo(false)}><Undo2 size={16} /></button>
        <button type="button" className="icon-button" aria-label="Redo edit" title="Redo (Ctrl Shift Z)" disabled={!history.later.length} onClick={() => undo(true)}><Redo2 size={16} /></button>
      </div>
    </div>
    <div className="page-clip-palette" role="group" aria-label="Page tools">
      {controls.map(([key, title, Icon]) => <button type="button" key={key} aria-pressed={tool === key} onClick={() => setSettings({ ...settings, tool: key })}>
        <Icon size={18} aria-hidden="true" /> {title}
      </button>)}
    </div>
    <p>{controls.find(([key]) => key === tool)?.[3]}</p>
    {tool === "crop" && <CropFields size={size} state={state} apply={apply} />}
    {tool === "label" && <label className="page-clip-field">Label text<input ref={labelRef} type="text" maxLength={80} value={label}
      onChange={(event) => setSettings({ ...settings, label: event.target.value })} /></label>}
    {(tool === "ink" || tool === "label") && <>
      <div className="page-clip-group" role="group" aria-label="Ink color">
        {Object.entries(inkColors).map(([name, value]) => <button type="button" className="page-clip-swatch" key={name}
          aria-pressed={color === value} title={name} aria-label={name} onClick={() => setSettings({ ...settings, color: value })}>
          <span style={{ background: value }} />
        </button>)}
      </div>
      <label className="page-clip-field">{tool === "ink" ? "Stroke width" : "Text size"}
        <input type="range" min={1} max={12} step={1} value={weight} onChange={(event) => setSettings({ ...settings, weight: event.target.valueAsNumber })} />
      </label>
    </>}
    <div className="page-clip-bar page-clip-marks">
      <span aria-live="polite">{state.marks.length} {state.marks.length === 1 ? "mark" : "marks"} · {masks} covered</span>
      <button type="button" className="ghost-button" disabled={!state.marks.length} onClick={() => apply({ ...state, marks: [] })}>
        <Eraser size={14} aria-hidden="true" />Clear marks
      </button>
    </div>
  </section>;
}
