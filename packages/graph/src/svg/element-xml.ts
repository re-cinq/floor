// Writes one XML element from its tag, attributes and already-written content; an attribute left undefined is not written.
import { escapeXml } from "./xml-text.js";

export type XmlAttributes = Record<string, string | number | undefined>;

export function elementOf(tag: string, attributes: XmlAttributes, content = ""): string {
  const written = Object.entries(attributes)
    .filter((entry): entry is [string, string | number] => entry[1] !== undefined)
    .map(([name, value]) => ` ${name}="${escapeXml(String(value))}"`)
    .join("");

  return content === "" ? `<${tag}${written}/>` : `<${tag}${written}>${content}</${tag}>`;
}

export function centredTextOf(attributes: XmlAttributes, text: string): string {
  return elementOf("text", { ...attributes, "text-anchor": "middle" }, escapeXml(text));
}
