// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import PermissionChoice, { type Permission } from "./PermissionChoice";

function renderChoice(value: Permission = "acceptEdits") {
  const chosen: Permission[] = [];
  render(
    <>
      <PermissionChoice value={value} onChange={(permission) => chosen.push(permission)} />
      <button type="button">Elsewhere</button>
    </>,
  );

  return chosen;
}

const aboutPermission = () => screen.getByRole("button", { name: "About Permission" });
const permissionDialog = () => screen.queryByRole("dialog", { name: "Permission" });

describe("PermissionChoice", () => {
  it("keeps the Permission help closed until About Permission is clicked", () => {
    renderChoice();

    expect({ expanded: aboutPermission().getAttribute("aria-expanded"), dialog: permissionDialog() }).toEqual({
      expanded: "false",
      dialog: null,
    });
  });

  it("closes the Permission help on Escape and returns focus to About Permission", async () => {
    renderChoice();

    await userEvent.click(aboutPermission());
    await userEvent.keyboard("{Escape}");

    expect({ dialog: permissionDialog(), focused: document.activeElement }).toEqual({
      dialog: null,
      focused: aboutPermission(),
    });
  });

  it("closes the Permission help on a click outside it", async () => {
    renderChoice();

    await userEvent.click(aboutPermission());
    await userEvent.click(screen.getByRole("button", { name: "Elsewhere" }));

    expect(permissionDialog()).toBeNull();
  });

  it("closes the Permission help when About Permission is clicked again", async () => {
    renderChoice();

    await userEvent.click(aboutPermission());
    await userEvent.click(aboutPermission());

    expect(permissionDialog()).toBeNull();
  });

  it("opens a Permission dialog naming acceptEdits with --permission-mode acceptEdits and --sandbox workspace-write, and bypass, as in the pod with --dangerously-skip-permissions", async () => {
    renderChoice();

    await userEvent.click(aboutPermission());

    const dialog = screen.getByRole("dialog", { name: "Permission" });
    const mentions = ["acceptEdits", "--permission-mode acceptEdits", "--sandbox workspace-write", "bypass, as in the pod", "--dangerously-skip-permissions", "Applies to agent stations only"];

    expect({
      expanded: aboutPermission().getAttribute("aria-expanded"),
      mentioned: mentions.map((text) => within(dialog).queryAllByText(new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))).length > 0),
    }).toEqual({ expanded: "true", mentioned: mentions.map(() => true) });
  });

  it("calls onChange with bypass when bypass, as in the pod is chosen in the Permission select", async () => {
    const chosen = renderChoice();

    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Permission" }), "bypass, as in the pod");

    expect(chosen).toEqual(["bypass"]);
  });

  it("shows acceptEdits chosen in the Permission select for value acceptEdits", () => {
    renderChoice();

    const chosen = within(screen.getByRole("combobox", { name: "Permission" })).getByRole("option", { selected: true });

    expect(chosen.textContent).toEqual("acceptEdits");
  });

  it("calls onChange with acceptEdits when acceptEdits is chosen in the Permission select of a run on bypass", async () => {
    const chosen = renderChoice("bypass");

    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Permission" }), "acceptEdits");

    expect(chosen).toEqual(["acceptEdits"]);
  });

  it("keeps the Permission help open when a key other than Escape is pressed", async () => {
    renderChoice();

    await userEvent.click(aboutPermission());
    await userEvent.keyboard("a");

    expect(permissionDialog()).not.toBeNull();
  });

  it("keeps the Permission help open when a click lands inside it", async () => {
    renderChoice();

    await userEvent.click(aboutPermission());
    await userEvent.click(within(screen.getByRole("dialog", { name: "Permission" })).getByText(/Applies to agent stations only/));

    expect(permissionDialog()).not.toBeNull();
  });
});
