import { describe, expect, it } from "vitest";
import { jsonTokensOf } from "./json-tokens";

describe("jsonTokensOf", () => {
  it("splits {\"a\": 1} into punctuation, key, punctuation, space, number, punctuation", () => {
    expect(jsonTokensOf('{"a": 1}')).toEqual([
      { kind: "punctuation", text: "{" },
      { kind: "key", text: '"a"' },
      { kind: "punctuation", text: ":" },
      { kind: "space", text: " " },
      { kind: "number", text: "1" },
      { kind: "punctuation", text: "}" },
    ]);
  });

  it("marks \"b\" after a colon as string and \"a\" before a spaced colon as key", () => {
    expect(jsonTokensOf('"a" : "b"')).toEqual([
      { kind: "key", text: '"a"' },
      { kind: "space", text: " " },
      { kind: "punctuation", text: ":" },
      { kind: "space", text: " " },
      { kind: "string", text: '"b"' },
    ]);
  });

  it("marks true, false and null as literal", () => {
    expect(jsonTokensOf("[true,false,null]")).toEqual([
      { kind: "punctuation", text: "[" },
      { kind: "literal", text: "true" },
      { kind: "punctuation", text: "," },
      { kind: "literal", text: "false" },
      { kind: "punctuation", text: "," },
      { kind: "literal", text: "null" },
      { kind: "punctuation", text: "]" },
    ]);
  });

  it("keeps \"a\\\"b\" with an escaped quote as one string", () => {
    expect(jsonTokensOf('"a\\"b"')).toEqual([{ kind: "string", text: '"a\\"b"' }]);
  });

  it("reads -1.5e+3 as one number", () => {
    expect(jsonTokensOf("-1.5e+3")).toEqual([{ kind: "number", text: "-1.5e+3" }]);
  });

  it("reads a newline and indentation as one space", () => {
    expect(jsonTokensOf("\n  ")).toEqual([{ kind: "space", text: "\n  " }]);
  });

  it("ends an unterminated string at the line end", () => {
    expect(jsonTokensOf('"abc\n')).toEqual([
      { kind: "string", text: '"abc' },
      { kind: "space", text: "\n" },
    ]);
  });

  it("joins the tokens of an invalid text with unicode back to the input", () => {
    const text = '{"a": tru, @ \u00e9 "x\\\n';

    expect(jsonTokensOf(text).map((token) => token.text).join("")).toEqual(text);
  });
});
