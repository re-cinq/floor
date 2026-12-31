import type { Payload } from "@re-cinq/floor-assembly-lines";
import { expect, it } from "vitest";
import { describeOnEachStore } from "./store-harness.fixtures.js";
import type { AgentDefinitionBody, LineBody, StationBody } from "./types.js";

const AUDIT_LINE: LineBody = {
  entry: "audit",
  exit: "done",
  start: { on: ["internal.cost.missing"], args: { unpriced_visit: "{visitId}" } },
  args: { unpriced_visit: { kind: "value" } },
  nodes: [{ id: "audit", station: "audit" }, { id: "done" }],
  edges: [{ from: "audit", to: "done", on: "success" }],
};

const AUDIT_STATION: StationBody = { kind: "agent", agentDefinition: "auditor", outcomes: ["success"], needs: [], produces: [] };

const BUILD_LINE: LineBody = { ...AUDIT_LINE, start: undefined };

const AUDITOR: AgentDefinitionBody = { settings: { prompt: "Audit the costs.", image: "img:1", timeoutMinutes: 20 } };

describeOnEachStore(
  "outside events, internal.cost.missing",
  (harness) => {
    const { events, definitions } = harness;
    const store = () => harness.runs();

    async function visitCostsNothingOn(lineId: "audit" | "build") {
      await definitions().put("line", "audit", AUDIT_LINE);
      await definitions().put("line", "build", BUILD_LINE);
      await definitions().put("station", "audit", AUDIT_STATION);
      await definitions().put("agent_definition", "auditor", AUDITOR);
      const { run } = await store().start({
        lineId,
        repo: "github.com/re-cinq/lore",
        startItems: { unpriced_visit: { kind: "value", ref: "first", by: "start" } },
        schedule: "nightly",
      });
      const { visit } = await store().openVisit(run.id, "audit", 1);

      await store().report(visit.id, { outcome: "success" });

      const raised = (await events().listByRun(run.id)).find((event) => event.name === "internal.cost.missing")!;

      return { visitId: visit.id, event: { name: raised.name, payload: raised.payload as Payload } };
    }

    it("never starts the audit line on the internal.cost.missing of its own run", async () => {
      const { event } = await visitCostsNothingOn("audit");

      const started = await harness.outside().startLines(event);

      expect(started.map((result) => result.run.lineId)).toEqual([]);
    });

    it("starts the audit line in re-cinq/lore, as nightly, on the unpriced visit of a nightly build run", async () => {
      const { visitId, event } = await visitCostsNothingOn("build");

      const [{ run }] = await harness.outside().startLines(event);
      const bag = await store().bag(run.id);
      const startedBy = await store().startOf(run.id);

      expect({ lineId: run.lineId, repo: run.repo, unpricedVisit: bag.unpriced_visit.ref, startedBy }).toEqual({
        lineId: "audit",
        repo: "github.com/re-cinq/lore",
        unpricedVisit: visitId,
        startedBy: { kind: "schedule", name: "nightly" },
      });
    });
  },
  { needs: ["runs", "definitions", "outside"] },
);
