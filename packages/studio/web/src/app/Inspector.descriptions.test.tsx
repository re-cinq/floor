// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import Inspector from "./Inspector";
import { listedEntries, nodeView } from "./inspector.fixtures";

describe("Inspector descriptions", () => {
  it("lists the produce review_mode as read by merge with its description in the Station panel", () => {
    const producingNode = nodeView({
      id: "review",
      station: "review",
      kind: "agent",
      produces: [{ name: "review_mode", kind: "value", description: "How much of the change the reviewer reads.", readBy: ["merge"] }],
    });

    render(<Inspector node={producingNode} />);

    expect(listedEntries("Station", "Produces")).toEqual(["review_mode: read by merge — How much of the change the reviewer reads."]);
  });

  it("lists the outcome links_only with its description and whole_diff bare in the Station panel", () => {
    const branchingNode = nodeView({
      id: "review",
      station: "review",
      kind: "agent",
      outcomes: ["links_only", "whole_diff"],
      outcomeDescriptions: { links_only: "Only the links in the docs changed; check they resolve." },
    });

    render(<Inspector node={branchingNode} />);

    expect(listedEntries("Station", "Outcomes")).toEqual(["links_only — Only the links in the docs changed; check they resolve.", "whole_diff"]);
  });
});
