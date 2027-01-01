// From each rule that fires in git-credentials.maude to the step of the replay that does it. Every replay starts on an empty floor that asks a stand-in provider over real HTTP.
import { startFakeGitProvider, type FakeGitProvider } from "../../apps/api/src/fake-git-provider.js";
import type { FloorBackend } from "../blobs/floor.js";
import { GitCredentialReplay, type Call } from "./git-credential-replay.js";

const NOW = new Date("2026-01-01T00:00:00Z");
const NEVER = 0;

export function gitCredentialTable(backend: FloorBackend) {
  let replay: GitCredentialReplay;
  let provider: FakeGitProvider | undefined;

  const start = async (visitToken: [Call, string][], settledReportLeft: string[]) => {
    provider ??= await startFakeGitProvider();
    const floor = await backend.empty(() => NOW, NEVER);

    Object.assign(floor.deps.config, { gitCredentialUrl: provider.url, gitCredentialToken: "replay-provider-token" });
    replay = await GitCredentialReplay.open(floor, visitToken, settledReportLeft);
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

  return {
    "security-pod-trades-token-for-credential": trade,
    "person-cancels-run": cancel,
    ...reportSteps(replay),
  };
}

function reportSteps(replay: () => GitCredentialReplay) {
  const succeeds = () => replay().succeed();
  const firstDraftsOnly = () => replay().report("first", "success", { draft: "text" });
  const fails = () => replay().fail();

  return {
    "first-reports-success": succeeds,
    "report-arrives-on-settled-run": succeeds,
    "next-node-cannot-open": firstDraftsOnly,
    "first-fails-and-is-tried-again": fails,
    "first-fails-past-iteration-max": fails,
    "second-reports-success": succeeds,
    "second-reports-failed": fails,
    "report-fails-on-settled-run": fails,
  };
}
