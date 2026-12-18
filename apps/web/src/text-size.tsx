import type { User } from "@open-tabletop/core";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { useDevicePreference } from "./device-preference.js";
import { usePaletteTarget } from "./palette-launch.js";
import { tableStorageKey } from "./table-path.js";

const sizes = {
  compact: "Compact (90%)",
  system: "System default (100%)",
  larger: "Larger (115%)",
  largest: "Largest (130%)",
} as const;
type TextSize = keyof typeof sizes;
type Account = Pick<User, "id" | "createdAt">;

export function validTextSize(value: unknown): value is TextSize {
  return typeof value === "string" && Object.hasOwn(sizes, value);
}

export function textSizeKey(user: Account) {
  return tableStorageKey("otte:text-size:1:" + JSON.stringify([user.id, user.createdAt]));
}

// Stay mounted across workspaces so a browser that blocks storage can still
// use the chosen size. The setting stays separate from synced preferences.
export function TextSizePreference({ user, localDemo, visible }: { user: Account; localDemo?: boolean; visible: boolean }) {
  const [size, change, version] = useDevicePreference<TextSize>(localDemo ? undefined : textSizeKey(user), "system", validTextSize);
  const [failed, setFailed] = useState<number>();
  const input = useRef<HTMLSelectElement>(null);
  const id = useId();
  usePaletteTarget("text-size", visible, () => input.current?.focus());

  useLayoutEffect(() => {
    const root = document.documentElement;
    if (size === "system") delete root.dataset.textSize;
    else root.dataset.textSize = size;
    return () => { delete root.dataset.textSize; };
  }, [size]);

  if (!visible) return null;
  return <div className="account-box text-size-preference">
    <div>
      <label htmlFor={id}>Text size</label>
      <p id={id + "-hint"} role="status" className="account-summary">
        {localDemo ? "Applies in this tab until you leave the demo or reload."
          : failed === version ? "Couldn’t save this size. It applies until you reload or sign out."
          : "Applies immediately. Stays in this browser even when sync is on."}
      </p>
    </div>
    <select id={id} ref={input} aria-describedby={id + "-hint"} value={size}
      onChange={(event) => {
        const next = event.currentTarget.value;
        if (validTextSize(next)) setFailed(change(next) ? undefined : version);
      }}>
      {Object.entries(sizes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </select>
  </div>;
}
