import { expect, it } from "vitest";
import type { FloorEvent } from "./events.js";
import { FIXED_NOW, runScenarios, type RunScenarios } from "./assembly-run-store.fixtures.js";
import { describeOnEachStore } from "./store-harness.fixtures.js";

const FIVE_MINUTES_MS = 5 * 60_000;
const AN_HOUR_MS = 60 * 60_000;
const OUT_OF_CREDIT = "Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.";

function enqueueDispatch({ events }: RunScenarios, tags: string[], availableAt?: Date): Promise<FloorEvent> {
  return events().enqueue({ name: "station_run.dispatch", payload: {}, tags, availableAt });
}

async function claimEveryDispatch({ events }: RunScenarios): Promise<void> {
  await events().claim({ names: ["station_run.dispatch"], limit: 100, claimedBy: "cluster-agent" });
}

async function dispatchTimeAfterFailing(scenarios: RunScenarios, error: string, pendingTags: string[]): Promise<Date> {
  const { store, events, openEntryVisit } = scenarios;
  const { visitId } = await openEntryVisit();

  await claimEveryDispatch(scenarios);
  const pending = await enqueueDispatch(scenarios, pendingTags);

  await store().report(visitId, { outcome: "failed", error });

  return (await events().get(pending.id))!.availableAt;
}

describeOnEachStore("RunStore.report with a provider out of credit", (harness) => {
  const scenarios = runScenarios(harness);
  const { store, events, openEntryVisit } = scenarios;

  it("pushes a pending agent dispatch's not_before five minutes past now", async () => {
    const heldUntil = await dispatchTimeAfterFailing(scenarios, OUT_OF_CREDIT, ["kind:agent", "team:a"]);

    expect(heldUntil).toEqual(new Date(FIXED_NOW.getTime() + FIVE_MINUTES_MS));
  });

  it("leaves a pending agent dispatch alone when the error is 'lint failed'", async () => {
    const heldUntil = await dispatchTimeAfterFailing(scenarios, "lint failed", ["kind:agent"]);

    expect(heldUntil).toEqual(FIXED_NOW);
  });

  it("leaves a pending service dispatch alone", async () => {
    const heldUntil = await dispatchTimeAfterFailing(scenarios, OUT_OF_CREDIT, ["station:lint"]);

    expect(heldUntil).toEqual(FIXED_NOW);
  });

  it("makes a pushed dispatch unclaimable now", async () => {
    await dispatchTimeAfterFailing(scenarios, OUT_OF_CREDIT, ["kind:agent"]);
    const claimed = await events().claim({ names: ["station_run.dispatch"], limit: 100, claimedBy: "cluster-agent" });

    expect(claimed).toEqual([]);
  });

  it("leaves a dispatch a worker already claimed alone", async () => {
    const { visitId } = await openEntryVisit();
    const claimedByWorker = await enqueueDispatch(scenarios, ["kind:agent"]);

    await claimEveryDispatch(scenarios);
    await store().report(visitId, { outcome: "failed", error: OUT_OF_CREDIT });

    expect((await events().get(claimedByWorker.id))!.availableAt).toEqual(FIXED_NOW);
  });

  it("keeps a not_before already later than five minutes", async () => {
    const { visitId } = await openEntryVisit();
    const inAnHour = new Date(FIXED_NOW.getTime() + AN_HOUR_MS);
    const backedOff = await enqueueDispatch(scenarios, ["kind:agent"], inAnHour);

    await claimEveryDispatch(scenarios);
    await store().report(visitId, { outcome: "failed", error: OUT_OF_CREDIT });

    expect((await events().get(backedOff.id))!.availableAt).toEqual(inAnHour);
  });
}, { needs: ["runs", "definitions"] });

describeOnEachStore("RunStore.report with a provider out of credit and a dead-lettered or dropped dispatch", (harness) => {
  const scenarios = runScenarios(harness);
  const { store, events, openEntryVisit } = scenarios;

  it("leaves a dead-lettered agent dispatch's not_before alone", async () => {
    const { visitId } = await openEntryVisit();
    const deadLettered = await enqueueDispatch(scenarios, ["kind:agent"]);

    await events().deadLetter(deadLettered.id, "gave up");
    await store().report(visitId, { outcome: "failed", error: OUT_OF_CREDIT });

    expect((await events().get(deadLettered.id))!.availableAt).toEqual(FIXED_NOW);
  });

  it("leaves a dropped agent dispatch's not_before alone", async () => {
    const { visitId } = await openEntryVisit();
    const dropped = await enqueueDispatch(scenarios, ["kind:agent"]);

    await events().dropByName("station_run.dispatch");
    await store().report(visitId, { outcome: "failed", error: OUT_OF_CREDIT });

    expect((await events().get(dropped.id))!.availableAt).toEqual(FIXED_NOW);
  });
}, { needs: ["runs", "definitions"] });
