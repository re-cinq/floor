import { describe, expect, it } from "vitest";
import { pipelineYaml } from "./collection.fixtures.js";
import { collectionOnDisk } from "./collection-directory.fixtures.js";
import { lintCommand, shippedCatalogIn } from "./lint-directory.js";

describe("shippedCatalogIn with floor-collection.yaml", () => {
  it("reads the last listed group from a shipped directory whose floor-collection.yaml names groups, leaving earlier groups out", async () => {
    const root = collectionOnDisk({
      "floor-collection.yaml": `groups:
  - ours
  - stock
`,
      "ours/triage/assembly-line.yaml": pipelineYaml("triage", "triager"),
      "ours/triage/agents/triager.md": `---
image: acme/agent:1
timeout_minutes: 10
---
Ours triager.
`,
      "stock/triage/assembly-line.yaml": pipelineYaml("triage", "triager"),
      "stock/triage/agents/triager.md": `---
image: acme/agent:2
timeout_minutes: 20
---
Stock triager.
`,
    });

    const catalog = await shippedCatalogIn(root);

    expect({ pipelines: catalog.pipelines, triager: catalog.agents.get("triager") }).toEqual({
      pipelines: ["triage"],
      triager: {
        image: "acme/agent:2",
        timeout_minutes: 20,
        prompt: `Stock triager.
`,
      },
    });
  });

  it("accepts a host key named in the shipped directory's floor-collection.yaml and drops it from the agent's settings", async () => {
    const root = collectionOnDisk({
      "floor-collection.yaml": `host_keys: [execution_mode]
`,
      "code-review/agents/reviewer.md": `---
image: acme/agent:2
timeout_minutes: 10
execution_mode: station
---
Work.
`,
    });

    const catalog = await shippedCatalogIn(root);

    expect(catalog.agents.get("reviewer")).toEqual({
      image: "acme/agent:2",
      timeout_minutes: 10,
      prompt: `Work.
`,
    });
  });
});

describe("lintCommand with --shipped holding floor-collection.yaml", () => {
  it("exits 0 for an extension of an agent in a --shipped directory whose floor-collection.yaml names groups and host_keys", async () => {
    const shippedDirectory = collectionOnDisk({
      "floor-collection.yaml": `host_keys: [execution_mode]
groups:
  - stock
  - ours
`,
      "stock/triage/assembly-line.yaml": pipelineYaml("triage", "triager"),
      "stock/triage/agents/triager.md": `---
image: acme/agent:1
timeout_minutes: 10
execution_mode: station
---
Stock triager.
`,
      "ours/triage/assembly-line.yaml": pipelineYaml("triage", "triager"),
      "ours/triage/agents/triager.md": `---
image: acme/agent:2
timeout_minutes: 20
execution_mode: pod
---
Ours triager.
`,
    });
    const directory = collectionOnDisk({ "triage/agents/triager.extra.md": "Be careful." });
    const out: string[] = [];
    const err: string[] = [];

    const code = await lintCommand(
      { directory, hostKeys: [], shippedDirectory },
      "floor-pipeline lint <dir>",
      { out: (line) => out.push(line), err: (line) => err.push(line) },
    );

    expect({ code, out, err }).toEqual({
      code: 0,
      out: ["collection ok: 1 agents, 0 pipelines, 1 extensions"],
      err: [],
    });
  });
});
