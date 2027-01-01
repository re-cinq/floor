// What two replicas and the floor under them hold, said as the facts of the model.
import { modelOutcome, walkEventFacts } from "../agent-pods/walk-facts.js";
import type { LoopWorld } from "./loop-world.js";

const MODEL_VISIT = { stationRun: ["one", "reviewer", 1] };
const BLOB_TYPES: Record<string, string> = { "application/gzip": "text", "text/plain": "text", "application/pdf": "pdf" };

export async function loopFacts(world: LoopWorld) {
  const { runs, blobs, records, events } = world.floor;
  const [run, visit, session, held] = await Promise.all([runs.get(world.runId), runs.visit(world.visitId), records.latest(world.visitId, "session"), Promise.all(world.blobs.map(async (blob) => ({ ...blob, stored: await blobs.get(blob.hash) })))]);
  const { runEvent } = await walkEventFacts(events, [visit!], "one", () => MODEL_VISIT);
  const stored = held.filter((blob) => blob.stored);
  const replicas = [...world.replicas];

  return {
    now: [world.now],
    runEvent,
    run: [["one", run!.lineId, run!.outcome === null ? "open" : { settled: modelOutcome(run!.outcome) }]],
    visit: [[MODEL_VISIT, visit!.report ? "succeeded" : "open"]],
    sweepReplica: replicas.map(([name, { loop }]) => [name, loop.holdsLease()]),
    sweepReapPass: replicas.flatMap(([name]) => {
      const reapedAt = world.reapedAt(name);

      return reapedAt ? [[name, world.stepOf(reapedAt.getTime())]] : [];
    }),
    sweepStopLeft: world.stopLeft ? [true] : [],
    sweepReapFailLeft: world.failLeft ? [true] : [],
    sweepArchiveOf: held.filter((blob) => (session?.body as { ref?: string } | undefined)?.ref === blob.hash && blob.stored).map((blob) => [MODEL_VISIT, blob.name]),
    blobStored: stored.map(({ name }) => name),
    blobHolds: stored.map(({ name, stored: blob }) => [name, Buffer.from(blob!.bytes).toString() === "stray" ? "stray" : "report"]),
    blobTyped: stored.map(({ name, stored: blob }) => [name, BLOB_TYPES[blob!.contentType!] ?? blob!.contentType]),
    sweepStoredAt: stored.map(({ name, stored: blob }) => [name, world.stepOf(blob!.createdAt.getTime())]),
    sweepBlobReaped: world.reaped.map(({ name, storedAt, reapedStep }) => [name, storedAt, reapedStep]),
  };
}
