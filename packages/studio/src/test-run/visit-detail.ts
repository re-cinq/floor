// What the visit inspector shows of one visit: the needs it was given.
import type { BagEntry } from "./test-run-state.js";
import type { GivenNeed } from "../protocol.js";

export const GIVEN_TEXT_LIMIT = 65_536;

export interface FileHead {
  text: string;
  size: number;
  binary: boolean;
}

export function givenOf(needs: Readonly<Record<string, string>>, bag: readonly BagEntry[], fileHeads: Readonly<Partial<Record<string, FileHead>>>): GivenNeed[] {
  return Object.entries(needs).map(([name, ref]) => {
    const { kind } = bag.find((entry) => entry.name === name) ?? { kind: "value" as const };
    const head = fileHeads[name];

    if (kind === "file" && head === undefined) return { name, kind, ref, missing: true };

    return { name, kind, ref, ...(head ? shownOf(head) : { size: Buffer.byteLength(ref) }) };
  });
}

function shownOf({ text, size, binary }: FileHead): Pick<GivenNeed, "text" | "size" | "cut" | "binary"> {
  if (binary) return { size, binary: true };

  return { text, size, ...(size > GIVEN_TEXT_LIMIT && { cut: true as const }) };
}
