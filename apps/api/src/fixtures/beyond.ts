/** Answers like D&D Beyond does, with made-up content. For tests only. */
export const beyondCookieForTests = "test-cobalt-session-0123456789";

const source = (sourceId: number) => [{ sourceId, pageNumber: 12, sourceType: 1 }];
const tides = 200, basic = 1;
const feature = (id: number, name: string, requiredLevel: number, description: string) => ({ id, name, requiredLevel, description, prerequisite: null });
const spell = (id: number, name: string, more: object = {}) => ({ prepared: false, definition: {
  id, name, level: 1, school: "Conjuration", ritual: false, concentration: true, activation: { activationTime: 1, activationType: 1 }, duration: { durationInterval: 1, durationUnit: "Minute", durationType: "Concentration" },
  range: { origin: "Ranged", rangeValue: 60, aoeType: "Sphere", aoeValue: 20 }, components: [1, 2, 3], componentsDescription: "a shell", saveDcAbilityId: 1, requiresSavingThrow: true, requiresAttackRoll: false,
  modifiers: [{ type: "damage", subType: "cold", die: { diceString: "2d8" }, atHigherLevels: { higherLevelDefinitions: [{ level: 1, dice: { diceString: "1d8" } }] } }], atHigherLevels: { higherLevelDefinitions: [] },
  description: `<p>Dark water pulls at <strong>everyone</strong> in the area &amp; drags them 10&nbsp;feet.</p>`, sources: source(tides), avatarUrl: "https://example.test/pic.png", ...more,
} });
const base = [feature(1, "Hit Points", 1, "<p>You gain hit points.</p>"), feature(2, "Tide", 1, "<p>You have a pool of <em>Tide</em>.</p>")];
const monster = (id: number, name: string, more: object = {}) => ({
  id, name, sizeId: 5, typeId: 3, subTypes: [], alignmentId: 5, armorClass: 14, armorClassDescription: "(natural armor)", averageHitPoints: 60, hitPointDice: { diceString: "8d10 + 16" }, challengeRatingId: 7, isReleased: true, isHomebrew: false,
  stats: [18, 9, 14, 5, 10, 6].map((value, index) => ({ statId: index + 1, value })), savingThrows: [{ statId: 1, bonusModifier: null }], skills: [], movements: [{ movementId: 1, speed: 30, notes: null }, { movementId: 5, speed: 40, notes: null }],
  senses: [{ senseId: 2, notes: "60 ft." }], passivePerception: 10, languages: [], damageAdjustments: [11, 22], conditionImmunities: [4],
  specialTraitsDescription: "<p><strong>Kelp Cloak.</strong> It puts out torches.</p>", actionsDescription: "<p><em><strong>Slam.</strong></em> <em>Melee Weapon Attack:</em> [rollable]+6;{\"diceNotation\":\"1d20+6\"}[/rollable] to hit, reach 5 ft., one target. <em>Hit:</em> 13 (2d8 + 4) bludgeoning damage.</p>",
  sourceId: tides, sources: source(tides), ...more,
});
const config = {
  sources: [{ id: tides, name: "TIDE", description: "Tides of the Harbor" }, { id: basic, name: "BR", description: "Basic Rules" }],
  creatureSizes: [{ id: 5, name: "Large" }], monsterTypes: [{ id: 3, name: "Elemental" }], monsterSubTypes: [], alignments: [{ id: 5, name: "Neutral" }], challengeRatings: [{ id: 7, value: 3, proficiencyBonus: 2 }],
  damageAdjustments: [{ id: 11, name: "Cold", type: 1 }, { id: 22, name: "Poison", type: 2 }], conditions: [{ definition: { id: 4, name: "Grappled" } }], senses: [{ id: 2, name: "Darkvision" }], movements: [{ id: 1, name: "Walk" }, { id: 5, name: "Swim" }],
  languages: [], abilitySkills: [],
};

export interface BeyondStandIn {
  fetch: typeof fetch;
  /** Every request, in order. */
  calls: Array<{ url: URL; headers: Headers; body: string }>;
}

