import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../blobs/floor.js";
import { LOWERED, SPELLED } from "./subjects-facts.js";
import type { Callers } from "./subjects-replay.js";
import { subjectsTable } from "./subjects-table.js";

const CALLERS: (Callers & { title: string })[] = [
  { title: "re-cinq/otto then Re-Cinq/Otto through the route", first: { door: "route", repo: LOWERED }, other: { door: "route", repo: SPELLED } },
  { title: "Re-Cinq/Otto then re-cinq/otto through the route", first: { door: "route", repo: SPELLED }, other: { door: "route", repo: LOWERED } },
  { title: "re-cinq/otto through the route then Re-Cinq/Otto by event", first: { door: "route", repo: LOWERED }, other: { door: "event", repo: SPELLED } },
  { title: "Re-Cinq/Otto by event then re-cinq/otto through the route", first: { door: "event", repo: SPELLED }, other: { door: "route", repo: LOWERED } },
];

afterAll(() => Promise.all(floorBackends.map((backend) => backend.close())));

describe.each(floorBackends)("starts on one git subject on $name", (backend) => {
  describe.each(CALLERS)("$title", (callers) => {
    const { table, read } = subjectsTable(backend, callers);

    testModel({ checkFile: new URL("subjects.maude", import.meta.url), module: "RUNS-SUBJECTS-REPLAY", requests: ["startArrived", "respelledStart"] }, table, read);
  });
});
