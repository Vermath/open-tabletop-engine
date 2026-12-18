interface ObjectSnapshot {
  source: object;
  keys: string[];
  values: unknown[];
  length?: number;
}

export type RecordSnapshot = ObjectSnapshot[];

function plainObject(source: object) {
  if ("toJSON" in source) return false;
  const prototype = Object.getPrototypeOf(source);
  return prototype === Object.prototype || prototype === null || prototype === Array.prototype;
}

/** Store one flat list of objects reachable from this row at commit. An object
 * shared between rows belongs to every owner's snapshot. Each can detect an
 * edit independently, without changing the other snapshots on a failed save. */
export function snapshotRecord(record: object): RecordSnapshot | undefined {
  const nodes: RecordSnapshot = [];
  const seen = new Set<object>();
  seen.add(record);
  // Set iteration visits newly discovered children and stops at cycles.
  for (const source of seen) {
    if (!plainObject(source)) return;
    const keys = Object.keys(source);
    const length = Array.isArray(source) ? source.length : undefined;
    // Array JSON includes every index, even inherited or non-enumerable ones.
    // Only dense arrays can safely reuse data from their enumerable keys.
    if (length !== undefined && length !== keys.length) return;
    const values = new Array<unknown>(keys.length);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i]!;
      if (length !== undefined && key !== String(i)) return;
      // A getter could yield a different value when JSON.stringify reads it.
      // Let serialization be the only read and never cache that owning row.
      const property = Object.getOwnPropertyDescriptor(source, key);
      if (!property || !("value" in property)) return;
      const field: unknown = property.value;
      values[i] = field;
      if (field !== null && typeof field === "object") seen.add(field);
    }
    nodes.push({ source, keys, values, length });
  }
  return nodes;
}

/** No mutation of the accepted snapshot until the enclosing SQLite commit. */
export function recordUnchanged(record: object, snapshot?: RecordSnapshot): boolean {
  if (!snapshot || snapshot[0]?.source !== record) return false;
  for (const node of snapshot) {
    const source = node.source as Record<string, unknown>;
    if (!plainObject(source) || (node.length !== undefined && node.length !== source.length)) return false;
    const keys = Object.keys(source);
    if (keys.length !== node.keys.length) return false;
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i]!;
      if (node.keys[i] !== key || !Object.is(node.values[i], source[key])) return false;
    }
  }
  return true;
}
