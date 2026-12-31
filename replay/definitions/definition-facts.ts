// What the catalog holds of the agent definition, said as the facts of the model, and the contents the replay puts.
import { isDeepStrictEqual } from "node:util";
import type { DefinitionCatalog } from "../../packages/store/src/definitions.js";
import type { AgentDefinitionBody } from "../../packages/store/src/types.js";

export const KIND = "agent_definition";
export const WRITER = "writer";

const bodyWith = (prompt: string, description: string): AgentDefinitionBody => ({
  settings: { prompt, image: "agent:1", timeoutMinutes: 10, config: { env: { description } } },
});

export const FIRST = bodyWith("write", "short");
export const NEW_CONTENT = bodyWith("write well", "short");
export const UNDER_DESCRIPTION_KEY = bodyWith("write", "long");

/** The model numbers the contents: the first is version 1, and either of the others is version 2 in its start. */
const NUMBERED: [AgentDefinitionBody, number][] = [[FIRST, 1], [NEW_CONTENT, 2], [UNDER_DESCRIPTION_KEY, 2]];

const numberOf = (body: unknown) => NUMBERED.find(([known]) => isDeepStrictEqual(known, body))![1];

export async function factsOf(catalog: DefinitionCatalog) {
  const [versions, newest] = await Promise.all([catalog.versions(KIND, WRITER), catalog.latest(KIND, WRITER)]);
  const held = versions.map(({ body }) => numberOf(body));
  const latest = numberOf(newest!.body);
  const overwritten = [...Array(latest).keys()].map((index) => index + 1).filter((number) => !held.includes(number));

  return {
    definitionLatest: [[WRITER, overwritten.length > 0 ? { latest, overwritten } : latest]],
    definitionKeeps: held.filter((number) => number > latest).map((number) => [WRITER, number]),
  };
}
