import type { Actor, Item, Scene } from "@open-tabletop/core";
import { dndTableRuleProblem, gameRuleTriggerProblem, ruleProgramProblem } from "@open-tabletop/api-contracts/table-rules";
import type {
  TableClock, TableRule, TableRuleAction, TableRuleDraft, TableRuleTrigger, TableRules,
} from "@open-tabletop/api-contracts";

interface SheetSources {
  actors?: Actor[];
  items?: Item[];
}

export interface TableRuleContext extends SheetSources {
  board: TableRules;
  scenes: Scene[];
  onRefresh(): Promise<void>;
}

export interface TableRuleControls {
  busy: boolean;
  stopped: boolean;
  send(action: TableRuleAction): void;
}

export interface RuleSources extends SheetSources {
  scenes: Scene[];
  clocks: TableClock[];
}

export const ruleTriggers: Record<TableRuleTrigger["kind"], string> = {
  manual: "On my command",
  game: "A character acts",
  scene: "A scene goes live",
  area: "A player token enters an area",
  door: "A door opens",
  round: "Combat reaches a round",
  clock: "A clock fills",
};

export function mapTrigger(kind: "scene" | "area" | "door", scene?: Scene): TableRuleTrigger {
  const sceneId = scene?.id ?? "";
  if (kind === "door") return { kind, sceneId, wallId: scene?.walls.find((item) => item.kind === "door")?.id ?? "" };
  if (kind === "area") return { kind, sceneId, tileId: scene?.foregroundTiles?.[0]?.id ?? "" };
  return { kind, sceneId };
}

export function chooseTrigger(kind: TableRuleTrigger["kind"], sources: RuleSources): TableRuleTrigger {
  if (kind === "manual") return { kind };
  if (kind === "game") return { kind, event: "weaponHit" };
  if (kind === "round") return { kind, round: 3 };
  if (kind === "clock") return { kind, clockId: sources.clocks[0]?.id ?? "" };
  const eligible = sources.scenes.filter((scene) => {
    if (kind === "area") return !!scene.foregroundTiles?.length;
    if (kind === "door") return scene.walls.some((wall) => wall.kind === "door");
    return true;
  });
  return mapTrigger(kind, eligible.find((scene) => scene.active) ?? eligible[0] ?? sources.scenes[0]);
}

export function ruleDraft({ name, trigger, mode, repeat, effects }: TableRuleDraft): TableRuleDraft {
  const { notice, narration, clockId, sound, game } = effects;
  return {
    name: name.trim(), trigger, mode: trigger.kind === "manual" ? "review" : mode, repeat,
    effects: {
      ...(game && { game }),
      ...(notice?.trim() && { notice: notice.trim() }),
      ...(narration?.trim() && { narration: narration.trim() }),
      ...(clockId && { clockId }),
      ...(sound && { sound }),
    },
  };
}

export function ruleProblem(draft: TableRuleDraft, { scenes, clocks, actors, items }: RuleSources): string | undefined {
  const { name, trigger, effects } = ruleDraft(draft);
  if ((trigger.kind === "game" || effects.game) && !actors) return "Reopen with character and dice permissions.";
  if (trigger.kind === "game") {
    const issue = gameRuleTriggerProblem(trigger);
    if (issue) return issue;
    if (trigger.actorId && !actors?.some((actor) => actor.id === trigger.actorId)) return "Select an available character.";
    if (trigger.itemId && !items?.some((row) => row.id === trigger.itemId && row.actorId === trigger.actorId)) {
      return "Choose an available item or spell.";
    }
  }
  if (effects.game) {
    const game = effects.game;
    const issue = ruleProgramProblem(game);
    if (issue) return issue;
    if (game.actorId && !actors?.some((row) => row.id === game.actorId)) return "Select an available recipient.";
    const recipient = game.actorId ?? (game.target === "source" && trigger.kind === "game" ? trigger.actorId : undefined);
    if (actors?.some((actor) => (!recipient || actor.id === recipient) && actor.systemId === "dnd-5e-srd")) {
      const problem = dndTableRuleProblem(game);
      if (problem) return problem;
    }
    if (trigger.kind !== "game" && trigger.kind !== "area") {
      if (game.target !== "actor") return "Select a fixed character for this trigger.";
      if (game.cost || game.steps.some((step) => "until" in step && step.until === "sourceStart")) {
        return "This trigger has no acting character. Remove the cost or choose another duration.";
      }
    }
    for (const test of game.predicates) if (test.kind === "area" &&
      !scenes.find((scene) => scene.id === test.sceneId)?.foregroundTiles?.some((tile) => tile.id === test.tileId)) {
      return "Select an available foreground area.";
    }
  }
  if ("sceneId" in trigger) {
    const scene = scenes.find((item) => item.id === trigger.sceneId);
    if (!scene) return "Choose an available scene.";
    if (trigger.kind === "area" && !scene.foregroundTiles?.some((item) => item.id === trigger.tileId)) {
      return "Select a foreground area or add one to this scene first.";
    }
    if (trigger.kind === "door" && !scene.walls.some((item) => item.kind === "door" && item.id === trigger.wallId)) {
      return "Select a door or add one to this scene first.";
    }
  }
  if (trigger.kind === "round" && (!Number.isInteger(trigger.round) || trigger.round < 1 || trigger.round > 999)) {
    return "Choose a round from 1 through 999.";
  }
  if (trigger.kind === "clock") {
    if (!clocks.some((clock) => clock.id === trigger.clockId)) return "Choose a clock or add one in the Clocks tab.";
    if (effects.clockId === trigger.clockId) return "Choose a different clock to advance.";
  }
  if (effects.clockId && !clocks.some((clock) => clock.id === effects.clockId)) return "Choose an available clock to advance.";
  if (effects.narration?.startsWith("/")) return "Use plain words for public chat. Slash commands are unavailable here.";
  if (!name) return "Name your rule.";
  if (!Object.keys(effects).length) return "Add a reminder or an effect.";
}

/** An unrelated rule can fire while a GM is editing. Catch changes to this rule or its pending decision. */
export function ruleEditVersion(rule: TableRule, board: TableRules) {
  return JSON.stringify([rule.id, rule.preview.key, rule.armed, board.pending.find((item) => item.ruleId === rule.id)?.id]);
}

export function ruleActivity(previous: TableRules, current: TableRules) {
  if (previous.campaignId !== current.campaignId) return;
  const prompt = current.pending.find((row) => !previous.pending.some((old) => old.id === row.id));
  const rule = prompt && current.rules.find((item) => item.id === prompt.ruleId);
  if (prompt && rule) return { id: prompt.id, title: "Review · " + rule.name, detail: prompt.reason };
  const entry = current.history.find((row) => row.status !== "dismissed" && !previous.history.some((old) => old.id === row.id));
  if (entry) return {
    id: entry.id, title: (entry.status === "blocked" ? "Blocked" : "Ran") + " · " + entry.name,
    detail: entry.status === "blocked" ? entry.detail : entry.notice ?? entry.reason,
  };
}

export function ruleTime(value: string) {
  return new Date(value).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}
