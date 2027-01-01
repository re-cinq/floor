import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { LATE_CANNOT_OPEN, WALK_COUNTS } from "../agent-pods/reasons.js";
import { floorBackends } from "../floor.js";
import { walkReplays } from "./walk-table.js";
import { visitsStart } from "./visits-start.js";

const NO_ENUM = "the stations of these visits declare no enum; ../station-contract/opening.replay.test.ts posts a value outside one";

const PUTS = ["definitions-variant-is-put", "definitions-body-without-variants-is-put"];

afterAll(() => Promise.all(floorBackends.map((backend) => backend.close())));

describe.each(floorBackends)("the visits of a walking run beside a variant and an archived station, on $name", (backend) => {
  const { open, read, steps } = walkReplays(backend);
  const leftOut = { facts: WALK_COUNTS, rules: { "contract-agent-gives-value-outside-enum": NO_ENUM }, forbiddenCalls: LATE_CANNOT_OPEN };
  const start = visitsStart.kept(open);
  const walking = Object.fromEntries(Object.entries(steps.walking).filter(([rule]) => !PUTS.includes(rule)));

  testModel({ checkFile: new URL("kept.maude", import.meta.url), module: "DEFINITIONS-KEPT-REPLAY", leftOut }, { start, ...walking }, read);
});
