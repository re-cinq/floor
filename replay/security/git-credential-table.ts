// From each rule that fires in git-credentials.maude to the step of the replay that does it. Every replay starts on an empty floor that asks a stand-in provider over real HTTP.
import { startFakeGitProvider, type FakeGitProvider } from "../../apps/api/src/fake-git-provider.js";
import type { FloorBackend } from "../blobs/floor.js";
import { GitCredentialReplay, type Call } from "./git-credential-replay.js";

const NOW = new Date("2026-01-01T00:00:00Z");
const NEVER = 0;

export function gitCredentialTable(backend: FloorBackend) {
  let replay: GitCredentialReplay;
  let provider: FakeGitProvider | undefined;

  const start = async (visitToken: [Call, string][]) => {
    provider ??= await startFakeGitProvider();
    const floor = await backend.empty(() => NOW, NEVER);

    Object.assign(floor.deps.config, { gitCredentialUrl: provider.url, gitCredentialToken: "replay-provider-token" });
    replay = await GitCredentialReplay.open(floor, visitToken);
  };

  return {
    read: () => replay.read(),
    close: async () => {
      await provider?.close();
      await backend.close();
    },
    table: { start, ...stepsOn(() => replay) },
  };
}

function stepsOn(replay: () => GitCredentialReplay) {
  const trade = (visit: Call) => replay().trade(visit);
  const cancel = () => replay().cancel();
  const firstDrafts = () => replay().report("first", "success", { draft: "text" });
  const secondSucceeds = () => replay().report("second", "success");
  const secondFails = () => replay().report("second", "failed");

  return {
    "security-pod-trades-token-for-credential": trade,
    "person-cancels-run": cancel,
    "first-reports-success": firstDrafts,
    "second-reports-success": secondSucceeds,
    "second-reports-failed": secondFails,
  };
}
