import { describe, expect, it } from "vitest";
import { agentsOverlay, type ShippedCatalog } from "./agents.js";
import type { CollectionFile } from "./paths.js";

const REVIEWER_AGENT = `---
image: acme/agent:2
timeout_minutes: 10
---
Review the diff.
`;

const STOCK_LINE = `line:
  id: stock
  entry: work
  exit: done
  args:
    repo:
      kind: git
      subject: true
  nodes:
    - id: work
      station: work
    - id: done
  edges:
    - from: work
      to: done
      on: success
stations:
  work:
    description: Works the ticket.
    kind: agent
    agent_definition: reviewer
    outcomes:
      - success
    needs: []
    produces: []
`;

const CODE_REVIEW_LINE = STOCK_LINE.replace("id: stock", "id: code-review");

const SHIPPED: ShippedCatalog = {
  pipelines: ["code-review"],
  agents: new Map([
    ["reviewer", { image: "agent:1", timeout_minutes: 30, prompt: "Shipped reviewer." }],
  ]),
};

function overlayWith(files: readonly CollectionFile[]) {
  return agentsOverlay({ files, shipped: SHIPPED, env: {} });
}

describe("agentsOverlay with a nested line folder", () => {
  it.each([
    ["stock/code-review/agents/reviewer.md", REVIEWER_AGENT],
    ["stock/code-review/agents/reviewer.extra.md", "Also check tests."],
  ])("refuses %s when stock holds a line, and leaves shipped reviewer untouched", (agentPath, agentText) => {
    const { agents, refused } = overlayWith([
      { path: "stock/assembly-line.yaml", text: STOCK_LINE },
      { path: "stock/code-review/assembly-line.yaml", text: CODE_REVIEW_LINE },
      { path: agentPath, text: agentText },
    ]);

    expect({ hasReviewer: agents.has("reviewer"), refused }).toEqual({
      hasReviewer: false,
      refused: [
        {
          path: agentPath,
          reason: "the folder stock holds a line, so it is not a group: move code-review out of it",
        },
      ],
    });
  });

  it("lets a valid folder define reviewer when an earlier-sorted nested line folder is refused", () => {
    const zetaAgent = REVIEWER_AGENT.replace("timeout_minutes: 10", "timeout_minutes: 20");
    const { agents, refused } = overlayWith([
      { path: "alpha/assembly-line.yaml", text: STOCK_LINE.replace("id: stock", "id: alpha") },
      { path: "alpha/code-review/agents/reviewer.md", text: REVIEWER_AGENT },
      { path: "zeta/code-review/agents/reviewer.md", text: zetaAgent },
    ]);
    const reviewer = agents.get("reviewer");

    expect({ timeoutMinutes: reviewer?.settings.timeout_minutes, refused }).toEqual({
      timeoutMinutes: 20,
      refused: [
        {
          path: "alpha/code-review/agents/reviewer.md",
          reason: "the folder alpha holds a line, so it is not a group: move code-review out of it",
        },
      ],
    });
  });

  it("refuses stock/code-review/agents/reviewer.md when stock holds its line in the former pipeline.yaml", () => {
    const { agents, refused } = overlayWith([
      { path: "stock/pipeline.yaml", text: STOCK_LINE },
      { path: "stock/code-review/agents/reviewer.md", text: REVIEWER_AGENT },
    ]);

    expect({ hasReviewer: agents.has("reviewer"), refused }).toEqual({
      hasReviewer: false,
      refused: [
        {
          path: "stock/code-review/agents/reviewer.md",
          reason: "the folder stock holds a line, so it is not a group: move code-review out of it",
        },
      ],
    });
  });
});
