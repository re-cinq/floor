// The bodies a pod posts, one for each event the model's supervisor has yet to post.
import { createHash } from "node:crypto";

const RESULT_CHARS_OVER_THE_CAP = 70_000;

export const UPLOADED_BYTES = Buffer.from("the draft the pod wrote");

const shaOf = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

const fileEvent = (sha256: string) => ({ kind: "file", event: "produced.draft", uploaded: true, sha256 });

const resultLine = (result: string) => ({ type: "result", result, total_cost_usd: 1.5, num_turns: 3 });

export const EVENT_BODIES = {
  streamLine: { type: "assistant", message: { content: [{ type: "text", text: "Reading the draft." }] } },
  resultLine: resultLine("The draft holds."),
  fileUploaded: fileEvent(shaOf(UPLOADED_BYTES)),
  fileMissing: fileEvent(shaOf(Buffer.from("bytes that never reached the store"))),
  plainLine: { message: "the pod is up" },
  oversizedResult: resultLine("a".repeat(RESULT_CHARS_OVER_THE_CAP)),
};

export type EventName = keyof typeof EVENT_BODIES;
