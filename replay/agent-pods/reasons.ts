// Why a replay leaves out what several of them do.
export const NO_ARRIVED_START = "a start that arrived for a subject is held here only so that none is made; replay/starting/subjects compares it";

export const WALK_COUNTS = {
  unattendedVisits: "the floor counts unattended visits from the visits each time it walks and stores no such count",
  edgeTaken: "the floor counts the times an edge was taken from the visits each time it walks and stores no such count",
};

export const NO_AGENT_KEPT = "an Agent resource lives in a cluster and the floor keeps no record of one; replay/dispatch/aborts compares it against the cluster it plays";

export const UNDONE_LAUNCH = "a cluster agent aborts what it launched when the brief asked again is refused and the floor is not told; packages/agent-runner/src/claim-loop-recheck.test.ts checks it";

const OTHER_NAME = "on a cancelled run this call is a successful late report, which is compared here as report-arrives-on-settled-run and is no step under this rule's name";

export const LATE_CANNOT_OPEN = { "next-node-cannot-open": OTHER_NAME };
