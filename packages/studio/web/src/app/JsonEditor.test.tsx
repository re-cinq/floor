// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import JsonEditor from "./JsonEditor";

describe("JsonEditor", () => {
  it("marks the quoted name as a key in the overlay for a one-key object", () => {
    const { container } = render(<JsonEditor label="Event JSON" value={'{\n  "name": "x"\n}'} onChange={() => {}} />);

    expect(container.querySelector('[data-kind="key"]')?.textContent).toBe('"name"');
  });

  it("lists line numbers 1, 2, 3 in the gutter for a three-line value", () => {
    const { container } = render(<JsonEditor label="Event JSON" value={"{\n  \"a\": 1\n}"} onChange={() => {}} />);

    const gutterLines = Array.from(container.querySelector("[data-gutter]")?.children ?? []);
    expect(gutterLines.map((line) => line.textContent)).toEqual(["1", "2", "3"]);
  });

  it("calls onChange with the typed text", () => {
    const received: string[] = [];
    render(<JsonEditor label="Event JSON" value="" onChange={(value) => received.push(value)} />);

    fireEvent.change(screen.getByRole("textbox", { name: "Event JSON" }), { target: { value: "{}" } });

    expect(received).toEqual(["{}"]);
  });
});