/** `change` can answer a request itself, for the things that go wrong. */
export function beyondStandIn(change: (url: URL, call: number) => Response | undefined | Promise<Response | undefined> = () => undefined): BeyondStandIn {
  const calls: BeyondStandIn["calls"] = [];
  const data = (value: unknown) => Response.json({ id: 0, success: true, message: "", data: value, pagination: null });
  const answer = (url: URL, headers: Headers): Response => {
    if (url.host === "auth-service.dndbeyond.com") return Response.json(headers.get("cookie") === "CobaltSession=" + beyondCookieForTests ? { token: "short.lived.token", ttl: 300 } : { token: null, ttl: 0 });
    if (url.pathname === "/api/config/json") return Response.json(config);
    if (headers.get("authorization") !== "Bearer short.lived.token") return new Response(null, { status: 401 });
    const last = url.pathname.split("/").at(-1);
    if (last === "Monster") {
      const all = url.searchParams.get("showHomebrew") === "t" ? [monster(9_001, "My Pet Hulk", { isHomebrew: true, isReleased: false, sourceId: null, sources: [] })]
        : [monster(1, "Brine Hulk"), monster(2, "Aboleth", { sourceId: basic, sources: source(basic) }), monster(3, "Not Mine", { isReleased: false, stats: [], actionsDescription: "" })];
      const skip = Number(url.searchParams.get("skip")), page = 2;
      return Response.json({ accessType: {}, data: all.slice(skip / 50, skip / 50 + page), pagination: { skip, take: 100, total: all.length > page ? 200 : all.length } });
    }
    if (last === "classes") return data([
      { id: 10, name: "Tidewarden", description: "<p>Keepers of the coast.</p>", hitDice: 10, canCastSpells: true, spellCastingAbilityId: 5, primaryAbilities: [1, 5], prerequisites: [], classFeatures: base, spellRules: { levelSpellSlots: [[0, 0], [2, 0], [3, 0]], levelCantripsKnownMaxes: [0, 2, 2], levelPreparedSpellMaxes: [], levelSpellKnownMaxes: [] }, sources: source(tides) },
      { id: 11, name: "Fighter", description: "<p>Soldiers.</p>", hitDice: 10, canCastSpells: false, spellCastingAbilityId: null, prerequisites: [], classFeatures: [feature(3, "Second Wind", 1, "<p>Heal.</p>")], sources: source(basic) },
    ]);
    if (last === "subclasses") return data(url.searchParams.get("baseClassId") === "10" ? [{ id: 20, parentClassId: 10, name: "Oath of the Deep", description: "<p>Sworn to the deep.</p>", classFeatures: [...base, feature(4, "Undertow Strike", 3, "<p>Spend 1 Tide to pull.</p>")], sources: source(tides) }] : []);
    if (last === "races") return data([{ entityRaceId: 1, fullName: "Tidefolk", name: null, size: "Medium", weightSpeeds: { normal: { walk: 30, swim: 30, fly: 0 } }, description: "<p>Born of foam.</p>", racialTraits: [{ definition: { name: "Salt Lungs", description: "<p>You breathe water.</p>", requiredLevel: 1 } }], sources: source(tides) }]);
    if (last === "backgrounds") return data([{ id: 1, name: "Dockhand", shortDescription: "<p>You hauled crates.</p>", skillProficienciesDescription: "Athletics, Survival", equipmentDescription: "A hook", grantedFeats: [{ name: "Tough" }], sources: source(tides) }]);
    if (last === "feats") return data([{ id: 1, name: "Sea Legs", description: "<ul><li>You can’t be knocked prone on a ship.</li></ul>", categories: [{ tagName: "Origin" }], prerequisites: [{ description: "Level 4+" }], isRepeatable: false, sources: source(tides) }]);
    if (last === "items") return data([
      { id: 1, name: "Hookblade", filterType: "Weapon", type: "Hookblade", rarity: "Common", magic: false, damage: { diceString: "1d8" }, damageType: "Slashing", cost: 15, weight: 3, range: 5, properties: [{ name: "Versatile", notes: "1d10" }], description: "<table><tr><td>Price</td><td>15 gp</td></tr></table>", sources: source(tides) },
      { id: 2, name: "Longsword", filterType: "Weapon", type: "Longsword", damage: { diceString: "1d8" }, damageType: "Slashing", cost: 15, sources: source(tides) }, { id: 3, name: "Left out", sources: source(39) },
    ]);
    if (last === "spells") return data([spell(1, "Undertow"), spell(2, "Fireball", { sources: [...source(tides), ...source(basic)] })]);
    if (last === "always-known-spells") return data([spell(1, "Undertow")]);
    return new Response(null, { status: 404 });
  };
  return {
    calls,
    fetch: async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input), headers = new Headers(init?.headers);
      calls.push({ url, headers, body: typeof init?.body === "string" ? init.body : "" });
      init?.signal?.throwIfAborted();
      return await change(url, calls.length) ?? answer(url, headers);
    },
  };
}
