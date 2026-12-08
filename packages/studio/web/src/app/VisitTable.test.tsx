// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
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
});
