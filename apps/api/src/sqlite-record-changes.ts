interface TrackedAccessor {
  readonly get: () => unknown;
  readonly set?: (value: unknown) => void;
}

interface ObjectChanges {
  changedAt: number;
  arrayLength?: number;
  readonly accessors: Map<string, TrackedAccessor>;
}

/**
 * A shared child can outlive many shallow replacements of an engine record.
 * Track changes on the child itself. Each live record sees the same generation
 * when traversing its current children, without a list of former owners.
 *
 * Advance the generation only after a commit (or loading a durable baseline).
 * Shape changes discovered on a failed flush must still be dirty on retry.
 */
export class SqliteRecordChanges {
  private generation = 1;
  private readonly objects = new WeakMap<object, ObjectChanges>();

  committed(): void {
    this.generation += 1;
  }

  changed(record: object): boolean {
    return this.inspect(record, new WeakSet());
  }

  private inspect(value: unknown, visited: WeakSet<object>): boolean {
    if (!value || typeof value !== "object" || visited.has(value)) return false;
    visited.add(value);
    const prototype = Object.getPrototypeOf(value);
    if (!Array.isArray(value) && prototype !== Object.prototype && prototype !== null) {
      // A custom serializer may depend on internal state outside enumerable fields.
      return true;
    }

    let changes = this.objects.get(value);
    if (!changes) {
      changes = { changedAt: this.generation, accessors: new Map() };
      this.objects.set(value, changes);
    }
    if (Array.isArray(value) && changes.arrayLength !== value.length) {
      changes.arrayLength = value.length;
      changes.changedAt = this.generation;
    }

    // Inspect every child, even on a new or already dirty record. Assignments
    // can replace a whole subtree, and array truncation bypasses setters.
    let nestedChanged = false;
    let unmatched = changes.accessors.size;
    for (const key of Object.keys(value)) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor) continue;
      const prior = changes.accessors.get(key);
      if (prior) unmatched -= 1;
      if (!prior || prior.get !== descriptor.get || prior.set !== descriptor.set) {
        changes.changedAt = this.generation;
        if (prior) changes.accessors.delete(key);
        // Preserve application getters and non-configurable properties. Read
        // their current values on every save as changes may bypass our setter.
        if (descriptor.configurable && "value" in descriptor) {
          const accessor = this.accessor(descriptor, changes);
          Object.defineProperty(value, key, { configurable: true, enumerable: true, ...accessor });
          changes.accessors.set(key, accessor);
        }
      }
      const child = descriptor.get ? descriptor.get.call(value) : descriptor.value;
      if (this.inspect(child, visited)) nestedChanged = true;
    }
    if (unmatched > 0) {
      changes.changedAt = this.generation;
      for (const key of changes.accessors.keys()) {
        if (!Object.prototype.propertyIsEnumerable.call(value, key)) changes.accessors.delete(key);
      }
    }
    return nestedChanged || changes.changedAt === this.generation;
  }

  // Ordinary accessors preserve structuredClone support for server snapshots.
  private accessor(descriptor: PropertyDescriptor, changes: ObjectChanges): TrackedAccessor {
    let current = descriptor.value;
    const get = (): unknown => current;
    if (!descriptor.writable) return { get };
    const set = (next: unknown): void => {
      if (Object.is(current, next)) return;
      current = next;
      changes.changedAt = this.generation;
    };
    return { get, set };
  }
}
