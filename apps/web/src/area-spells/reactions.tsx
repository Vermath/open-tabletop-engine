import type { AreaSpell, AreaSpellOffer, AreaSpellReview, AreaSpellSave, AreaSpellSlot } from "@open-tabletop/api-contracts";
import { useState } from "react";
import { slotLabel } from "../sheet-format.js";
import type { Counter } from "./choices.js";
import type { Name, SpellActions } from "./types.js";

interface ReviewProps {
  name: Name;
  entry: AreaSpell;
}

function Offer({ offer, name, entry, busy, send }: SpellActions & ReviewProps & { offer: AreaSpellOffer }) {
  const [slot, setSlot] = useState<AreaSpellSlot>(offer.slots[0]!);
  const shield = offer.reaction === "shield";
  const reply = (choice: AreaSpellSlot | "pass") => send({
    action: "react", id: entry.id, expectedUpdatedAt: offer.invitedAt!, actorId: offer.actorId, choice, reaction: offer.reaction,
  });
  return <section className="spell-report">
    <h3><bdi>{name(offer.actorId)}</bdi> · {shield ? "Shield" : "Counterspell"}</h3>
    {offer.choice !== undefined
      ? <p role="status">{offer.choice === "pass" ? "Passed" : "Offered " + slotLabel(offer.choice)} · Waiting for the GM.</p>
      : <>
        {shield ? <p>A spell would hit you or send darts your way. Shield gives +5 AC from that attack
          until your next turn and stops Magic Missile. If the GM resolves it, you spend the selected {slot === "feature" ? "feature use" : "slot"} and your Reaction in combat.
          Outside initiative, this review covers just this cast.</p> : <p>A creature in sight is casting a spell. The caster must make a DC {offer.dc} Constitution save.
          If the GM resolves this reaction you spend the {slot === "feature" ? "feature use" : "slot"} even on a successful save, plus your Reaction in combat.</p>}
        <label>Use
          <select disabled={busy} value={slot} onChange={e => setSlot(offer.slots.find(level => String(level) === e.target.value)!)}>
            {offer.slots.map(level => <option key={level} value={level}>{slotLabel(level)}</option>)}
          </select>
        </label>
        <div className="spell-buttons">
          <button type="button" className="ghost-button" disabled={busy} onClick={() => reply("pass")}>Pass</button>
          <button type="button" className="primary-button" disabled={busy} onClick={() => reply(slot)}>Use {shield ? "Shield" : "Counterspell"}</button>
        </div>
      </>}
  </section>;
}

export function SpellInvitations(props: ReviewProps & SpellActions) {
  const { entry, busy, send } = props;
  return <>{entry.mine && <section className="spell-report">
    <h3><bdi>{entry.spellName}</bdi></h3>
    <p>Sent to the GM. No resource or Action spent yet. You can close this window while the GM reviews the spell.</p>
    <button type="button" disabled={busy} className="ghost-button" onClick={() => send({
      id: entry.id, expectedUpdatedAt: entry.updatedAt, action: "cancel",
    })}>Withdraw spell</button>
  </section>}
  {entry.offers?.map(offer => <Offer key={offer.actorId + offer.reaction} {...props} offer={offer} />)}</>;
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

type ShieldOffer = NonNullable<AreaSpellReview["directed"]>["shields"][number];

function ShieldChoice({ offer, entry, name, busy, send }: ReviewProps & SpellActions & { offer: ShieldOffer }) {
  const { actorId, player, choice, invited, slots } = offer;
  const spent = entry.review!.result?.shields ?? [];
  const included = spent.find(row => row.actorId === actorId);
  const [slot, setSlot] = useState<AreaSpellSlot>(included?.slot ?? slots[0]!);
  const use = player ? choice : slot;
  function toggle() {
    if (use === undefined || use === "pass") return;
    const shields = included ? spent.filter(row => row.actorId !== actorId) : [...spent, { actorId, slot: use }];
    send({ id: entry.id, expectedUpdatedAt: entry.updatedAt, action: "roll", rulings: { ...entry.review?.rulings, shields }, applyNow: false });
  }
  return <div>
    <span><bdi>{name(actorId)}</bdi> · {player
      ? choice === "pass" ? "Passed" : choice !== undefined ? "Offered " + slotLabel(choice) : invited ? "Waiting" : "Eligible player"
      : "GM choice"}</span>
    {!player && !included && <select disabled={busy} aria-label={"Shield slot for " + name(actorId)} value={slot}
      onChange={e => setSlot(slots.find(value => String(value) === e.target.value)!)}>
      {slots.map(level => <option key={level} value={level}>{slotLabel(level)}</option>)}
    </select>}
    {use !== undefined && use !== "pass" &&
      <button type="button" className="ghost-button" disabled={busy} onClick={toggle}>
        {included ? "Remove Shield" : "Preview Shield"} · <bdi>{name(actorId)}</bdi>
      </button>}
  </div>;
}

export function eligibleShields(review: AreaSpellReview) {
  return review.directed?.shields.filter(row => review.result?.shieldTargets?.includes(row.actorId)) ?? [];
}

export function Shields(props: ReviewProps & SpellActions & { review: AreaSpellReview }) {
  const { review, entry, send, busy } = props;
  const offers = eligibleShields(review);
  if (!offers.length) return null;
  const players = offers.filter(row => row.player && !row.invited).map(row => row.actorId);
  return <section className="spell-report">
    <strong>Shield · Reaction</strong>
    <small>Preview with the original rolls. Shield adds 5 AC starting with the hit or blocks all Magic Missile darts.</small>
    {offers.map(offer => <ShieldChoice key={offer.actorId} offer={offer} {...props} />)}
    {!!players.length && <button className="ghost-button" type="button" disabled={busy}
      onClick={() => send({ id: entry.id, action: "invite", reaction: "shield", expectedUpdatedAt: entry.updatedAt, actorIds: players })}>
      Ask players about Shield · {players.length}
    </button>}
  </section>;
}
