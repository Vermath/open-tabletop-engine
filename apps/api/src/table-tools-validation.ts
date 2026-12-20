export class TableToolsError extends Error {
  constructor(readonly status: 400 | 409, message: string) {
    super(message);
  }
}

export function invalid(message: string): never {
  throw new TableToolsError(400, message);
}

export function conflict(message = "The table changed. Review the latest state and try again."): never {
  throw new TableToolsError(409, message);
}

export function current<T extends { id: string; updatedAt: string }>(item: T | undefined, target: { id: string; expectedUpdatedAt: string }): T {
  if (!item || item.id !== target.id || item.updatedAt !== target.expectedUpdatedAt) conflict();
  return item;
}

export function answer<T extends { seatKey: string; updatedAt: string }>(rows: T[], row: T, expectedUpdatedAt: string | null) {
  const index = rows.findIndex((candidate) => candidate.seatKey === row.seatKey);
  if ((rows[index]?.updatedAt ?? null) !== expectedUpdatedAt) conflict("Your answer changed elsewhere. Review it and try again.");
  if (index === -1) rows.push(row);
  else rows[index] = row;
}
