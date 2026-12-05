import { readdir } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { isAlive, useAgentsRig } from "./embedded-agents.fixtures.js";

const COULD_NOT_REACH = "The local agents could not reach the floor";

describe("startEmbeddedAgents", () => {
  const rig = useAgentsRig();

  const waitForWarning = () => rig.waitFor("a warning", () => rig.warnings.length > 0);

  const waitForVisit = (runId: string) => rig.waitFor("the visit", async () => (await rig.visitsOf(runId)).length === 1);

  it("warns it could not reach the floor with the fetch error and writes nothing under root when nobody listens on the floor port", async () => {
    const agents = rig.start({ floorUrl: await rig.vacantUrl() });
    await waitForWarning();
    await agents.stop();

    expect({ warnings: [...new Set(rig.warnings)], rootEntries: await readdir(rig.root) }).toEqual({ warnings: [`${COULD_NOT_REACH}: fetch failed`], rootEntries: [] });
  });

  it("warns it could not reach the floor with the fetch error at least 3 times when nobody listens on the floor port", async () => {
    const agents = rig.start({ floorUrl: await rig.vacantUrl() });

    const fetchFailed = `${COULD_NOT_REACH}: fetch failed`;

    const timesWarned = () => {
      const { warnings } = rig;

      return warnings.filter((warning) => warning === fetchFailed).length;
    };

    await rig.waitFor("the same warning 3 times", () => timesWarned() >= 3);
    await agents.stop();

    expect({ triedAgain: timesWarned() >= 3 }).toEqual({ triedAgain: true });
  });

  it("warns it could not reach the floor with the 401 refusal and writes nothing under root when the service token is wrong", async () => {
    const agents = rig.start({ serviceToken: "wrong-token" });
    await waitForWarning();
    await agents.stop();

    expect({ warnings: [...new Set(rig.warnings)], rootEntries: await readdir(rig.root) }).toEqual({
      warnings: [
        `${COULD_NOT_REACH}: the floor refused PUT /clusters/local with 401: missing or invalid bearer token`,
        `${COULD_NOT_REACH}: the floor refused POST /events/claim with 401: missing or invalid bearer token`,
      ],
      rootEntries: [],
    });
  });

  it("resolves a second stop, warns nothing and writes nothing under root when nothing was claimed", async () => {
    const agents = rig.start();
    await agents.stop();
    await agents.stop();

    expect({ warnings: rig.warnings, rootEntries: await readdir(rig.root) }).toEqual({ warnings: [], rootEntries: [] });
  });

  it("settles the run with outcome success and reports its visit success when the fake claude prints LORE_NODE_RESULT: success in root/visitId", async () => {
    rig.installFakeClaude(0);
    rig.start();
    const runId = await rig.startAgentRun();
    await rig.waitFor("the run to settle", async () => (await rig.runOf(runId)).outcome !== null);
    const [visit] = await rig.visitsOf(runId);

    expect({ runOutcome: (await rig.runOf(runId)).outcome, visitReport: visit.report, ranInVisitFolder: (await rig.pidOf(visit.id)) > 0, warnings: rig.warnings }).toEqual({
      runOutcome: "success",
      visitReport: { outcome: "success", produced: {} },
      ranInVisitFolder: true,
      warnings: [],
    });
  });

  it("leaves the lingering claude gone and its visit unreported when stop is called mid-visit", async () => {
    rig.installFakeClaude(5000);
    const agents = rig.start();
    const runId = await rig.startAgentRun();
    await waitForVisit(runId);
    const [{ id: visitId }] = await rig.visitsOf(runId);
    const pid = await rig.pidOf(visitId);
    await agents.stop();
    const [visit] = await rig.visitsOf(runId);

    expect({ isAlive: isAlive(pid), report: visit.report, runOutcome: (await rig.runOf(runId)).outcome }).toEqual({ isAlive: false, report: null, runOutcome: null });
  });
});
