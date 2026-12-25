// Which systems share character files. Every table checks this, while the file
// reader in character-portability.ts loads when somebody opens a file.

const fantasy = ["generic-fantasy", "dnd-5e-srd"];

export function supportsCharacterFiles(systemId?: string): boolean {
  return Boolean(systemId && (fantasy.includes(systemId) || systemId === "stellar-frontiers" || systemId === "mystic-noir"));
}

export function canTranslateCharacterFile(source: string, destination: string): boolean {
  return supportsCharacterFiles(source) && (source === destination || (fantasy.includes(source) && fantasy.includes(destination)));
}
