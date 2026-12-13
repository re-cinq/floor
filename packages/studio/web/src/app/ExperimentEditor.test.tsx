// @vitest-environment jsdom
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ModelRow, ModelsListing } from "@protocol";
import { describe, expect, it } from "vitest";
import { collectionView } from "../../../src/backend/collection-view";
import { StudioConnection } from "@/socket/studio-connection";
import ExperimentTabs from "./ExperimentTabs";
import { EXPERIMENTS_COLLECTION } from "./experiments-acceptance.fixtures";

function studioWithPendingRead() {
  let settleRead: (experiment: Record<string, unknown>) => void = () => undefined;
  const pendingRead = new Promise<{ experiment: Record<string, unknown> }>((resolve) => {
    settleRead = (experiment) => resolve({ experiment });
  });
  const studio = new StudioConnection({ socket: "ws://unused", token: "unused" });

  studio.readExperiment = () => pendingRead;
  studio.validateExperiment = () => Promise.resolve({ problems: [] });

  return { studio, settleRead };
}

const FOUND_CLIS: ModelsListing["clis"] = [
  { name: "claude", found: true },
  { name: "codex", found: true },
  { name: "gemini", found: false },
];

function row(model: string, vendor: ModelRow["vendor"], extra: Partial<ModelRow> = {}): ModelRow {
  return { model, vendor, sources: ["cli"], efforts: ["low", "medium", "high"], ...extra };
}

async function renderEditor(experiment: Record<string, unknown>, listing: () => Promise<ModelsListing>) {
  const studio = new StudioConnection({ socket: "ws://unused", token: "unused" });
  const collection = collectionView(EXPERIMENTS_COLLECTION, { hostKeys: [], groups: [] });

  studio.readExperiment = () => Promise.resolve({ experiment });
  studio.validateExperiment = () => Promise.resolve({ problems: [] });
  studio.saveExperiment = () => Promise.resolve({ saved: "alpha" });
  studio.listModels = listing;
  await act(async () => {
    render(<ExperimentTabs studio={studio} collection={collection} experimentId="alpha" />);
  });
}

const savedExperiment = { line: "review-loop", station: "draft" };

async function addModel(name: string) {
  await userEvent.type(screen.getByLabelText("Add a model"), name);
  await userEvent.click(screen.getByRole("button", { name: "Add" }));
}

describe("ExperimentEditor", () => {
  it("shows no combobox until the read answers, then Line review-loop and Station draft", async () => {
    const { studio, settleRead } = studioWithPendingRead();
    const collection = collectionView(EXPERIMENTS_COLLECTION, { hostKeys: [], groups: [] });

    render(<ExperimentTabs studio={studio} collection={collection} experimentId="alpha" />);
    const beforeRead = screen.queryAllByRole("combobox").length;
    await act(async () => settleRead({ line: "review-loop", station: "draft" }));

    expect({
      beforeRead,
      afterRead: screen.getAllByRole("combobox").map((select) => (select as HTMLSelectElement).value),
    }).toEqual({ beforeRead: 0, afterRead: ["review-loop", "draft", "local"] });
  });

  it("puts a hand-added gpt-added in the codex group with efforts Default, low, medium, high", async () => {
    await renderEditor(savedExperiment, () => Promise.resolve({ clis: FOUND_CLIS, models: [row("claude-listed", "claude")] }));

    await addModel("gpt-added");
    const codexGroup = screen.getByRole("group", { name: "codex" });
    const effort = within(codexGroup).getByRole("combobox", { name: "Effort of gpt-added" });

    expect({
      isTicked: (within(codexGroup).getByRole("checkbox", { name: /gpt-added/ }) as HTMLInputElement).checked,
      efforts: within(effort).getAllByRole("option").map((option) => option.textContent),
    }).toEqual({ isTicked: true, efforts: ["Default", "low", "medium", "high"] });
  });

  it("shows gemini is not on the PATH for a hand-added gemini-added when gemini is not found", async () => {
    await renderEditor(savedExperiment, () => Promise.resolve({ clis: FOUND_CLIS, models: [row("claude-listed", "claude")] }));

    await addModel("gemini-added");

    expect(screen.getByText("gemini is not on the PATH")).toBeTruthy();
  });

  it("unticks a saved arm whose row is unavailable, then disables it", async () => {
    const unavailable = row("gemini-saved", "gemini", { unavailable: "gemini is not on the PATH", efforts: [] });
    await renderEditor({ ...savedExperiment, arms: [{ model: "gemini-saved" }] }, () => Promise.resolve({ clis: FOUND_CLIS, models: [unavailable] }));
    const box = screen.getByRole("checkbox", { name: /gemini-saved/ }) as HTMLInputElement;
    const whileTicked = { isTicked: box.checked, isDisabled: box.disabled };

    await userEvent.click(box);

    expect({ whileTicked, afterUntick: { isTicked: box.checked, isDisabled: box.disabled } }).toEqual({
      whileTicked: { isTicked: true, isDisabled: false },
      afterUntick: { isTicked: false, isDisabled: true },
    });
  });

  it("groups the Models checkboxes by vendor, each group holding only its own models", async () => {
    const models = [row("claude-a", "claude"), row("gpt-b", "codex"), row("claude-c", "claude")];
    await renderEditor(savedExperiment, () => Promise.resolve({ clis: FOUND_CLIS, models }));
    const picker = screen.getByRole("group", { name: "Models" });

    const namesIn = (vendor: string) => {
      const boxes = within(within(picker).getByRole("group", { name: vendor })).getAllByRole("checkbox") as HTMLInputElement[];

      return boxes.map(({ labels }) => labels?.[0]?.textContent);
    };

    expect({ claude: namesIn("claude"), codex: namesIn("codex") }).toEqual({
      claude: ["claude-a", "claude-c"],
      codex: ["gpt-b"],
    });
  });

  it("keeps Station draft-gone when the line has no such station", async () => {
    await renderEditor({ line: "review-loop", station: "draft-gone" }, () => Promise.resolve({ clis: FOUND_CLIS, models: [] }));

    expect((screen.getByRole("combobox", { name: "Station" }) as HTMLSelectElement).value).toBe("draft-gone");
  });

  it("shows the saved arms ticked and the refusal reason when listModels is refused", async () => {
    await renderEditor({ ...savedExperiment, arms: [{ model: "claude-saved" }] }, () => Promise.reject(new Error("models refused")));

    expect({
      armIsTicked: (screen.getByRole("checkbox", { name: /claude-saved/ }) as HTMLInputElement).checked,
      alert: screen.getByRole("alert").textContent,
    }).toEqual({ armIsTicked: true, alert: "models refused" });
  });

  it("reads 1 task × 1 model × 1 replicate = 1 cell for one of each", async () => {
    await renderEditor({ ...savedExperiment, tasks: [{ id: "t1" }], replicates: 1, arms: [{ model: "claude-a" }] }, () => Promise.resolve({ clis: FOUND_CLIS, models: [row("claude-a", "claude")] }));

    expect(screen.getByText(/replicate = /).textContent).toBe("1 task × 1 model × 1 replicate = 1 cell");
  });
});
