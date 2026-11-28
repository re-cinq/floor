import { describe, expect, it } from "vitest";
import { NOTHING_REMEMBERED, toldOf, unreportedEnded, type EndedMemory } from "./ended-agents.js";
import type { ListedAgent } from "./recipe-sweep.js";

const VISIT = "0b0e7a32-5c55-4e2e-9a64-0f4e6f1d2c3b";
const NOON = Date.parse("2026-11-28T12:00:00Z");
const GRACE_MS = 60_000;

function agent(given: Partial<ListedAgent> = {}): ListedAgent {
  return { name: `floor-${VISIT}`, phase: "Succeeded", createdAt: "2026-11-28T11:00:00Z", ...given };
}

function dueAt(agents: ListedAgent[], now: number, memory: EndedMemory = NOTHING_REMEMBERED) {
  return unreportedEnded(agents, memory, { now, graceMs: GRACE_MS });
}

describe("unreportedEnded", () => {
  it("names the visit of a Succeeded Agent that completed 61 seconds ago", () => {
    expect(dueAt([agent({ completedAt: "2026-11-28T11:58:59Z" })], NOON).due).toEqual([{ visitId: VISIT, phase: "Succeeded" }]);
  });

  it("names the visit of a Failed Agent that completed 61 seconds ago", () => {
    expect(dueAt([agent({ phase: "Failed", completedAt: "2026-11-28T11:58:59Z" })], NOON).due).toEqual([{ visitId: VISIT, phase: "Failed" }]);
  });

  it("names none for an Agent that completed 59 seconds ago, whose last report may still arrive", () => {
    expect(dueAt([agent({ completedAt: "2026-11-28T11:59:01Z" })], NOON).due).toEqual([]);
  });

  it("names none for a Running Agent, however old", () => {
    expect(dueAt([agent({ phase: "Running" })], NOON).due).toEqual([]);
  });

  it("names none for a finished Agent that is not a visit's, such as one a person started from a recipe", () => {
    expect(dueAt([agent({ name: "floor-aaaaaaaaaaaa", completedAt: "2026-11-28T11:00:00Z" })], NOON).due).toEqual([]);
  });

  it("names none the first time it sees a finished Agent whose status carries no completion time", () => {
    expect(dueAt([agent()], NOON).due).toEqual([]);
  });

  it("names an Agent with no completion time once it has been seen finished for the grace", () => {
    const first = dueAt([agent()], NOON);

    expect(dueAt([agent()], NOON + GRACE_MS, first.memory).due).toEqual([{ visitId: VISIT, phase: "Succeeded" }]);
  });

  it("names none for a visit already told to the floor", () => {
    const told = toldOf(dueAt([agent({ completedAt: "2026-11-28T11:00:00Z" })], NOON).memory, [VISIT]);

    expect(dueAt([agent({ completedAt: "2026-11-28T11:00:00Z" })], NOON + GRACE_MS, told).due).toEqual([]);
  });

  it("forgets an Agent that is gone, so what it remembers never outgrows what kube lists", () => {
    const told = toldOf(dueAt([agent()], NOON).memory, [VISIT]);

    expect(dueAt([], NOON + GRACE_MS, told).memory).toEqual(NOTHING_REMEMBERED);
  });
});
