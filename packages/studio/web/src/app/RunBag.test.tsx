// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { RunBag } from "./RunBag";
import type { TestReadResult } from "@/socket/studio-connection";

afterEach(cleanup);

const floorVisitId = "3e5f9a10-0000-4000-8000-000000000001";
const writeVisit: TestReadResult["visits"][number] = { id: floorVisitId, label: "001-write-1", nodeId: "write", iteration: 1, station: "writer", kind: "agent", needs: {}, report: null, openedAt: "2026-12-05T10:00:00.000Z" };

describe("RunBag", () => {
  it("shows 001-write-1 in the by column and not the floor's visit id when that visit has the label", () => {
    const state = { visits: [writeVisit], bag: [{ name: "draft", kind: "value", ref: "tides", by: floorVisitId }] } as TestReadResult;
    render(<RunBag state={state} />);

    const [, , , byCell] = within(screen.getAllByRole("row")[1]).getAllByRole("cell");

    expect(byCell.textContent).toEqual("001-write-1");
  });
});
