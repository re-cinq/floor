import { describe, expect, it } from "vitest";
import { externalUrlOf } from "./external-url";

describe("externalUrlOf", () => {
  it.each([
    ["javascript:alert(1)", undefined],
    ["file:///etc/passwd", undefined],
    ["ftp://example.com/x", undefined],
    ["github.com/re-cinq/floor/pull/199", undefined],
    ["see https://github.com/re-cinq/floor/pull/199", undefined],
    ["billing", undefined],
    ["", undefined],
    [" https://github.com/re-cinq/floor/pull/199 ", undefined],
    ["https://github.com/re-cinq/floor/pull/199 needs review", undefined],
    ["https://example.com/1\nhttps://example.com/2", undefined],
    ["https://example.com/a\tb", undefined],
    ["https://github.com/re-cinq/floor/pull/199", "https://github.com/re-cinq/floor/pull/199"],
    ["http://127.0.0.1:4000/x", "http://127.0.0.1:4000/x"],
    ["HTTPS://example.com/x", "HTTPS://example.com/x"],
  ])("returns %j for %j", (value, expected) => {
    expect(externalUrlOf(value)).toEqual(expected);
  });
});
