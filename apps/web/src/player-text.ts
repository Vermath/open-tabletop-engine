// Only for display comparisons. Keep the original text for editing, identity,
// storage and export, including the user's choice of combining characters.
export function searchKey(value: string): string {
  return value.normalize("NFC").toLocaleLowerCase();
}

// Some browsers clear isComposing before the final IME confirmation key.
export function composingKey(event: Pick<KeyboardEvent, "isComposing" | "keyCode">): boolean {
  return event.isComposing || event.keyCode === 229;
}
