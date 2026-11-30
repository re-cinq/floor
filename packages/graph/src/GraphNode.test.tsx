// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import GraphNode from "./GraphNode";

describe("GraphNode", () => {
  it("draws a neutral out-port when toneByEdge has no entry for its edge", () => {
    const node = { id: "a", x: 100, y: 30, width: 140, height: 60, ports: [{ edge: "a|b|success", side: "out" as const, x: 170, y: 30 }] };
    const model = { id: "a", type: "agent" as const, outcomes: ["success"], isEntry: true, isExit: false, isFail: false, hasProblem: false };

    const { container } = render(
      <svg>
        <GraphNode node={node} model={model} height={60} isTerminal={false} toneByEdge={new Map()} />
      </svg>,
    );

    expect(
      [...container.querySelectorAll("[data-port]")].map((port) => ({ port: port.getAttribute("data-port"), tone: port.getAttribute("data-tone") })),
    ).toEqual([{ port: "a|b|success:out", tone: "neutral" }]);
  });

  it("marks a node that is both added and moved as added", () => {
    const node = { id: "a", x: 100, y: 30, width: 140, height: 60, ports: [] };
    const model = { id: "a", type: "agent" as const, outcomes: ["success"], isEntry: true, isExit: false, isFail: false, hasProblem: false };

    const { container } = render(
      <svg>
        <GraphNode node={node} model={model} height={60} isTerminal={false} toneByEdge={new Map()} added moved />
      </svg>,
    );

    expect(container.querySelector("[data-change]")?.getAttribute("data-change")).toBe("added");
  });

  it("hides a removed station from assistive technology", () => {
    const node = { id: "a", x: 100, y: 30, width: 140, height: 60, ports: [] };
    const model = { id: "a", type: "agent" as const, outcomes: ["success"], isEntry: true, isExit: false, isFail: false, hasProblem: false };

    const { container } = render(
      <svg>
        <GraphNode node={node} model={model} height={60} isTerminal={false} toneByEdge={new Map()} removed />
      </svg>,
    );
    const station = container.querySelector("[data-node='a']");

    expect({ change: station?.getAttribute("data-change"), hidden: station?.getAttribute("aria-hidden") }).toEqual({ change: "removed", hidden: "true" });
  });

  it("draws the retrospective marker's title inside its reserved title box", () => {
    const titleBox = { minX: 340, minY: 341, maxX: 452, maxY: 357 };

    expect(retrospectiveTitlePosition(titleBox)).toEqual({ x: "396", y: "353" });
  });

  it("draws a marker's title 24 px below its centre when no title box is reserved", () => {
    expect(retrospectiveTitlePosition(undefined)).toEqual({ x: "396", y: "324" });
  });
});

function retrospectiveTitlePosition(titleBox: { minX: number; minY: number; maxX: number; maxY: number } | undefined) {
  const node = { id: "retrospective", x: 396, y: 300, width: 24, height: 24, ports: [], titleBox };
  const model = { id: "retrospective", type: "marker" as const, outcomes: [], isEntry: false, isExit: true, isFail: false, hasProblem: false };

  const { container } = render(
    <svg>
      <GraphNode node={node} model={model} height={24} isTerminal toneByEdge={new Map()} />
    </svg>,
  );
  const title = [...container.querySelectorAll("text")].find((text) => text.textContent === "Retrospective");

  return { x: title?.getAttribute("x"), y: title?.getAttribute("y") };
}
