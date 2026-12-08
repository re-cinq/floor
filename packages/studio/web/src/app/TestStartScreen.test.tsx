// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import TestStartScreen from "./TestStartScreen";
import { testStartControls } from "./test-start-controls.fixtures";
import type { LineView } from "@protocol";
import type { TestStartFields } from "@/socket/studio-connection";

const line: LineView = { id: "flow", file: "flow.yaml", entry: "a", exit: "a", args: {}, nodes: [], edges: [], problems: [] };

type GithubStatus = { state: "logged-in"; account: string; host: string } | { state: "logged-out" } | { state: "missing" };

function renderStartScreen(status: GithubStatus = { state: "logged-in", account: "ana", host: "github.com" }) {
  const sent: Omit<TestStartFields, "line">[] = [];
  const controls = testStartControls({
    start: (fields) => {
      sent.push(fields);

      return Promise.resolve({ run: "run-1", folder: "/w/run-1" });
    },
    githubStatus: () => Promise.resolve(status),
  });
  render(<TestStartScreen line={line} controls={controls} onStarted={() => undefined} />);

  return sent;
}

describe("TestStartScreen", () => {
  it("sends gitAndGh true when Agents may use git and gh is ticked", async () => {
    const sent = renderStartScreen();

    await userEvent.click(await screen.findByRole("checkbox", { name: "Agents may use git and gh" }));
    await userEvent.click(await screen.findByRole("button", { name: "Start" }));

    expect(sent).toMatchObject([{ workspace: "/w", permission: "acceptEdits", gitAndGh: true }]);
  });

  it.each([
    { name: "logged-in as ana on github.com", status: { state: "logged-in", account: "ana", host: "github.com" } as GithubStatus, line: "gh: logged in as ana (github.com)" },
    { name: "logged-out", status: { state: "logged-out" } as GithubStatus, line: "gh: not logged in, run gh auth login" },
    { name: "missing", status: { state: "missing" } as GithubStatus, line: "gh: not installed" },
  ])("shows $line when gh is $name", async ({ status, line: shown }) => {
    renderStartScreen(status);

    expect((await screen.findByText(shown)).textContent).toBe(shown);
  });

  it("shows no gh line and keeps the checkbox when the gh status ask is rejected", async () => {
    const controls = testStartControls({ githubStatus: () => Promise.reject(new Error("socket closed")) });
    render(<TestStartScreen line={line} controls={controls} onStarted={() => undefined} />);

    await screen.findByRole("checkbox", { name: "Agents may use git and gh" });

    expect(screen.queryByText(/^gh:/)).toBeNull();
  });

  it("warns with an alert when gh is logged out", async () => {
    renderStartScreen({ state: "logged-out" });

    expect((await screen.findByRole("alert")).textContent).toBe("gh: not logged in, run gh auth login");
  });
});
