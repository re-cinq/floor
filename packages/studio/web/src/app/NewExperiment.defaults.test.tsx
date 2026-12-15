// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { collectionView } from "../../../src/backend/collection-view";
import { StudioConnection } from "@/socket/studio-connection";
import NewExperiment from "./NewExperiment";
import { EXPERIMENTS_COLLECTION } from "./experiments-acceptance.fixtures";

const GATE_ONLY_YAML = `line:
  id: a-gate-only
  entry: review
  exit: done
  args: {}
  nodes:
    - id: review
      station: reviewer
    - id: done
  edges:
    - from: review
      to: done
      on: approved
    - from: review
      to: done
      on: changes_requested
stations:
  reviewer:
    description: A human approves.
    kind: human
    outcomes: [approved, changes_requested]
    needs: []
    produces: []
`;

describe("NewExperiment defaults", () => {
  it("creates with the first line's first agent station and no judge", async () => {
    const collection = collectionView(EXPERIMENTS_COLLECTION, { hostKeys: [], groups: [] });
    const [{ id, nodes }] = collection.lines;
    const firstAgent = nodes.find((node) => node.kind === "agent")?.id;

    expect(await createdExperiment(collection)).toEqual({ line: id, station: firstAgent, hasJudge: false });
  });

  it("creates with station \"\" when the first line a-gate-only has only a human station", async () => {
    const collection = collectionView([{ path: "a-gate-only/assembly-line.yaml", text: GATE_ONLY_YAML }, ...EXPERIMENTS_COLLECTION], { hostKeys: [], groups: [] });

    expect(await createdExperiment(collection)).toEqual({ line: "a-gate-only", station: "", hasJudge: false });
  });
});

async function createdExperiment(collection: ReturnType<typeof collectionView>): Promise<{ line: unknown; station: unknown; hasJudge: boolean }> {
  const studio = new StudioConnection({ socket: "ws://unused", token: "unused" });
  const sent: Record<string, unknown>[] = [];

  studio.request = ((method: string, params: { experiment: Record<string, unknown> }) => {
    sent.push({ method, ...params.experiment });

    return Promise.resolve({});
  }) as never;

  let resolveCreated: (id: string) => void = () => undefined;
  const created = new Promise<string>((resolve) => {
    resolveCreated = resolve;
  });

  render(<NewExperiment studio={studio} collection={collection} onCreated={resolveCreated} />);
  await userEvent.click(screen.getByRole("button", { name: "New experiment" }));
  await userEvent.type(screen.getByLabelText("Experiment id"), "alpha");
  await userEvent.click(screen.getByRole("button", { name: "Create" }));
  await created;

  return { line: sent[0]?.line, station: sent[0]?.station, hasJudge: "judge" in (sent[0] ?? {}) };
}
