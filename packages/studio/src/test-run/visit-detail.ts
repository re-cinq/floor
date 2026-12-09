// What the visit inspector shows of one visit: the needs it was given.
import type { BagEntry } from "./test-run-state.js";
import type { GivenNeed, VisitDetail } from "../protocol.js";
import type { RunLine } from "../protocol.js";
import type { ReportAction } from "./stand-in-actions.js";

export const GIVEN_TEXT_LIMIT = 65_536;
export const TRANSCRIPT_LIMIT = 1_048_576;

export interface FileHead {
  text: string;
  size: number;
  binary: boolean;
  cut?: boolean;
}

export interface UnreadableHead {
  unreadable: string;
}

/** The head of a file's bytes; `size` is the whole file's when `bytes` holds only its head. */
export function fileHeadOf(bytes: Uint8Array, size = bytes.length): FileHead {
  const head = bytes.subarray(0, GIVEN_TEXT_LIMIT);

  return { text: Buffer.from(head).toString("utf8"), size, binary: head.includes(0) };
}

export function givenOf(needs: Readonly<Record<string, string>>, bag: readonly Pick<BagEntry, "name" | "kind">[], fileHeads: Readonly<Partial<Record<string, FileHead | UnreadableHead>>>): GivenNeed[] {
  return Object.entries(needs).map(([name, ref]) => {
    const { kind } = bag.find((entry) => entry.name === name) ?? { kind: "value" as const };
    const head = fileHeads[name];

    if (kind === "file" && head === undefined) return { name, kind, ref, missing: true };

    return { name, kind, ref, ...shownOf(head, ref) };
  });
}

function shownOf(head: FileHead | UnreadableHead | undefined, ref: string): Pick<GivenNeed, "text" | "size" | "cut" | "binary" | "unreadable"> {
  if (head === undefined) return { size: Buffer.byteLength(ref) };
  if ("unreadable" in head) return head;

  const { text, size, binary } = head;

  if (binary) return { size, binary: true };

  return { text, size, ...(isCut(size) && { cut: true as const }) };
}

function isCut(size: number): boolean {
  return size > GIVEN_TEXT_LIMIT;
}

export function transcriptOf(fileText: string): { lines: RunLine[]; cut: boolean } {
  const lines = fileText.split("\n").filter(Boolean).map((text): RunLine => ({ stream: "stdout", text }));
  let runningBytes = 0;
  const kept: RunLine[] = [];

  for (const line of lines) {
    runningBytes += Buffer.byteLength(line.text);
    if (runningBytes > TRANSCRIPT_LIMIT) break;
    kept.push(line);
  }

  return { lines: kept, cut: kept.length < lines.length };
}

export function visitDetailOf({ visit, given, answerActions, next, prompt, transcript }: { visit: string; given: GivenNeed[]; answerActions: ReportAction[]; next?: string; prompt?: FileHead; transcript?: { lines: RunLine[]; cut: boolean } }): VisitDetail {
  return { visit, given, answerActions, ...(next === undefined ? {} : { next }), ...promptOf(prompt), ...(transcript && { transcript: transcript.lines }), ...(transcript?.cut && { transcriptCut: true as const }) };
}

function promptOf(head?: FileHead): Pick<VisitDetail, "prompt" | "promptCut"> {
  if (head === undefined) return {};

  return { prompt: head.text, ...((head.cut || isCut(head.size)) && { promptCut: true as const }) };
}
