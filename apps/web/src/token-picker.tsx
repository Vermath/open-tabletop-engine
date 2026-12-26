import { tokenCenter, type Scene, type Token } from "@open-tabletop/core";
import { Footprints, LocateFixed, LockKeyhole, Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { planningSeat } from "./movement-controls.js";
import type { FinderProps } from "./token-finder.js";
import { t } from "./i18n.js";

function locationLabel(scene: Scene, token: Token) {
  const { x, y } = tokenCenter(token);
  const row = y < scene.height / 3 ? 0 : y < scene.height * 2 / 3 ? 1 : 2;
  const col = x < scene.width / 3 ? 0 : x < scene.width * 2 / 3 ? 1 : 2;
  return ["Upper left", "Top", "Upper right", "Left", "Center", "Right", "Lower left", "Bottom", "Lower right"][row * 3 + col];
}

export default function TokenPicker({ tokens, seat, selectedId, onChoose, close }: Omit<FinderProps, "pixel"> & { close(): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [filter, setFilter] = useState("");
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  const query = filter.trim().toLowerCase();
  const rows = tokens.map((token, index) => ({ token, index, role: planningSeat(seat, token) }))
    .filter(({ token }) => token.name.toLowerCase().includes(query))
    .sort((a, b) => Number(b.role === "player") - Number(a.role === "player") ||
      Number(b.token.id === selectedId) - Number(a.token.id === selectedId) || a.token.name.localeCompare(b.token.name));
  function pick(token: Token, plan: boolean) {
    dialog.current?.close();
    close();
    onChoose(token, plan);
  }
  return <dialog ref={dialog} className="token-finder" aria-label={t("Find token")} onCancel={close} onKeyDown={(event) => event.stopPropagation()}>
    <header>
      <LocateFixed size={20} aria-hidden="true" /><h2>{t("Find token")}</h2>
      <button className="icon-button" type="button" aria-label={t("Close token finder")} onClick={close}><X size={18} /></button>
    </header>
    <p>{t("Choose a name to zoom in.")}{rows.some(({ role }) => role) && " " + t("Use Plan to move by tapping.")}</p>
    {(tokens.length > 5 || filter) && <label>
      <Search size={16} aria-hidden="true" />
      <input type="search" aria-label={t("Search tokens on this layer")} value={filter} placeholder={t("Search this layer")}
        onChange={(event) => setFilter(event.target.value)} />
    </label>}
    {!rows.length && <p role="status">{t("No matching tokens on this layer.")}</p>}
    <ul>
      {rows.map(({ token, index, role }) => {
        const point = tokenCenter(token);
        const description = [role === "player" && t("Yours"), token.id === selectedId && t("Selected"), token.hidden && t("Hidden"),
          token.locked && t("Locked"), t(locationLabel(seat.scene, token)!)].filter(Boolean).join(" · ");
        return <li key={token.id} data-selected={token.id === selectedId}>
          <button type="button" className="ghost-button token-finder-focus" onClick={() => pick(token, false)}>
            <span className="token-finder-position" aria-hidden="true">
              <i style={{ left: point.x / seat.scene.width * 100 + "%", top: point.y / seat.scene.height * 100 + "%" }} />
            </span>
            <span><strong>{token.name}</strong><small>{description} · #{index + 1}</small></span>
          </button>
          {role && <button type="button" className="ghost-button token-finder-plan" aria-label={t("Plan move for {0}", token.name)}
            onClick={() => pick(token, true)}><Footprints size={16} aria-hidden="true" />{t("Plan")}</button>}
          {token.locked && <LockKeyhole size={16} aria-hidden="true" />}
        </li>;
      })}
    </ul>
  </dialog>;
}
