// What the three replays of a run that waits for people leave out, and the call that runs one of them.
import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends, type FloorBackend } from "../floor.js";

export const LEFT_OUT = {
  facts: {
    unattendedVisits: "no store keeps this count of a walk, which derives it from the visits each time it is asked; ../fan-out/fan-out.replay.test.ts replays runs near the ceiling of 200 that it feeds",
    edgeTaken: "the floor counts the times an edge was taken from the visits each time it walks and stores no such count",
  },
  rules: { "next-node-cannot-open": "the rule opens the second station after the first, which the planning line does not have; replay/security/git-credential compares the step" },
};

const ELSEWHERE = "waiting.replay.test.ts, beside this file, tries the forbidden calls of this rule, and trying them again from these states would take the file past its thirty seconds";
const SHARED_RULES = ["human-person-approves", "human-person-asks-for-changes", "first-reports-success", "first-fails-and-is-tried-again", "person-cancels-run"];
export const SHARED_LEFT_OUT = { ...LEFT_OUT, forbiddenCalls: Object.fromEntries(SHARED_RULES.map((rule) => [rule, ELSEWHERE])) };

interface HumanModel {
  name: "waiting" | "events" | "starts";
  title: string;
  requests: string[];
  leftOut: object;
  tableOf: (backend: FloorBackend) => { table: Parameters<typeof testModel>[1]; read: Parameters<typeof testModel>[2] };
}

export function replayHumanModel({ name, title, requests, leftOut, tableOf }: HumanModel): void {
  afterAll(() => Promise.all(floorBackends.map((backend) => backend.close())));

  describe.each(floorBackends)(`${title} on $name`, (backend) => {
    const { table, read } = tableOf(backend);
    const checkFile = new URL(`${name}.maude`, import.meta.url);

    testModel({ checkFile, module: `HUMAN-STEPS-${name.toUpperCase()}-REPLAY`, requests, leftOut }, table, read);
  });
}
