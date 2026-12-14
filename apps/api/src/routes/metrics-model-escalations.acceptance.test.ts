import { describe, expect, it } from "vitest";
import { buildServer } from "../server.js";
import { setupTestServer } from "../test-server.js";
import { JUDGE_LINE, judgeStation, visitAfterSink } from "./sink-fixtures.js";

const floor = setupTestServer();
const { deps, loop } = floor;

const TIMEOUT_MINUTES = 20;
const EXPECTED_DOUBLE_COUNT = 2;
const WITH_FALLBACK = { settings: { model: "claude-sonnet-5", modelFallback: "gemini-3.1-flash-lite", prompt: "Judge it.", image: "img:1", timeoutMinutes: TIMEOUT_MINUTES } };
const WITHOUT_FALLBACK = { settings: { model: "claude-opus-4", prompt: "Judge it.", image: "img:1", timeoutMinutes: TIMEOUT_MINUTES } };
const AGENT_FAILED = { kind: "lifecycle", phase: "agent", status: "failed", exitCode: 1 };

interface MetricSample {
  labels: Record<string, string>;
  value: number;
}

async function metricsText(): Promise<string> {
  // A new server per scrape: each api pod keeps its metrics for 60 s, and the shared test clock never moves.
  const response = await (await buildServer(deps(), () => loop().holdsLease())).inject({ method: "GET", url: "/metrics" });

  expect(response.statusCode).toBe(200);

  return response.payload;
}

function escalationSamples(text: string): MetricSample[] {
  const prefix = "floor_visit_model_escalations_total{";

  return text
    .split("\n")
    .filter((line) => line.startsWith(prefix))
    .map((line) => parseSample(line, prefix));
}

function parseSample(line: string, prefix: string): MetricSample {
  const closing = line.lastIndexOf("}");
  const rawLabels = line.slice(prefix.length, closing);
  const value = Number(line.slice(closing + 1).trim());
  const pairs = [...rawLabels.matchAll(/(\w+)="([^"]*)"/g)].map(([, key = "", raw = ""]) => [key, raw]);

  return { labels: Object.fromEntries(pairs), value };
}

async function seedEscalation(): Promise<void> {
  await visitAfterSink(floor, {
    line: { id: "judge", body: JUDGE_LINE },
    station: judgeStation("judge-agent"),
    agentName: "judge-agent",
    agent: WITH_FALLBACK,
    events: [AGENT_FAILED],
  });
}

describe("GET /metrics model escalations", () => {
  it("exposes floor_visit_model_escalations_total with line, station, from_model and to_model labels for a seeded fallback event", async () => {
    await seedEscalation();

    const text = await metricsText();

    expect(escalationSamples(text)).toEqual([
      {
        labels: { line: "judge", station: "judge", from_model: "claude-sonnet-5", to_model: "gemini-3.1-flash-lite" },
        value: 1,
      },
    ]);
  });

  it("accumulates repeated fallbacks and emits no series for visits without a model retry", async () => {
    await seedEscalation();
    await seedEscalation();
    await visitAfterSink(floor, {
      line: { id: "judge", body: JUDGE_LINE },
      station: judgeStation("no-fallback-agent"),
      agentName: "no-fallback-agent",
      agent: WITHOUT_FALLBACK,
      events: [AGENT_FAILED],
    });

    const text = await metricsText();

    expect(escalationSamples(text)).toEqual([
      {
        labels: { line: "judge", station: "judge", from_model: "claude-sonnet-5", to_model: "gemini-3.1-flash-lite" },
        value: EXPECTED_DOUBLE_COUNT,
      },
    ]);
  });
});
