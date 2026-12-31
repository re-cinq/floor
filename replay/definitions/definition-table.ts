// From each put rule of versions.maude to the put of the catalog that does it. Every replay starts on a catalog of its own and keeps the puts that still wait.
import { createMemoryStores } from "../../packages/store/src/memory-stores.js";
import type { DefinitionCatalog } from "../../packages/store/src/definitions.js";
import { FIRST, WRITER, KIND, NEW_CONTENT, UNDER_DESCRIPTION_KEY, factsOf } from "./definition-facts.js";

type Asked = [string, string];

export function definitionTable() {
  let catalog: DefinitionCatalog;
  let asked: Asked[];

  const start = async (definitionPutAsked: Asked[]) => {
    asked = definitionPutAsked;
    catalog = createMemoryStores().definitions();
    await catalog.put(KIND, WRITER, FIRST);
  };

  const put = async (ask: string, body: unknown) => {
    await catalog.put(KIND, WRITER, body);
    asked = asked.filter(([, waiting]) => waiting !== ask);
  };

  const newContent = () => put("newContent", NEW_CONTENT);
  const sameContent = async () => put("sameContent", (await catalog.latest(KIND, WRITER))!.body);
  const underDescriptionKey = () => put("underDescriptionKey", UNDER_DESCRIPTION_KEY);

  const earlierContent = async () => {
    const earlier = (await catalog.versions(KIND, WRITER)).at(1);

    if (earlier) await put("earlierContent", earlier.body);
  };

  return {
    read: async () => ({ ...(await factsOf(catalog)), definitionPutAsked: asked }),
    table: {
      start,
      "definitions-new-content-is-put": newContent,
      "definitions-same-content-is-put": sameContent,
      "definitions-earlier-content-is-put": earlierContent,
      "definitions-content-under-description-key-is-put": underDescriptionKey,
    },
  };
}
