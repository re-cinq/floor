// The lines of walks.maude and the stations they name, as the catalog holds them: a node is named after its station.
import type { LineBody, LineEdge, NeedSpec, StationBody } from "../../packages/store/src/types.js";

const OUTCOMES = ["success", "failed"];
const DRAFT: NeedSpec = { name: "draft", kind: "value" };

const agent = (needs: NeedSpec[] = [], produces: StationBody["produces"] = []): StationBody => ({ kind: "agent", agentDefinition: "drafter", outcomes: OUTCOMES, needs, produces });

const service = (needs: NeedSpec[] = []): StationBody => ({ kind: "service", outcomes: OUTCOMES, needs, produces: [] });

export const STATIONS: Record<string, StationBody> = {
  checkMaker: agent([], [{ name: "draft", kind: "value" }]),
  checkUser: service([DRAFT]),
  checkBuilder: agent([{ ...DRAFT, fresh: true }]),
  checkJoin: service(),
  checkAtExit: service(),
  checkWantsError: agent([{ name: "previous_error", kind: "value" }]),
  checkWantsFailures: agent([{ name: "previous_failures", kind: "value" }]),
  checkBody: agent([{ name: "item", kind: "value" }]),
  reviewer: { kind: "human", outcomes: OUTCOMES, needs: [], produces: [] },
};

const ENDS = ["done", "abandoned"];

const edge = (from: string, on: string, to: string): LineEdge => ({ from, on, to });

/** The edges of a node that goes on by its success and to the fail node by its failure. */
const onward = (from: string, to: string): LineEdge[] => [edge(from, "success", to), edge(from, "failed", "abandoned")];

function lineOf(stations: string[], edges: LineEdge[], exitStation?: string): LineBody {
  const fails = edges.some(({ to }) => to === "abandoned");
  const ends = ENDS.slice(0, fails ? 2 : 1).map((id) => (id === "done" && exitStation ? { id, station: exitStation } : { id }));

  return { entry: stations[0]!, exit: "done", ...(fails && { fail: "abandoned" }), args: {}, nodes: [...stations.map((id) => ({ id, station: id })), ...ends], edges };
}

export const LINES: Record<string, LineBody> = {
  exitStation: lineOf(["checkMaker"], onward("checkMaker", "done"), "checkAtExit"),
  twinEdges: lineOf(["checkMaker", "checkJoin"], [edge("checkMaker", "success", "checkJoin"), edge("checkMaker", "failed", "checkJoin"), ...onward("checkJoin", "done")]),
  failedMaker: lineOf(["checkMaker", "checkUser"], [edge("checkMaker", "success", "checkUser"), edge("checkMaker", "failed", "checkUser"), ...onward("checkUser", "done")]),
  staleNeed: lineOf(["checkMaker", "reviewer", "checkBuilder"], [...onward("checkMaker", "reviewer"), ...onward("reviewer", "checkBuilder"), ...onward("checkBuilder", "done")]),
  wantsError: lineOf(["checkWantsError"], [edge("checkWantsError", "always", "done")]),
  wantsFailures: lineOf(["checkWantsFailures"], [edge("checkWantsFailures", "always", "done")]),
  wantsItem: lineOf(["checkBody"], [edge("checkBody", "always", "done")]),
};
