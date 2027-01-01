import { expect, it } from "vitest";
import { FAN_STATIONS, fanLine } from "@re-cinq/floor-assembly-lines";
import { runScenarios } from "./assembly-run-store.fixtures.js";
import { describeOnEachStore } from "./store-harness.fixtures.js";
import type { ProduceSpec, StationBody } from "./types.js";

const PRODUCE_NAME = "x";

describeOnEachStore(
  "RunStore.openVisit collect kind with duplicate produces",
  (harness) => {
    const { store, definitions } = runScenarios(harness);

    async function startBranches(workerProduces: ProduceSpec[], mergerCollects: string[]) {
      const worker: StationBody = {
        ...FAN_STATIONS.worker!,
        produces: workerProduces,
      };
      const merger: StationBody = {
        ...FAN_STATIONS.merger!,
        needs: mergerCollects.map((collectName) => ({
          name: `${collectName}_list`,
          kind: "value" as const,
          collect: collectName,
        })),
      };

      await definitions().put("station", "splitter", FAN_STATIONS.splitter!);
      await definitions().put("station", "worker", worker);
      await definitions().put("station", "merger", merger);
      await definitions().put("line", "fan", fanLine());

      const { run } = await store().start({ lineId: "fan", repo: null, startItems: {} });
      const { visit: splitVisit } = await store().openVisit(run.id, "split", 1);

      await store().report(splitVisit.id, {
        outcome: "success",
        produced: { items: JSON.stringify(["first", "second"]) },
      });

      const firstBranch = await store().openVisit(run.id, "work", 1, 0);
      const secondBranch = await store().openVisit(run.id, "work", 1, 1);

      return { runId: run.id, branchVisitIds: [firstBranch.visit.id, secondBranch.visit.id] };
    }

    it("reads a collected output as a file when its produce name is declared as value then file, and reads an undeclared name as a value", async () => {
      const { runId, branchVisitIds } = await startBranches(
        [
          { name: PRODUCE_NAME, kind: "value" },
          { name: PRODUCE_NAME, kind: "file" },
        ],
        [PRODUCE_NAME, "extra"],
      );
      const blobs = harness.blobs();

      for (const [index, visitId] of branchVisitIds.entries()) {
        const { hash } = await blobs.put(Buffer.from(`file ${index}`));

        await store().report(visitId, {
          outcome: "success",
          produced: { [PRODUCE_NAME]: hash, extra: `raw ${index}` },
        });
      }

      const { visit } = await store().openVisit(runId, "merge", 1);
      const { needs } = visit.brief;

      expect({
        collected: JSON.parse(needs.x_list!),
        undeclared: JSON.parse(needs.extra_list!),
      }).toEqual({
        collected: ["file 0", "file 1"],
        undeclared: ["raw 0", "raw 1"],
      });
    });

    it("reads a collected output as a value when its produce name is declared as file then value", async () => {
      const { runId, branchVisitIds } = await startBranches(
        [
          { name: PRODUCE_NAME, kind: "file" },
          { name: PRODUCE_NAME, kind: "value" },
        ],
        [PRODUCE_NAME],
      );

      for (const [index, visitId] of branchVisitIds.entries()) {
        await store().report(visitId, {
          outcome: "success",
          produced: { [PRODUCE_NAME]: `value ${index}` },
        });
      }

      const { visit } = await store().openVisit(runId, "merge", 1);
      const { needs } = visit.brief;

      expect(JSON.parse(needs.x_list!)).toEqual(["value 0", "value 1"]);
    });
  },
  { needs: ["runs", "definitions", "blobs"] },
);
