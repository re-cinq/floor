// A run as a start creates it in memory, the row the INSERT of start-line.ts writes.

import { randomUUID } from "node:crypto";
import { toJsonForm } from "./json-form.js";
import { canonicalItems, canonicalRepoOrNull } from "./repo-name.js";
import type { StartRunInput } from "./run-shapes.js";
import type { PreparedStart } from "./start-line.js";
import type { Item, Run } from "./types.js";

export function newRun(input: StartRunInput, { input: prepared, lineHash, subjectKey }: PreparedStart, createdAt: Date): Run {
  return {
    id: randomUUID(),
    lineId: input.lineId,
    lineHash,
    repo: canonicalRepoOrNull(input.repo),
    subjectKey,
    startItems: toJsonForm(canonicalItems(prepared.startItems)) as Record<string, Item>,
    outcome: null,
    reason: null,
    createdAt,
    finishedAt: null,
  };
}
