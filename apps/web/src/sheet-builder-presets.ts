import type { DeclarativeSystemRoll } from "@open-tabletop/core";
import { makeField, type SheetDraft, type SheetField } from "./sheet-builder-model.js";

function stat(key: string, label: string, value: number, maximum: number): SheetField {
  return { ...makeField(key, "integer", label), value, schema: { type: "integer", minimum: 0, maximum } };
}

function choice(key: string, label: string, options: string[]): SheetField {
  return { ...makeField(key, "choice", label), schema: { type: "string", maxLength: 64, enum: options }, value: options[0]! };
}

interface StartingPoint {
  icon: "wind" | "orbit" | "feather" | "blank";
  hook: string;
  draft: SheetDraft;
}

const spark: DeclarativeSystemRoll = {
  id: "ride-the-gale", label: "Ride the gale", dice: { count: 2, sides: 6, bonus: 0, addFields: [["nerve"]] },
  cost: { path: ["spark"], amount: 1 },
};

// Templates are original playable examples. Each selection gets its own detached copy.
export const startingPoints: StartingPoint[] = [
  {
    icon: "wind", hook: "Carry messages between floating towns. Spend Spark to race the storm.",
    draft: {
      id: "cloudbreak-crew", name: "Cloudbreak Crew", version: "1.0.0",
      fields: [
        stat("nerve", "Nerve", 2, 4), stat("wit", "Wit", 1, 4), stat("spark", "Spark", 3, 5),
        choice("station", "Station", ["Helm", "Lookout", "Rigger"]),
        { ...makeField("cargo", "string", "Cargo"), value: "An unsigned letter" },
      ],
      rolls: [spark, { id: "read-the-wind", label: "Read the wind", dice: { count: 2, sides: 6, bonus: 0, addFields: [["wit"]] } }],
    },
  },
  {
    icon: "orbit", hook: "Salvage a drifting starship. Save enough air for the return trip.",
    draft: {
      id: "orbital-drift", name: "Orbital Drift", version: "1.0.0",
      fields: [
        stat("rig", "Rig", 3, 6), stat("sense", "Sense", 2, 6), stat("air", "Air", 8, 8),
        makeField("tether", "boolean", "Tether attached"), { ...makeField("tag", "string", "Call sign"), value: "Nova" },
      ],
      rolls: [
        { id: "breach", label: "Breach the hull", dice: { count: 1, sides: 20, bonus: -2, addFields: [["rig"], ["sense"]] },
          cost: { path: ["air"], amount: 2 } },
        { id: "scan", label: "Scan for life", dice: { count: 1, sides: 20, bonus: 0, addFields: [["sense"]] } },
      ],
    },
  },
  {
    icon: "feather", hook: "Trade secrets in a city of ink. Spend a Favor to call in a witness.",
    draft: {
      id: "ink-and-echo", name: "Ink and Echo", version: "1.0.0",
      fields: [
        stat("insight", "Insight", 2, 5), stat("favor", "Favor", 2, 3),
        choice("alibi", "Alibi", ["Unproven", "Confirmed", "Disputed"]), makeField("clue", "string", "New lead"),
      ],
      rolls: [
        { id: "witness", label: "Call a witness", dice: { count: 1, sides: 10, bonus: 1, addFields: [["insight"]] },
          cost: { path: ["favor"], amount: 1 } },
        { id: "listen", label: "Listen for echoes", dice: { count: 1, sides: 10, bonus: 0, addFields: [["insight"]] } },
      ],
    },
  },
  {
    icon: "blank", hook: "Start with an empty character sheet. Choose each field and roll.",
    draft: { id: "", name: "", version: "1.0.0", fields: [], rolls: [] },
  },
];
