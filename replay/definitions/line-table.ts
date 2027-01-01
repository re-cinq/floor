// From each put rule of the floor-wide line in line-versions.maude to the put of the catalog that does it. Every replay starts on a catalog of its own.
import { createMemoryStores } from "../../packages/store/src/memory-stores.js";
import type { DefinitionCatalog } from "../../packages/store/src/definitions.js";
import { BODIES, LINE_ID, KIND, factsOf, type BodyName } from "./line-facts.js";

export function lineTable() {
  let catalog: DefinitionCatalog;
  let drafts: unknown[];

  const put = async (body: BodyName) => void (await catalog.put(KIND, LINE_ID, BODIES[body]));

  const start = async (lineLatest: unknown[], lineDraft: unknown[]) => {
    drafts = lineDraft;
    catalog = createMemoryStores().definitions();

    if (lineLatest.length > 0) await put("first");
  };

  return {
    read: async () => ({ ...(await factsOf(catalog)), lineDraft: drafts }),
    table: { start, "lines-line-is-created": put, "lines-version-is-put": put, "lines-same-content-is-put-again": put },
  };
}
