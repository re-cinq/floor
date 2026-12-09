// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import FloorServerButton from "./FloorServerButton";

const NOW = Date.parse("2026-12-09T10:00:00.000Z");
const connection = { url: "http://127.0.0.1:4100", token: "secret", envPath: "/work/shop/.floor-studio/floor.env" };

const defaults: ComponentProps<typeof FloorServerButton> = {
  floorConnection: connection,
  workers: [],
  now: NOW,
  stations: ["builder"],
};

async function openDialog(props: Partial<ComponentProps<typeof FloorServerButton>> = {}) {
  const user = userEvent.setup();
  render(<FloorServerButton {...defaults} {...props} />);
  await user.click(screen.getByRole("button", { name: /^floor server/ }));

  return user;
}

describe("FloorServerButton", () => {
  it("titles the open dialog Run your own stations and states the purpose sentence", async () => {
    await openDialog();

    const dialog = screen.getByRole("dialog", { name: "Run your own stations" });

    expect({ heading: screen.getByRole("heading", { name: "Run your own stations" }).textContent, purpose: within(dialog).queryByText("Stations you write in code take their work from this Studio's floor. Start one in a terminal; it restarts on save.")?.textContent }).toEqual({ heading: "Run your own stations", purpose: "Stations you write in code take their work from this Studio's floor. Start one in a terminal; it restarts on save." });
  });

  it("shows the refusal as an alert and no start command, copy button or other-languages disclosure when floor.connection is refused", async () => {
    await openDialog({ floorConnection: "the floor is not running" });

    expect({
      alert: screen.getByRole("alert").textContent,
      command: screen.queryAllByText(/^node --env-file=/).length,
      copyCommand: screen.queryAllByRole("button", { name: "Copy the command" }).length,
      disclosure: screen.queryAllByText("For other languages or curl").length,
      exports: screen.queryAllByText(/^export FLOOR_/).length,
    }).toEqual({ alert: "the floor is not running", command: 0, copyCommand: 0, disclosure: 0, exports: 0 });
  });

  it("says this line has no service stations and shows no summary or table when stations is empty", async () => {
    await openDialog({ stations: [] });
    const dialog = within(screen.getByRole("dialog", { name: "Run your own stations" }));

    expect({
      message: dialog.queryByText("This line has no service stations. Agent and human stations need no worker.")?.textContent,
      summary: dialog.queryAllByText(/have a worker running/).length,
      tables: dialog.queryAllByRole("table").length,
    }).toEqual({ message: "This line has no service stations. Agent and human stations need no worker.", summary: 0, tables: 0 });
  });

  it("names the button no worker connected when nobody claimed", async () => {
    await openDialog();

    expect(screen.getAllByRole("button", { name: "floor server, no worker connected" }).length).toEqual(1);
  });

  it("names the button a worker is connected when builder claimed 2 s ago", async () => {
    const claim = { tag: "station:builder", lastClaimAt: new Date(NOW - 2000).toISOString() };
    await openDialog({ workers: [claim] as ComponentProps<typeof FloorServerButton>["workers"], stations: ["builder"] });

    expect(screen.getAllByRole("button", { name: "floor server, a worker is connected" }).length).toEqual(1);
  });

  it("summarises 1 of 2 have a worker running and tables builder running, last claim 2 s ago and checker waiting for your worker", async () => {
    const claim = { tag: "station:builder", lastClaimAt: new Date(NOW - 2000).toISOString() };
    await openDialog({ workers: [claim] as ComponentProps<typeof FloorServerButton>["workers"], stations: ["builder", "checker"] });
    const dialog = within(screen.getByRole("dialog", { name: "Run your own stations" }));
    const rows = dialog.queryAllByRole("row").map((row) => [...within(row).queryAllByRole("rowheader"), ...within(row).queryAllByRole("cell")].map((cell) => cell.textContent));

    expect({
      step: dialog.queryByRole("heading", { level: 3, name: "2 Your service stations" })?.textContent,
      summary: dialog.queryByText("1 of 2 have a worker running")?.textContent,
      rows: rows.filter((row) => row.length > 0),
    }).toEqual({
      step: "2 Your service stations",
      summary: "1 of 2 have a worker running",
      rows: [["builder", "running, last claim 2 s ago"], ["checker", "waiting for your worker"]],
    });
  });

  it("shows the start command for the env path with its note and copies exactly that command", async () => {
    const user = await openDialog();
    const command = "node --env-file=/work/shop/.floor-studio/floor.env --watch <your station>.js";
    const dialog = screen.getByRole("dialog", { name: "Run your own stations" });

    await user.click(screen.getByRole("button", { name: "Copy the command" }));

    expect({
      command: within(dialog).queryByText(command)?.textContent,
      note: within(dialog).queryByText("The address and token in floor.env stay the same for this folder.")?.textContent,
      clipboard: await navigator.clipboard.readText(),
    }).toEqual({ command, note: "The address and token in floor.env stay the same for this folder.", clipboard: command });
  });

  it("keeps the URL and token in a closed For other languages or curl disclosure and copies the token export line from it once opened", async () => {
    const user = await openDialog();
    const summaryText = "For other languages or curl";
    const closedDisclosure = screen.queryByText(summaryText)?.closest("details");
    const wasOpenAtStart = closedDisclosure?.open;
    const bareUrlLines = screen.queryAllByText(connection.url).length;

    await user.click(screen.getByText(summaryText));
    const disclosure = screen.getByText(summaryText).closest("details");
    const rows = within(disclosure as HTMLElement);
    await user.click(rows.getByRole("button", { name: "Copy export FLOOR_SERVICE_TOKEN" }));

    expect({
      wasOpenAtStart,
      bareUrlLines,
      isOpenAfterClick: disclosure?.open,
      urlRow: rows.queryByText(`export FLOOR_API_URL=${connection.url}`)?.textContent,
      tokenRow: rows.queryByText("export FLOOR_SERVICE_TOKEN=secret")?.textContent,
      clipboard: await navigator.clipboard.readText(),
    }).toEqual({
      wasOpenAtStart: false,
      bareUrlLines: 0,
      isOpenAfterClick: true,
      urlRow: "export FLOOR_API_URL=http://127.0.0.1:4100",
      tokenRow: "export FLOOR_SERVICE_TOKEN=secret",
      clipboard: "export FLOOR_SERVICE_TOKEN=secret",
    });
  });

  it("removes the Run your own stations dialog when it is cancelled", async () => {
    await openDialog();

    fireEvent(screen.getByRole("dialog", { name: "Run your own stations" }), new Event("cancel", { cancelable: true }));

    expect(screen.queryByRole("dialog", { name: "Run your own stations" })).toBeNull();
  });
});
