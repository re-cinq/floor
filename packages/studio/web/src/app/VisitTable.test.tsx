// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import VisitTable from "./VisitTable";
import type { TestReadResult } from "@/socket/studio-connection";

afterEach(cleanup);

type VisitRow = TestReadResult["visits"][number];

const floorVisitId = "3e5f9a10-0000-4000-8000-000000000002";
const secondVisit: VisitRow = { id: floorVisitId, label: "002-review-1", nodeId: "review", iteration: 1, station: "reviewer", kind: "agent", needs: {}, report: null, openedAt: "2026-12-05T10:00:01.000Z" };

describe("VisitTable", () => {
  it("shows 002-review-1 in the Visit column and not the floor's visit id when the visit has that label", () => {
    render(<VisitTable visits={[secondVisit]} runStatus="running" openVisitFolder={() => undefined} selectedVisit={undefined} onSelectVisit={() => undefined} />);

    const [visitCell] = within(screen.getAllByRole("row")[1]).getAllByRole("cell");

    expect(visitCell.textContent).toEqual("002-review-1");
  });

  it("opens the visit's own folder when Open visit folder is clicked for a visit with a folder", () => {
    const opened: string[] = [];
    const folder = `/runs/review-loop-20261205-100000/${floorVisitId}`;

    render(<VisitTable visits={[{ ...secondVisit, folder }]} runStatus="running" openVisitFolder={(path) => opened.push(path)} selectedVisit={undefined} onSelectVisit={() => undefined} />);
    fireEvent.click(screen.getByRole("button", { name: "Open visit folder 002-review-1" }));

    expect(opened).toEqual([folder]);
  });

  it("offers no Open visit folder button for a visit without a folder", () => {
    render(<VisitTable visits={[secondVisit]} runStatus="running" openVisitFolder={() => undefined} selectedVisit={undefined} onSelectVisit={() => undefined} />);

    expect(screen.queryByRole("button", { name: "Open visit folder 002-review-1" })).toBeNull();
  });

  it("words an unreported visit cancelled, not running, when the run settled cancelled", () => {
    render(<VisitTable visits={[secondVisit]} runStatus="settled" ending={{ outcome: "cancelled" }} openVisitFolder={() => undefined} selectedVisit={undefined} onSelectVisit={() => undefined} />);

    const [, , outcomeCell] = within(screen.getAllByRole("row")[1]).getAllByRole("cell");

    expect(outcomeCell.textContent).toEqual("cancelled");
  });
});
