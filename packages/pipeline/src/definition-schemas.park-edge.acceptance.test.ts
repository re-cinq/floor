import { describe, expect, it } from "vitest";
import { z } from "zod";
import { collectionOnDisk, NEW_AGENT } from "./collection/collection-directory.fixtures.js";
import { lintCommand } from "./collection/lint-directory.js";
import { definitionSchemas } from "./definition-schemas.js";
import { readPipelineFile } from "./file.js";
import { fileOf, pipelineOf, type Pipeline } from "./shape.js";

const PARK_DESCRIPTION = "This edge stops the run for a person: a run that takes it counts as parked under `floor_parks_total`, with the outcome as the reason.";

const TRIAGE_YAML = `line:
  id: triage
  entry: check
  exit: done
  args:
    issue:
      kind: value
      subject: true
  nodes:
    - id: check
      station: triager
    - id: done
  edges:
    - from: check
      to: done
      on: story_unclear
      park: true
stations:
  triager:
    kind: agent
    agent_definition: triager
    conversation: new
    outcomes:
      - story_unclear
    needs: []
    produces: []
`;

interface JsonSchemaObject {
  properties?: Record<string, JsonSchemaObject>;
  items?: JsonSchemaObject;
  type?: string;
  description?: string;
}

function triageBodyWithEdge(edge: Record<string, unknown>) {
  return {
    entry: "check",
    exit: "done",
    args: { issue: { kind: "value", subject: true } },
    nodes: [{ id: "check", station: "triager" }, { id: "done" }],
    edges: [edge],
  };
}

function parkFieldOf(schema: z.ZodType): JsonSchemaObject | undefined {
  const root = z.toJSONSchema(schema) as JsonSchemaObject;
  const edges = root.properties?.edges;
  const edgeSchema = edges?.items;

  return edgeSchema?.properties?.park;
}

function firstParsedEdge(parsed: z.ZodSafeParseResult<{ edges: unknown[] }>) {
  if (!parsed.success) return null;
  const { edges } = parsed.data;

  return edges[0];
}

function pipelineEdgesOf(pipeline: Pipeline) {
  const { line } = pipeline;

  return line?.body.edges;
}

function issuePathsOf(result: z.ZodSafeParseResult<unknown>) {
  const { error } = result;

  return error?.issues.map((issue) => issue.path);
}

describe("lineEdgeOf park field", () => {
  it("keeps park: true on an edge in lineBodySchema, describes it, and passes it through pipelineOf and fileOf", () => {
    const { lineBodySchema } = definitionSchemas(z.object);
    const parsed = lineBodySchema.safeParse(triageBodyWithEdge({ from: "check", to: "done", on: "story_unclear", park: true }));
    const pipeline = pipelineOf(readPipelineFile(TRIAGE_YAML));
    const written = fileOf(pipeline);

    expect({
      schemaEdge: firstParsedEdge(parsed),
      parkField: parkFieldOf(lineBodySchema),
      pipelineEdge: pipelineEdgesOf(pipeline),
      writtenEdge: written.line?.edges,
    }).toEqual({
      schemaEdge: { from: "check", to: "done", on: "story_unclear", park: true },
      parkField: { type: "boolean", description: PARK_DESCRIPTION },
      pipelineEdge: [{ from: "check", to: "done", on: "story_unclear", park: true }],
      writtenEdge: [{ from: "check", to: "done", on: "story_unclear", park: true }],
    });
  });

  it('refuses park: "yes" in lineBodySchema', () => {
    const { lineBodySchema } = definitionSchemas(z.object);
    const result = lineBodySchema.safeParse(triageBodyWithEdge({ from: "check", to: "done", on: "story_unclear", park: "yes" }));

    expect({
      success: result.success,
      paths: issuePathsOf(result),
    }).toEqual({
      success: false,
      paths: [["edges", 0, "park"]],
    });
  });

  it('refuses park: "yes" in floor lint, naming the edge and boolean type', async () => {
    const directory = collectionOnDisk({
      "triage/assembly-line.yaml": TRIAGE_YAML.replace("park: true", 'park: "yes"'),
      "triage/agents/triager.md": NEW_AGENT,
    });
    const printed: string[] = [];
    const errors: string[] = [];

    const code = await lintCommand({ directory, hostKeys: [] }, "floor-pipeline lint <dir>", {
      out: (line) => printed.push(line),
      err: (line) => errors.push(line),
    });

    expect({
      code,
      errors,
      printed,
      namesEdge: printed.some((line) => /edges\[0\]|edges\.0/.test(line)),
      namesPark: printed.some((line) => /park/i.test(line)),
      namesBoolean: printed.some((line) => /boolean/i.test(line)),
      unknownKey: printed.some((line) => /unknown key/i.test(line)),
    }).toEqual({
      code: 1,
      errors: [],
      printed: expect.any(Array),
      namesEdge: true,
      namesPark: true,
      namesBoolean: true,
      unknownKey: false,
    });
  });
});
