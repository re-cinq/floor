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
  it("lists → Read: /tmp/run-1/tests.json ← 12 lines and The tests add host keys. after the session row, for a run that read and spoke", () => {
    render(<RunTranscript lines={LINES} />);

    expect(within(screen.getByRole("region", { name: "Transcript" })).getAllByRole("listitem").map((entry) => entry.querySelector("summary")?.textContent ?? entry.textContent)).toEqual(["session", "→ Read: /tmp/run-1/tests.json ← 12 lines", "The tests add host keys."]);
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

  describe("following the newest row in the scrolling tab panel", () => {
    const NEW_LINE = { stream: "stdout" as const, text: JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "Now the tide chart." }] } }) };

    function renderInPanel(scroll: { scrollTop: number; scrollHeight: number; clientHeight: number }) {
      const panel = document.createElement("div");
      panel.setAttribute("role", "tabpanel");
      Object.defineProperties(panel, {
        scrollTop: { value: scroll.scrollTop, writable: true },
        scrollHeight: { value: scroll.scrollHeight, writable: true },
        clientHeight: { value: scroll.clientHeight },
      });
      document.body.append(panel);
      const view = render(<RunTranscript lines={LINES} standalone={false} />, { container: panel.appendChild(document.createElement("div")) });

      return { panel, grow: (newScrollHeight: number) => {
        (panel as { scrollHeight: number }).scrollHeight = newScrollHeight;
        view.rerender(<RunTranscript lines={[...LINES, NEW_LINE]} standalone={false} />);
      } };
    }

    it("scrolls to the new bottom 1100 when a row arrives while the reader sits at the bottom of 1000", () => {
      const { panel, grow } = renderInPanel({ scrollTop: 600, scrollHeight: 1000, clientHeight: 400 });

      grow(1100);

      expect(panel.scrollTop).toBe(1100);
    });

    it("stays at scrollTop 100 when a row arrives while the reader has scrolled up from the bottom of 1000", () => {
      const { panel, grow } = renderInPanel({ scrollTop: 100, scrollHeight: 1000, clientHeight: 400 });

      grow(1100);

      expect(panel.scrollTop).toBe(100);
    });

    it("stays at scrollTop 100 when a row arrives after the reader at the bottom of 1000 scrolled up", () => {
      const { panel, grow } = renderInPanel({ scrollTop: 600, scrollHeight: 1000, clientHeight: 400 });
      panel.scrollTop = 100;
      panel.dispatchEvent(new Event("scroll"));

      grow(1100);

      expect(panel.scrollTop).toBe(100);
    });
  });

  it("is no region of its own when it sits inside a section that is not standalone", () => {
    const { container } = render(<RunTranscript lines={LINES} standalone={false} />);

    expect({ regions: screen.queryAllByRole("region").length, rows: container.querySelectorAll("[data-transcript] li").length }).toEqual({ regions: 0, rows: 3 });
  });

  it("opens the Write call on notes.md to its input, path and content, before its result", async () => {
    const lines = [
      { stream: "stdout" as const, text: JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id: "w1", name: "Write", input: { file_path: "notes.md", content: "High at 06:12." } }] } }) },
      { stream: "stdout" as const, text: JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "w1", content: "File created successfully at: notes.md" }] } }) },
    ];
    const { container } = render(<RunTranscript lines={lines} />);

    await userEvent.click(container.querySelector("summary") as HTMLElement);

    expect({
      labels: Array.from(container.querySelectorAll("details [data-part]")).map((part) => part.getAttribute("data-part")),
      bodies: Array.from(container.querySelectorAll("details pre")).map((body) => body.textContent),
    }).toEqual({ labels: ["input", "result"], bodies: ["notes.md\n\nHigh at 06:12.", "File created successfully at: notes.md"] });
  });

  it("folds the Write call on notes.md still waiting for its answer into a closed details summarised → Write: notes.md …, opening to its input only", async () => {
    const lines = [
      { stream: "stdout" as const, text: JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id: "w1", name: "Write", input: { file_path: "notes.md", content: "High at 06:12." } }] } }) },
    ];
    const { container } = render(<RunTranscript lines={lines} />);

    const folds = Array.from(container.querySelectorAll("details"));
    const closed = folds.map((fold) => ({ open: fold.open, summary: fold.querySelector("summary")?.textContent }));
    await userEvent.click(container.querySelector("summary") as HTMLElement);

    expect({
      closed,
      labels: Array.from(container.querySelectorAll("details [data-part]")).map((part) => part.getAttribute("data-part")),
      bodies: Array.from(container.querySelectorAll("details pre")).map((body) => body.textContent),
    }).toEqual({
      closed: [{ open: false, summary: "→ Write: notes.md …" }],
      labels: ["input"],
      bodies: ["notes.md\n\nHigh at 06:12."],
    });
  });

  it.each([
    { kind: "system", text: "session", event: { type: "system", subtype: "init" } },
    { kind: "event", text: "rate_limit_event", event: { type: "rate_limit_event" } },
  ])("shows the $kind row as $text and opens to its JSON", async ({ kind, text, event }) => {
    const { container } = render(<RunTranscript lines={[{ stream: "stdout", text: JSON.stringify(event) }]} />);

    const row = container.querySelector(`li[data-kind="${kind}"]`) as HTMLElement;
    await userEvent.click(row.querySelector("summary") as HTMLElement);

    expect({ summary: row.querySelector("summary")?.textContent, json: row.querySelector("pre")?.textContent }).toEqual({ summary: text, json: JSON.stringify(event, null, 2) });
  });

  it("marks the user row saying Check the tide table as the user's", () => {
    const lines = [{ stream: "stdout" as const, text: JSON.stringify({ type: "user", message: { content: [{ type: "text", text: "Check the tide table" }] } }) }];
    const { container } = render(<RunTranscript lines={lines} />);

    expect(Array.from(container.querySelectorAll('li[data-kind="user"]')).map((row) => row.textContent)).toEqual(["Check the tide table"]);
  });
});
