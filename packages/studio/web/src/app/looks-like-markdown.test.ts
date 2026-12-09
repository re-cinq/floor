import { describe, expect, it } from "vitest";
import { looksLikeMarkdown } from "./looks-like-markdown.js";

describe("looksLikeMarkdown", () => {
  it.each([
    ["# Title", true],
    ["intro\n###### Deep heading", true],
    ["- first item", true],
    ["* first item", true],
    ["1. first item", true],
    ["see [the docs](https://example.com/docs)", true],
    ["```\ncode\n```", true],
    ["#123", false],
    ["#hashtag", false],
    ["#", false],
    ["tides", false],
    ["https://example.com", false],
    ["low - high", false],
  ])("for %j returns %s", (text, expected) => {
    expect(looksLikeMarkdown(text)).toBe(expected);
  });
});
