// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import WaitingVisit from "./WaitingVisit";

describe("WaitingVisit", () => {
  it("is described by its station's description, 'Reads the change and decides how deep the review goes.', for visit 002-review-1", () => {
    render(
      <WaitingVisit
        visitId="002-review-1"
        description="Reads the change and decides how deep the review goes."
        actions={[]}
        report={() => undefined}
        sendEvent={() => undefined}
        listFolder={undefined}
      />,
    );

    expect(screen.getByRole("region", { name: "002-review-1", description: "Reads the change and decides how deep the review goes." })).toBeDefined();
  });

  it("leaves region 002-review-1 without aria-describedby when the visit has no description", () => {
    render(<WaitingVisit visitId="002-review-1" actions={[]} report={() => undefined} sendEvent={() => undefined} listFolder={undefined} />);

    expect(screen.getByRole("region", { name: "002-review-1" }).getAttribute("aria-describedby")).toBeNull();
  });
});
