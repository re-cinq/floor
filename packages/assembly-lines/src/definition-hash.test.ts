import { describe, it, expect } from "vitest";
import { definitionHash } from "./definition-hash.js";

function line(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: "implementation",
    description: "implement a spec",
    entry: "implement",
    exit: "done",
    nodes: [
      { id: "implement", station: "implementer" },
      { id: "done" },
    ],
    edges: [{ from: "implement", to: "done", on: "always" }],
    ...overrides,
  };
}

describe("definitionHash", () => {
  it("returns a 64-character lowercase hex digest", () => {
    expect(definitionHash(line())).toMatch(/^[0-9a-f]{64}$/);
  });

  it("returns the same digest for two structurally identical definitions", () => {
    expect(definitionHash(line())).toBe(definitionHash(line()));
  });

  it("ignores key ordering, so a reordered parse of the same definition hashes equal", () => {
    const reordered = {
      edges: [{ on: "always", to: "done", from: "implement" }],
      exit: "done",
      entry: "implement",
      nodes: [{ station: "implementer", id: "implement" }, { id: "done" }],
      description: "implement a spec",
      name: "implementation",
    };

    expect(definitionHash(reordered)).toBe(definitionHash(line()));
  });

  it("ignores explicitly-undefined optional fields, which a schema may or may not attach", () => {
    const withUndefined = {
      ...line(),
      nodes: [
        { id: "implement", station: "implementer", bind: undefined },
        { id: "done", start: undefined },
      ],
    };

    expect(definitionHash(withUndefined)).toBe(definitionHash(line()));
  });

  it("changes when a node changes", () => {
    const edited = line({
      nodes: [{ id: "implement", station: "implementer-v2" }, { id: "done" }],
    });

    expect(definitionHash(edited)).not.toBe(definitionHash(line()));
  });

  it("changes when an edge changes", () => {
    const edited = line({
      edges: [
        { from: "implement", to: "done", on: "success" },
        { from: "implement", to: "implement", on: "failed", iterationMax: 2 },
      ],
    });

    expect(definitionHash(edited)).not.toBe(definitionHash(line()));
  });

  it("changes when the entry node changes", () => {
    expect(definitionHash(line({ entry: "done" }))).not.toBe(definitionHash(line()));
  });

  it("changes when the exit node changes", () => {
    expect(definitionHash(line({ exit: "implement" }))).not.toBe(definitionHash(line()));
  });

  it("distinguishes a nested value from the string that spells it", () => {
    const stringified = line({
      nodes: [
        { id: "implement", station: '[{"id":"implement","station":"implementer"}]' },
        { id: "done" },
      ],
    });

    expect(definitionHash(stringified)).not.toBe(definitionHash(line()));
  });
});

describe("definitionHash ignores prose but not order", () => {
  const body = {
    kind: "human",
    outcomes: ["links_only", "whole_diff"],
    needs: [],
    produces: [{ name: "review_mode", kind: "value" }],
  };

  it("ignores a reworded description, at the top level and on a node", () => {
    const reworded = line({
      description: "a completely different sentence",
      nodes: [
        { id: "implement", station: "implementer", description: "newly documented" },
        { id: "done", description: "also new" },
      ],
    });

    expect(definitionHash(reworded)).toBe(definitionHash(line()));
  });

  it("ignores outcomeDescriptions on a station body", () => {
    const described = {
      ...body,
      outcomeDescriptions: { links_only: "Only the links changed." },
    };

    expect(definitionHash(described)).toBe(definitionHash(body));
  });

  it("ignores a description on a produce", () => {
    const described = {
      ...body,
      produces: [
        {
          name: "review_mode",
          kind: "value",
          description: "How much of the change the reviewer reads.",
        },
      ],
    };

    expect(definitionHash(described)).toBe(definitionHash(body));
  });

  it("changes when a produce enum changes", () => {
    const withEnum = (values: string[]) => ({
      ...body,
      produces: [{ name: "review_mode", kind: "value", enum: values }],
    });

    expect(definitionHash(withEnum(["links_only", "full"]))).not.toBe(
      definitionHash(withEnum(["links_only", "whole_diff"])),
    );
  });

  it("changes when edges are reordered, because the first candidate can win", () => {
    const forward = line({
      edges: [
        { from: "implement", to: "done", on: "always" },
        { from: "implement", to: "implement", on: "always" },
      ],
    });
    const reversed = line({
      edges: [
        { from: "implement", to: "implement", on: "always" },
        { from: "implement", to: "done", on: "always" },
      ],
    });

    expect(definitionHash(forward)).not.toBe(definitionHash(reversed));
  });
});

