// @vitest-environment jsdom
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  CLUSTER_FLOOR_NAME,
  FLOOR_TOKEN_ENV,
  claimNextVisit,
  clusterCollectionFiles,
  reportVisit,
  startMemoryClusterFloor,
  writeClusterExperiment,
  writeFloorsConfig,
} from "../../../src/backend/experiment-run-cell-cluster.fixtures.js";
import { collectionOnDisk } from "../../../src/backend/studio.fixtures.js";
import { closeStudios, openPage } from "./app-page.fixtures";

const scratches: string[] = [];
const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  vi.unstubAllEnvs();
  await closeStudios();
  await Promise.all(cleanups.splice(0).map((stop) => stop()));
  for (const folder of scratches.splice(0)) rmSync(folder, { recursive: true, force: true });
});

describe("Runs on cluster Plan tab acceptance", () => {
  it("enables the Plan tab Start and cell Run buttons for a cluster experiment and runs a cell when clicked", async () => {
    const floorRig = await startMemoryClusterFloor(cleanups);

    writeFloorsConfig(scratches, [{ name: CLUSTER_FLOOR_NAME, url: floorRig.url, token_env: FLOOR_TOKEN_ENV }]);
    const collection = clusterCollectionFiles();
    const dir = collectionOnDisk(collection);

    scratches.push(dir);
    writeClusterExperiment(dir, { arms: [{ model: "claude-haiku-5-5" }] });
    const fakeBin = mkdtempSync(join(tmpdir(), "floor-studio-cluster-bin-"));

    scratches.push(fakeBin);
    mkdirSync(fakeBin, { recursive: true });
    vi.stubEnv("PATH", fakeBin);

    await openPage(collection, { dir, runEnv: { PATH: fakeBin }, floor: null });
    await userEvent.click(await screen.findByText("alpha"));
    await userEvent.click(screen.getByRole("tab", { name: /^plan$/i }));

    const planPanel = await screen.findByRole("tabpanel", { name: /^plan$/i });
    const startButton = (await within(planPanel).findByRole("button", { name: /^start$/i })) as HTMLButtonElement;
    const cellRunButton = within(planPanel).getByRole("button", { name: /^run$/i }) as HTMLButtonElement;

    if (startButton.disabled || cellRunButton.disabled) {
      throw new Error(`Plan buttons disabled on cluster: startDisabled=${startButton.disabled}, cellRunDisabled=${cellRunButton.disabled}`);
    }

    await userEvent.click(cellRunButton);
    const claimed = await claimNextVisit(floorRig.client);

    await reportVisit(floorRig.client, claimed, { outcome: "success" });

    expect(Boolean(await within(planPanel).findByText(/done:\s*success/i))).toBe(true);
  });
});
