import { DAY_1, needs, seedingOn } from "./costs.fixtures.js";
import { expect, it } from "vitest";
import { describeOnEachStore } from "./store-harness.fixtures.js";

describeOnEachStore(
  "CostLedger.summary by model and billing_mode",
  (harness) => {
    const { seedAgentLine, seedHumanLine, openAgentVisit, openHumanVisit, recordCost } = seedingOn(harness);
    const costs = () => harness.costs();

    async function recordLlmCall(visitId: string, body: Record<string, unknown>): Promise<void> {
      await harness.records().append(visitId, [{ kind: "llm_call", body, occurredAt: DAY_1 }]);
    }

    it("groups a visit with no llm_call under its agent's model, counted missing", async () => {
      await seedAgentLine("code-review", "claude-x");
      await openAgentVisit("code-review", "r", DAY_1);

      const rows = await costs().summary({ repo: "r" }, "model");

      expect(rows).toEqual([{ key: "claude-x", costUsd: 0, tokensIn: 0, tokensOut: 0, visits: 1, visitsMissingCost: 1, unpriced: [] }]);
    });

    it("splits an llm_call naming claude-a and claude-b into one row each", async () => {
      await seedAgentLine("code-review", "claude-x");
      const models = {
        "claude-a": { cost_usd: 1, input_tokens: 10, output_tokens: 5 },
        "claude-b": { cost_usd: 2, input_tokens: 20, output_tokens: 7 },
      };

      await recordLlmCall(await openAgentVisit("code-review", "r", DAY_1), { models });
      const rows = await costs().summary({ repo: "r" }, "model");

      expect(rows).toEqual([
        { key: "claude-a", costUsd: 1, tokensIn: 10, tokensOut: 5, visits: 1, visitsMissingCost: 0, unpriced: [] },
        { key: "claude-b", costUsd: 2, tokensIn: 20, tokensOut: 7, visits: 1, visitsMissingCost: 0, unpriced: [] },
      ]);
    });

    it("keeps a priced llm_call whose models state no cost under the agent's model, at the record's cost", async () => {
      await seedAgentLine("code-review", "claude-x");

      await recordLlmCall(await openAgentVisit("code-review", "r", DAY_1), { costUsd: 3, models: { "claude-a": { input_tokens: 10, output_tokens: 5 } } });
      const rows = await costs().summary({ repo: "r" }, "model");

      expect(rows).toEqual([{ key: "claude-x", costUsd: 3, tokensIn: 0, tokensOut: 0, visits: 1, visitsMissingCost: 0, unpriced: [] }]);
    });

    it("splits a priced llm_call whose model states a cost under that model, at the model's cost", async () => {
      await seedAgentLine("code-review", "claude-x");

      await recordLlmCall(await openAgentVisit("code-review", "r", DAY_1), { costUsd: 3, models: { "claude-a": { cost_usd: 2, input_tokens: 10, output_tokens: 5 } } });
      const rows = await costs().summary({ repo: "r" }, "model");

      expect(rows).toEqual([{ key: "claude-a", costUsd: 2, tokensIn: 10, tokensOut: 5, visits: 1, visitsMissingCost: 0, unpriced: [] }]);
    });

    it("lists a visit whose model is unknown after the named models", async () => {
      await seedHumanLine();
      await seedAgentLine("pr-a", "claude-x");
      await seedAgentLine("pr-b", "claude-y");
      await recordCost(await openAgentVisit("pr-a", "r", DAY_1), 5, DAY_1);
      await openHumanVisit("r", DAY_1);
      await recordCost(await openAgentVisit("pr-b", "r", DAY_1), 6, DAY_1);

      const rows = await costs().summary({ repo: "r" }, "model");

      expect(rows.map((row) => row.key)).toEqual(["claude-x", "claude-y", null]);
    });

    it("takes billing_mode from the first init turn when a visit has two", async () => {
      await seedAgentLine("code-review", "claude-x");
      const visitId = await openAgentVisit("code-review", "r", DAY_1);

      await harness.records().append(visitId, [
        { kind: "turn", body: { type: "assistant" }, occurredAt: DAY_1 },
        { kind: "turn", body: { type: "system", subtype: "init", apiKeySource: "none" }, occurredAt: DAY_1 },
        { kind: "turn", body: { type: "system", subtype: "init", apiKeySource: "ANTHROPIC_API_KEY" }, occurredAt: DAY_1 },
      ]);
      await recordCost(visitId, 1, DAY_1);
      const rows = await costs().summary({ repo: "r" }, "billing_mode");

      expect(rows.map((row) => row.key)).toEqual(["subscription"]);
    });
  },
  needs,
);
