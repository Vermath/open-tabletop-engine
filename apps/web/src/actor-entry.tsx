import { BookOpen, ClipboardList, UserPlus } from "lucide-react";
import { useState } from "react";
import type { Actor, Token } from "@open-tabletop/core";
import type { CampaignMemberInfo } from "./api.js";
import { canReadActorSheet } from "./actor-rails.js";
import { t } from "./i18n.js";

export interface ActorEntryActions {
  onCreateCharacter?(): void;
  onPlanCharacter?(): void;
  onCreateOwnCharacter?(): void;
}

interface Options extends ActorEntryActions {
  deviceSeat?: CampaignMemberInfo;
  campaignId: string;
  currentUserId: string;
  actors: Actor[];
  actor?: Actor;
  token?: Token;
  sheetAccess: "choose" | "private" | "readable";
  onShowCharacter?(actorId: string): void;
}

export function PrivateSheetNotice({ sheetAccess }: Pick<Options, "sheetAccess">) {
  return <p className="private-sheet-note" role="status" aria-label={t("Private character sheet")}>
    {sheetAccess === "choose" ? t("This sheet is private. Choose a character from the map if your GM has offered one.")
      : t("This sheet is private. Ask your GM to share it with you.")}
  </p>;
}

function currentSeat({ deviceSeat: seat, campaignId, currentUserId }: Options) {
  return seat?.active && seat.campaignId === campaignId &&
    seat.userId === currentUserId && seat.user.id === currentUserId ? seat : undefined;
}

/** Ownership alone is insufficient. Use the same campaign, seat and sheet
 * permissions as the inspector, even when the selected token is unlinked. */
function ownedCharacters(props: Options, seat: CampaignMemberInfo | undefined) {
  if (seat?.role !== "player") return [];
  const { campaignId, currentUserId, actors } = props;
  return actors.filter((row) => row.type === "character" && row.campaignId === campaignId &&
    row.ownerUserId === currentUserId && canReadActorSheet(row, currentUserId, seat.permissions));
}

// Wrapping names, the optional selector and resized inspectors all change how
// much room remains. Keep at least two thirds of the pane for the sheet.
function pinCharacterShortcut(shortcut: HTMLElement | null) {
  const pane = shortcut?.closest<HTMLElement>(".inspector-panel-content");
  if (!shortcut || !pane || typeof ResizeObserver === "undefined") return;
  const measure = () => {
    const height = shortcut.offsetHeight;
    const pin = height > 0 && pane.clientHeight >= Math.max(240, height * 3);
    shortcut.toggleAttribute("data-pinned", pin);
    // Leave room for the keyboard focus ring above the first visible control.
    pane.style.scrollPaddingTop = pin ? `${height + 6}px` : "";
  };
  const observer = new ResizeObserver(measure);
  observer.observe(pane);
  observer.observe(shortcut);
  measure();
  return () => {
    observer.disconnect();
    pane.style.scrollPaddingTop = "";
  };
}

export function ActorEntry(props: Options) {
  const { actor, token, onCreateCharacter, onPlanCharacter, onShowCharacter } = props;
  const [selection, setSelection] = useState("");
  const seat = currentSeat(props);
  const mine = ownedCharacters(props, seat);
  const choices = mine.filter(row => row.id !== actor?.id);
  const hero = choices.find((row) => row.id === selection) ?? choices[0];
  const selected = Boolean(actor || token);
  const createOwn = seat?.role === "player" && !mine.length && seat.permissions.includes("actor.updateOwned") &&
    seat.permissions.includes("actor.read") && props.onCreateOwnCharacter;
  const create = createOwn || (!selected && seat?.permissions.includes("actor.create") && onCreateCharacter);
  const plan = seat?.role === "player" && !mine.length && seat.permissions.includes("actor.read") &&
    seat.permissions.includes("actor.updateOwned") && onPlanCharacter;
  if (!create && !plan && !(hero && onShowCharacter)) return selected ? null : <p className="panel-empty">{t("No actor selected.")}</p>;

  if (hero && onShowCharacter) {
    return <section className="my-character" ref={pinCharacterShortcut} aria-label={t("Character options")}>
      {choices.length > 1 && <select aria-label={t("Your character")} value={hero.id} onChange={(event) => setSelection(event.currentTarget.value)}>
        {choices.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
      </select>}
      <button className="ghost-button" type="button" title={t("Open {0}", hero.name)} onClick={(event) => {
        // The inspector body survives the actor switch. Only move focus after
        // an explicit click and only if this exact sheet is still on screen.
        const body = event.currentTarget.closest(".inspector-panel-content");
        onShowCharacter(hero.id);
        window.requestAnimationFrame(() => {
          const name = body?.querySelector<HTMLElement>("[data-character-name]");
          if (body?.isConnected && name?.dataset.characterName === hero.id && name.getClientRects().length) {
            body.scrollTop = 0;
            name.focus({ preventScroll: true });
          }
        });
      }}>
        <BookOpen size={17} aria-hidden="true" />
        <span>{t("My character")} <strong>{hero.name}</strong></span>
      </button>
    </section>;
  }

  const guide = <section className="actor-entry" aria-label={t("Character options")}>
    <h3>{create && !createOwn ? t("Start your party") : t("Your character")}</h3>
    {create ? <>
      <p>{createOwn ? t("Make a character you can play right away.") : t("Build your first character or assign one to a player.")}</p>
      <button className="primary-button" type="button" onClick={create}>
        <UserPlus size={17} aria-hidden="true" /> {t("Create a character")}
      </button>
    </> : plan && <>
      <p>{t("Plan a level 1 character for GM review or check a plan you’ve sent.")}</p>
      <button className="primary-button" type="button" onClick={plan}>
        <ClipboardList size={17} aria-hidden="true" /> {t("Open character planner")}
      </button>
    </>}
  </section>;
  return selected ? guide : <div className="panel-stack actor-sidebar-summary">{guide}</div>;
}
