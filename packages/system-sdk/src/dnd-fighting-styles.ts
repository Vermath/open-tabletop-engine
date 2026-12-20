import type { Actor } from "@open-tabletop/api-contracts";

const styles = {
  archery: "Archery",
  defense: "Defense",
  "two-weapon-fighting": "Two-Weapon Fighting",
  "great-weapon-fighting": "Great Weapon Fighting"
};

export function hasFightingStyle({ data }: Actor, id: keyof typeof styles): boolean {
  const choices = data.levelOneChoices as { fightingStyle?: { id?: string } } | undefined;
  if (choices?.fightingStyle?.id === id || (Array.isArray(data.feats) && data.feats.includes(`fighting-style-${id}`))) return true;
  return Array.isArray(data.features) && (data.features.includes(styles[id]) || data.features.includes(`Fighting Style: ${styles[id]}`));
}
