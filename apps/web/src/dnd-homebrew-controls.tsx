export function object(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function numberValue(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function title(value: string): string {
  return value.replaceAll("-", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function choices(...values: string[]): Array<{ value: string; label: string }> {
  return values.map((value) => ({ value, label: title(value) }));
}

export function TextField({ label, value, onChange, required = false, type = "text" }: { label: string; value: string; onChange(value: string): void; required?: boolean; type?: "text" | "url" }) {
  return <label className="compact-field"><span>{label}</span><input type={type} value={value} required={required} onChange={(event) => onChange(event.target.value)} /></label>;
}

export function NumberField({ label, value, onChange, min, max, step = "1" }: { label: string; value: number; onChange(value: number): void; min?: number; max?: number; step?: string }) {
  return <label className="compact-field"><span>{label}</span><input type="number" value={value} min={min} max={max} step={step} onChange={(event) => onChange(Number(event.target.value))} /></label>;
}

export function SelectField({ label, value, onChange, options, disabled }: { label: string; value: string; onChange(value: string): void; options: Array<{ value: string; label: string }>; disabled?: boolean }) {
  return <label className="compact-field"><span>{label}</span><select value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>{options.map((option) => <option key={option.value || "none"} value={option.value}>{option.label}</option>)}</select></label>;
}

export function CheckboxField({ label, checked, onChange }: { label: string; checked: boolean; onChange(value: boolean): void }) {
  return <label className="check-row"><input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} /><span>{label}</span></label>;
}

export function TextAreaField({ label, value, onChange, rows, required = false }: { label: string; value: string; onChange(value: string): void; rows: number; required?: boolean }) {
  return <label className="compact-field"><span>{label}</span><textarea value={value} rows={rows} required={required} onChange={(event) => onChange(event.target.value)} /></label>;
}

export function OptionalNumber({ label, value, change, min = 0, max, step = 1, placeholder }: {
  label: string; value: unknown; change(next?: number): void; min?: number; max: number; step?: number; placeholder?: string;
}) {
  return <label className="compact-field">
    <span>{label}</span>
    <input type="number" min={min} max={max} step={step} placeholder={placeholder}
      value={typeof value === "number" ? value : ""}
      onChange={({ target }) => change(target.value ? Number(target.value) : undefined)} />
  </label>;
}

export type Option = { value: string; label: string };

export function Choices({ label, options, selected, change, max, unavailable = [] }: {
  label: string; options: Option[]; selected: string[]; change(values: string[]): void; max?: number; unavailable?: string[];
}) {
  const unknown = selected.filter((name) => !options.some(({ value }) => value === name));
  return <fieldset>
    <legend>{label}</legend>
    <div className="homebrew-options">
      {[...options, ...unknown.map((name) => ({ value: name, label: name }))].map(({ value, label }) => {
        const checked = selected.includes(value);
        const blocked = unavailable.includes(value);
        return <label className="check-row" key={value}>
          <input type="checkbox" checked={checked} disabled={!checked && (blocked || (max !== undefined && selected.length >= max))}
            onChange={() => change(checked ? selected.filter((name) => name !== value) : [...selected, value])} />
          <span>{label}{blocked && " · already granted"}</span>
        </label>;
      })}
    </div>
  </fieldset>;
}
