import { describe, expect, it } from "vitest";
import type { LineBody, StationBody } from "@floor/store";
import { openMemoryFloor, openPostgresFloor, seriesBlock, type FloorHarness } from "./metrics-floor.fixtures.js";

const HTTP_OK = 200;
const FIRST_BOUND_SECONDS = 60;
const SHORT_WAIT_SECONDS = 90;
const DAY_SECONDS = 86_400;
const LONG_WAIT_SECONDS = 90_000;
const MS_PER_SECOND = 1000;
const EXPECTED_WAIT_COUNT = 2;
const BUCKET_PREFIX = "floor_human_wait_seconds_bucket{";
const GATE = 'line_id="review-loop",node_id="approve"';

const HUMAN_STATION: StationBody = {
  kind: "human",
  outcomes: ["approved"],
  needs: [],
  produces: [],
};

const REVIEW_LINE: LineBody = {
  entry: "approve",
  exit: "done",
  args: {},
  nodes: [{ id: "approve", station: "reviewer" }, { id: "done" }],
  edges: [{ from: "approve", to: "done", on: "approved" }],
};

interface ParsedBucket {
  boundText: string;
  count: number;
}

function parseBucket(line: string): ParsedBucket {
  const match = /le="(?<boundText>[^"]+)"\} (?<count>\d+)$/.exec(line);

  if (!match?.groups) return { boundText: "", count: Number.NaN };

  return { boundText: String(match.groups.boundText), count: Number(match.groups.count) };
}

async function answerAfter({ deps, setTime }: FloorHarness, waitSeconds: number): Promise<void> {
  const { runs } = deps;

  setTime(0);
  const { run } = await runs.start({ lineId: "review-loop", repo: null, startItems: {} });
  const { visit } = await runs.openVisit(run.id, "approve", 1);

  setTime(waitSeconds * MS_PER_SECOND);
  await runs.report(visit.id, { outcome: "approved" });
}

describe.each([
  { store: "memory", open: openMemoryFloor },
  { store: "postgres", open: openPostgresFloor },
])("GET /metrics floor_human_wait_seconds bounds on $store", ({ open }) => {
  it("lists doubling le bounds from 60 seconds and counts a 90 second and a 25 hour wait in their buckets", async () => {
    const harness = await open();
    const { definitions } = harness.deps;

    try {
      await definitions.put("station", "reviewer", HUMAN_STATION);
      await definitions.put("line", "review-loop", REVIEW_LINE);
      await answerAfter(harness, SHORT_WAIT_SECONDS);
      await answerAfter(harness, LONG_WAIT_SECONDS);

      const response = await harness.server.inject({ method: "GET", url: "/metrics" });
      const { typeLine, sampleLines } = seriesBlock(response.payload, "floor_human_wait_seconds");
      const bucketLines = sampleLines.filter((line) => line.startsWith(BUCKET_PREFIX));
      const parsedBuckets = bucketLines.map(parseBucket);
      const numericBuckets = parsedBuckets.slice(0, -1).map(({ boundText, count }) => ({ bound: Number(boundText), count }));
      const infBucket = parsedBuckets.at(-1);
      const sumLine = sampleLines.find((line) => line.startsWith("floor_human_wait_seconds_sum{"));
      const countLine = sampleLines.find((line) => line.startsWith("floor_human_wait_seconds_count{"));
      const expectedNumericBuckets = Array.from({ length: numericBuckets.length }, (unused, index) => {
        const bound = FIRST_BOUND_SECONDS * 2 ** index;

        return {
          bound,
          count: (bound >= SHORT_WAIT_SECONDS ? 1 : 0) + (bound >= LONG_WAIT_SECONDS ? 1 : 0),
        };
      });

      expect({
        statusCode: response.statusCode,
        typeLine,
        coversMoreThanOneDay: (numericBuckets.at(-1)?.bound ?? 0) > DAY_SECONDS,
        numericBuckets,
        infBucket,
        sumLine,
        countLine,
      }).toEqual({
        statusCode: HTTP_OK,
        typeLine: "# TYPE floor_human_wait_seconds histogram",
        coversMoreThanOneDay: true,
        numericBuckets: expectedNumericBuckets,
        infBucket: { boundText: "+Inf", count: EXPECTED_WAIT_COUNT },
        sumLine: `floor_human_wait_seconds_sum{${GATE}} ${SHORT_WAIT_SECONDS + LONG_WAIT_SECONDS}`,
        countLine: `floor_human_wait_seconds_count{${GATE}} ${EXPECTED_WAIT_COUNT}`,
      });
    } finally {
      await harness.close();
    }
  });
});
