// From each rule of reap.maude and upload.maude to the step of the replay that does it. Both reaping rules are the loop's one pass.
import type { BytesName, ModelVisit } from "./facts.js";
import type { FloorBackend } from "./floor.js";
import { ReapReplay, type Given } from "./reap-replay.js";

export function reapTables(backend: FloorBackend) {
  let replay: ReapReplay | undefined;

  const open = async (given: Given) => {
    await replay?.stop();
    replay = await ReapReplay.open(backend, given);
  };

  return {
    read: () => replay!.read(),
    close: async () => {
      await replay?.stop();
      await backend.close();
    },
    waiting: waitingSteps(open, () => replay!),
    upload: uploadSteps(open, () => replay!),
  };
}

type Open = (given: Given) => Promise<void>;

function waitingSteps(open: Open, replay: () => ReapReplay) {
  const start = (sweepUploadFor: [BytesName, ModelVisit][]) => open({ pageUploaded: sweepUploadFor.map(([name]) => name), serviceUploaded: ["stray"], uploadLeft: [], reaps: true });
  const passTime = (time: number) => replay().passTime(time);
  const pass = () => replay().pass();
  const person = personSteps(replay);

  return { start, ...person, "report-arrives-on-settled-run": person["routing-person-reports"], "time-passes": passTime, "sweep-loop-reaps": pass, "sweep-loop-reaps-on-first-pass": pass };
}

function personSteps(replay: () => ReapReplay) {
  const report = () => replay().report();
  const cancel = () => replay().cancel();

  return { "routing-person-reports": report, "person-cancels-run": cancel };
}

/** testModel tries no forbidden step on these: the route takes an upload from any visit whose token still lives, while the page of the model uploads only while its visit is open. */
function uploadSteps(open: Open, replay: () => ReapReplay) {
  const start = (sweepUploadLeft: [BytesName, ModelVisit][]) => open({ pageUploaded: [], serviceUploaded: [], uploadLeft: sweepUploadLeft.map(([name]) => name), reaps: false });
  const upload = (bytes: BytesName) => replay().upload(bytes);

  return { start, "sweep-visit-uploads-blob": upload, ...personSteps(replay) };
}
