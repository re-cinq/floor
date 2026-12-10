import { realpathSync, symlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createFloorClient, serviceToken } from "@re-cinq/floor-client";
import { visitsOf } from "./embedded-floor.fixtures.js";
import { gitLineCollection, NOTHING_HELD, useFloorRig } from "./floor-run-start.fixtures.js";
import { startFloorRun } from "./floor-run-start.js";

describe("startFloorRun with git arguments", () => {
  const rig = useFloorRig();

  afterEach(() => vi.unstubAllEnvs());

  const startFlow = (argNames: readonly string[], entered: Record<string, string>) =>
    startFloorRun(rig.access, { collectionDir: rig.collectionOf(gitLineCollection(argNames)), lineId: "flow", entered, hostKeys: [] });

  const floorClient = () => createFloorClient({ url: rig.access.url, token: serviceToken(rig.access.token) });

  const startedHolding = async (argNames: readonly string[], entered: Record<string, string>) => {
    const { run, checkouts } = await startFlow(argNames, entered);
    const held = await floorClient().runs.get(run.id);

    return { repo: held?.run.repo, startItems: held?.run.startItems, checkouts };
  };

  const briefNeedsOfStarted = async (argNames: readonly string[], entered: Record<string, string>) => {
    const { run, checkouts } = await startFlow(argNames, entered);
    await vi.waitFor(async () => expect(await visitsOf(rig.floor, run.id)).toHaveLength(1));
    const [visit] = await visitsOf(rig.floor, run.id);
    const outcome = await floorClient().stationRuns.brief(visit.id);
    const needs = outcome.kind === "brief" ? outcome.brief.needs : [];

    return { needs: needs.map(({ name, kind, repoUrl }: { name: string; kind: string; repoUrl?: string }) => ({ name, kind, repoUrl })), checkouts };
  };

  it("refuses the missing folder and holds nothing when the git argument app names a folder that is not on disk", async () => {
    const missing = join(rig.checkoutNamed("app"), "missing");

    expect(await rig.refusedWith(startFlow(["app"], { app: missing }))).toEqual({ refusal: `${missing} is not a folder on disk`, held: NOTHING_HELD });
  });

  it("refuses the file and holds nothing when the git argument app names a file", async () => {
    const file = rig.fileWith("not a folder");

    expect(await rig.refusedWith(startFlow(["app"], { app: file }))).toEqual({ refusal: `${file} is not a folder on disk`, held: NOTHING_HELD });
  });

  it("refuses the start and holds nothing when the git arguments app and docs name two checkouts of github.com/acme/app", async () => {
    const origin = "git@github.com:acme/app.git";
    const [app, docs] = [rig.checkoutNamed("app", origin), rig.checkoutNamed("docs", origin)];

    expect(await rig.refusedWith(startFlow(["app", "docs"], { app, docs }))).toEqual({
      refusal: "the git arguments app and docs name two checkouts of https://github.com/acme/app; pick one folder for both or checkouts of different repositories",
      held: NOTHING_HELD,
    });
  });

  it("starts the run for github.com/acme/app and maps its https url to the folder when the checkout of app has origin git@github.com:acme/app.git", async () => {
    const app = rig.checkoutNamed("app", "git@github.com:acme/app.git");

    expect(await startedHolding(["app"], { app })).toEqual({
      repo: "github.com/acme/app",
      startItems: { app: { kind: "git", ref: "github.com/acme/app", by: "start" } },
      checkouts: { "https://github.com/acme/app": app },
    });
  });

  it("starts the run for local/checkout/app when the checkout of app has no origin", async () => {
    const app = rig.checkoutNamed("app");

    expect(await startedHolding(["app"], { app })).toEqual({
      repo: "local/checkout/app",
      startItems: { app: { kind: "git", ref: "local/checkout/app", by: "start" } },
      checkouts: { "https://local/checkout/app": app },
    });
  });

  it("starts the run for local/checkout/app when the checkout of app is entered as ~/app and home is its parent folder", async () => {
    const app = rig.checkoutNamed("app");
    vi.stubEnv("HOME", dirname(app));

    expect(await startedHolding(["app"], { app: "~/app" })).toEqual({
      repo: "local/checkout/app",
      startItems: { app: { kind: "git", ref: "local/checkout/app", by: "start" } },
      checkouts: { "https://local/checkout/app": app },
    });
  });

  it("starts the run for the first declared argument and maps both urls when app and docs are checkouts of different repositories", async () => {
    const [app, docs] = [rig.checkoutNamed("app", "git@github.com:acme/app.git"), rig.checkoutNamed("docs", "git@github.com:acme/docs.git")];

    expect(await startedHolding(["app", "docs"], { app, docs })).toEqual({
      repo: "github.com/acme/app",
      startItems: { app: { kind: "git", ref: "github.com/acme/app", by: "start" }, docs: { kind: "git", ref: "github.com/acme/docs", by: "start" } },
      checkouts: { "https://github.com/acme/app": app, "https://github.com/acme/docs": docs },
    });
  });

  const symlinkBeside = (folder: string) => {
    const link = join(dirname(folder), "docs-link");
    symlinkSync(folder, link);

    return link;
  };

  it.each([
    { writing: "the same folder as app", docsOf: (app: string) => app },
    { writing: "the folder of app with a trailing slash", docsOf: (app: string) => `${app}/` },
    { writing: "a symlink to the folder of app", docsOf: symlinkBeside },
  ])("starts the run and maps the real path once when docs is $writing", async ({ docsOf }) => {
    const app = rig.checkoutNamed("app", "git@github.com:acme/app.git");

    expect(await startedHolding(["app", "docs"], { app, docs: docsOf(app) })).toEqual({
      repo: "github.com/acme/app",
      startItems: {
        app: { kind: "git", ref: "github.com/acme/app", by: "start" },
        docs: { kind: "git", ref: "github.com/acme/app", by: "start" },
      },
      checkouts: { "https://github.com/acme/app": realpathSync(app) },
    });
  });

  it("briefs the agent visit with the git need whose repoUrl is the https url that checkouts maps when app is a checkout of github.com/acme/app", async () => {
    const app = rig.checkoutNamed("app", "git@github.com:acme/app.git");

    expect(await briefNeedsOfStarted(["app"], { app })).toEqual({
      needs: [{ name: "app", kind: "git", repoUrl: "https://github.com/acme/app" }],
      checkouts: { "https://github.com/acme/app": app },
    });
  });
});
