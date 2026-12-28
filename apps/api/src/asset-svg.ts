import sax from "sax";

const svgNamespace = "http://www.w3.org/2000/svg";
const elements = new Set([
  "svg", "g", "defs", "title", "desc", "symbol", "use", "view", "switch",
  "path", "rect", "circle", "ellipse", "line", "polyline", "polygon", "image",
  "text", "tspan", "textPath", "linearGradient", "radialGradient", "stop",
  "pattern", "mask", "clipPath", "marker", "filter", "feBlend", "feColorMatrix",
  "feComponentTransfer", "feComposite", "feConvolveMatrix", "feDiffuseLighting",
  "feDisplacementMap", "feDistantLight", "feDropShadow", "feFlood", "feFuncA",
  "feFuncB", "feFuncG", "feFuncR", "feGaussianBlur", "feMerge", "feMergeNode",
  "feMorphology", "feOffset", "fePointLight", "feSpecularLighting", "feSpotLight",
  "feTile", "feTurbulence",
]);

export function svgMediaType(mime: string) {
  return mime.split(";", 1)[0]!.trim().toLowerCase() === "image/svg+xml";
}

function reject(): never {
  throw new Error("Unsupported SVG content");
}

function checkAttribute(tag: string, attribute: sax.QualifiedAttribute): void {
  const key = attribute.local.toLowerCase();
  const value = attribute.value.trim();
  if (attribute.uri === "http://www.w3.org/2000/xmlns/") return;
  if (key.startsWith("on") || key === "base" || key === "src") reject();
  if (key === "href") {
    if (/^#[^\s"'<>]+$/.test(value)) return;
    if (tag === "image" && /^data:image\/(?:png|jpeg|gif|webp);base64,[a-z0-9+/=\s]+$/i.test(value)) return;
    reject();
  }
  // Only local paint servers and masks. Do not try to evaluate stylesheet
  // escapes, comment boundaries, external links, or content loaded by CSS.
  if (/[\\@]|\/\*|(?:javascript|data|https?|file)\s*:/i.test(value)) reject();
  const other = value.replace(/url\(\s*(['"]?)#[\w.:-]+\1\s*\)/gi, "");
  if (/url\s*\(|expression\s*\(|image-set\s*\(/i.test(other)) reject();
}

/** Namespace-aware, strict XML parsing of a static subset. Both uploads and
 * streamed restoration validate the original UTF-8 bytes, before rendering. */
export function passiveSvgReader() {
  const options = { xmlns: true, strictEntities: true, noscript: true };
  const reader = sax.parser(true, options);
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let root = false;
  let depth = 0;
  reader.onerror = reject;
  reader.ondoctype = reject;
  reader.onsgmldeclaration = reject;
  reader.onprocessinginstruction = ({ name, body }) => {
    if (root || name !== "xml" || (/\bencoding\b/i.test(body) && !/\bencoding\s*=\s*(['"])utf-8\1/i.test(body))) reject();
  };
  reader.onopentag = (tag) => {
    if (!("local" in tag) || (tag.uri && tag.uri !== svgNamespace) || !elements.has(tag.local)) reject();
    if (!depth) {
      if (root || tag.local !== "svg") reject();
      root = true;
    }
    if (++depth > 128) reject();
    for (const attr of Object.values(tag.attributes)) checkAttribute(tag.local, attr);
  };
  reader.onclosetag = () => { depth--; };
  return {
    write(chunk: Uint8Array) {
      const text = decoder.decode(chunk, { stream: true });
      if (text.includes("\0")) reject();
      reader.write(text);
    },
    finish() {
      reader.write(decoder.decode()).close();
      if (!root || depth) reject();
    },
  };
}

export function isPassiveSvg(body: Buffer): boolean {
  try {
    const reader = passiveSvgReader();
    for (let i = 0; i < body.length; i += 64 * 1024) reader.write(body.subarray(i, i + 64 * 1024));
    reader.finish();
    return true;
  } catch {
    return false;
  }
}
