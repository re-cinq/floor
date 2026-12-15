import { describe, expect, it } from "vitest";
import { pricesOf } from "./agent-prices.js";

describe("pricesOf", () => {
  it("lists a model with an input and an output price", () => {
    expect(pricesOf({ settings: { prices: { "gpt-6.1-sol": { input_per_million: 2, output_per_million: 8 } } } })).toEqual([["gpt-6.1-sol", { inputPerMillion: 2, outputPerMillion: 8 }]]);
  });

  it("ignores a model with only an input price", () => {
    expect(pricesOf({ settings: { prices: { "gpt-6.1-sol": { input_per_million: 2 } } } })).toEqual([]);
  });

  it("is empty when the agent file states no prices", () => {
    expect(pricesOf({ settings: {} })).toEqual([]);
  });
});
