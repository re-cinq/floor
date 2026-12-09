// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { join } from "node:path";
import { SERVICE_LINE_COLLECTION } from "../../../src/backend/test-run.fixtures";
import { closeStudios, openPage } from "./app-page.fixtures";
import { startSocketRelay, untilRelayed } from "./socket-relay.fixtures";

afterEach(closeStudios);

const FLOOR = { url: "http://127.0.0.1:4100", token: "tok-abc" };

async function openFloorServerDialog() {
  await userEvent.click(await screen.findByRole("button", { name: /^floor server/ }));

  return screen.findByRole("dialog", { name: "Floor server" });
}

describe("App sidebar floor server button on the embedded floor", () => {
  it("shows the FLOOR_API_URL export, the floor.env path of the collection and the station builder", async () => {
    const { dir } = await openPage([...SERVICE_LINE_COLLECTION]);

    const dialog = await openFloorServerDialog();

    expect({
      url: (await screen.findByText(/export FLOOR_API_URL=/)).textContent,
      envPath: dialog.textContent.includes(join(dir, ".floor-studio", "floor.env")),
      builder: dialog.textContent.includes("builder"),
    }).toEqual({ url: expect.stringMatching(/^export FLOOR_API_URL=http:\/\/127\.0\.0\.1:\d+$/), envPath: true, builder: true });
  });
});

describe("App sidebar floor server button on a served floor of url http://127.0.0.1:4100 and token tok-abc", () => {
  it("shows the exports of FLOOR_API_URL http://127.0.0.1:4100 and FLOOR_SERVICE_TOKEN tok-abc", async () => {
    await openPage([...SERVICE_LINE_COLLECTION], { floor: FLOOR });

    const dialog = await openFloorServerDialog();
    const lines = await Promise.all([within(dialog).findByText(/export FLOOR_API_URL=/), within(dialog).findByText(/export FLOOR_SERVICE_TOKEN=/)]);

    expect(lines.map((line) => line.textContent)).toEqual(["export FLOOR_API_URL=http://127.0.0.1:4100", "export FLOOR_SERVICE_TOKEN=tok-abc"]);
  });
});

describe("App sidebar floor server button when no floor is served", () => {
  it("shows the reason the test floor is not running as an alert", async () => {
    await openPage([...SERVICE_LINE_COLLECTION], { floor: null });

    const dialog = await openFloorServerDialog();

    expect((await within(dialog).findByRole("alert")).textContent).toBe("the test floor is not running");
  });
});

describe("App sidebar floor server button when the floor is served after the refusal and the socket reconnected", () => {
  it("shows the exports of FLOOR_API_URL http://127.0.0.1:4100 and FLOOR_SERVICE_TOKEN tok-abc and no alert", async () => {
    const relay = await startSocketRelay();

    try {
      const { studio } = await openPage([...SERVICE_LINE_COLLECTION], { floor: null, socketOf: relay.through });
      const dialog = await openFloorServerDialog();
      await within(dialog).findByText("the test floor is not running");

      await studio.serveFloor({ ...FLOOR, onWarning: () => undefined });
      relay.cut();
      relay.mend();
      await untilRelayed(relay, 2);

      const lines = await Promise.all([within(dialog).findByText(/export FLOOR_API_URL=/), within(dialog).findByText(/export FLOOR_SERVICE_TOKEN=/)]);

      expect({ exports: lines.map((line) => line.textContent), alerts: within(dialog).queryAllByRole("alert").length }).toEqual({
        exports: ["export FLOOR_API_URL=http://127.0.0.1:4100", "export FLOOR_SERVICE_TOKEN=tok-abc"],
        alerts: 0,
      });
    } finally {
      await relay.close();
    }
  }, 20_000);
});
