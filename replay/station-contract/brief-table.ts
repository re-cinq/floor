// From each rule that fires in brief.maude to the step of the replay that does it.
import { BriefReplay, type BriefHarness, type ModelVisit } from "./brief-replay.js";

export function briefTable(harness: BriefHarness) {
  let replay: BriefReplay;

  const start = async () => {
    replay = await BriefReplay.open(harness);
  };

  const reportNewerDraft = () => replay.reportNewerDraft();
  const askBrief = (call: ModelVisit) => replay.askBrief(call);

  return {
    read: () => replay.facts(),
    table: {
      start,
      "contract-branch-reports-newer-file": reportNewerDraft,
      "contract-brief-is-asked-late": askBrief,
    },
  };
}
