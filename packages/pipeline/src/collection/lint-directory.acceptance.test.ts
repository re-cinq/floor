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

describe("shippedCatalogIn refusing a shipped directory despite its floor-collection.yaml", () => {
  const TRIAGER_WITH_EXECUTION_MODE = `---
image: acme/agent:1
timeout_minutes: 10
execution_mode: station
---
Triager.
`;

  it("refuses an agent set in two group folders when floor-collection.yaml lists no groups", async () => {
    const root = collectionOnDisk({
      "stock/triage/assembly-line.yaml": pipelineYaml("triage", "triager"),
      "stock/triage/agents/triager.md": "---\nimage: acme/agent:1\ntimeout_minutes: 10\n---\nStock.\n",
      "ours/triage/assembly-line.yaml": pipelineYaml("triage", "triager"),
      "ours/triage/agents/triager.md": "---\nimage: acme/agent:2\ntimeout_minutes: 20\n---\nOurs.\n",
    });

    await expect(shippedCatalogIn(root)).rejects.toThrow(/triager is already set by/);
  });

  it("refuses an agent writing execution_mode when floor-collection.yaml names only review_required", async () => {
    const root = collectionOnDisk({
      "floor-collection.yaml": "host_keys: [review_required]\n",
      "triage/agents/triager.md": TRIAGER_WITH_EXECUTION_MODE,
    });

    await expect(shippedCatalogIn(root)).rejects.toThrow(/triage\/agents\/triager\.md/);
  });

  it("refuses a floor-collection.yaml whose host_keys is the text execution_mode", async () => {
    const root = collectionOnDisk({
      "floor-collection.yaml": "host_keys: execution_mode\n",
      "triage/agents/triager.md": TRIAGER_WITH_EXECUTION_MODE,
    });

    await expect(shippedCatalogIn(root)).rejects.toThrow(new Error("floor-collection.yaml: host_keys is a list of names"));
  });

  it("refuses a floor-collection.yaml whose groups names the path stock/triage", async () => {
    const root = collectionOnDisk({
      "floor-collection.yaml": "groups:\n  - stock/triage\n",
      "stock/triage/agents/triager.md": "---\nimage: acme/agent:1\ntimeout_minutes: 10\n---\nStock.\n",
    });

    await expect(shippedCatalogIn(root)).rejects.toThrow(new Error("floor-collection.yaml: groups is a list of distinct folder names"));
  });
});

describe("lintCommand keeping the --shipped directory's host_keys to itself", () => {
  it("exits 1 for an agent of the linted collection writing execution_mode when only the --shipped directory names it", async () => {
    const shippedDirectory = collectionOnDisk({
      "floor-collection.yaml": "host_keys: [execution_mode]\n",
      "triage/agents/triager.md": "---\nimage: acme/agent:1\ntimeout_minutes: 10\nexecution_mode: station\n---\nShipped.\n",
    });
    const directory = collectionOnDisk({
      "review/agents/reviewer.md": "---\nimage: acme/agent:2\ntimeout_minutes: 10\nexecution_mode: pod\n---\nOurs.\n",
    });
    const out: string[] = [];

    const code = await lintCommand({ directory, hostKeys: [], shippedDirectory }, "floor-pipeline lint <dir>", { out: (line) => out.push(line), err: () => undefined });

    expect({ code, refusesReviewer: out.some((line) => line.startsWith("review/agents/reviewer.md:")) }).toEqual({ code: 1, refusesReviewer: true });
  });
});
