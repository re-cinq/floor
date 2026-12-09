// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import RunTranscript from "./RunTranscript";

const LINES = [
  { stream: "stdout" as const, text: JSON.stringify({ type: "system", subtype: "init" }) },
  { stream: "stdout" as const, text: JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id: "r1", name: "Read", input: { file_path: "/tmp/run-1/tests.json" } }] } }) },
  { stream: "stdout" as const, text: JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "r1", content: "12 lines" }] } }) },
  { stream: "stdout" as const, text: JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "The tests add host keys." }] } }) },
];

describe("RunTranscript", () => {
  it("lists → Read: /tmp/run-1/tests.json ← 12 lines and The tests add host keys., and no system event, for a run that read and spoke", () => {
    render(<RunTranscript lines={LINES} />);

    expect(within(screen.getByRole("region", { name: "Transcript" })).getAllByRole("listitem").map((entry) => entry.querySelector("summary")?.textContent ?? entry.textContent)).toEqual(["→ Read: /tmp/run-1/tests.json ← 12 lines", "The tests add host keys."]);
  });

  it("marks the Bash call on rm tides.db as an error row when its answer, permission denied, is_error", () => {
    const lines = [
      { stream: "stdout" as const, text: JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: "Bash", input: { command: "rm tides.db" } }] } }) },
      { stream: "stdout" as const, text: JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", is_error: true, content: "permission denied" }] } }) },
    ];
    render(<RunTranscript lines={lines} />);

    const [row] = within(screen.getByRole("region", { name: "Transcript" })).getAllByRole("listitem");

    expect(row.hasAttribute("data-error")).toBe(true);
  });

  it("folds the Bash call on cat notes.txt into a closed details previewing 120 of its 200 answer characters, and opens to the full answer", async () => {
    const answer = "abcdefghij".repeat(20);
    const lines = [
      { stream: "stdout" as const, text: JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: "Bash", input: { command: "cat notes.txt" } }] } }) },
      { stream: "stdout" as const, text: JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content: answer }] } }) },
    ];
    const { container } = render(<RunTranscript lines={lines} />);

    const folds = Array.from(container.querySelectorAll("details"));
    const closed = folds.map((fold) => ({ open: fold.open, summary: fold.querySelector("summary")?.textContent }));
    await userEvent.click(container.querySelector("summary") as HTMLElement);

    expect({ closed, body: container.querySelector("pre")?.textContent }).toEqual({
      closed: [{ open: false, summary: `→ Bash: cat notes.txt ← ${answer.slice(0, 120)}…` }],
      body: answer,
    });
  });

  it("reads → Bash: ls … in a plain row, without details, for a Bash call on ls still waiting for its answer", () => {
    const lines = [
      { stream: "stdout" as const, text: JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: "Bash", input: { command: "ls" } }] } }) },
    ];
    const { container } = render(<RunTranscript lines={lines} />);

    expect({
      rows: within(screen.getByRole("region", { name: "Transcript" })).getAllByRole("listitem").map((entry) => entry.textContent),
      folds: container.querySelectorAll("details").length,
    }).toEqual({ rows: ["→ Bash: ls …"], folds: 0 });
  });

  it("reads → TodoWrite … with no accent label, for a TodoWrite call without argument still waiting for its answer", () => {
    const lines = [
      { stream: "stdout" as const, text: JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: "TodoWrite", input: {} }] } }) },
    ];
    const { container } = render(<RunTranscript lines={lines} />);

    expect({
      rows: within(screen.getByRole("region", { name: "Transcript" })).getAllByRole("listitem").map((entry) => entry.textContent),
      labels: container.querySelectorAll("[data-tool]").length,
    }).toEqual({ rows: ["→ TodoWrite …"], labels: 0 });
  });

  it("folds the thinking Check the tide table first into a closed details summarised thinking…, and opens to the text", async () => {
    const lines = [
      { stream: "stdout" as const, text: JSON.stringify({ type: "assistant", message: { content: [{ type: "thinking", thinking: "Check the tide table first" }] } }) },
    ];
    const { container } = render(<RunTranscript lines={lines} />);

    const folds = Array.from(container.querySelectorAll("details"));
    const closed = folds.map((fold) => ({ open: fold.open, summary: fold.querySelector("summary")?.textContent }));
    await userEvent.click(container.querySelector("summary") as HTMLElement);

    expect({ closed, body: container.querySelector("pre")?.textContent }).toEqual({
      closed: [{ open: false, summary: "thinking…" }],
      body: "Check the tide table first",
    });
  });

  it("shows the four lines as printed once Raw is pressed", async () => {
    render(<RunTranscript lines={LINES} />);
    await userEvent.click(screen.getByRole("button", { name: "Raw" }));

    expect(within(screen.getByRole("region", { name: "Transcript" })).getAllByRole("listitem").map((entry) => entry.textContent)).toEqual(LINES.map((line) => line.text));
  });

  it("is no region of its own when it sits inside a section that is not standalone", () => {
    const { container } = render(<RunTranscript lines={LINES} standalone={false} />);

    expect({ regions: screen.queryAllByRole("region").length, rows: container.querySelectorAll("[data-transcript] li").length }).toEqual({ regions: 0, rows: 2 });
  });
});
