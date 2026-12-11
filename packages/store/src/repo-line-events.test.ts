import { expect, it } from "vitest";
import { repoLineId } from "./repo-name.js";
import { describeOnEachStore } from "./store-harness.fixtures.js";
import type { LineBody, StationBody } from "./types.js";

const OPENED = "github.pull_request.opened";
const WIDGETS = "github.com/acme/widgets";
const OPENED_ON_WIDGETS = { repository: WIDGETS, head_ref: "feat", pull_request_url: "https://pr/1", draft: false };
const OPENED_ON_OTHER = { repository: "github.com/acme/other", head_ref: "feat", pull_request_url: "https://pr/2", draft: false };
const HUMAN_STATION: StationBody = { kind: "human", outcomes: ["success"], needs: [], produces: [] };

const FLOOR_WIDE_LINE: LineBody = {
  entry: "review",
  exit: "done",
  start: { on: [OPENED], args: { repo: "{repository}@{head_ref}", pr_url: "{pull_request_url}" } },
  args: { repo: { kind: "git" }, pr_url: { kind: "value", subject: true } },
  nodes: [{ id: "review", station: "reviewer" }, { id: "done" }],
  edges: [{ from: "review", to: "done", on: "success" }],
};

const WIDGETS_LINE: LineBody = { ...FLOOR_WIDE_LINE, nodes: [{ id: "review", station: "reviewer" }, { id: "extra" }, { id: "done" }] };

describeOnEachStore("outside events and a line scoped to a repository", (harness) => {
  const { definitions } = harness;
  const outside = () => harness.outside();

  async function seed(widgetsLine: LineBody): Promise<void> {
    await definitions().put("line", "code-review", FLOOR_WIDE_LINE);
    await definitions().put("repo_line", repoLineId("code-review", WIDGETS), widgetsLine);
    await definitions().put("station", "reviewer", HUMAN_STATION);
  }

  it("runs acme/widgets' own version for its event and the floor-wide one for acme/other's", async () => {
    await seed(WIDGETS_LINE);
    const floorWideHash = (await definitions().latest("line", "code-review"))!.hash;
    const widgetsHash = (await definitions().latest("repo_line", repoLineId("code-review", WIDGETS)))!.hash;

    const widgets = await outside().startLines({ name: OPENED, payload: OPENED_ON_WIDGETS });
    const other = await outside().startLines({ name: OPENED, payload: OPENED_ON_OTHER });

    expect({ widgets: widgets.map(({ run }) => run.lineHash), other: other.map(({ run }) => run.lineHash) }).toEqual({ widgets: [widgetsHash], other: [floorWideHash] });
  });

  it("starts acme/widgets on its own version even when that version declares no trigger", async () => {
    await seed({ ...WIDGETS_LINE, start: undefined });

    const started = await outside().startLines({ name: OPENED, payload: OPENED_ON_WIDGETS });

    expect(started.map(({ run }) => run.lineHash)).toEqual([(await definitions().latest("repo_line", repoLineId("code-review", WIDGETS)))!.hash]);
  });

  it("starts nothing for a trigger declared only in a repository's version", async () => {
    await definitions().put("line", "code-review", { ...FLOOR_WIDE_LINE, start: undefined });
    await definitions().put("repo_line", repoLineId("code-review", WIDGETS), WIDGETS_LINE);
    await definitions().put("station", "reviewer", HUMAN_STATION);

    expect(await outside().startLines({ name: OPENED, payload: OPENED_ON_WIDGETS })).toEqual([]);
  });
}, { needs: ["runs", "definitions", "outside"] });
