// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { collectionView } from "../../../src/backend/collection-view";
import type { ExperimentResults as Results } from "@protocol";
import { StudioConnection } from "@/socket/studio-connection";
import ExperimentResults from "./ExperimentResults";
import { EXPERIMENTS_COLLECTION } from "./experiments-acceptance.fixtures";

const COLLECTION = collectionView(EXPERIMENTS_COLLECTION, { hostKeys: [], groups: [] });
const OLDER: Results = { current: "v2", shown: "v1", versions: [{ version: "v1", cells: 0, latest_at: "2026-12-12T00:00:00.000Z" }], cells: [] };

afterEach(() => window.history.replaceState(null, "", "#"));

function studioOf(read: Pick<StudioConnection, "experimentResults" | "readExperiment">): StudioConnection {
  return Object.assign(new StudioConnection({ socket: "ws://unused", token: "unused" }), read);
}

const resultsOn = (studio: StudioConnection, saves = 0) => <ExperimentResults studio={studio} experimentId="alpha" stamp={{ collection: COLLECTION, saves, cells: undefined }} />;

describe("ExperimentResults", () => {
  it("shows version v1 when the address names v9, which has no results", async () => {
    window.history.replaceState(null, "", "#experiment=alpha&version=v9");
    render(
      resultsOn(
        studioOf({
          experimentResults: (experimentId, version) => (version === "v9" ? Promise.reject(new Error(`${experimentId} has no results for version v9`)) : Promise.resolve(OLDER)),
          readExperiment: () => Promise.resolve({ experiment: { station: "draft" } }),
        }),
      ),
    );

    expect(((await screen.findByRole("combobox", { name: "Version" })) as HTMLSelectElement).value).toBe("v1");
  });

  it("says why when the results are refused, instead of No results yet", async () => {
    render(
      resultsOn(
        studioOf({
          experimentResults: () => Promise.reject(new Error("collection unreadable")),
          readExperiment: () => Promise.resolve({ experiment: { station: "draft" } }),
        }),
      ),
    );

    expect({ alert: (await screen.findByRole("alert")).textContent, empty: screen.queryByText("No results yet") }).toEqual({ alert: "collection unreadable", empty: null });
  });

  it("names station review in the older-version line once a save changed it from draft", async () => {
    const stations = ["draft", "review"];
    const studio = studioOf({
      experimentResults: () => Promise.resolve(OLDER),
      readExperiment: () => Promise.resolve({ experiment: { station: stations.shift() } }),
    });
    const { rerender } = render(resultsOn(studio));
    const before = (await screen.findByText(/older version of draft/)).textContent;

    await act(async () => rerender(resultsOn(studio, 1)));

    expect({ before, after: screen.getByText(/older version/).textContent }).toEqual({
      before: "These results are for an older version of draft. The station has changed since.",
      after: "These results are for an older version of review. The station has changed since.",
    });
  });
});
