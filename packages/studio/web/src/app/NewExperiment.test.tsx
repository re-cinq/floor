// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { collectionView } from "../../../src/backend/collection-view";
import { StudioConnection } from "@/socket/studio-connection";
import NewExperiment from "./NewExperiment";
import { EXPERIMENTS_COLLECTION } from "./experiments-acceptance.fixtures";

describe("NewExperiment", () => {
  it("goes from asking back to idle on Cancel, with the typed id and the refusal gone when asked again", async () => {
    const studio = new StudioConnection({ socket: "ws://unused", token: "unused" });
    const states: string[] = [];

    studio.request = () => Promise.reject(new Error("alpha is taken"));
    render(<NewExperiment studio={studio} collection={collectionView(EXPERIMENTS_COLLECTION, { hostKeys: [], groups: [] })} onCreated={() => undefined} onAsking={(state) => states.push(state)} />);
    await userEvent.click(screen.getByRole("button", { name: "New experiment" }));
    await userEvent.type(screen.getByLabelText("Experiment id"), "alpha");
    await userEvent.click(screen.getByRole("button", { name: "Create" }));
    await screen.findByText("alpha is taken");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await userEvent.click(screen.getByRole("button", { name: "New experiment" }));

    expect({ states, id: (screen.getByLabelText("Experiment id") as HTMLInputElement).value, refusal: screen.queryByRole("alert") }).toEqual({ states: ["asking", "idle", "asking"], id: "", refusal: null });
  });
});
