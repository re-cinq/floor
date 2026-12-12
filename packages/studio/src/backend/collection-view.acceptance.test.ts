import { describe, expect, it } from "vitest";
import { collectionView } from "./collection-view.js";
import { agentMarkdown, lineYaml } from "./collection-view.fixtures.js";

describe("collectionView settings object", () => {
  it("accepts hostKeys and groups in one settings object instead of positional lists", () => {
    const files = [
      { path: "ours/flow/assembly-line.yaml", text: lineYaml("flow", "worker") },
      { path: "ours/flow/agents/worker.md", text: agentMarkdown("Go.", `review_required: true
`) },
      { path: "stock/flow/agents/worker.md", text: agentMarkdown("Stock.") },
    ];

    const { agents, refused } = collectionView(files, { hostKeys: ["review_required"], groups: ["stock", "ours"] });

    expect({
      refused,
      agents: agents.map(({ name, file, settings }) => ({ name, file, settings })),
    }).toEqual({
      refused: [],
      agents: [{ name: "worker", file: "ours/flow/agents/worker.md", settings: { image: "acme/agent:2", timeout_minutes: 10 } }],
    });
  });
});
