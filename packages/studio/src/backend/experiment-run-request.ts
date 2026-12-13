import { Refusal } from "@re-cinq/floor-assembly-lines";
import type { Request } from "../protocol.js";
import type { Handler } from "./requests.js";

export type ExperimentStartRequest = Extract<Request, { type: "experiment.start" }>;
export type ExperimentCancelRequest = Extract<Request, { type: "experiment.cancel" }>;
export type ExperimentProgressRequest = Extract<Request, { type: "experiment.progress" }>;

const NOT_BUILT = "running experiments is not built yet";

// Placeholders until the runner lands: the request types are in the protocol, so each has a handler that refuses.
export const experimentStartHandler: Handler<ExperimentStartRequest> = { type: "experiment.start", handle: () => Promise.reject(new Refusal(NOT_BUILT)) };
export const experimentCancelHandler: Handler<ExperimentCancelRequest> = { type: "experiment.cancel", handle: () => Promise.reject(new Refusal(NOT_BUILT)) };
export const experimentProgressHandler: Handler<ExperimentProgressRequest> = { type: "experiment.progress", handle: () => Promise.reject(new Refusal(NOT_BUILT)) };
