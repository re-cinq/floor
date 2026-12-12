import { existsSync, readFileSync } from "node:fs";
import type { Request, RunLine } from "../protocol.js";
import { cellFileOf } from "./experiment-cell-file.js";
import type { Handler } from "./requests.js";

export type ExperimentTranscriptRequest = Extract<Request, { type: "experiment.transcript" }>;

/** The lines the agent printed in one cell of the current station version; none when the cell has not finished. */
export const experimentTranscriptHandler: Handler<ExperimentTranscriptRequest> = {
  type: "experiment.transcript",
  handle: async (context, request) => {
    const file = await cellFileOf(context, request, "transcript.jsonl");
    const lines: RunLine[] = existsSync(file)
      ? readFileSync(file, "utf8").split("\n").filter(Boolean).map((text) => ({ stream: "stdout", text }))
      : [];

    return { lines };
  },
};
