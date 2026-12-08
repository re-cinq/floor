// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import ReplayOrigin from "./ReplayOrigin";

afterEach(cleanup);

const originRun = "/work/runs/001-first";
const floorVisitId = "3e5f9a10-0000-4000-8000-000000000002";

describe("ReplayOrigin", () => {
  it("reads Replayed from 002-review-1 of 001-first when the visit has that label", () => {
    const { container } = render(<ReplayOrigin replayOf={{ run: originRun, visit: floorVisitId, label: "002-review-1" }} onOpenRun={() => undefined} />);

    expect(container.textContent).toEqual("Replayed from 002-review-1 of 001-first");
  });

  it("reads the visit id when an old run has no label", () => {
    const { container } = render(<ReplayOrigin replayOf={{ run: originRun, visit: "002-review-1" }} onOpenRun={() => undefined} />);

    expect(container.textContent).toEqual("Replayed from 002-review-1 of 001-first");
  });

  it("opens /work/runs/001-first when the run folder button is clicked", () => {
    const openedRuns: string[] = [];
    const { getByRole } = render(<ReplayOrigin replayOf={{ run: originRun, visit: floorVisitId }} onOpenRun={(run) => openedRuns.push(run)} />);

    fireEvent.click(getByRole("button", { name: "001-first" }));

    expect(openedRuns).toEqual([originRun]);
  });

  it("renders nothing when the run is not a replay", () => {
    const { container } = render(<ReplayOrigin replayOf={undefined} onOpenRun={() => undefined} />);

    expect(container.textContent).toEqual("");
  });
});
