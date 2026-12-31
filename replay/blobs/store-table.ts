// From each rule of store.maude to the step of the replay that does it. Every replay starts on a floor of its own. A read rule records only its own answer, so a rule tried where the model forbids it changes nothing unless the floor answers that way.
import type { BytesName, ModelCaller, ModelVisit } from "./facts.js";
import type { FloorBackend } from "./floor.js";
import { StoreReplay } from "./store-replay.js";

export function storeTable(backend: FloorBackend) {
  let replay: StoreReplay;

  const start = async (blobUploadLeft: [ModelCaller, BytesName][], blobGivenTo: [ModelVisit, BytesName][], blobReadLeft: [ModelCaller, BytesName][], blobNameLeft: [ModelVisit, BytesName][]) => {
    replay = await StoreReplay.open(backend, { uploads: blobUploadLeft, reads: blobReadLeft, names: blobNameLeft }, blobGivenTo);
  };

  return {
    read: () => replay.facts(),
    table: { start, ...stepsOn(() => replay) },
  };
}

function stepsOn(replay: () => StoreReplay) {
  const upload = (caller: ModelCaller, bytes: BytesName) => replay().upload(caller, bytes);
  const nameInEvent = (call: ModelVisit, hash: BytesName) => replay().name(call, hash);
  const read = (caller: ModelCaller, hash: BytesName) => replay().read(caller, hash);
  const readRefused = (call: ModelVisit, hash: BytesName) => replay().readRefused(call, hash);
  const readMissed = (caller: ModelCaller, hash: BytesName) => replay().readMissed(caller, hash);

  return {
    "blobs-caller-uploads": upload,
    "blobs-upload-above-bound-is-refused": upload,
    "blobs-visit-names-blob-in-file-event": nameInEvent,
    "blobs-caller-reads": read,
    "blobs-visit-read-is-refused": readRefused,
    "blobs-read-finds-no-blob": readMissed,
  };
}
