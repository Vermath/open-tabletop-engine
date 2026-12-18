// Run after pnpm --filter @open-tabletop/system-sdk build.
// Report medians for a stable sample, with no elapsed-time assertion in CI.
import { performance } from "node:perf_hooks";
import { dnd5eSrdCompendium, dnd5eSrdCompendiumEntry, dnd5eSrdCharacterImport } from "../packages/system-sdk/dist/index.js";

const catalog = dnd5eSrdCompendium();
const ids = ["dagger", "blessed", "magic-missile", "healing-word", "prone", "missing", "thieves-tools", "shield"];
const actor = {
  name: "Ada",
  data: { level: 3, class: "Wizard", spellbook: ["Fire Bolt", "Magic Missile", "Shield"], preparedSpells: ["Shield"] },
  items: ids.slice(0, 4),
  conditions: ["prone"],
};

function benchmark(label, count, run) {
  let consumed = run(0);
  const samples = [];
  for (let trial = 0; trial < 5; trial++) {
    const start = performance.now();
    for (let i = 0; i < count; i++) consumed += run(i);
    samples.push(performance.now() - start);
  }
  const median = samples.sort((a, b) => a - b)[2];
  console.log(`${label} × ${count} · ${median.toFixed(3)} ms median · checksum ${consumed}`);
}

console.log(`Node ${process.versions.node} · ${catalog.length} built-in entries`);
benchmark("Full catalog", 10, () => dnd5eSrdCompendium().length);
benchmark("Rebuild and find", 80, (i) => dnd5eSrdCompendium().find((entry) => entry.id === ids[i % ids.length])?.name.length ?? 0);
benchmark("Entry by ID", 80, (i) => dnd5eSrdCompendiumEntry(ids[i % ids.length])?.name.length ?? 0);
benchmark("Character import", 5, () => dnd5eSrdCharacterImport(actor).items.length);
