import { expect, it } from "vitest";
import { DAY_1, needs } from "./costs.fixtures.js";
import type { CostsFilter, CostsGroupBy } from "./costs.js";
import { repoLineId } from "./repo-name.js";
import { describeOnEachStore, type StoreHarnessWith } from "./store-harness.fixtures.js";
import type { LineBody, StationBody } from "./types.js";

const REPO = "github.com/re-cinq/lore";
const TWIN: StationBody = { kind: "agent", agentDefinition: "reviewer", outcomes: ["success"], needs: [], produces: [] };
const ONE_DOLLAR = { kind: "llm_call" as const, body: { costUsd: 1, usage: { input_tokens: 100, output_tokens: 20 } }, occurredAt: DAY_1 };
const ONCE = { costUsd: 1, tokensIn: 100, tokensOut: 20, visits: 1, visitsMissingCost: 0 };

type Harness = StoreHarnessWith<"runs" | "definitions" | "records" | "costs">;

function reviewLineOn(station: string): LineBody {
  return { entry: "review", exit: "done", args: {}, nodes: [{ id: "review", station }, { id: "done" }], edges: [{ from: "review", to: "done", on: "success" }] };
}

async function putTwinStations(harness: Harness): Promise<string> {
  await harness.definitions().put("agent_definition", "reviewer", { settings: { model: "claude-x", prompt: "p", image: "img:1", timeoutMinutes: 20 } });
  await harness.definitions().put("station", "review-api", TWIN);
  const { hash } = await harness.definitions().put("station", "review-web", TWIN);

  return hash;
}

async function pricedReview(harness: Harness): Promise<string> {
  const { run } = await harness.runs().start({ lineId: "code-review", repo: REPO, startItems: {} });
  const { visit } = await harness.runs().openVisit(run.id, "review", 1);
  await harness.records().append(visit.id, [ONE_DOLLAR]);

  return run.id;
}

async function pricedReviewOn(harness: Harness, station: string): Promise<string> {
  await putTwinStations(harness);
  await harness.definitions().put("line", "code-review", reviewLineOn(station));

  return pricedReview(harness);
}

async function keyedCosts(harness: Harness, filter: CostsFilter, groupBy: CostsGroupBy) {
  const rows = await harness.costs().summary(filter, groupBy);

  return rows.map(({ key, costUsd, visits }) => ({ key, costUsd, visits }));
}

const WEB_ONLY = [{ key: "review-web", costUsd: 1, visits: 1 }];

async function byStationOn(harness: Harness, filter: CostsFilter = { repo: REPO }) {
  return keyedCosts(harness, filter, "station");
}

describeOnEachStore(
  "CostLedger with two stations of the same content",
  (harness) => {
    it.each(["day", "line", "model", "run", "billing_mode"] as const)("counts the 1 USD visit and its 100 and 20 tokens once, grouped by %s", async (groupBy) => {
      await pricedReviewOn(harness, "review-web");

      expect(await harness.costs().summary({ repo: REPO }, groupBy)).toMatchObject([ONCE]);
    });

    it("answers 1 USD and 100 and 20 tokens as the cost of the run", async () => {
      const runId = await pricedReviewOn(harness, "review-web");

      expect(await harness.costs().ofRun(runId)).toMatchObject(ONCE);
    });

    it.each(["review-api", "review-web"])("files the visit under %s, the station its line names for the node", async (station) => {
      await pricedReviewOn(harness, station);

      expect(await byStationOn(harness)).toEqual([{ key: station, costUsd: 1, visits: 1 }]);
    });

    it("files the visit under review-web when the line pins it as review-web@hash", async () => {
      const hash = await putTwinStations(harness);
      await harness.definitions().put("line", "code-review", reviewLineOn(`review-web@${hash}`));
      await pricedReview(harness);

      expect(await byStationOn(harness)).toEqual(WEB_ONLY);
    });

    it("files the visit under review-web when only the repository's own version of the line names it", async () => {
      await putTwinStations(harness);
      await harness.definitions().put("line", "code-review", reviewLineOn("review-api"));
      await harness.definitions().put("repo_line", repoLineId("code-review", REPO), reviewLineOn("review-web"));
      await pricedReview(harness);

      expect(await byStationOn(harness)).toEqual(WEB_ONLY);
    });

    it("files the visit of a run with no repo under review-web, the station its line names", async () => {
      await putTwinStations(harness);
      await harness.definitions().put("line", "code-review", reviewLineOn("review-web"));
      const { run } = await harness.runs().start({ lineId: "code-review", repo: null, startItems: {} });
      const { visit } = await harness.runs().openVisit(run.id, "review", 1);
      await harness.records().append(visit.id, [ONE_DOLLAR]);

      expect(await byStationOn(harness, {})).toEqual(WEB_ONLY);
    });

    it("finds the visit under the filter station=review-web, which its line names", async () => {
      await pricedReviewOn(harness, "review-web");

      expect(await keyedCosts(harness, { station: "review-web" }, "line")).toEqual([{ key: "code-review", costUsd: 1, visits: 1 }]);
    });

    it("finds nothing under the filter station=review-api, the twin its line does not name", async () => {
      await pricedReviewOn(harness, "review-web");

      expect(await keyedCosts(harness, { station: "review-api" }, "line")).toEqual([]);
    });

    it("counts the visit once when two lines of the same content exist", async () => {
      await pricedReviewOn(harness, "review-web");
      await harness.definitions().put("line", "code-review-copy", reviewLineOn("review-web"));

      expect(await byStationOn(harness, { repo: REPO, station: "review-web" })).toEqual(WEB_ONLY);
    });
  },
  needs,
);
