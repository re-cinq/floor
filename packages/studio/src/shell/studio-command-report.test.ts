import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DIGEST_SERVICE_COLLECTION, NOTES_SERVICE_COLLECTION } from "../backend/test-run.fixtures.js";
import { buildOutcomeOf, postBuilderBlob, postBuilderProduced, postBuilderReport, postUnnamedWorkerReport, recordedAnswerOf, resultOf, running, waitingServiceVisit } from "./studio-command.fixtures.js";

const SETTLE_MS = 3000;

afterEach(async () => {
  await Promise.all(running.splice(0).map((studio) => studio.close()));
});

describe("studioCommand over the test floor's POST /events", () => {
  it("answers 201 and settles the run on the builder's success report", async () => {
    const { client, claimStationBuilder, floorUrl, floorToken } = await waitingServiceVisit();
    const [{ payload }] = (await (await claimStationBuilder({})).json()) as { payload: { visitId: string } }[];

    const settledRun = async () => {
      let { state } = await client.nextOfType("test.changed");

      while (state.status !== "settled") ({ state } = await client.nextOfType("test.changed"));
      const [buildVisit] = state.visits;

      return { status: state.status, visit: { outcome: buildVisit.report?.outcome } };
    };

    const settled = settledRun().catch(() => undefined);
    const reported = await postBuilderReport(floorUrl, floorToken, payload.visitId, "success");
    const run = await Promise.race([settled, new Promise<undefined>((giveUp) => setTimeout(giveUp, SETTLE_MS))]);

    expect({ status: reported.status, run }).toEqual({ status: 201, run: { status: "settled", visit: { outcome: "success" } } });
  });

  it("answers 400 and names the digest when the builder reports success without it", async () => {
    const { claimStationBuilder, floorUrl, floorToken } = await waitingServiceVisit(DIGEST_SERVICE_COLLECTION);
    const [{ payload }] = (await (await claimStationBuilder({})).json()) as { payload: { visitId: string } }[];

    const reported = await postBuilderReport(floorUrl, floorToken, payload.visitId, "success");
    const { detail } = (await reported.json()) as { detail?: string };

    expect({ status: reported.status, detail }).toEqual({ status: 400, detail: "digest is required when build reports success" });
  });

  it.each([
    { late: "a person's success answer, then the worker's failed", personFirst: true, outcome: "failed" },
    { late: "the worker's success replayed", personFirst: false, outcome: "success" },
  ])("answers 201 and keeps build success for $late", async ({ personFirst, outcome }) => {
    const { client, claimStationBuilder, floorUrl, floorToken, run, buildVisit } = await waitingServiceVisit();
    const [{ payload }] = (await (await claimStationBuilder({})).json()) as { payload: { visitId: string } }[];

    if (personFirst) client.send({ id: "person", type: "test.report", run, visit: buildVisit, outcome: "success", produced: {} });
    if (personFirst) await resultOf(client, "person");
    if (!personFirst) await postBuilderReport(floorUrl, floorToken, payload.visitId, "success");

    const late = await postBuilderReport(floorUrl, floorToken, payload.visitId, outcome);

    expect({ status: late.status, outcome: await buildOutcomeOf(client, run) }).toEqual({ status: 201, outcome: "success" });
  });

  it("answers 201 and changes nothing when the worker reports success into a cancelled run", async () => {
    const { client, claimStationBuilder, floorUrl, floorToken, run } = await waitingServiceVisit();
    const [{ payload }] = (await (await claimStationBuilder({})).json()) as { payload: { visitId: string } }[];

    client.send({ id: "cancel", type: "test.cancel", run });
    await resultOf(client, "cancel");

    const late = await postBuilderReport(floorUrl, floorToken, payload.visitId, "success");
    client.send({ id: "read-run", type: "test.read", run });
    const { status: runStatus } = (await resultOf(client, "read-run")) as { status: string };

    expect({ status: late.status, outcome: await buildOutcomeOf(client, run), runStatus }).toEqual({ status: 201, outcome: undefined, runStatus: "settled" });
  });

  it("copies the stored notes blob to the visit's outputs when the worker reports success", async () => {
    const { client, claimStationBuilder, floorUrl, floorToken, run } = await waitingServiceVisit(NOTES_SERVICE_COLLECTION);
    const [{ payload }] = (await (await claimStationBuilder({})).json()) as { payload: { visitId: string } }[];
    const { hash } = (await (await postBuilderBlob(floorUrl, floorToken, "hello notes")).json()) as { hash: string };

    const reported = await postBuilderProduced(floorUrl, floorToken, payload.visitId, { notes: hash });
    client.send({ id: "read-notes", type: "test.read", run });
    const { folder, visits } = (await resultOf(client, "read-notes")) as { folder: string; visits: { id: string; report: { produced: Record<string, string> } | null }[] };
    const [{ id, report }] = visits;
    const produced = report?.produced.notes ?? "";

    expect({ status: reported.status, produced, bytes: existsSync(produced) ? readFileSync(produced, "utf8") : "no such file" }).toEqual({
      status: 201,
      produced: join(folder, "visits", id, "outputs", "notes"),
      bytes: "hello notes",
    });
  });

  it.each([
    { value: `sha256-${"0".repeat(64)}`, kind: "a well-formed hash never stored" },
    { value: "../../../../etc/hostname", kind: "a path outside the blob store" },
  ])("answers 400 and copies nothing for $kind", async ({ value }) => {
    const { client, claimStationBuilder, floorUrl, floorToken, run, buildVisit } = await waitingServiceVisit(NOTES_SERVICE_COLLECTION);
    const [{ payload }] = (await (await claimStationBuilder({})).json()) as { payload: { visitId: string } }[];

    const reported = await postBuilderProduced(floorUrl, floorToken, payload.visitId, { notes: value });
    const { detail } = (await reported.json()) as { detail?: string };
    client.send({ id: "read-folder", type: "test.read", run });
    const { folder } = (await resultOf(client, "read-folder")) as { folder: string };

    expect({
      status: reported.status,
      detail,
      outcome: await buildOutcomeOf(client, run),
      copied: existsSync(join(folder, "visits", buildVisit, "outputs", "notes")),
    }).toEqual({ status: 400, detail: `notes: no blob "${value}"`, outcome: undefined, copied: false });
  });

  it.each([
    { answered: "the worker", byWorker: true, report: postBuilderReport, expected: { mode: "worker", worker: "station:builder" } },
    { answered: "a person", byWorker: false, report: postBuilderReport, expected: { mode: "simulated", worker: undefined } },
    { answered: "a worker naming no one", byWorker: true, report: postUnnamedWorkerReport, expected: { mode: "worker", worker: undefined } },
  ])("records mode $expected.mode and worker $expected.worker in visit.json, and that worker in the timeline, when $answered reports success", async ({ byWorker, report, expected }) => {
    const { client, claimStationBuilder, floorUrl, floorToken, run, buildVisit } = await waitingServiceVisit();
    const [{ payload }] = (await (await claimStationBuilder({})).json()) as { payload: { visitId: string } }[];

    if (byWorker) await report(floorUrl, floorToken, payload.visitId, "success");
    if (!byWorker) client.send({ id: "person", type: "test.report", run, visit: buildVisit, outcome: "success", produced: {} });
    if (!byWorker) await resultOf(client, "person");

    expect(await recordedAnswerOf(client, run, buildVisit)).toEqual({ record: expected, reportedWorker: expected.worker });
  });

  it("records mode simulated and no worker when a person answers success with digest abc after the worker's report was refused", async () => {
    const { client, claimStationBuilder, floorUrl, floorToken, run, buildVisit } = await waitingServiceVisit(DIGEST_SERVICE_COLLECTION);
    const [{ payload }] = (await (await claimStationBuilder({})).json()) as { payload: { visitId: string } }[];

    await postBuilderReport(floorUrl, floorToken, payload.visitId, "success");
    client.send({ id: "person", type: "test.report", run, visit: buildVisit, outcome: "success", produced: { digest: "abc" } });
    await resultOf(client, "person");
    client.send({ id: "read-run", type: "test.read", run });
    const { visits } = (await resultOf(client, "read-run")) as { visits: { id: string }[] };
    client.send({ id: "publish", type: "test.report", run, visit: visits[1].id, outcome: "approved", produced: {} });
    await resultOf(client, "publish");

    expect(await recordedAnswerOf(client, run, buildVisit)).toEqual({ record: { mode: "simulated", worker: undefined }, reportedWorker: undefined });
  });
});
