import { existsSync, readFileSync } from "node:fs";
import type { Request } from "../protocol.js";
import { cellFileOf } from "./experiment-cell-file.js";
import type { Handler } from "./requests.js";

export type ExperimentDiffRequest = Extract<Request, { type: "experiment.diff" }>;

/** The patch the agent left in one cell of the current station version; empty when the cell has not finished. */
export const experimentDiffHandler: Handler<ExperimentDiffRequest> = {
  type: "experiment.diff",
  handle: async (context, request) => {
    const file = await cellFileOf(context, request, "diff.patch");

    return { patch: existsSync(file) ? readFileSync(file, "utf8") : "" };
  },
};
