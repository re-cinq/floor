// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import TestRunPicker from "./TestRunPicker";

function listing(run: string, folder: string, startedAt: Date, ending?: { outcome: "finished" }) {
  return {
    run,
    line: "review-loop",
    folder,
    status: ending ? ("settled" as const) : ("running" as const),
    startedAt: startedAt.toISOString(),
    ending,
  };
}

const shortTime = (date: Date) => date.toLocaleTimeString([], { timeStyle: "short" });

describe("TestRunPicker", () => {
  it("lists only New run and starts a run on Start when there are no runs", async () => {
    const onStart = vi.fn();

    render(<TestRunPicker runs={[]} onStart={onStart} onOpen={() => undefined} />);

    const picker = screen.getByRole("combobox", { name: "Runs" });
    const button = screen.getByRole("button", { name: "Start" });
    await userEvent.click(button);

    expect({
      options: Array.from(picker.querySelectorAll("option")).map((option) => option.textContent),
      starts: onStart.mock.calls,
    }).toEqual({ options: ["New run"], starts: [[]] });
  });

  it("relabels Start to Open and opens the run when a past run is chosen", async () => {
    const onOpen = vi.fn();
    const pastRun = listing("4f1c9a52-7d3e-4b8a-9c61-2e5f0a7b3d18", "/tmp/ws/review-loop-20261203-140211", new Date(2026, 11, 3, 14, 2), { outcome: "finished" });

    render(<TestRunPicker runs={[pastRun]} onStart={() => undefined} onOpen={onOpen} />);

    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Runs" }), pastRun.run);
    const button = screen.getByRole("button", { name: "Open" });
    await userEvent.click(button);

    expect({ button: button.textContent, opened: onOpen.mock.calls }).toEqual({ button: "Open", opened: [[pastRun.run]] });
  });

  it("falls back to New run and Start when the chosen past run leaves the list", async () => {
    const onStart = vi.fn();
    const onOpen = vi.fn();
    const pastRun = listing("4f1c9a52-7d3e-4b8a-9c61-2e5f0a7b3d18", "/tmp/ws/review-loop-20261203-140211", new Date(2026, 11, 3, 14, 2), { outcome: "finished" });
    const { rerender } = render(<TestRunPicker runs={[pastRun]} onStart={onStart} onOpen={onOpen} />);
    const picker = screen.getByRole("combobox", { name: "Runs" });
    await userEvent.selectOptions(picker, pastRun.run);

    rerender(<TestRunPicker runs={[]} onStart={onStart} onOpen={onOpen} />);
    const button = screen.getByRole("button");
    await userEvent.click(button);

    expect({
      chosen: Array.from((picker as HTMLSelectElement).selectedOptions).map((option) => option.textContent),
      button: button.textContent,
      opened: onOpen.mock.calls,
      starts: onStart.mock.calls,
    }).toEqual({ chosen: ["New run"], button: "Start", opened: [], starts: [[]] });
  });

  it("lists runs from today, yesterday and an older day newest first as time · outcome or status · folder name", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 3, 16, 0));
    const older = new Date(2026, 10, 20, 10, 0);
    const earlyToday = new Date(2026, 11, 3, 9, 5);
    const yesterday = new Date(2026, 11, 2, 18, 30);
    const lateToday = new Date(2026, 11, 3, 14, 20);

    render(
      <TestRunPicker
        runs={[
          listing("run-older", "/tmp/ws/older-run", older, { outcome: "finished" }),
          listing("run-early", "/tmp/ws/early-run", earlyToday),
          listing("run-yesterday", "/tmp/ws/yesterday-run", yesterday, { outcome: "finished" }),
          listing("run-late", "/tmp/ws/late-run", lateToday, { outcome: "finished" }),
        ]}
        onStart={() => undefined}
        onOpen={() => undefined}
      />,
    );
    vi.useRealTimers();

    const picker = screen.getByRole("combobox", { name: "Runs" });
    const groups = Array.from(picker.querySelectorAll("optgroup")).map((group) => ({
      group: group.label,
      options: Array.from(group.querySelectorAll("option")).map((option) => option.textContent),
    }));

    expect(groups).toEqual([
      { group: "Today", options: [`${shortTime(lateToday)} · finished · late-run`, `${shortTime(earlyToday)} · running · early-run`] },
      { group: "Yesterday", options: [`${shortTime(yesterday)} · finished · yesterday-run`] },
      { group: older.toLocaleDateString([], { dateStyle: "medium" }), options: [`${shortTime(older)} · finished · older-run`] },
    ]);
  });
});
