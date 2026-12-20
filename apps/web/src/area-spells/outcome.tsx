import type { AreaSpellCheck, AreaSpellReview, AreaSpellResult } from "@open-tabletop/api-contracts";
import { coverLabel, slotLabel } from "./choices.js";
import type { Name } from "./types.js";

export function describeCheck(save: AreaSpellCheck) {
  const total = save.automatic ? "Automatic" : save.total === undefined ? "Manual" : String(save.total);
  return total + (save.dc ? " vs DC " + save.dc : "") + (save.passed ? " · success" : " · failure");
}

export function SpellOutcome({ result, review, applied, name }: {
  result: AreaSpellResult; review: AreaSpellReview | { targets: Array<{ actorId: string }>; damageType: string }; applied: boolean; name: Name;
}) {
  const { impacts, attempts, countered } = result;
  const spared = review.targets.filter(target => !impacts.some(hit => hit.actorId === target.actorId));
  return <section className="spell-outcome" aria-label={applied ? "Applied spell" : "Spell preview"}>
    <h3>{countered ? "Spell interrupted" : result.damage + " " + review.damageType + " · " + impacts.length + " affected"}</h3>
    <p>{applied ? "Resolved." : "Preview only. Apply to commit."}{" "}
      {"casterId" in review && <>
        <bdi>{name(review.casterId)}</bdi> · {review.inCombat ? "Action" : "Outside initiative"} ·{" "}
        {countered ? "No spell slot spent" : slotLabel(review.aim.slot)}
      </>}
    </p>
    {attempts.map(attempt => <div className="spell-report" key={attempt.actorId}>
      <strong>Counterspell · <bdi>{name(attempt.actorId)}</bdi></strong>
      <span>{slotLabel(attempt.slot)}{"inCombat" in review && review.inCombat ? " + Reaction" : ""}</span>
      <span>Caster CON save · {describeCheck(attempt.save)}</span>
    </div>)}
    {impacts.map(hit => <article key={hit.actorId}>
      <strong><bdi>{name(hit.actorId)}</bdi> · {hit.hpBefore} → {hit.hpAfter} HP</strong>
      <span>{coverLabel[hit.cover]} · {describeCheck(hit.save)}</span>
      <span>{hit.incoming} incoming{hit.defense !== "normal" && " · " + hit.defense} · {hit.damage} damage
        {hit.absorbed > 0 && " · " + hit.absorbed + " absorbed by temporary HP"}</span>
      {hit.hpAfter === 0 && <strong>{hit.lifeState ?? "Down"}
        {hit.massiveDamage && " · massive damage"}
        {!!hit.deathSaveFailures && " · failed death saves " + hit.deathSaveFailures + "/3"}</strong>}
      {hit.concentration && <span>Concentration {hit.concentration.passed ? "held" : "broken"} · {describeCheck(hit.concentration)}</span>}
      {hit.linkedActorIds?.length && <span>Linked effects removed · {hit.linkedActorIds.map(name).join(", ")}</span>}
    </article>)}
    {!countered && spared.length > 0 && <small>Spared or fully covered · {spared.map(row => name(row.actorId)).join(", ")}</small>}
  </section>;
}
