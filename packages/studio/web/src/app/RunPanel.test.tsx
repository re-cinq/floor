// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import RunPanel, { type RunFields } from "./RunPanel";
import { nodeView } from "./inspector.fixtures";

describe("RunPanel", () => {
  it("leaves the Model placeholder empty when the node has no agent model and omits effort after returning Effort to Default", async () => {
    const previewed: RunFields[] = [];

    const onPreview = async (fields: RunFields) => {
      previewed.push(fields);

      return { prompt: "", command: ["claude"], copies: [], links: [], blockers: [], env: {} };
    };

    render(<RunPanel node={nodeView({ id: "work", station: "work", kind: "agent" })} onPreview={onPreview} />);

    const modelInput = screen.getByRole<HTMLInputElement>("textbox", { name: "Model" });
    const effortSelect = screen.getByRole<HTMLSelectElement>("combobox", { name: "Effort" });

    await userEvent.selectOptions(effortSelect, "medium");
    await userEvent.selectOptions(effortSelect, "Default");
    await userEvent.type(screen.getByRole("textbox", { name: "Folder" }), "/tmp/run-2");
    await userEvent.click(screen.getByRole("button", { name: "Preview" }));

    expect({ placeholder: modelInput.placeholder, fields: previewed[0] }).toEqual({
      placeholder: "",
      fields: { fixture: {}, folder: "/tmp/run-2", permission: "acceptEdits" },
    });
  });
});
