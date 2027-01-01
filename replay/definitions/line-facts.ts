// What the catalog holds of the floor-wide line, said as the facts of the model, and the contents the replay puts.
import { isDeepStrictEqual } from "node:util";
import type { DefinitionCatalog, DefinitionRow } from "../../packages/store/src/definitions.js";
import type { LineArgSpec, LineBody } from "../../packages/store/src/types.js";

export const KIND = "line";
export const LINE_ID = "stored";

const bodyWith = (exit: string, description: LineArgSpec): LineBody => ({
  entry: "write",
  exit,
  args: { description },
  nodes: [{ id: "write" }, { id: exit }],
  edges: [{ from: "write", on: "success", to: exit }],
});

export const BODIES = {
  first: bodyWith("done", { kind: "value" }),
  second: bodyWith("shipped", { kind: "value" }),
  otherDescriptionArg: bodyWith("done", { kind: "value", subject: true }),
};

export type BodyName = keyof typeof BODIES;

const nameOf = ({ body }: DefinitionRow<unknown>) => Object.entries(BODIES).find(([, known]) => isDeepStrictEqual(known, body))![0];

export async function factsOf(catalog: DefinitionCatalog) {
  const [versions, newest] = await Promise.all([catalog.versions(KIND, LINE_ID), catalog.latest(KIND, LINE_ID)]);
  const facts = (rows: DefinitionRow<unknown>[]) => rows.map((row) => ["floorWide", { hashOf: nameOf(row) }]);

  return { lineVersionStored: facts(versions), lineLatest: facts(newest ? [newest] : []) };
}
