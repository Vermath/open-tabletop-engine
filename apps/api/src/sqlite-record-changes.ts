interface ObjectSnapshot {
  keys: string[];
  values: unknown[];
  arrayLength: number | undefined;
  changedAt: number;
}

/**
 * Remember each live object's enumerable keys and immediate values. No accessors
 * or proxies are installed on engine state. Shared children record the generation
 * they changed in, so every owning row sees the same edit until COMMIT succeeds.
 */
export class SqliteRecordChanges {
  private generation = 1;
  private readonly snapshots = new WeakMap<object, ObjectSnapshot>();

  committed(): void {
    this.generation += 1;
  }

  changed(record: object): boolean {
    return this.inspect(record, new WeakSet());
  }

  private inspect(value: unknown, visited: WeakSet<object>): boolean {
    if (!value || typeof value !== "object" || visited.has(value)) return false;
    visited.add(value);
    const arrayLength = Array.isArray(value) ? value.length : undefined;
    const prototype = Object.getPrototypeOf(value);
    if ("toJSON" in value || (arrayLength === undefined && prototype !== Object.prototype && prototype !== null)) {
      // A custom serializer may depend on internal state outside enumerable fields.
      return true;
    }

    const keys = Object.keys(value);
    const previous = this.snapshots.get(value);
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
      if (this.inspect(field, visited)) nestedChange = true;
    }
    if (next) {
      this.snapshots.set(value, { keys, values: next, arrayLength, changedAt: this.generation });
      return true;
    }
    return nestedChange || previous?.changedAt === this.generation;
  }
}
