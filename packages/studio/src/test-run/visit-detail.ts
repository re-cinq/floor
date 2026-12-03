// What the visit inspector shows of one visit: the needs it was given.
import type { BagEntry } from "./test-run-state.js";
import type { GivenNeed, VisitDetail } from "../protocol.js";
import type { RunLine } from "../run/run-process.js";

export const GIVEN_TEXT_LIMIT = 65_536;
export const TRANSCRIPT_LIMIT = 1_048_576;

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

  return { text, size, ...(isCut(size) && { cut: true as const }) };
}

function isCut(size: number): boolean {
  return size > GIVEN_TEXT_LIMIT;
}

export function transcriptOf(fileText: string): { lines: RunLine[]; cut: boolean } {
  const lines = fileText.split("\n").filter(Boolean).map((text): RunLine => ({ stream: "stdout", text }));
  const runningBytes = lines.reduce<number[]>((totals, { text }) => [...totals, (totals.at(-1) ?? 0) + Buffer.byteLength(text)], []);
  const kept = lines.slice(0, runningBytes.filter((total) => total <= TRANSCRIPT_LIMIT).length);

  return { lines: kept, cut: kept.length < lines.length };
}

export function visitDetailOf({ visit, given, next, prompt, transcript }: { visit: string; given: GivenNeed[]; next?: string; prompt?: FileHead; transcript?: { lines: RunLine[]; cut: boolean } }): VisitDetail {
  return { visit, given, ...(next === undefined ? {} : { next }), ...promptOf(prompt), ...(transcript && { transcript: transcript.lines }), ...(transcript?.cut && { transcriptCut: true as const }) };
}

function promptOf(head?: FileHead): Pick<VisitDetail, "prompt" | "promptCut"> {
  if (head === undefined) return {};

  return { prompt: head.text, ...(isCut(head.size) && { promptCut: true as const }) };
}
