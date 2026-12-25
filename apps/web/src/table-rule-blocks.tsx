import {
  ruleMaxSteps, ruleMaxTests, type RulePredicate, type RuleProgram, type RuleStep, type TableRuleTrigger,
} from "@open-tabletop/api-contracts/table-rules";
import { ArrowDown, ArrowUp, Plus, Trash2, WandSparkles, X } from "lucide-react";
import { CharacterField, CountField, PickRule, Pool, StepFields, TestFields } from "./table-rule-fields.js";
import {
  hasSource, intervalNames, newProgram, newStep, newTest, operations, ownTests, recipientChoices, tests,
} from "./table-rule-program.js";
import type { RuleSources } from "./table-rules-state.js";

interface BlockProps {
  trigger: TableRuleTrigger;
  sources: RuleSources;
  game?: RuleProgram;
  change(next?: RuleProgram): void;
  /** Part of a class or feat: it can't name a character or a map, and it never costs anything. */
  own?: boolean;
}

export function RuleProgramEditor({ trigger, sources, game, change, own = false }: BlockProps) {
  if (!game) return <button type="button" className="ghost-button rule-add" onClick={() => change(newProgram(trigger))}>
    <WandSparkles size={16} aria-hidden="true" />Add character effects
  </button>;
  const source = hasSource(trigger);
  const sourceId = trigger.kind === "game" ? trigger.actorId : undefined;
  const { predicates, steps, target, actorId, cost } = game;
  const recipient = target === "source" ? sourceId : actorId;
  const needsCombat = game.limit !== "none" || cost?.kind === "reaction" || steps.some((step) => "until" in step);
  const patch = (part: Partial<RuleProgram>) => change({ ...game, ...part });
  const setTest = (i: number, next: RulePredicate) => patch({ predicates: predicates.map((old, j) => i === j ? next : old) });
  const setStep = (i: number, next: RuleStep) => patch({ steps: steps.map((old, j) => i === j ? next : old) });
  function move(i: number, to: number) {
    const order = [...steps];
    const [moved] = order.splice(i, 1);
    if (!moved || to < 0 || to >= steps.length) return;
    order.splice(to, 0, moved);
    patch({ steps: order });
  }
  return <section className="rule-blocks" aria-label="Character effects">
    <div className="rule-heading">
      <strong className="rule-audience"><WandSparkles size={16} aria-hidden="true" />Character effects</strong>
      <button type="button" className="ghost-button small" onClick={() => change()}>Remove effects</button>
    </div>
    <div className="rule-fields">
      <PickRule label="Apply to" choices={recipientChoices(source, own)} value={target}
        change={(target) => patch({ target, actorId: target === "actor" ? actorId ?? "" : undefined })} />
      {target === "actor" && <CharacterField label="Character" value={actorId ?? ""} sources={sources} blank="Choose a character"
        change={(actorId) => patch({ actorId })} />}
      <PickRule label="Limit" value={game.limit} choices={intervalNames} change={(limit) => patch({ limit })} />
      {(source || cost) && !own && <PickRule label="Source cost" value={cost?.kind ?? "none"}
        choices={{ none: "Free", reaction: "One reaction", resource: "Spend resource" }}
        change={(kind) => patch({ cost: kind === "reaction" ? { kind }
          : kind === "resource" ? { kind, resource: "", amount: 1 } : undefined })} />}
      {cost?.kind === "resource" && <>
        <Pool value={cost.resource} actorId={sourceId} sources={sources} change={(resource) => patch({ cost: { ...cost, resource } })} />
        <CountField label="Cost" value={cost.amount} change={(amount) => patch({ cost: { ...cost, amount } })} />
      </>}
    </div>
    {cost && <p>The source pays once if at least one character qualifies.</p>}
    {needsCombat && <p>This rule needs an active combat turn.{game.limit !== "none" && source && " Each source has its own limit."}</p>}
    <div className="rule-heading">
      <strong>{predicates.length ? "If all tests pass" : "Filter recipients"}</strong>
      <button type="button" className="ghost-button small" disabled={predicates.length >= ruleMaxTests}
        onClick={() => patch({ predicates: [...predicates, newTest("defense", sources)] })}>
        <Plus size={14} aria-hidden="true" />Add test
      </button>
    </div>
    {predicates.map((test, i) => <div key={i} role="group" aria-label={"Test " + (i + 1)} className="rule-block rule-fields">
      <div className="rule-block-title rule-wide">
        <PickRule label={"Test " + (i + 1)} choices={own ? ownTests : tests} value={test.kind} change={(kind) => setTest(i, newTest(kind, sources))} />
        <button type="button" className="icon-button" aria-label={"Remove test " + (i + 1)}
          onClick={() => patch({ predicates: predicates.filter((_, j) => i !== j) })}><X size={16} aria-hidden="true" /></button>
      </div>
      <TestFields value={test} actorId={recipient} sources={sources} change={(next) => setTest(i, next)} />
    </div>)}
    <div className="rule-heading"><strong>Then, in order</strong></div>
    {steps.map((step, i) => <div key={i} role="group" aria-label={"Effect " + (i + 1)} className="rule-block rule-fields">
      <div className="rule-block-title rule-wide">
        <PickRule label={"Effect " + (i + 1)} choices={operations} value={step.kind}
          change={(kind) => setStep(i, newStep(kind, "until" in step ? step.until : "targetStart"))} />
        {steps.length > 1 && <div className="rule-order">
          <button type="button" className="icon-button" disabled={!i} aria-label={"Move effect " + (i + 1) + " up"}
            onClick={() => move(i, i - 1)}><ArrowUp size={15} aria-hidden="true" /></button>
          <button type="button" className="icon-button" disabled={i === steps.length - 1} aria-label={"Move effect " + (i + 1) + " down"}
            onClick={() => move(i, i + 1)}><ArrowDown size={15} aria-hidden="true" /></button>
          <button type="button" className="icon-button" aria-label={"Remove effect " + (i + 1)}
            onClick={() => patch({ steps: steps.filter((_, j) => i !== j) })}><Trash2 size={15} aria-hidden="true" /></button>
        </div>}
      </div>
      <StepFields value={step} actorId={recipient} sources={sources} source={source} change={(next) => setStep(i, next)} />
    </div>)}
    <button type="button" className="ghost-button rule-add" disabled={steps.length >= ruleMaxSteps}
      onClick={() => patch({ steps: [...steps, newStep("damage")] })}>
      <Plus size={15} aria-hidden="true" />Add effect
    </button>
  </section>;
}
