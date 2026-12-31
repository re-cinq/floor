import { describe, expect, it } from "vitest";
import { abortKey, keyRefusalOf, reportKey, WORKER_EVENT_NAMES } from "./event-names.js";

describe("WORKER_EVENT_NAMES", () => {
  it("lists dispatch, abort and agent definition changes", () => {
    expect(WORKER_EVENT_NAMES).toEqual(["station_run.dispatch", "station_run.abort", "agent_definition.changed"]);
  });
});

describe("reportKey and abortKey", () => {
  it("name the event and the visit v-1", () => {
    expect([reportKey("v-1"), abortKey("v-1")]).toEqual(["station_run.reported:v-1", "station_run.abort:v-1"]);
  });
});

describe("keyRefusalOf", () => {
  it.each(["schedule:nightly:2026-01-02", "station_run.abort:v-1", "internal.run.settled:r-1"])("refuses pr.opened under the key %s", (dedupeKey) => {
    expect(keyRefusalOf({ name: "pr.opened", payload: {}, dedupeKey })).toMatch(/^a dedupeKey that begins with "(schedule:|station_run\.|internal\.)" is the floor's own to set$/);
  });

  it.each([
    { situation: "pr.opened with no key", event: { name: "pr.opened", payload: {} } },
    { situation: "pr.opened under the key my-schedule:1", event: { name: "pr.opened", payload: {}, dedupeKey: "my-schedule:1" } },
    { situation: "the report of v-1 under its own key", event: { name: "station_run.reported", payload: { visitId: "v-1" }, dedupeKey: "station_run.reported:v-1" } },
  ])("takes $situation", ({ event }) => {
    expect(keyRefusalOf(event)).toBeUndefined();
  });

  it.each([
    { situation: "the report of v-1 under the key of v-2", name: "station_run.reported" },
    { situation: "pr.opened under the report key of v-2", name: "pr.opened" },
  ])("refuses $situation", ({ name }) => {
    expect(keyRefusalOf({ name, payload: { visitId: "v-1" }, dedupeKey: "station_run.reported:v-2" })).toEqual(`a dedupeKey that begins with "station_run." is the floor's own to set`);
  });
});
