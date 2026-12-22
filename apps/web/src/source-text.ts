import { readFileSync } from "node:fs";

/** Component source with its English text in place, for tests that check how the interface is wired. */
export function readUiSource(path: string | URL, _encoding?: string): string {
  return englishSource(readFileSync(path, "utf8"));
}

export function englishSource(source: string): string {
  const call = /\bt\((?="(?:[^"\\]|\\.)*"[,)])/g;
  let output = "", from = 0;
  for (let match = call.exec(source); match; match = call.exec(source)) {
    const args: string[] = [];
    let depth = 0, start = call.lastIndex, end = start;
    for (let quote = ""; ; end += 1) {
      const char = source[end];
      if (char === undefined) return source;
      if (quote) { if (char === "\\") end += 1; else if (char === quote) quote = ""; continue; }
      if (char === '"' || char === "'" || char === "`") quote = char;
      else if (depth === 0 && (char === "," || char === ")")) {
        args.push(source.slice(start, end).trim());
        start = end + 1;
        if (char === ")") break;
      } else if ("([{".includes(char)) depth += 1;
      else if (")]}".includes(char)) depth -= 1;
    }
    const text = (JSON.parse(args[0]!) as string).split("##", 1)[0]!;
    const wrapped = source[match.index - 1] === "{" && source[end + 1] === "}";
    const attribute = wrapped && source[match.index - 2] === "=";
    const embedded = wrapped && !attribute && source[match.index - 2] !== "$";
    const value = (open: string) => text.replace(/\{(\d)\}/g, (_, index: string) => `${open}{${args[Number(index) + 1]}}`);
    output += source.slice(from, embedded || (attribute && args.length === 1) ? match.index - 1 : match.index);
    if (embedded) output += value("");
    else output += args.length > 1 ? `\`${value("$")}\`` : JSON.stringify(text);
    from = embedded || (attribute && args.length === 1) ? end + 2 : end + 1;
    call.lastIndex = end + 1;
  }
  return output + source.slice(from);
}
