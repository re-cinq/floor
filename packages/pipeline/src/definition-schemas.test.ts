import { describe, expect, it } from "vitest";
import { z } from "zod";
import { definitionSchemas } from "./definition-schemas.js";

function messagesOf(result: z.ZodSafeParseResult<unknown>) {
  const issues = result.error?.issues ?? [];

  return issues.map((issue) => issue.message);
}

const OUTPUT_ONLY_FOR_A_FILE = "from: output is for a file, and takes no path";

function parseStationProducing(produce: Record<string, unknown>) {
  const station = { kind: "service", outcomes: ["success"], needs: [], produces: [produce] };

  return definitionSchemas(z.object).stationBodySchema.safeParse(station);
}

function messagesOfStationProducing(produce: Record<string, string | string[]>) {
  return messagesOf(parseStationProducing(produce));
}

describe("stationBodySchema", () => {
  it("keeps outcomeDescriptions for a declared outcome and failed", () => {
    const outcomeDescriptions = {
      links_only: "Only the links in the docs changed; check they resolve.",
      failed: "The review could not be done.",
    };
    const station = { kind: "human", outcomes: ["links_only", "superseded"], outcomeDescriptions, needs: [], produces: [] };

    const result = definitionSchemas(z.object).stationBodySchema.safeParse(station);

    expect(result.data?.outcomeDescriptions).toEqual(outcomeDescriptions);
  });

  it("refuses an outcomeDescriptions key that is not an outcome or failed", () => {
    const outcomeDescriptions = { shipped: "It went out." };
    const station = { kind: "human", outcomes: ["links_only"], outcomeDescriptions, needs: [], produces: [] };

    const result = definitionSchemas(z.object).stationBodySchema.safeParse(station);

    expect(result.error?.issues).toMatchObject([{ path: ["outcomeDescriptions"], message: "names shipped, which is not one of the station's outcomes" }]);
  });

  it("refuses an outcomeDescriptions value of 5 for links_only", () => {
    const station = { kind: "human", outcomes: ["links_only"], outcomeDescriptions: { links_only: 5 }, needs: [], produces: [] };

    const result = definitionSchemas(z.object).stationBodySchema.safeParse(station);

    expect(result).toMatchObject({ success: false, error: { issues: [{ path: ["outcomeDescriptions", "links_only"] }] } });
  });

  it.each([
    ["given as the list [links_only]", ["links_only"]],
    ["of null", null],
  ])("refuses outcomeDescriptions %s", (spelling, outcomeDescriptions) => {
    const station = { kind: "human", outcomes: ["links_only"], outcomeDescriptions, needs: [], produces: [] };

    const result = definitionSchemas(z.object).stationBodySchema.safeParse(station);

    expect(result).toMatchObject({ success: false, error: { issues: [{ path: ["outcomeDescriptions"] }] } });
  });

  it("refuses a need that is fresh and collects", () => {
    const station = {
      kind: "service",
      outcomes: ["success"],
      needs: [{ name: "reports", kind: "value", collect: "report", fresh: true }],
      produces: [],
    };

    const result = definitionSchemas(z.object).stationBodySchema.safeParse(station);

    expect(messagesOf(result)).toEqual(["fresh is for a bag item, and takes no collect"]);
  });

  it("refuses a value produce taken from the output", () => {
    const messages = messagesOfStationProducing({ name: "summary", kind: "value", from: "output" });

    expect(messages).toEqual([OUTPUT_ONLY_FOR_A_FILE]);
  });

  it("refuses a file produce taken from the output that names path summary.md", () => {
    const messages = messagesOfStationProducing({ name: "summary", kind: "file", from: "output", path: "summary.md" });

    expect(messages).toEqual([OUTPUT_ONLY_FOR_A_FILE]);
  });

  it("accepts a file produce taken from the output with no path", () => {
    const messages = messagesOfStationProducing({ name: "summary", kind: "file", from: "output" });

    expect(messages).toEqual([]);
  });

  it("refuses a file produce test_evidence with enum passed", () => {
    const messages = messagesOfStationProducing({ name: "test_evidence", kind: "file", enum: ["passed"] });

    expect(messages).toEqual(["produce test_evidence is a file and takes no enum"]);
  });

  it("refuses a value produce review_mode with an empty enum", () => {
    const messages = messagesOfStationProducing({ name: "review_mode", kind: "value", enum: [] });

    expect(messages).toEqual(["produce review_mode has an empty enum"]);
  });

  it("refuses a value produce review_mode with whole_diff listed twice in its enum", () => {
    const messages = messagesOfStationProducing({
      name: "review_mode",
      kind: "value",
      enum: ["links_only", "whole_diff", "whole_diff"],
    });

    expect(messages).toEqual(["produce review_mode lists whole_diff twice in its enum"]);
  });

  it("refuses a value produce review_mode with an empty string listed twice in its enum", () => {
    const messages = messagesOfStationProducing({
      name: "review_mode",
      kind: "value",
      enum: ["links_only", "", ""],
    });

    expect(messages).toEqual(["produce review_mode lists an empty value in its enum"]);
  });

  it("keeps description and enum on a value produce", () => {
    const produce = {
      name: "review_mode",
      kind: "value",
      description: "How much of the change the reviewer reads.",
      enum: ["links_only", "whole_diff"],
    };

    const result = parseStationProducing(produce);

    expect(result.data?.produces).toEqual([produce]);
  });

  it("refuses a value produce review_mode with numbers 1 and 2 in its enum", () => {
    const result = parseStationProducing({ name: "review_mode", kind: "value", enum: [1, 2] });

    expect(result).toMatchObject({
      success: false,
      error: { issues: [{ path: ["produces", 0, "enum", 0] }, { path: ["produces", 0, "enum", 1] }] },
    });
  });

  it("refuses a value produce review_mode with the bare string links_only as its enum", () => {
    const result = parseStationProducing({ name: "review_mode", kind: "value", enum: "links_only" });

    expect(result).toMatchObject({ success: false, error: { issues: [{ path: ["produces", 0, "enum"] }] } });
  });

  it("refuses a value produce review_mode with the number 3 as its description", () => {
    const result = parseStationProducing({ name: "review_mode", kind: "value", description: 3 });

    expect(result).toMatchObject({ success: false, error: { issues: [{ path: ["produces", 0, "description"] }] } });
  });
});

describe("agentDefinitionBodySchema", () => {
  it("keeps settings.modelFallback gemini-3.1-flash-lite", () => {
    const body = { settings: { model: "claude-sonnet-5", modelFallback: "gemini-3.1-flash-lite", prompt: "p", image: "img:1", timeoutMinutes: 5 } };

    expect(definitionSchemas(z.object).agentDefinitionBodySchema.parse(body)).toEqual(body);
  });
});
