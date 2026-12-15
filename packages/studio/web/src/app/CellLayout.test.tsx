// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { StudioConnection } from "@/socket/studio-connection";
import CellDiff from "./CellDiff";
import CellProduced from "./CellProduced";
import styles from "./experiment.module.css";

const CSS = readFileSync(join(process.cwd(), "web/src/app/experiment.module.css"), "utf8");
const CELL = { task: "t-1", arm: "claude-haiku-5-5", replicate: 1 };
const LONG_LINE = "Requests that fail with an HTTP 502 response are now retried automatically. ".repeat(8);

function ruleOf(className: string): string {
  const start = CSS.indexOf(`.${className} {`);

  return start === -1 ? "" : CSS.slice(start, CSS.indexOf("}", start));
}

function studioWith(extra: Partial<StudioConnection>): StudioConnection {
  return Object.assign(new StudioConnection({ socket: "ws://unused", token: "unused" }), extra);
}

describe("an opened cell's long lines", () => {
  it("wraps a produced draft.md of one 600-character line instead of widening the page", async () => {
    render(<CellProduced studio={studioWith({ experimentProduced: () => Promise.resolve({ files: [{ path: "draft.md", found: true, size: LONG_LINE.length, text: LONG_LINE }] }) })} experimentId="alpha" cell={CELL} />);
    const region = await screen.findByRole("region", { name: "Produced" });
    const text = region.querySelector("pre");

    expect({ regionWide: region.classList.contains(styles.wide), textIsDocument: text?.classList.contains(styles.document), wraps: ruleOf("document").includes("white-space: pre-wrap") }).toEqual({ regionWide: true, textIsDocument: true, wraps: true });
  });

  it("keeps a diff with a 600-character line inside the column, scrolling in its own box", async () => {
    render(<CellDiff studio={studioWith({ experimentDiff: () => Promise.resolve({ patch: `+${LONG_LINE}` }) })} experimentId="alpha" cell={CELL} />);
    const region = await screen.findByRole("region", { name: "Diff" });
    const wide = ruleOf("wide");

    expect({ regionWide: region.classList.contains(styles.wide), stretches: wide.includes("align-self: stretch"), mayShrink: wide.includes("min-width: 0") }).toEqual({ regionWide: true, stretches: true, mayShrink: true });
  });
});
