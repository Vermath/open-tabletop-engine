import type { DeclarativeScalarSchema } from "@open-tabletop/core";

export type DeclarativeFieldInput = string | boolean;

export function parseDeclarativeScalar(schema: DeclarativeScalarSchema, input: DeclarativeFieldInput): string | number | boolean {
  let value: string | number | boolean;
  if (schema.type === "boolean") {
    if (typeof input !== "boolean") throw new Error("Choose a boolean value.");
    value = input;
  } else if (schema.type === "string") {
    if (typeof input !== "string" || input.length > schema.maxLength) throw new Error(`Enter text of at most ${schema.maxLength} characters.`);
    value = input;
  } else {
    if (typeof input !== "string" || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(input.trim())) throw new Error("Enter a finite number.");
    value = Number(input);
    if (!Number.isFinite(value) || (schema.type === "integer" && !Number.isSafeInteger(value))) throw new Error(`Enter a finite ${schema.type}.`);
    if (value < schema.minimum || value > schema.maximum) throw new Error(`Enter a value from ${schema.minimum} to ${schema.maximum}.`);
  }
  if (schema.enum && !(schema.enum as readonly unknown[]).includes(value)) throw new Error("Choose one of the declared values.");
  return value;
}
