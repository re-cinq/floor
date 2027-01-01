// From each put rule of own-puts.maude and older-puts.maude to the put of the route that does it. Every replay starts on a floor of its own.
import type { FloorBackend } from "../floor.js";
import type { BodyName } from "../definitions/archived-starts-facts.js";
import { PutsReplay, type Given, type Scope } from "./puts-replay.js";

export function ownPutsTable(backend: FloorBackend) {
  const { open, read, current } = replayOn(backend);
  const start = (lineDraft: Given["lineDraft"]) => open({ lineVersionStored: [], lineDraft, linePutAgainLeft: [] });
  const created = (body: BodyName) => current().putFloorWide(body);
  const own = (body: BodyName) => current().putOwn(body);
  const putAgain = (scope: Scope, body: BodyName) => current().putAgain(scope, body);

  return {
    read,
    table: {
      start,
      "lines-line-is-created": created,
      "lines-own-version-is-put": own,
      "lines-own-version-is-refused": own,
      "lines-same-content-is-put-again": putAgain,
    },
  };
}

export function olderPutsTable(backend: FloorBackend) {
  const { open, read, current } = replayOn(backend);
  const start = (lineVersionStored: Given["lineVersionStored"], lineDraft: Given["lineDraft"], linePutAgainLeft: Given["linePutAgainLeft"]) => open({ lineVersionStored, lineDraft, linePutAgainLeft });
  const older = (scope: Scope, body: BodyName) => current().putOlder(scope, body);
  const putAgain = (scope: Scope, body: BodyName) => current().putAgain(scope, body);

  return { read, table: { start, "lines-older-content-is-put-again": older, "lines-same-content-is-put-again": putAgain } };
}

function replayOn(backend: FloorBackend) {
  let replay: PutsReplay;

  const open = async (given: Given) => {
    replay = await PutsReplay.open(backend, given);
  };

  return { open, read: () => replay.read(), current: () => replay };
}
