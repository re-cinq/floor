import { describe, expect, it } from "vitest";
import { pipelineProblems } from "./lint-rules.js";
import { DECOMPOSE_INPUTS_DECLARED, SOUND, SPEC_TICKETS_DECOMPOSE_REUSED, problems, rules } from "./lint.fixtures.js";

describe("pipelineProblems — the subject a line keys its runs on", () => {
  it("reports unkeyed-line when no arg carries subject: true", () => {
    expect(rules(SOUND.replace("      subject: true\n", ""))).toEqual([
      "unkeyed-line",
    ]);
  });

  it("reports unkeyed-line naming both args when two carry subject: true", () => {
    const two = SOUND.replace(
      "    issue_url:\n      kind: value\n      subject: true\n",
      "    issue_url:\n      kind: value\n      subject: true\n    repo:\n      kind: value\n      subject: true\n",
    );

    expect(problems(two)).toMatchObject([
      {
        line: "sound",
        rule: "unkeyed-line",
        detail: expect.stringContaining("issue_url, repo"),
      },
    ]);
  });
});


describe("pipelineProblems — the inputs an agent's recipe reads", () => {
  it("reports unsupplied-input naming spec_path when a line reuses spec-tickets-decompose and supplies none of its inputs", () => {
    expect(problems(SPEC_TICKETS_DECOMPOSE_REUSED)).toMatchObject([
      { line: "triage", node: "decompose", rule: "unsupplied-input", detail: expect.stringContaining("spec_path") },
    ]);
  });

  it("reports nothing for the placeholders the floor fills from the run, around a retry and in a fan-out branch", () => {
    const floorFilled = new Map([["spec-tickets-decompose", "{run_id} {line_id} {node_id} {previous_error} {previous_failures} {item}"]]);

    expect(pipelineProblems(SPEC_TICKETS_DECOMPOSE_REUSED, floorFilled)).toEqual([]);
  });

  it("reports unsupplied-input naming context, description and prompt, which the floor does not fill", () => {
    const unfilled = new Map([["spec-tickets-decompose", "{prompt} {context} {description}"]]);

    expect(pipelineProblems(SPEC_TICKETS_DECOMPOSE_REUSED, unfilled)).toMatchObject([
      {
        node: "decompose",
        rule: "unsupplied-input",
        detail: "the spec-tickets-decompose prompt reads context, description, prompt, which the station lists in neither its needs nor its produces",
      },
    ]);
  });

  it("reports nothing when a need supplies the placeholder, counting a _path suffix as the bag item's name", () => {
    expect(rules(DECOMPOSE_INPUTS_DECLARED)).toEqual([]);
  });

  it("reports unsupplied-input naming issue_url, an argument of the line the station does not list as a need", () => {
    const readsAnArgument = new Map([["spec-tickets-decompose", "Read the issue at {issue_url}."]]);

    expect(pipelineProblems(SPEC_TICKETS_DECOMPOSE_REUSED, readsAnArgument)).toMatchObject([
      { node: "decompose", rule: "unsupplied-input", detail: "the spec-tickets-decompose prompt reads issue_url, which the station lists in neither its needs nor its produces" },
    ]);
  });

  it("reports unsupplied-input naming args.issue_url when a recipe reads the arg under a dotted name the floor never fills", () => {
    const dottedRecipe = new Map([
      ["spec-tickets-decompose", "Read the issue at `{args.issue_url}`."],
    ]);

    expect(
      pipelineProblems(SPEC_TICKETS_DECOMPOSE_REUSED, dottedRecipe),
    ).toMatchObject([
      {
        node: "decompose",
        rule: "unsupplied-input",
        detail: expect.stringContaining("args.issue_url"),
      },
    ]);
  });
});


describe("pipelineProblems — where an agent is declared", () => {
  it("reports agent-settings-in-pipeline for a file that still carries an agent_definitions block", () => {
    const declared = `${SPEC_TICKETS_DECOMPOSE_REUSED}agent_definitions:
  spec-tickets-decompose:
    settings:
      model: gemini-3.1-pro-preview
`;

    expect(problems(declared)).toContainEqual({
      line: "triage",
      node: undefined,
      rule: "agent-settings-in-pipeline",
      detail:
        "the file carries an agent_definitions block; in a collection an agent's settings live in <line>/agents/<agent>.md",
    });
  });

  it("reports undeclared-agent naming triage-guess for a station whose agent has no file", () => {
    const unknown = SPEC_TICKETS_DECOMPOSE_REUSED.replace(
      "agent_definition: spec-tickets-decompose",
      "agent_definition: triage-guess",
    );

    expect(problems(unknown)).toEqual([
      {
        line: "triage",
        node: undefined,
        rule: "undeclared-agent",
        detail:
          'station "decompose" names agent definition "triage-guess", and nothing defines it: a collection defines an agent in <line>/agents/<agent>.md',
      },
    ]);
  });
});

