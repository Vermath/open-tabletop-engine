import type { AiProviderEvent, AiProviderRequest } from "../../packages/ai-core/src/index.js";
import { bookKindGuides } from "../../apps/api/src/book-guide.js";

const examples = Object.entries(bookKindGuides).map(([kind, { example }]) => ({ kind, ...example }));

/** Reads a test book without a real model. It knows the guide's own examples and finds them by their headings. */
export async function* readTestBook({ messages, context }: AiProviderRequest): AsyncIterable<AiProviderEvent> {
  const content = messages.at(-1)!.content;
  const task = typeof content === "string" ? content : "";
  let entries: unknown[] = [];
  if (task.startsWith("You are listing")) {
    entries = (context.contentBlocks ?? []).flatMap((block) => {
      const page = Number(/:page:(\d+)$/.exec(block.sourceId)?.[1]);
      return examples.filter(({ name }) => block.content.split("\n").includes("# " + name)).map(({ kind, name }) => ({ kind, name, firstPage: page, lastPage: page }));
    });
  } else {
    const wanted = [...task.matchAll(/^(\d+)\. [a-z]+ "([^"]+)"/gm)].map((row) => ({ ref: Number(row[1]), name: row[2] }));
    entries = wanted.map(({ ref, name }) => task.startsWith("You are checking") ? { ref, ok: name !== "Hookblade", problems: name === "Hookblade" ? ["The book gives another price."] : [] }
      : { ref, ...examples.find((row) => row.name === name), byHand: name === "Brine Hulk" ? ["Let its kelp put out torches by hand."] : [] });
  }
  yield { type: "message.completed", content: JSON.stringify({ entries }) };
}
