/** Where a GM adds rulebooks. It sits at the bottom of the Compendium, so other places link to it. */
export const rulebooksId = "dnd-rulebooks";
export function showRulebooks(): void {
  const books = document.getElementById(rulebooksId);
  books?.scrollIntoView({ block: "start" });
  books?.focus({ preventScroll: true });
}
