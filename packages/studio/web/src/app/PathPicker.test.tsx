// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FolderListing } from "@/socket/studio-connection";
import PathPicker from "./PathPicker";

interface Deferred {
  path: string | undefined;
  resolve: (listing: FolderListing) => void;
}

function controlledList() {
  const calls: Deferred[] = [];
  const list = (path?: string) =>
    new Promise<FolderListing>((resolve) => {
      calls.push({ path, resolve });
    });

  return { calls, list };
}

async function openRuns() {
  const { calls, list } = controlledList();
  const chosen: string[] = [];
  render(<PathPicker mode="folder" startDir="/w" list={list} onChoose={(path) => chosen.push(path)} onClose={() => undefined} />);
  await act(async () => calls[0]!.resolve({ path: "/w", parent: "/", folders: ["runs"], files: [] }));
  await userEvent.click(screen.getByRole("button", { name: "runs" }));

  return { calls, chosen };
}

describe("PathPicker", () => {
  it("shows inside-fast when the slow answer for slow arrives after the answer for fast", async () => {
    const { calls, list } = controlledList();
    render(<PathPicker mode="folder" startDir="/w" list={list} onChoose={() => undefined} onClose={() => undefined} />);
    await act(async () => calls[0]!.resolve({ path: "/w", parent: "/", folders: ["slow", "fast"], files: [] }));
    await userEvent.click(await screen.findByRole("button", { name: "slow" }));
    await userEvent.click(screen.getByRole("button", { name: "fast" }));

    await act(async () => calls[2]!.resolve({ path: "/w/fast", parent: "/w", folders: ["inside-fast"], files: [] }));
    await act(async () => calls[1]!.resolve({ path: "/w/slow", parent: "/w", folders: ["inside-slow"], files: [] }));

    const folders = within(screen.getByRole("region", { name: "Folders" })).getAllByRole("button");
    expect(folders.map((folder) => folder.textContent)).toEqual(["inside-fast"]);
  });

  it.each([
    { typed: "", listed: "alpha, Beta, notes.md and bravo.txt", shown: { folders: ["alpha", "Beta"], files: ["notes.md", "bravo.txt"] } },
    { typed: "b", listed: "Beta and bravo.txt", shown: { folders: ["Beta"], files: ["bravo.txt"] } },
  ])("lists $listed when \"$typed\" is typed after /w/", async ({ typed, shown }) => {
    const { calls, list } = controlledList();
    render(<PathPicker mode="file" startDir="/w" list={list} onChoose={() => undefined} onClose={() => undefined} />);
    await act(async () =>
      calls[0]!.resolve({ path: "/w", parent: "/", folders: ["alpha", "Beta", ".cache"], files: ["notes.md", "bravo.txt"] }),
    );

    await userEvent.type(await screen.findByRole("textbox", { name: "Path" }), `{End}${typed}`);

    const namesIn = (section: string) =>
      within(screen.getByRole("region", { name: section }))
        .getAllByRole("button")
        .map((row) => row.textContent);
    expect({ folders: namesIn("Folders"), files: namesIn("Files") }).toEqual(shown);
  });

  it.each([
    { typed: "be", path: "/w/beta/", asked: ["/w", "/w/beta"] },
    { typed: "a", path: "/w/al", asked: ["/w"] },
    { typed: "no", path: "/w/notes.md", asked: ["/w"] },
  ])("completes /w/$typed to $path on Tab, keeping focus in the path bar", async ({ typed, path, asked }) => {
    const { calls, list } = controlledList();
    render(<PathPicker mode="file" startDir="/w" list={list} onChoose={() => undefined} onClose={() => undefined} />);
    await act(async () =>
      calls[0]!.resolve({ path: "/w", parent: "/", folders: ["alpha", "albatross", "beta"], files: ["notes.md"] }),
    );
    const pathBox = await screen.findByRole("textbox", { name: "Path" });

    await userEvent.type(pathBox, `{End}${typed}{Tab}`);

    expect({
      path: (pathBox as HTMLInputElement).value,
      focused: document.activeElement === pathBox,
      asked: calls.map((call) => call.path),
    }).toEqual({ path, focused: true, asked });
  });

  it("lists /w/alpha once, showing inner, when alpha/ is typed after /w/", async () => {
    const { calls, list } = controlledList();
    render(<PathPicker mode="folder" startDir="/w" list={list} onChoose={() => undefined} onClose={() => undefined} />);
    await act(async () => calls[0]!.resolve({ path: "/w", parent: "/", folders: ["alpha", "beta"], files: [] }));

    await userEvent.type(await screen.findByRole("textbox", { name: "Path" }), "{End}alpha/");
    await act(async () => calls[1]?.resolve({ path: "/w/alpha", parent: "/w", folders: ["inner"], files: [] }));

    const folders = within(screen.getByRole("region", { name: "Folders" })).getAllByRole("button");
    expect({ asked: calls.map((call) => call.path), shown: folders.map((folder) => folder.textContent) }).toEqual({
      asked: ["/w", "/w/alpha"],
      shown: ["inner"],
    });
  });

  it.each([
    { mode: "file" as const, keys: "{End}notes.md{Enter}", label: "notes.md typed", chosen: ["/w/notes.md"], asked: ["/w"] },
    { mode: "file" as const, keys: "{End}alpha{Enter}", label: "alpha typed", chosen: [], asked: ["/w", "/w/alpha"] },
    { mode: "folder" as const, keys: "{Enter}", label: "nothing typed after /w/", chosen: ["/w"], asked: ["/w"] },
    { mode: "folder" as const, keys: "{End}alpha{Enter}", label: "alpha typed", chosen: [], asked: ["/w", "/w/alpha"] },
  ])("in $mode mode, Enter with $label chooses $chosen and lists $asked", async ({ mode, keys, chosen, asked }) => {
    const { calls, list } = controlledList();
    const chosenPaths: string[] = [];

    const onChoose = (path: string) => {
      chosenPaths.push(path);
    };

    render(<PathPicker mode={mode} startDir="/w" list={list} onChoose={onChoose} onClose={() => undefined} />);
    await act(async () => calls[0]!.resolve({ path: "/w", parent: "/", folders: ["alpha"], files: ["notes.md"] }));

    await userEvent.type(await screen.findByRole("textbox", { name: "Path" }), keys);

    expect({ chosen: chosenPaths, asked: calls.map((call) => call.path) }).toEqual({ chosen, asked });
  });

  it("disables Use this folder while /w/runs is loading", async () => {
    await openRuns();

    const useFolder = screen.getByRole<HTMLButtonElement>("button", { name: "Use this folder" });

    expect(useFolder.disabled).toEqual(true);
  });

  it("chooses nothing on Enter while /w/runs is loading", async () => {
    const { chosen } = await openRuns();

    await userEvent.type(screen.getByRole("textbox", { name: "Path" }), "{Enter}");

    expect(chosen).toEqual([]);
  });

  it("chooses /w/runs on Use this folder once its listing arrives", async () => {
    const { calls, chosen } = await openRuns();
    await act(async () => calls[1]!.resolve({ path: "/w/runs", parent: "/w", folders: [], files: [] }));

    await userEvent.click(screen.getByRole("button", { name: "Use this folder" }));

    expect(chosen).toEqual(["/w/runs"]);
  });

  it("disables Use this file for the picked notes.md while /w/runs is loading", async () => {
    const { calls, list } = controlledList();
    render(<PathPicker mode="file" startDir="/w" list={list} onChoose={() => undefined} onClose={() => undefined} />);
    await act(async () => calls[0]!.resolve({ path: "/w", parent: "/", folders: ["runs"], files: ["notes.md"] }));
    await userEvent.click(screen.getByRole("button", { name: "notes.md" }));
    await userEvent.click(screen.getByRole("button", { name: "runs" }));

    const useFile = screen.getByRole<HTMLButtonElement>("button", { name: "Use this file" });

    expect(useFile.disabled).toEqual(true);
  });
});
