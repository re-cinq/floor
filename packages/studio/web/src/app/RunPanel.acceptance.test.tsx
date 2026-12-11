// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import RunPanel, { type RunControls, type RunFields } from "./RunPanel";
import { nodeView } from "./inspector.fixtures";

const WORK_NODE = nodeView({
  id: "work",
  station: "work",
  kind: "agent",
  outcomes: ["success"],
  agent: { name: "worker", file: "agents/worker.md", version: null, prompt: null, settings: { model: "claude-sonnet-5-5" } },
});

function recordingControls() {
  const previewCalls: RunFields[] = [];
  const startCalls: RunFields[] = [];

  const onPreview = async (fields: RunFields) => {
    previewCalls.push(fields);

    return { prompt: "Work.", command: ["claude"], copies: [], links: [], blockers: [], env: {} };
  };

  const runs: RunControls = {
    start: async (fields) => {
      startCalls.push(fields);

      return { run: "run-1" };
    },
    cancel: async () => undefined,
    follow: () => () => undefined,
    read: async () => ({ lines: [] }),
  };

  return { previewCalls, startCalls, onPreview, runs };
}

describe("RunPanel model and effort fields", () => {
  it("shows an empty Model field with the agent model as placeholder and Effort options defaulting to Default", async () => {
    const { previewCalls, onPreview, runs } = recordingControls();

    render(<RunPanel node={WORK_NODE} onPreview={onPreview} runs={runs} />);

    const modelField = screen.getByRole<HTMLInputElement>("textbox", { name: "Model" });
    const effortSelect = screen.getByRole<HTMLSelectElement>("combobox", { name: "Effort" });
    const effortOptions = Array.from(effortSelect.options).map((option) => option.textContent);

    await userEvent.type(screen.getByRole("textbox", { name: "Folder" }), "/tmp/run-1");
    await userEvent.click(screen.getByRole("button", { name: "Preview" }));

    const firstPreview = previewCalls.at(0);

    expect({
      modelValue: modelField.value,
      modelPlaceholder: modelField.placeholder,
      effortValue: effortSelect.value,
      effortOptions,
      hasModelKey: firstPreview !== undefined && "model" in firstPreview && firstPreview.model !== undefined,
      hasEffortKey: firstPreview !== undefined && "effort" in firstPreview && firstPreview.effort !== undefined,
    }).toEqual({
      modelValue: "",
      modelPlaceholder: "claude-sonnet-5-5",
      effortValue: "Default",
      effortOptions: ["Default", "low", "medium", "high"],
      hasModelKey: false,
      hasEffortKey: false,
    });
  });

  it("sends model and effort on run.preview and run.start when filled in the Run tab", async () => {
    const { previewCalls, startCalls, onPreview, runs } = recordingControls();

    render(<RunPanel node={WORK_NODE} onPreview={onPreview} runs={runs} />);

    await userEvent.type(screen.getByRole("textbox", { name: "Model" }), "claude-haiku-5-5");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Effort" }), "high");
    await userEvent.type(screen.getByRole("textbox", { name: "Folder" }), "/tmp/run-1");
    await userEvent.click(screen.getByRole("button", { name: "Preview" }));
    await userEvent.click(screen.getByRole("button", { name: "Run" }));

    expect({ preview: previewCalls[0], start: startCalls[0] }).toEqual({
      preview: { fixture: {}, folder: "/tmp/run-1", permission: "acceptEdits", model: "claude-haiku-5-5", effort: "high" },
      start: { fixture: {}, folder: "/tmp/run-1", permission: "acceptEdits", model: "claude-haiku-5-5", effort: "high" },
    });
  });
});
