// Reading what the studio sends: a frame the protocol's schema accepts, or the reason it does not.
import type { ZodError } from "zod";
import { serverFrameSchema, type ServerFrame } from "@protocol";

export type RunFrame = Extract<ServerFrame, { type: "run.output" | "run.ended" }>;

/** A frame the protocol refuses. A pushed collection it refuses is an unreadable collection; any other ends the connection. */
type UnreadableFrame = { type: "unreadable"; problem: string } | { type: "unreadable collection"; problem: string };

export const unreadableFrame = (problem: string, json?: unknown): UnreadableFrame => ({
  type: hasType(json, "collection") ? "unreadable collection" : "unreadable",
  problem,
});

export function readFrame(text: string): ServerFrame | UnreadableFrame {
  const json = parseJson(text);
  const parsed = serverFrameSchema.safeParse(json);

  return parsed.success ? parsed.data : unreadableFrame(firstIssue(parsed.error), json);
}

function hasType(json: unknown, type: string): boolean {
  return typeof json === "object" && json !== null && "type" in json && json.type === type;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** A failed parse always names at least one issue. */
function firstIssue({ issues }: ZodError): string {
  const [issue] = issues;

  return issue.message;
}

export function isRunFrame(frame: ServerFrame): frame is RunFrame {
  return frame.type.startsWith("run.");
}