describe("pipelineProblems — how a retry and a conversation are bounded", () => {
  const SELF_EDGE = "    - from: work\n      to: done\n      on: failed";

  it("reports unbounded-retry, naming iteration_max and unattended_max, for an edge from work back to work with neither", () => {
    const retrying = SOUND.replace(SELF_EDGE, "    - from: work\n      to: work\n      on: failed");

    expect(problems(retrying)).toMatchObject([
      { line: "sound", node: "work", rule: "unbounded-retry", detail: 'node "work" has a back-edge to itself with no iteration_max and no unattended_max; the walk would retry without bound' },
    ]);
  });

  it("reports nothing for an edge from work back to work carrying iteration_max", () => {
    const bounded = SOUND.replace(SELF_EDGE, "    - from: work\n      to: work\n      on: failed\n      iteration_max: 3");

    expect(rules(bounded)).toEqual([]);
  });

  it("reports nothing for an edge from work back to work carrying unattended_max", () => {
    const unattended = SOUND.replace(SELF_EDGE, "    - from: work\n      to: work\n      on: failed\n      unattended_max: 2");

    expect(rules(unattended)).toEqual([]);
  });

  it("reports unresolvable-conversation-key naming unknown_arg for a station whose conversation_key is not a declared arg", () => {
    const keyed = SPEC_TICKETS_DECOMPOSE_REUSED.replace("    outcomes:", "    conversation: continue\n    conversation_key: unknown_arg\n    outcomes:");

    expect(problems(keyed)).toContainEqual({
      line: "triage",
      node: undefined,
      rule: "unresolvable-conversation-key",
      detail: 'station "decompose" sets conversation_key to "unknown_arg", which is not a declared arg',
    });
  });
});

describe("pipelineProblems — what a person reads before reporting", () => {
  const REVIEW_LINE = `
line:
  id: reviewing
  entry: entry
  exit: done
  args:
    issue_url:
      kind: value
      subject: true
  nodes:
    - id: entry
      station: entry
    - id: review
      station: reviewer
    - id: done
  edges:
    - from: entry
      to: review
      on: success
    - from: review
      to: done
      on: links_only
stations:
  entry:
    kind: service
    outcomes:
      - success
    needs: []
    produces: []
  reviewer:
    kind: human
    outcomes:
      - links_only
    needs: []
    produces: []
`;

  it("reports undescribed-outcome naming shipped when outcome_descriptions describes an outcome the station does not declare", () => {
    const described = REVIEW_LINE.replace(
      "      - links_only\n    needs: []",
      '      - links_only\n    outcome_descriptions:\n      shipped: "It went out."\n    needs: []',
    );

    expect(problems(described)).toEqual([
      {
        line: "reviewing",
        node: "review",
        rule: "undescribed-outcome",
        detail: "outcome_descriptions names shipped, which its station does not declare",
      },
    ]);
  });

  it("reports malformed-enum for the station when a file produce takes an enum", () => {
    const enumerated = REVIEW_LINE.replace(
      "      - links_only\n    needs: []\n    produces: []",
      "      - links_only\n    needs: []\n    produces:\n      - name: test_evidence\n        kind: file\n        enum: [passed]",
    );

    expect(problems(enumerated)).toEqual([
      { line: "reviewing", rule: "malformed-enum", detail: "station reviewer: produce test_evidence is a file and takes no enum" },
    ]);
  });

  it("reports nothing when outcome_descriptions describes every outcome the station declares", () => {
    const described = REVIEW_LINE.replace(
      "      - links_only\n    needs: []",
      '      - links_only\n      - failed\n    outcome_descriptions:\n      links_only: "Only the links changed."\n      failed: "The review could not be done."\n    needs: []',
    ).replace("      on: links_only\n", "      on: links_only\n    - from: review\n      to: done\n      on: failed\n");

    expect(problems(described)).toEqual([]);
  });

  it("still reports undeclared-outcome when outcome_descriptions is a list", () => {
    const malformed = REVIEW_LINE.replace(
      "      - links_only\n    needs: []",
      "      - links_only\n    outcome_descriptions:\n      - links_only\n    needs: []",
    ).replace(
      "      on: links_only\n",
      "      on: links_only\n    - from: review\n      to: done\n      on: shipped\n",
    );

    expect(rules(malformed)).toContain("undeclared-outcome");
  });

  const withProduce = (produce: string) =>
    REVIEW_LINE.replace(
      "      - links_only\n    needs: []\n    produces: []",
      `      - links_only\n    needs: []\n    produces:\n${produce}`,
    );
  const valueProduce = (enumYaml: string) => `      - name: review_mode\n        kind: value\n        enum: ${enumYaml}`;

  it.each([
    ["[]", "station reviewer: produce review_mode has an empty enum"],
    ['[links_only, ""]', "station reviewer: produce review_mode lists an empty value in its enum"],
    ["[links_only, whole_diff, whole_diff]", "station reviewer: produce review_mode lists whole_diff twice in its enum"],
  ])("reports malformed-enum for the station when a value produce has enum %s", (enumYaml, detail) => {
    expect(problems(withProduce(valueProduce(enumYaml)))).toEqual([{ line: "reviewing", rule: "malformed-enum", detail }]);
  });

  it("reports nothing when a value produce has the enum [links_only, whole_diff]", () => {
    expect(problems(withProduce(valueProduce("[links_only, whole_diff]")))).toEqual([]);
  });

  it.each([
    { shape: "a list of numbers", produce: valueProduce("[1, 2]") },
    { shape: "a bare string", produce: valueProduce("links_only") },
    { shape: "no name", produce: "      - kind: value\n        enum: []" },
  ])("skips malformed-enum yet still reports undeclared-outcome when the produce has $shape", ({ produce }) => {
    const shipped = withProduce(produce).replace(
      "      on: links_only\n",
      "      on: links_only\n    - from: review\n      to: done\n      on: shipped\n",
    );

    expect({
      undeclaredOutcome: rules(shipped).includes("undeclared-outcome"),
      malformedEnum: rules(shipped).includes("malformed-enum"),
    }).toEqual({ undeclaredOutcome: true, malformedEnum: false });
  });

  it("reports malformed-enum once when two nodes use the same station", () => {
    const twoNodes = withProduce(valueProduce("[]")).replace(
      "    - id: done\n",
      "    - id: second_review\n      station: reviewer\n    - id: done\n",
    );

    expect(rules(twoNodes).filter((rule) => rule === "malformed-enum")).toHaveLength(1);
  });
});
