import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../floor.js";
import { walkReplays } from "./walk-table.js";
import type { Named } from "./walk-replay.js";

type Latest<Name> = [Name, number][];

const checkFile = (name: string) => new URL(`${name}.maude`, import.meta.url);

afterAll(() => Promise.all(floorBackends.map((backend) => backend.close())));

describe.each(floorBackends)("the deletes of a station and of agent definitions, on $name", (backend) => {
  const { deletes: start, read, steps } = walkReplays(backend);
  const requests = ["stationDeleteAsked", "definitionDeleteAsked", "definitionRestoreAsked", "descriptionPutAsked"];

  testModel({ checkFile: checkFile("deleting"), module: "DEFINITIONS-DELETING-REPLAY", requests }, { start, ...steps.deleting }, read);
});

describe.each(floorBackends)("a start on an agent station with no agent definition, on $name", (backend) => {
  const { open, read, steps } = walkReplays(backend);
  const start = (startArrived: string[], idleRun: string[], definitionLatest: Latest<Named>, agentUnnamed: string[]) =>
    open({ startArrived, idleRun, definitions: definitionLatest.map(([id]) => id), unnamedAgent: agentUnnamed.length > 0 });

  testModel({ checkFile: checkFile("refused-opens"), module: "DEFINITIONS-REFUSED-OPENS-REPLAY", requests: ["startArrived"] }, { start, ...steps.opening }, read);
});
