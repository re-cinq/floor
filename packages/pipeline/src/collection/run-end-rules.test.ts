import { readFileSync } from "node:fs";
import { validateLine } from "@re-cinq/floor-assembly-lines";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { SOUND, problems } from "./lint.fixtures.js";
import type { StationBody } from "@re-cinq/floor-contracts";

const COOKBOOK_FAN_OUT = new URL("../../../../examples/cookbook/fan-out/assembly-line.yaml", import.meta.url);

function needing(name: string): string {
  return SOUND.replace("    needs: []\n", `    needs:\n      - name: ${name}\n        kind: value\n`);
}

describe("pipelineProblems, a need only the floor can fill", () => {
  it("reports unseeded-need for a required item at a node no fan-out runs", () => {
    expect(problems(needing("item"))).toMatchObject([{ node: "work", rule: "unseeded-need", detail: 'node "work" needs "item", which only a branch of a fan-out is given' }]);
  });

  it("reports the same unseeded-need when the node's fanout is the text everywhere", () => {
    const malformed = needing("item").replace("station: work\n", "station: work\n      fanout: everywhere\n");

    expect({ malformed: malformed.includes("fanout: everywhere"), rules: problems(malformed).map(({ rule }) => rule) }).toEqual({ malformed: true, rules: ["unseeded-need"] });
  });
});

describe("validateLine on the cookbook's fan-out", () => {
  it("accepts the line whose body summarize requires item", () => {
    const { line, stations } = parse(readFileSync(COOKBOOK_FAN_OUT, "utf8"));
    const bodies = new Map(Object.entries(stations as Record<string, StationBody>));

    expect(validateLine(line, { stations: new Set(bodies.keys()), bodies })).toEqual([]);
  });
});
