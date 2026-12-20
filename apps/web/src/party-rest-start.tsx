import { Moon, Tent } from "lucide-react";
import type { Actor } from "@open-tabletop/core";
import type { RestSubmit } from "./party-rest-actions.js";
import { firstRest, restTarget, restUnavailable, validRestDraft, type RestDraft, type RestTable } from "./party-rest-state.js";
import { localDraftKeyForSeat } from "./table-seat.js";
import { useDeviceDraft } from "./use-device-draft.js";
import { formatDateTime, recordValue } from "./sheet-format.js";

export function RestCharacter({ actor }: { actor: Actor }) {
  const hp = recordValue(actor.data.hp);
  return <span className="party-rest-identity">
    <strong>{actor.name}</strong>
    <small>{restUnavailable(actor) ?? [actor.data.class, String(hp.current) + " / " + String(hp.max) + " HP"].filter(Boolean).join(" · ")}</small>
  </span>;
}

export function RestStart({ table, send, disabled }: { table: RestTable; send: RestSubmit; disabled: boolean }) {
  const { seat, actors, plan } = table;
  const revision = plan?.updatedAt ?? firstRest;
  const [draft, update, device] = useDeviceDraft<RestDraft | undefined>(
    table.manager ? localDraftKeyForSeat("party-rest", seat) : undefined, undefined, validRestDraft);
  const restType = draft?.restType ?? "short";
  const short = restType === "short";
  const targets = draft?.targets ?? [];
  const selection = new Map(targets.map(target => [target.actorId, target.expectedActorUpdatedAt]));
  const eligible = actors.filter(actor => !restUnavailable(actor));
  const stale = draft && (draft.revision !== revision ||
    targets.some(target => !eligible.some(actor => actor.id === target.actorId && actor.updatedAt === target.expectedActorUpdatedAt)));
  const submit = (invite: boolean) => {
    if (disabled || !targets.length || stale) return;
    send(invite ? { action: "invite", targets, expectedUpdatedAt: revision }
      : { action: "prepare", targets, restType, expectedUpdatedAt: revision }, () => device.reset(undefined));
  };
  return <>
    {plan?.phase === "applied" && <p role="status">Completed a {plan.restType} rest for {plan.appliedCount}
      {plan.appliedCount === 1 ? " character" : " characters"} · {formatDateTime(plan.updatedAt)}</p>}
    <div className="table-tools-buttons" role="group" aria-label="Rest length">
      <button type="button" aria-pressed={short} className="ghost-button" disabled={disabled || stale}
        onClick={() => update({ restType: "short", targets, revision })}><Tent size={16} /> Short rest</button>
      <button type="button" aria-pressed={!short} className="ghost-button" disabled={disabled || stale}
        onClick={() => update({ restType: "long", targets, revision })}><Moon size={16} /> Long rest</button>
    </div>
    <p>{short ? "Invite owners to choose Hit Dice or review now without optional spending."
      : "Restore HP, Hit Dice and other long-rest resources. Review each recovery before applying."}</p>
    <div className="table-tools-meta">
      <strong>{targets.length} selected · up to 24</strong>
      <button type="button" className="ghost-button" disabled={disabled || !!stale || !eligible.length}
        onClick={() => update({ restType, revision, targets: targets.length ? [] : eligible.slice(0, 24).map(restTarget) })}>
        {targets.length ? "Clear selection" : eligible.length > 24 ? "Select first 24" : "Select eligible"}
      </button>
    </div>
    {device.notice}
    {stale && <div className="party-rest-line">
      <p role="alert">This selection predates a rest or character change. Review the current roster before continuing.</p>
      <button className="ghost-button" type="button" disabled={disabled} onClick={() => update({
        revision, restType, targets: eligible.filter(actor => selection.has(actor.id)).map(restTarget),
      })}>Use current roster</button>
    </div>}
    <ul className="party-rest-list" aria-label="D&D player characters">
      {actors.map(actor => {
        const checked = selection.has(actor.id);
        return <li key={actor.id}>
          <label className="party-rest-pick">
            <input type="checkbox" checked={checked} disabled={disabled || stale || !!restUnavailable(actor) || (!checked && targets.length >= 24)}
              onChange={() => update({ restType, revision, targets: checked
                ? targets.filter(target => target.actorId !== actor.id) : [...targets, restTarget(actor)] })} />
            <RestCharacter actor={actor} />
          </label>
        </li>;
      })}
    </ul>
    {draft && <button className="ghost-button" type="button" disabled={disabled} onClick={() => device.discard(undefined)}>Discard selection</button>}
    <div className="table-tools-buttons">
      {short && <button type="button" className="primary-button" onClick={() => submit(true)}
        disabled={disabled || stale || !targets.length}>Invite owners</button>}
      <button type="button" className={short ? "ghost-button" : "primary-button"} onClick={() => submit(false)}
        disabled={disabled || stale || !targets.length}>Review {restType} rest</button>
    </div>
  </>;
}
