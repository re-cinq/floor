// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { collectionView } from "../../../src/backend/collection-view";
import { StudioConnection } from "@/socket/studio-connection";
import NewExperiment from "./NewExperiment";
import { EXPERIMENTS_COLLECTION } from "./experiments-acceptance.fixtures";

describe("NewExperiment defaults", () => {
  it("creates with the first line's first agent station and no judge", async () => {
    const studio = new StudioConnection({ socket: "ws://unused", token: "unused" });
    const sent: Record<string, unknown>[] = [];

    studio.request = ((method: string, params: { experiment: Record<string, unknown> }) => {
      sent.push({ method, ...params.experiment });

      return Promise.resolve({});
    }) as never;
    const collection = collectionView(EXPERIMENTS_COLLECTION, { hostKeys: [], groups: [] });

    const created = Promise.withResolvers<string>();

    render(<NewExperiment studio={studio} collection={collection} onCreated={created.resolve} />);
    await userEvent.click(screen.getByRole("button", { name: "New experiment" }));
    await userEvent.type(screen.getByLabelText("Experiment id"), "alpha");
    await userEvent.click(screen.getByRole("button", { name: "Create" }));

    await created.promise;
    const [{ nodes }] = collection.lines;
    const firstAgent = nodes.find((node) => node.kind === "agent")?.id;
    expect({ station: sent[0]?.station, hasJudge: "judge" in (sent[0] ?? {}) }).toEqual({ station: firstAgent, hasJudge: false });
  });
});
