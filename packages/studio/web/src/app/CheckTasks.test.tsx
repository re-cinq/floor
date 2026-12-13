// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { StudioConnection } from "@/socket/studio-connection";
import CheckTasks from "./CheckTasks";

function renderWith(checkExperimentTasks: StudioConnection["checkExperimentTasks"]) {
  render(<CheckTasks studio={Object.assign(new StudioConnection({ socket: "ws://unused", token: "unused" }), { checkExperimentTasks })} experimentId="alpha" />);

  return userEvent.click(screen.getByRole("button", { name: "Check tasks" }));
}

describe("CheckTasks", () => {
  it("says every task is fine when t-1 is red at the start", async () => {
    await renderWith(() => Promise.resolve([{ task: "t-1", red: true, tail: "" }]));

    expect(await screen.findByText("Every task's acceptance tests fail at the start, as they must")).toBeTruthy();
  });

  it("says no task has acceptance tests when there is nothing to check", async () => {
    await renderWith(() => Promise.resolve([]));

    expect(await screen.findByText("No task has acceptance tests")).toBeTruthy();
  });

  it("says why when the check is refused, and can be asked again", async () => {
    await renderWith(() => Promise.reject(new Error("setup failed: npm ci")));

    expect({ alert: (await screen.findByRole("alert")).textContent, disabled: screen.getByRole<HTMLButtonElement>("button", { name: "Check tasks" }).disabled }).toEqual({ alert: "setup failed: npm ci", disabled: false });
  });

  it("cannot be asked twice while the tests run", async () => {
    await renderWith(() => new Promise(() => undefined));

    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Checking tasks" }).disabled).toBe(true);
  });
});
