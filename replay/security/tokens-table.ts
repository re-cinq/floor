// From each token rule to the call that does that step. Asking for the brief again is the same call as asking for it first, and time passing is the replay's clock moving on.
import type { FloorBackend } from "../floor.js";
import type { ModelVisit } from "./tokens-facts.js";
import { TokensReplay } from "./tokens-replay.js";

export function tokensTable(backend: FloorBackend) {
  let replay: TokensReplay;

  const start = async (visit: [ModelVisit, string][], deadlineBeyondToken: ModelVisit[], settledReportLeft: string[]) => {
    const [replayed] = visit[0]!;

    replay = deadlineBeyondToken.length > 0 ? await TokensReplay.outlived(backend, replayed) : await TokensReplay.open(backend, replayed, settledReportLeft);
  };

  return {
    read: () => replay.read(),
    table: { start, ...tokenSteps(() => replay), ...walkSteps(() => replay) },
  };
}

function tokenSteps(replay: () => TokensReplay) {
  const askBrief = (visit: ModelVisit) => replay().askBrief(visit);
  const firstRunFails = (visit: ModelVisit) => replay().firstRunFails(visit);
  const signedExpiryPasses = (visit: ModelVisit) => replay().signedExpiryPasses(visit);

  return {
    "security-brief-mints-visit-token": askBrief,
    "security-brief-is-asked-again": askBrief,
    "security-fallback-moves-deadline": firstRunFails,
    "security-token-expires": signedExpiryPasses,
  };
}

function walkSteps(replay: () => TokensReplay) {
  const succeeds = () => replay().succeed();
  const reports = (nodeId: string, outcome: string, produced?: Record<string, string>) => () => replay().report(nodeId, outcome, produced);
  const fails = () => replay().fail();
  const cancelsRun = () => replay().cancel();

  return {
    "first-reports-success": succeeds,
    "report-arrives-on-settled-run": succeeds,
    "next-node-cannot-open": reports("first", "success", { draft: "text" }),
    "first-fails-and-is-tried-again": fails,
    "first-fails-past-iteration-max": fails,
    "second-reports-success": succeeds,
    "second-reports-failed": fails,
    "report-fails-on-settled-run": fails,
    "person-cancels-run": cancelsRun,
  };
}
