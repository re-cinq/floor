// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { collectionView } from "../../../src/backend/collection-view";
import { StudioConnection } from "@/socket/studio-connection";
import ExperimentEditor from "./ExperimentEditor";
import { EXPERIMENTS_COLLECTION } from "./experiments-acceptance.fixtures";

function studioWithPendingRead() {
  let settleRead: (experiment: Record<string, unknown>) => void = () => undefined;
  const pendingRead = new Promise<{ experiment: Record<string, unknown> }>((resolve) => {
    settleRead = (experiment) => resolve({ experiment });
  });
  const studio = new StudioConnection({ socket: "ws://unused", token: "unused" });

  studio.readExperiment = () => pendingRead;
  studio.validateExperiment = () => Promise.resolve({ problems: [] });

  return { studio, settleRead };
}

describe("ExperimentEditor", () => {
  it("shows no combobox until the read answers, then Line review-loop and Station draft", async () => {
    const { studio, settleRead } = studioWithPendingRead();
    const collection = collectionView(EXPERIMENTS_COLLECTION, { hostKeys: [], groups: [] });

    render(<ExperimentEditor studio={studio} collection={collection} experimentId="alpha" />);
    const beforeRead = screen.queryAllByRole("combobox").length;
    await act(async () => settleRead({ line: "review-loop", station: "draft" }));

    expect({
      beforeRead,
      afterRead: screen.getAllByRole("combobox").map((select) => (select as HTMLSelectElement).value),
    }).toEqual({ beforeRead: 0, afterRead: ["review-loop", "draft"] });
  });
});
