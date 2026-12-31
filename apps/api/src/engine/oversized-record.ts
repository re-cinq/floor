// A body over the record cap is kept whole in a blob, and its record holds a stub that names the blob as `storedRef`.
import { fitsRecord, type RecordKind } from "@floor/store";
import { spokenIn } from "./sink-event.js";

const MAX_STUB_TEXT_CHARS = 8192;
const MAX_STUB_FIELD_CHARS = 1024;
const LAST_BMP_CODE_POINT = 0xffff;
// What is read from a turn or a log without its blob; costs read the billing mode from `apiKeySource`.
const LINE_FIELDS = ["type", "subtype", "apiKeySource"];
// What a result's stub gives up when it would still be over the cap.
const DETAIL_FIELDS = ["usage", "models", "unpriced"];

type Stub = (body: unknown, storedRef: string) => object;

/** The kinds the sink notes an event as. */
export type NotedKind = Extract<RecordKind, "llm_call" | "turn" | "log">;

// What the record of each keeps when its body is over the cap.
export const STUBS: Record<NotedKind, Stub> = { llm_call: resultStub, turn: turnStub, log: lineStub };

// A body naming a blob of its own is stubbed too: an agent's line must not name the blob its report is read from.
export function staysInRecord(body: unknown): boolean {
  return fitsRecord(body) && !namesBlob(body);
}

export function namesBlob(body: unknown): boolean {
  return Object.hasOwn(body ?? {}, "storedRef");
}

function resultStub(body: unknown, storedRef: string): object {
  const result = body as { text: string; usage?: object };
  const counted = result.usage && { usage: numbersOf(result.usage) };
  const stub = { ...result, ...counted, text: headOf(result.text), storedRef };

  return fitsRecord(stub) ? stub : Object.fromEntries(Object.entries(stub).filter(([name]) => !DETAIL_FIELDS.includes(name)));
}

function numbersOf(usage: object): object {
  return Object.fromEntries(Object.entries(usage).filter(([, value]) => typeof value === "number"));
}

// `spoken` marks the turns whose words the report may be read from: only their blobs are read back.
function turnStub(body: unknown, storedRef: string): object {
  const stub = lineStub(body, storedRef);

  return spokenIn([body]) ? { ...stub, spoken: true } : stub;
}

// A log body is any JSON value; one that is no object has none of these fields.
function lineStub(body: unknown, storedRef: string): object {
  const kept = Object.entries(body as object).filter(([name, value]) => LINE_FIELDS.includes(name) && fitsStubField(value));

  return { ...Object.fromEntries(kept), storedRef };
}

function fitsStubField(value: unknown): boolean {
  return typeof value === "string" && value.length <= MAX_STUB_FIELD_CHARS;
}

// A code point beyond the BMP read at the last kept position is a surrogate pair the cut would split.
function headOf(text: string): string {
  const splitsPair = (text.codePointAt(MAX_STUB_TEXT_CHARS - 1) ?? 0) > LAST_BMP_CODE_POINT;

  return text.slice(0, splitsPair ? MAX_STUB_TEXT_CHARS - 1 : MAX_STUB_TEXT_CHARS);
}
