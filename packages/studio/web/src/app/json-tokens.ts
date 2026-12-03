export type JsonTokenKind = "key" | "string" | "number" | "literal" | "punctuation" | "space";

export type JsonToken = { kind: JsonTokenKind; text: string };

const TOKEN_PATTERN =
  /(?<string>"(?:[^"\\\n]|\\.)*"?)|(?<number>-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|(?<literal>true|false|null)|(?<space>\s+)|(?<punctuation>[^])/gsu;
const TOKEN_KINDS = ["string", "number", "literal", "space"] as const;
const KEY_SUFFIX = /^\s*:/u;

export function jsonTokensOf(text: string): JsonToken[] {
  return [...text.matchAll(TOKEN_PATTERN)].map((match) => {
    const kind = TOKEN_KINDS.find((name) => match.groups?.[name] !== undefined) ?? "punctuation";
    const isKey = kind === "string" && KEY_SUFFIX.test(text.slice(match.index + match[0].length));

    return { kind: isKey ? "key" : kind, text: match[0] };
  });
}
