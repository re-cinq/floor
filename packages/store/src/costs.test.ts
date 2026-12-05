import { expect, it } from "vitest";
import { agentStationId, DAY_1, DAY_2, needs, seedingOn } from "./costs.fixtures.js";
import { describeOnEachStore } from "./store-harness.fixtures.js";

describeOnEachStore(
  "CostLedger.summary",
  (harness) => {
    const { seedAgentLine, seedHumanLine, openAgentVisit, openHumanVisit, runOf, recordCost, twoLinesWithCost } = seedingOn(harness);
    const costs = () => harness.costs();

    it("groups by day", async () => {
      await seedAgentLine("code-review", "claude-x");
      await recordCost(await openAgentVisit("code-review", "r", DAY_1), 1, DAY_1);
      await recordCost(await openAgentVisit("code-review", "r", DAY_2), 2, DAY_2);

      const rows = await costs().summary({ repo: "r" }, "day");

      expect(rows.map((row) => ({ key: row.key, costUsd: row.costUsd }))).toEqual([
        { key: "2026-01-01", costUsd: 1 },
        { key: "2026-01-02", costUsd: 2 },
      ]);
    });

    it("groups by line", async () => {
      await twoLinesWithCost();

      const rows = await costs().summary({ repo: "r" }, "line");

      expect(rows.map((row) => ({ key: row.key, costUsd: row.costUsd }))).toEqual([
        { key: "line-a", costUsd: 1 },
        { key: "line-b", costUsd: 2 },
      ]);
    });

    it("orders line keys by code point, so pr-z comes before prb", async () => {
      await seedAgentLine("prb", "claude-x");
      await seedAgentLine("pr-z", "claude-x");
      await recordCost(await openAgentVisit("prb", "r", DAY_1), 1, DAY_1);
      await recordCost(await openAgentVisit("pr-z", "r", DAY_1), 1, DAY_1);

      const rows = await costs().summary({ repo: "r" }, "line");

      expect(rows.map((row) => row.key)).toEqual(["pr-z", "prb"]);
    });

    it("groups by station", async () => {
      await twoLinesWithCost();

      const rows = await costs().summary({ repo: "r" }, "station");

      expect(rows.map((row) => row.key)).toEqual(["line-a-station", "line-b-station"]);
    });

    it("groups the cost of a visit to a node with no station under a null station key", async () => {
      await seedAgentLine("code-review", "claude-x");
      const { run } = await harness.runs().start({ lineId: "code-review", repo: "r", startItems: {} });
      const { visit } = await harness.runs().openVisit(run.id, "done", 1);

      await recordCost(visit.id, 3, DAY_1);

      const rows = await costs().summary({ repo: "r" }, "station");

      expect(rows.map((row) => ({ key: row.key, costUsd: row.costUsd }))).toEqual([{ key: null, costUsd: 3 }]);
    });

    it("groups by model", async () => {
      await seedAgentLine("line-a", "claude-x");
      await seedAgentLine("line-b", "claude-y");
      await recordCost(await openAgentVisit("line-a", "r", DAY_1), 1, DAY_1);
      await recordCost(await openAgentVisit("line-b", "r", DAY_1), 2, DAY_1);

      const rows = await costs().summary({ repo: "r" }, "model");

      expect(rows.map((row) => ({ key: row.key, costUsd: row.costUsd }))).toEqual([
        { key: "claude-x", costUsd: 1 },
        { key: "claude-y", costUsd: 2 },
      ]);
    });

    it("groups by billing_mode: api_key, subscription, and unknown where the agent said nothing of its credential", async () => {
      await seedAgentLine("code-review", "claude-x");
      const keyed = await openAgentVisit("code-review", "r", DAY_1);
      const subscribed = await openAgentVisit("code-review", "r", DAY_1);

      await harness.records().append(keyed, [{ kind: "turn", body: { type: "system", subtype: "init", apiKeySource: "ANTHROPIC_API_KEY" }, occurredAt: DAY_1 }]);
      await harness.records().append(subscribed, [{ kind: "turn", body: { type: "system", subtype: "init", apiKeySource: "none" }, occurredAt: DAY_1 }]);
      await recordCost(keyed, 1, DAY_1);
      await recordCost(subscribed, 2, DAY_1);
      await recordCost(await openAgentVisit("code-review", "r", DAY_1), 4, DAY_1);

      const rows = await costs().summary({ repo: "r" }, "billing_mode");

      expect(rows.map((row) => ({ key: row.key, costUsd: row.costUsd }))).toEqual([
        { key: "api_key", costUsd: 1 },
        { key: "subscription", costUsd: 2 },
        { key: "unknown", costUsd: 4 },
      ]);
    });

    it("sums tokens in and out from usage", async () => {
      await seedAgentLine("code-review", "claude-x");
      await recordCost(await openAgentVisit("code-review", "r", DAY_1), 1, DAY_1, { tokensIn: 100, tokensOut: 50 });

      const rows = await costs().summary({ repo: "r" }, "line");
      const row = rows[0]!;

      expect({ tokensIn: row.tokensIn, tokensOut: row.tokensOut }).toEqual({ tokensIn: 100, tokensOut: 50 });
    });

    it("counts what the model read from and wrote to its cache as tokens in", async () => {
      await seedAgentLine("code-review", "claude-x");
      const visitId = await openAgentVisit("code-review", "r", DAY_1);
      const usage = { input_tokens: 10, cache_creation_input_tokens: 200, cache_read_input_tokens: 3000, output_tokens: 50 };

      await harness.records().append(visitId, [{ kind: "llm_call", body: { costUsd: 1, usage }, occurredAt: DAY_1 }]);
      const rows = await costs().summary({ repo: "r" }, "line");

      expect(rows[0]!.tokensIn).toBe(3210);
    });

    it("filters by repo", async () => {
      await seedAgentLine("code-review", "claude-x");
      await recordCost(await openAgentVisit("code-review", "repo-a", DAY_1), 1, DAY_1);
      await recordCost(await openAgentVisit("code-review", "repo-b", DAY_1), 2, DAY_1);

      const rows = await costs().summary({ repo: "repo-a" }, "line");

      expect(rows.map((row) => row.costUsd)).toEqual([1]);
    });

    it("filters by lineId", async () => {
      await twoLinesWithCost();

      const rows = await costs().summary({ lineId: "line-a" }, "line");

      expect(rows.map((row) => row.key)).toEqual(["line-a"]);
    });

    it("filters by station", async () => {
      await twoLinesWithCost();

      const rows = await costs().summary({ station: agentStationId("line-a") }, "line");

      expect(rows.map((row) => row.key)).toEqual(["line-a"]);
    });

    it("filters by since and until", async () => {
      await seedAgentLine("code-review", "claude-x");
      const early = new Date("2026-01-01T00:00:00Z");
      const late = new Date("2026-01-05T00:00:00Z");

      await recordCost(await openAgentVisit("code-review", "r", early), 1, early);
      await recordCost(await openAgentVisit("code-review", "r", late), 2, late);

      const rows = await costs().summary({ repo: "r", since: new Date("2026-01-02T00:00:00Z"), until: new Date("2026-01-06T00:00:00Z") }, "line");

      expect(rows.map((row) => row.costUsd)).toEqual([2]);
    });

    it("filters by run: what one run cost, and no other", async () => {
      await seedAgentLine("code-review", "claude-x");
      const asked = await openAgentVisit("code-review", "r", DAY_1);

      await recordCost(asked, 1, DAY_1);
      await recordCost(await openAgentVisit("code-review", "r", DAY_1), 2, DAY_1);
      const rows = await costs().summary({ runId: await runOf(asked) }, "line");

      expect(rows).toMatchObject([{ key: "code-review", costUsd: 1, visits: 1 }]);
    });

    it("sums only run r1's model calls when two runs hold calls", async () => {
      await seedAgentLine("code-review", "claude-x");
      const first = await openAgentVisit("code-review", "r", DAY_1);
      const second = await openAgentVisit("code-review", "r", DAY_1);

      await recordCost(first, 1, DAY_1, { tokensIn: 10, tokensOut: 5 });
      await recordCost(first, 3, DAY_1, { tokensIn: 20, tokensOut: 7 });
      await recordCost(second, 100, DAY_1, { tokensIn: 1000, tokensOut: 500 });
      const rows = await costs().summary({ runId: await runOf(first) }, "model");

      expect(rows).toEqual([{ key: "claude-x", costUsd: 4, tokensIn: 30, tokensOut: 12, visits: 1, visitsMissingCost: 0, unpriced: [] }]);
    });

    it("groups by run", async () => {
      await seedAgentLine("code-review", "claude-x");
      const first = await openAgentVisit("code-review", "r", DAY_1);

      await recordCost(first, 1, DAY_1);
      await recordCost(await openAgentVisit("code-review", "r", DAY_1), 2, DAY_1);
      const rows = await costs().summary({ repo: "r" }, "run");

      expect(rows).toContainEqual(expect.objectContaining({ key: await runOf(first), costUsd: 1 }));
    });

    it("sums 0.4727074999999999 and 0.1 to 0.572707, and not to the noise a machine adds", async () => {
      await seedAgentLine("code-review", "claude-x");
      await recordCost(await openAgentVisit("code-review", "r", DAY_1), 0.4727074999999999, DAY_1);
      await recordCost(await openAgentVisit("code-review", "r", DAY_1), 0.1, DAY_1);
      const [row] = await costs().summary({ repo: "r" }, "line");

      expect(row!.costUsd).toBe(0.572707);
    });

    it("counts a visit with no llm_call record as missing", async () => {
      await seedAgentLine("code-review", "claude-x");
      await openAgentVisit("code-review", "r", DAY_1);

      const rows = await costs().summary({ repo: "r" }, "line");

      expect(rows[0]!.visitsMissingCost).toBe(1);
    });

    it("never counts a human visit as missing", async () => {
      await seedHumanLine();
      await openHumanVisit("r", DAY_1);

      const rows = await costs().summary({ repo: "r" }, "line");

      expect(rows[0]!.visitsMissingCost).toBe(0);
    });

    it("lists unpriced models by code point: m-z before mb", async () => {
      await seedAgentLine("code-review", "claude-x");
      const visitId = await openAgentVisit("code-review", "r", DAY_1);

      await harness.records().append(visitId, [{ kind: "llm_call", body: { costUsd: 0, unpriced: ["mb", "m-z"] }, occurredAt: DAY_1 }]);
      const rows = await costs().summary({ repo: "r" }, "line");

      expect(rows[0]!.unpriced).toEqual(["m-z", "mb"]);
    });
  },
  needs,
);

describeOnEachStore(
  "CostLedger.ofRun",
  (harness) => {
    const { seedAgentLine, openAgentVisit, runOf, recordCost } = seedingOn(harness);

    it("says what one run cost, key and all", async () => {
      await seedAgentLine("code-review", "claude-x");
      const visitId = await openAgentVisit("code-review", "r", DAY_1);

      await recordCost(visitId, 2, DAY_1, { tokensIn: 5, tokensOut: 7 });

      expect(await harness.costs().ofRun(await runOf(visitId))).toEqual({
        key: await runOf(visitId),
        costUsd: 2,
        tokensIn: 5,
        tokensOut: 7,
        visits: 1,
        visitsMissingCost: 0,
        unpriced: [],
      });
    });

    it("says null for a run nothing was counted for", async () => {
      await seedAgentLine("code-review", "claude-x");
      const visitId = await openAgentVisit("code-review", "r", DAY_1);

      expect(await harness.costs().ofRun(await runOf(visitId))).toBeNull();
    });
  },
  needs,
);
