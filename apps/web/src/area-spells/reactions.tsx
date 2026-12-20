import type { AreaSpell, AreaSpellOffer, AreaSpellReview, AreaSpellSave, AreaSpellSlot } from "@open-tabletop/api-contracts";
import { useState } from "react";
import { slotLabel, type Counter } from "./choices.js";
import type { Name, SpellActions } from "./types.js";

interface ReviewProps {
  name: Name;
  entry: AreaSpell;
}

function Offer({ offer, name, entry, busy, send }: SpellActions & ReviewProps & { offer: AreaSpellOffer }) {
  const [slot, setSlot] = useState<AreaSpellSlot>(offer.slots[0]!);
  const reply = (choice: AreaSpellSlot | "pass") => send({
    action: "react", id: entry.id, expectedUpdatedAt: offer.invitedAt!, actorId: offer.actorId, choice,
  });
  return <section className="spell-report">
    <h3><bdi>{name(offer.actorId)}</bdi> · Counterspell</h3>
    {offer.choice !== undefined
      ? <p role="status">{offer.choice === "pass" ? "Passed" : "Offered " + slotLabel(offer.choice)} · Waiting for the GM.</p>
      : <>
        <p>A creature in sight is casting a spell. The caster must make a DC {offer.dc} Constitution save.
          If the GM resolves this reaction you spend the slot even on a successful save, plus your Reaction in combat.</p>
        <label>Use
          <select disabled={busy} value={slot} onChange={e => setSlot(offer.slots.find(level => String(level) === e.target.value)!)}>
            {offer.slots.map(level => <option key={level} value={level}>{slotLabel(level)}</option>)}
          </select>
        </label>
        <div className="spell-buttons">
          <button type="button" className="ghost-button" disabled={busy} onClick={() => reply("pass")}>Pass</button>
          <button type="button" className="primary-button" disabled={busy} onClick={() => reply(slot)}>Use Counterspell</button>
        </div>
      </>}
  </section>;
}

export function SpellInvitations(props: ReviewProps & SpellActions) {
  const { entry, busy, send } = props;
  if (entry.mine) return <section className="spell-report">
    <h3><bdi>{entry.spellName}</bdi></h3>
    <p>Sent to the GM. No slot or Action spent yet. You can close this window while the GM reviews the spell.</p>
    <button type="button" disabled={busy} className="ghost-button" onClick={() => send({
      id: entry.id, expectedUpdatedAt: entry.updatedAt, action: "cancel",
    })}>Withdraw spell</button>
  </section>;
  return <>{entry.offers?.map(offer => <Offer key={offer.actorId} {...props} offer={offer} />)}</>;
}

interface CounterProps extends ReviewProps {
  review: AreaSpellReview;
  choices: Counter[];
  change(choices: Counter[]): void;
  invite(actorIds: string[]): void;
}

export function Counters({ review, entry, name, choices, change, invite }: CounterProps) {
  if (!review.counters.length) return <small>No available Counterspell reactions.</small>;
  const invites = review.counters.filter(candidate => candidate.player).map(row => row.actorId);
  return <section className="spell-report">
    <strong>Counterspell · 60 ft</strong>
    <small>Resolve in order. Stop at the first interruption. Only attempted reactions spend resources.</small>
    {review.counters.map(offer => {
      const { actorId, dc, choice, invited, player } = offer;
      const selected = choices.find(row => row.actorId === actorId);
      const slots = player ? offer.slots.filter(slot => slot === choice) : offer.slots;
      const allowed = slots.length > 0;
      const replace = (next: Counter | undefined) => change(selected
        ? choices.flatMap(row => row.actorId !== actorId ? [row] : next ? [next] : [])
        : next ? [...choices, next] : choices);
      return <div key={actorId}>
        <span><bdi>{name(actorId)}</bdi> · CON DC {dc} · {player
          ? choice === "pass" ? "Passed" : choice !== undefined ? "Accepted" : invited ? "Waiting" : "Eligible player"
          : "GM choice"}</span>
        {allowed && <select aria-label={"Reaction from " + name(actorId)} value={selected?.slot ?? ""}
          onChange={e => {
            const slot = slots.find(value => String(value) === e.target.value);
            replace(slot === undefined ? undefined : { actorId, slot });
          }}>
          <option value="">Skip reaction</option>
          {slots.map(slot => <option key={slot} value={slot}>Use {slotLabel(slot)}</option>)}
        </select>}
        {selected && <select aria-label={"Caster save against " + name(actorId)} value={selected.save ?? ""}
          onChange={e => replace({ ...selected, save: (e.target.value || undefined) as AreaSpellSave | undefined })}>
          <option value="">Roll caster save</option>
          <option value="success">Caster saves</option>
          <option value="failure">Interrupted</option>
        </select>}
      </div>;
    })}
    {invites.length > 0 && entry.stage === "aimed" &&
      <button type="button" className="ghost-button" onClick={() => invite(invites)}>Ask players to react · {invites.length}</button>}
    {choices.length > 1 && <ol>{choices.map((choice, index) => <li key={choice.actorId}>
      <bdi>{name(choice.actorId)}</bdi>{" "}
      {index > 0 && <button className="ghost-button small" type="button" onClick={() => {
        const next = choices.slice();
        next.splice(index, 1);
        next.splice(index - 1, 0, choice);
        change(next);
      }}>Earlier</button>}
    </li>)}</ol>}
  </section>;
}
