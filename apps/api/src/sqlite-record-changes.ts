interface ObjectSnapshot {
  keys: string[];
  values: unknown[];
  arrayLength: number | undefined;
  changedAt: number;
  visitedAt: number;
}

/**
 * Remember each live object's enumerable keys and immediate values. No accessors
 * or proxies are installed on engine state. Shared children record the generation
 * they changed in, so every owning row sees the same edit until COMMIT succeeds.
 */
export class SqliteRecordChanges {
  private generation = 1;
  private visit = 0;
  private readonly snapshots = new WeakMap<object, ObjectSnapshot | number>();

  committed(): void {
    this.generation += 1;
  }

  changed(record: object): boolean {
    if (!record || typeof record !== "object") return false;
    return this.inspect(record, ++this.visit);
  }

  private inspect(value: object, visit: number): boolean {
    // Mark each row walk in the existing weak index. Use just a number while
    // visiting a new object so even a cycle encountered on a first save ends.
    // Another owner gets its own visit, but shares the commit generation.
    const saved = this.snapshots.get(value);
    const previous = typeof saved === "number" ? undefined : saved;
    if (previous) {
      if (previous.visitedAt === visit) return false;
      previous.visitedAt = visit;
    } else {
      if (saved === visit) return false;
      this.snapshots.set(value, visit);
    }
    const arrayLength = Array.isArray(value) ? value.length : undefined;
    const prototype = Object.getPrototypeOf(value);
    if ("toJSON" in value || (arrayLength === undefined && prototype !== Object.prototype && prototype !== null)) {
      // A custom serializer may depend on internal state outside enumerable fields.
      return true;
    }

    const keys = Object.keys(value);
    let next: unknown[] | undefined = !previous || previous.arrayLength !== arrayLength || previous.keys.length !== keys.length
      ? []
      : undefined;
    // Reuse unchanged snapshots. Visit every child even on dirty rows so a
    // shared subtree also marks other rows that still reference it.
    let nestedChange = false;
    for (let index = 0; index < keys.length; index++) {
      const key = keys[index]!;
      const field = (value as Record<string, unknown>)[key];
      if (!next && previous && (previous.keys[index] !== key || !Object.is(previous.values[index], field))) {
        next = previous.values.slice(0, index);
      }
      next?.push(field);
      if (field !== null && typeof field === "object" && this.inspect(field, visit)) nestedChange = true;
    }
    if (next) {
      this.snapshots.set(value, { keys, values: next, arrayLength, changedAt: this.generation, visitedAt: visit });
      return true;
    }
    return nestedChange || previous?.changedAt === this.generation;
  }
}
