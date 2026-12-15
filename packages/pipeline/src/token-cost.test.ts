import { describe, expect, it } from "vitest";
import { costOfTokens, roundedUsd } from "./token-cost.js";

describe("costOfTokens", () => {
  it("is 0.092772 for 45382 input and 251 output tokens at 2 and 8 per million", () => {
    expect(roundedUsd(costOfTokens({ inputPerMillion: 2, outputPerMillion: 8 }, { input_tokens: 45382, output_tokens: 251 }))).toBe(0.092772);
  });

  it("prices the cache at the input price when none is stated", () => {
    expect(costOfTokens({ inputPerMillion: 2, outputPerMillion: 8 }, { cache_read_input_tokens: 1_000_000, cache_creation_input_tokens: 1_000_000 })).toBe(4);
  });

  it("prices the cache at its own price when stated", () => {
    expect(costOfTokens({ inputPerMillion: 2, outputPerMillion: 8, cacheReadPerMillion: 0.5, cacheWritePerMillion: 3 }, { cache_read_input_tokens: 1_000_000, cache_creation_input_tokens: 1_000_000 })).toBe(3.5);
  });

  it("is 0 when nothing was counted", () => {
    expect(costOfTokens({ inputPerMillion: 2, outputPerMillion: 8 }, {})).toBe(0);
  });
});

describe("roundedUsd", () => {
  it("cuts the noise past a millionth of a dollar", () => {
    expect(roundedUsd(0.12345678)).toBe(0.123457);
  });
});
