import type { AreaSpellCheck, AreaSpellReview, AreaSpellResult } from "@open-tabletop/api-contracts";
import { slotLabel } from "../sheet-format.js";
import { coverLabel } from "./choices.js";
import type { Name } from "./types.js";

export function describeCheck(save: AreaSpellCheck) {
  const total = save.automatic ? "Automatic" : save.total === undefined ? "Manual" : String(save.total);
  return total + (save.dc ? " vs DC " + save.dc : "") + (save.passed ? " · success" : " · failure");
}

export function SpellOutcome({ result, review, applied, name }: {
  result: AreaSpellResult; review: AreaSpellReview | { targets: Array<{ actorId: string }>; damageType: string; formula?: string }; applied: boolean; name: Name;
}) {
  const { impacts, attempts, countered } = result;
  const harmless = review.formula === "0" && !result.strikes;
  const caught = impacts.filter(hit => hit.save && !hit.save.passed && hit.condition !== "immune").length;
  const spared = review.targets.filter(target => !impacts.some(hit => hit.actorId === target.actorId));
  return <section className="spell-outcome" aria-label={applied ? "Applied spell" : "Spell preview"}>
    <h3>{countered ? "Spell interrupted" : harmless ? caught + " caught · " + (impacts.length - caught) + " got away" : result.strikes
      ? impacts.reduce((sum, hit) => sum + hit.damage, 0) + " " + review.damageType + " damage · " + new Set(impacts.map(row => row.actorId)).size + " affected"
      : (result.components?.map(row => row.amount + " " + row.damageType).join(" + ") ??
        result.damage + " " + review.damageType) + " · " + impacts.length + " affected"}</h3>
    <p>{applied ? "Resolved." : "Preview only. Apply to commit."}{" "}
      {"casterId" in review && <>
        <bdi>{name(review.casterId)}</bdi> · {review.inCombat ? "Action" : "Outside initiative"} ·{" "}
        {countered && review.aim.slot !== "feature" ? "No spell slot spent" : slotLabel(review.aim.slot)}
      </>}
    </p>
    {attempts.map(attempt => <div className="spell-report" key={attempt.actorId}>
      <strong>Counterspell · <bdi>{name(attempt.actorId)}</bdi></strong>
      <span>{slotLabel(attempt.slot)}{"inCombat" in review && review.inCombat ? " + Reaction" : ""}</span>
      <span>Caster CON save · {describeCheck(attempt.save)}</span>
    </div>)}
    {result.shields?.map(choice => <div className="spell-report" key={"shield-" + choice.actorId}>
      <strong>Shield · <bdi>{name(choice.actorId)}</bdi></strong>
      <span>{slotLabel(choice.slot)}{"inCombat" in review && review.inCombat ? " + Reaction · +5 AC until next turn" : ""}</span>
    </div>)}
    {result.strikes?.map(row => <div className="spell-report" key={row.actorId + ":" + row.index}>
      <strong><bdi>{name(row.actorId)}</bdi> · {row.count > 1 ? row.count + " darts" : "#" + row.index} · {row.outcome}</strong>
      {row.total !== undefined && <span>{row.formula ?? "Table die"} · natural {row.natural} · {row.total} vs AC {row.ac}</span>}
      {row.damageFormula && <span>{row.damageFormula} {review.damageType}</span>}
    </div>)}
    {impacts.map(hit => <article key={hit.actorId + ":" + hit.strikeIndex}>
      <strong><bdi>{name(hit.actorId)}</bdi>{!harmless && <> · {hit.hpBefore} → {hit.hpAfter} HP</>}</strong>
      <span>{coverLabel[hit.cover]}{hit.save && " · " + describeCheck(hit.save)}{hit.strikeIndex && " · #" + hit.strikeIndex}</span>
      {hit.components?.map(row => <span key={row.damageType}>
        {row.amount} {row.damageType} · {row.defense} → {row.adjustedAmount}
      </span>)}
      {!harmless && <span>{hit.incoming} incoming{!hit.components && hit.defense !== "normal" && " · " + hit.defense} · {hit.damage} damage
        {hit.absorbed > 0 && " · " + hit.absorbed + " absorbed by temporary HP"}</span>}
      {hit.condition && <strong>{hit.condition === "immune" ? "Immune to the condition"
        : hit.condition === "restrained" ? "Restrained" : hit.condition === "prone" ? "Prone"
        : hit.condition === "blinded" ? "Blinded · repeat CON save at each turn’s end for up to 1 minute"
        : "Track Blinded manually · up to 1 minute with end-of-turn CON saves"}</strong>}
      {hit.note && <span>{hit.note}</span>}
      {hit.pushed && <strong>Pushed {hit.pushed.feet} ft</strong>}
      {hit.hpAfter === 0 && !harmless && <strong>{hit.lifeState ?? "Down"}
        {hit.massiveDamage && " · massive damage"}
        {!!hit.deathSaveFailures && " · failed death saves " + hit.deathSaveFailures + "/3"}</strong>}
      {hit.concentration && <span>Concentration {hit.concentration.passed ? "held" : "broken"} · {describeCheck(hit.concentration)}</span>}
      {hit.linkedActorIds?.length && <span>Linked effects removed · {hit.linkedActorIds.map(name).join(", ")}</span>}
    </article>)}
    {!countered && !result.strikes && spared.length > 0 && <small>Spared or fully covered · {spared.map(row => name(row.actorId)).join(", ")}</small>}
  </section>;
}
