type RecordData = Record<string, unknown>;

function identity(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

/**
 * An active effect on a caster might be sustained by someone else. Only remove
 * that caster's own instance. Older sheets can omit source, roll or timestamp,
 * so reject conflicting identifiers without requiring missing legacy fields.
 */
export function ownsConcentrationEffect(actorId: string, current: RecordData, effect: RecordData): boolean {
  if (effect.concentration !== true) return false;
  const source = identity(effect.sourceActorId);
  if (source && source !== actorId) return false;
  for (const key of ["rollId", "startedAt"]) {
    const active = identity(current[key]);
    const candidate = identity(effect[key]);
    if (active && candidate && active !== candidate) return false;
  }
  return true;
}
