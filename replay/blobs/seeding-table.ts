// From each rule of seeding.maude to the step of the replay that does it. A start that is refused and one that begins are one call of the code. Every replay starts on a floor of its own.
import type { BytesName, ModelCaller } from "./facts.js";
import type { FloorBackend } from "./floor.js";
import { SeedingReplay, type Given, type Named, type Upload } from "./seeding-replay.js";

export function seedingTable(backend: FloorBackend) {
  let replay: SeedingReplay;

  // testModel hands each fact of a start to the parameter named after it
  // eslint-disable-next-line max-params
  const start = async (lineFile: [string, string, BytesName][], bagStartLeft: [string, string][], bagStartGives: Given[], bagCallerSha: Named[], bagEventFills: Named[], blobUploadLeft: Upload[]) => {
    replay = await SeedingReplay.open(backend, { files: lineFile, starts: bagStartLeft, gives: bagStartGives, shas: bagCallerSha, fills: bagEventFills, uploads: blobUploadLeft });
  };

  const startRun = (run: string) => replay.start(run);
  const upload = (caller: ModelCaller, bytes: BytesName) => replay.upload(caller, bytes);

  return {
    read: () => replay.facts(),
    table: { start, "blobs-start-seeds-bag": startRun, "blobs-start-is-refused-for-missing-blob": startRun, "blobs-caller-uploads": upload },
  };
}
