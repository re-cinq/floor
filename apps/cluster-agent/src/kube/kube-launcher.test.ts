import { describe, expect, it } from "vitest";
import { fakeResources, fakeSecrets } from "../claim-loop.fixtures.js";
import type { ListedAgent } from "../domain/recipe-sweep.js";
import { authorizationHeader, KubeLauncher, tokenSecretKey } from "./kube-launcher.js";

const VISIT = "0b0e7a32-5c55-4e2e-9a64-0f4e6f1d2c3b";

function launcherListing(agents: ListedAgent[], readKeys?: (secretName: string) => Promise<Record<string, string>>): KubeLauncher {
  return new KubeLauncher({ resources: fakeResources({ agents: () => Promise.resolve(agents) }), secrets: fakeSecrets(), secretName: "agent-secrets", readKeys });
}

function listed(given: Partial<ListedAgent> = {}): ListedAgent {
  return { name: `floor-${VISIT}`, phase: "Succeeded", createdAt: "2026-11-28T11:00:00Z", ...given };
}

describe("KubeLauncher.ended", () => {
  it("lists none for a finished Agent that is not a visit's, such as one a person started from a recipe", async () => {
    const ended = await launcherListing([listed({ name: "floor-aaaaaaaaaaaa" })]).ended();

    expect(ended).toEqual([]);
  });

  it("lists none for a Running Agent", async () => {
    const ended = await launcherListing([listed({ phase: "Running" })]).ended();

    expect(ended).toEqual([]);
  });

  it("lists a Succeeded visit Agent by its visit id, phase and completion time", async () => {
    const ended = await launcherListing([listed({ completedAt: "2026-11-28T11:30:00Z" })]).ended();

    expect(ended).toMatchObject([{ visitId: VISIT, phase: "Succeeded", completedAt: "2026-11-28T11:30:00Z" }]);
  });

  it("reads token tok from the secret key of a finished visit Agent", async () => {
    const readKeys = () => Promise.resolve({ [tokenSecretKey(VISIT)]: authorizationHeader("tok") });
    const ended = await launcherListing([listed()], readKeys).ended();

    expect(await Promise.all(ended.map((agent) => agent.token()))).toEqual(["tok"]);
  });
});