describe("definitionHash keeps the digests already stored", () => {
  it.each([
    {
      stored: "a station with prose on itself, its outcomes and a produce",
      body: {
        kind: "agent",
        description: "Reviews a change.",
        agentDefinition: "reviewer",
        outcomes: ["approved", "rejected"],
        outcomeDescriptions: { approved: "The change can be merged." },
        needs: [{ name: "spec", kind: "file" }],
        produces: [{ name: "verdict", kind: "value", description: "What the reviewer decided." }],
      },
      digest: "a512e9b6bf41f1b9f4d46b6f957eb47f5987f2ecf621805a301d4112347b04b6",
    },
    {
      stored: "a line with no prose",
      body: {
        entry: "implement",
        exit: "done",
        args: { spec: { kind: "file" } },
        nodes: [{ id: "implement", station: "implementer" }, { id: "done" }],
        edges: [{ from: "implement", to: "done", on: "always" }],
      },
      digest: "e7fa18d4cf7b9d6b8f2d2e4b4bda71a8141adf18bce0fc6b1eb52d798864af5c",
    },
    {
      stored: "an agent definition with an env variable and an MCP server",
      body: {
        settings: {
          model: "claude-sonnet-5",
          prompt: "Review {pr_url}.",
          image: "img:1",
          timeoutMinutes: 20,
          config: { env: { LOG: "1" }, mcp_servers: [{ name: "search", transport: "http", url: "http://search.test/mcp" }] },
        },
      },
      digest: "c77f949d545597238ec9d67dabebd77e024d01347ea03ccf0842986ac6051181",
    },
  ])("returns the pinned digest for $stored", ({ body, digest }) => {
    expect(definitionHash(body)).toBe(digest);
  });
});

describe("definitionHash reads a name an author chose as content", () => {
  const lineWith = (parts: Record<string, unknown>) => ({
    entry: "implement",
    exit: "done",
    args: {},
    nodes: [{ id: "implement", station: "implementer" }, { id: "done" }],
    edges: [{ from: "implement", to: "done", on: "always" }],
    ...parts,
  });
  const agentWith = (config: Record<string, unknown>) => ({
    settings: { prompt: "Review the change.", image: "img:1", timeoutMinutes: 20, config },
  });

  it.each([
    {
      content: "the kind of a line argument named description",
      before: lineWith({ args: { description: { kind: "value" } } }),
      after: lineWith({ args: { description: { kind: "file" } } }),
    },
    {
      content: "a line file named description",
      before: lineWith({ files: { description: "Fix the bug." } }),
      after: lineWith({ files: { description: "Add the feature." } }),
    },
    {
      content: "the bag item a node binds to its need named description",
      before: lineWith({ nodes: [{ id: "implement", station: "implementer", bind: { description: "spec" } }, { id: "done" }] }),
      after: lineWith({ nodes: [{ id: "implement", station: "implementer", bind: { description: "title" } }, { id: "done" }] }),
    },
    {
      content: "the start's when on a field named description",
      before: lineWith({ start: { on: ["issue.opened"], when: { description: "bug" }, args: {} } }),
      after: lineWith({ start: { on: ["issue.opened"], when: { description: "feature" }, args: {} } }),
    },
    {
      content: "a node report's when on a field named description",
      before: lineWith({ nodes: [{ id: "implement", reports: [{ on: "pr.closed", when: { description: "merged" }, outcome: "success" }] }, { id: "done" }] }),
      after: lineWith({ nodes: [{ id: "implement", reports: [{ on: "pr.closed", when: { description: "dropped" }, outcome: "success" }] }, { id: "done" }] }),
    },
    {
      content: "an agent's env variable named description",
      before: agentWith({ env: { description: "short" } }),
      after: agentWith({ env: { description: "long" } }),
    },
    {
      content: "the url of an MCP server named description in a map by name",
      before: agentWith({ mcpServers: { description: { url: "http://search.test/mcp" } } }),
      after: agentWith({ mcpServers: { description: { url: "http://other.test/mcp" } } }),
    },
    {
      content: "a schedule payload's description",
      before: { cron: "0 6 * * *", payload: { description: "nightly" } },
      after: { cron: "0 6 * * *", payload: { description: "weekly" } },
    },
    {
      content: "a schedule payload's outcomeDescriptions",
      before: { cron: "0 6 * * *", payload: { outcomeDescriptions: "nightly" } },
      after: { cron: "0 6 * * *", payload: { outcomeDescriptions: "weekly" } },
    },
  ])("returns another digest when $content changes", ({ before, after }) => {
    expect(definitionHash(after)).not.toBe(definitionHash(before));
  });
});

describe("definitionHash of a body that is no object", () => {
  it("returns the sha256 of the JSON text for the string plain", () => {
    expect(definitionHash("plain")).toBe("945603a8f587786b463c3f94fce115c0fae88fac2728cc96ddf5981cf7f61741");
  });
});
