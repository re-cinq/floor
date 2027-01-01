import { describe, expect, it } from "vitest";
import { visitCostOf } from "./visit-cost.js";

describe("visitCostOf", () => {
  it("returns null for no calls", () => {
    expect(visitCostOf([])).toEqual(null);
  });

  it("returns the counts of one call without its text, failed and storedRef", () => {
    const counted = { costUsd: 0.42, durationMs: 9000, turns: 3, usage: { input_tokens: 900 } };

    const cost = visitCostOf([{ ...counted, text: "said", failed: false, storedRef: "abc" }]);

    expect(cost).toStrictEqual(counted);
  });

  it("returns costUsd 0.3 for calls costing 0.1 and 0.2", () => {
    expect(visitCostOf([{ costUsd: 0.1 }, { costUsd: 0.2 }])).toStrictEqual({ costUsd: 0.3 });
  });

  it("returns durationMs 10000 and turns 5 for calls of 9000 ms, 3 turns and 1000 ms, 2 turns", () => {
    const cost = visitCostOf([{ durationMs: 9000, turns: 3 }, { durationMs: 1000, turns: 2 }]);

    expect(cost).toStrictEqual({ durationMs: 10000, turns: 5 });
  });

  it("adds usage by token count when two calls state different counts", () => {
    const cost = visitCostOf([
      { usage: { input_tokens: 900, output_tokens: 400 } },
      { usage: { input_tokens: 100, cache_read_input_tokens: 70 } },
    ]);

    expect(cost).toStrictEqual({ usage: { input_tokens: 1000, output_tokens: 400, cache_read_input_tokens: 70 } });
  });

  it("adds models by model, cost_usd included, and keeps a model only one call names", () => {
    const cost = visitCostOf([
      { models: { opus: { input_tokens: 900, cost_usd: 0.5 }, haiku: { output_tokens: 40, cost_usd: 0.01 } } },
      { models: { opus: { input_tokens: 100, cost_usd: 0.25 } } },
    ]);

    expect(cost).toStrictEqual({ models: { opus: { input_tokens: 1000, cost_usd: 0.75 }, haiku: { output_tokens: 40, cost_usd: 0.01 } } });
  });

  it("keeps a model's cost_usd 0.5 when the other call states none for it", () => {
    const cost = visitCostOf([{ models: { opus: { input_tokens: 900, cost_usd: 0.5 } } }, { models: { opus: { input_tokens: 100 } } }]);

    expect(cost).toStrictEqual({ models: { opus: { input_tokens: 1000, cost_usd: 0.5 } } });
  });

  it("names each unpriced model once for calls naming opus, haiku and then haiku", () => {
    const cost = visitCostOf([{ unpriced: ["opus", "haiku"] }, { unpriced: ["haiku"] }]);

    expect(cost).toStrictEqual({ unpriced: ["opus", "haiku"] });
  });

  it("leaves out every part but turns when the calls state only turns", () => {
    expect(visitCostOf([{ turns: 1 }, { turns: 2 }])).toStrictEqual({ turns: 3 });
  });

  it.each([
    { situation: "no costUsd", silent: { turns: 1 } },
    { situation: "a null costUsd", silent: { costUsd: null, turns: 1 } },
  ])("returns the other call's costUsd 0.2 beside a call with $situation", ({ silent }) => {
    expect(visitCostOf([silent, { costUsd: 0.2, turns: 2 }])).toStrictEqual({ costUsd: 0.2, turns: 3 });
  });

  it.each([
    { situation: "no costUsd", silent: { turns: 2 } },
    { situation: "a null costUsd", silent: { costUsd: null, turns: 2 } },
  ])("leaves out costUsd for a null costUsd beside a call with $situation", ({ silent }) => {
    expect(visitCostOf([{ costUsd: null, turns: 1 }, silent])).toStrictEqual({ turns: 3 });
  });

  it.each([
    { situation: "a null body", unreadable: null },
    { situation: "a string body", unreadable: "lots" },
    { situation: "a string costUsd", unreadable: { costUsd: "0.1" } },
    { situation: "a string usage", unreadable: { usage: "lots" } },
    { situation: "a number usage", unreadable: { usage: 7 } },
    { situation: "a null usage", unreadable: { usage: null } },
  ])("counts nothing from $situation", ({ unreadable }) => {
    const cost = visitCostOf([unreadable, { costUsd: 0.2, usage: { input_tokens: 1 } }]);

    expect(cost).toStrictEqual({ costUsd: 0.2, usage: { input_tokens: 1 } });
  });
});
