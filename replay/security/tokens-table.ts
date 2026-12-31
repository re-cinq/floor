// From each token rule to the call that does that step. Asking for the brief again is the same call as asking for it first, and time passing is the replay's clock moving on.
import type { FloorBackend } from "../floor.js";
import type { ModelVisit } from "./tokens-facts.js";
import { TokensReplay } from "./tokens-replay.js";

export function tokensTable(backend: FloorBackend) {
  let replay: TokensReplay;

  const start = async (visit: [ModelVisit, string][], deadlineBeyondToken: ModelVisit[]) => {
    replay = await TokensReplay.open(backend, visit[0]![0]);
    if (deadlineBeyondToken.length > 0) await replay.outlive();
  };

  const askBrief = () => replay.askBrief();
  const firstRunFails = () => replay.firstRunFails();
  const signedExpiryPasses = () => replay.signedExpiryPasses();

  return {
    read: () => replay.read(),
    table: {
      start,
      "security-brief-mints-visit-token": askBrief,
      "security-brief-is-asked-again": askBrief,
      "security-fallback-moves-deadline": firstRunFails,
      "security-token-expires": signedExpiryPasses,
    },
  };
}
