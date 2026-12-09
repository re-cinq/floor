// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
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
  it("shows the refusal as an alert and no export lines when floor.connection is refused", async () => {
    await openDialog({ floorConnection: "the test floor is not running" });

    expect({ alert: screen.getByRole("alert").textContent, exports: screen.queryAllByText(/^export FLOOR_/).length }).toEqual({ alert: "the test floor is not running", exports: 0 });
  });

  it("names the button no worker connected and lists builder as no worker yet when nobody claimed", async () => {
    await openDialog();

    expect({ button: screen.getAllByRole("button", { name: "floor server, no worker connected" }).length, station: screen.getAllByText("station:builder: no worker yet").length }).toEqual({ button: 1, station: 1 });
  });

  it("names the button a worker is connected and lists builder connected, last claim 2s ago for a 2 s old claim", async () => {
    const claim = { tag: "station:builder", lastClaimAt: new Date(NOW - 2000).toISOString() };
    await openDialog({ workers: [claim] as ComponentProps<typeof FloorServerButton>["workers"] });

    expect({ button: screen.getAllByRole("button", { name: "floor server, a worker is connected" }).length, station: screen.getAllByText("station:builder: connected, last claim 2s ago").length }).toEqual({ button: 1, station: 1 });
  });

  it("shows the url, both export lines and the floor.env hint", async () => {
    await openDialog();

    const dialog = screen.getByRole("dialog");

    expect(Array.from(dialog.querySelectorAll("p, code"), (element) => element.textContent)).toEqual([
      "http://127.0.0.1:4100",
      "export FLOOR_API_URL=http://127.0.0.1:4100",
      "export FLOOR_SERVICE_TOKEN=secret",
      "node --env-file=/work/shop/.floor-studio/floor.env --watch <your station>.js",
    ]);
  });

  it("copies the token export line when Copy is clicked on it", async () => {
    const user = await openDialog();

    await user.click(screen.getByRole("button", { name: "Copy export FLOOR_SERVICE_TOKEN" }));

    expect(await navigator.clipboard.readText()).toBe("export FLOOR_SERVICE_TOKEN=secret");
  });

  it("removes the Floor server dialog when it is cancelled", async () => {
    await openDialog();

    fireEvent(screen.getByRole("dialog", { name: "Floor server" }), new Event("cancel", { cancelable: true }));

    expect(screen.queryByRole("dialog", { name: "Floor server" })).toBeNull();
  });
});
