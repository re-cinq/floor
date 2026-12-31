import { expect, it } from "vitest";
import { FIXED_NOW, runScenarios, type RunScenarios } from "./assembly-run-store.fixtures.js";
import { describeOnEachStore } from "./store-harness.fixtures.js";

const CHANNEL = { channel: { kind: "value", ref: "C123", by: "start" } } as const;

async function digestStarted({ store, seedDigestLine }: RunScenarios) {
  await seedDigestLine({ channel: { kind: "value", subject: true } });

  return store().start({ lineId: "digest", repo: null, startItems: { ...CHANNEL } });
}

describeOnEachStore("RunStore.start on a line whose entry is its exit", (harness) => {
  const scenarios = runScenarios(harness);
  const { store, events } = scenarios;

  it("answers the run settled as success, as it then reads", async () => {
    const { run } = await digestStarted(scenarios);
    const stored = await store().get(run.id);
    const success = { outcome: "success", reason: null, finishedAt: FIXED_NOW };

    expect({ answered: run, stored }).toMatchObject({ answered: success, stored: success });
  });

  it("opens no visit", async () => {
    const { run } = await digestStarted(scenarios);

    expect(await store().visits(run.id)).toEqual([]);
  });

  it("announces the run started then settled, and posts no node start", async () => {
    const { run } = await digestStarted(scenarios);
    const runEvents = await events().listByRun(run.id);

    expect(runEvents.map((event) => event.name)).toEqual(["internal.run.started", "internal.run.settled"]);
  });

  it("begins a new run for a second start on subject channel:C123", async () => {
    const first = await digestStarted(scenarios);

    const second = await digestStarted(scenarios);

    expect({ joined: second.joined, sameRun: second.run.id === first.run.id }).toEqual({ joined: false, sameRun: false });
  });
}, { needs: ["runs", "definitions"] });
