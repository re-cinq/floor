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
  const start = (sweepUploadFor: [BytesName, ModelVisit][], sweepUploadLeft: [BytesName, ModelVisit][], blobStored: BytesName[]) => {
    const pageUploaded = sweepUploadFor.map(([name]) => name);
    const serviceUploaded = blobStored.filter((name) => !pageUploaded.includes(name));

    return open({ pageUploaded, serviceUploaded, uploadLeft: sweepUploadLeft.map(([name]) => name), reaps: true });
  };

  const passTime = (time: number) => replay().passTime(time);
  const pass = () => replay().pass();
  const steps = pageSteps(replay);

  return { start, ...steps, "time-passes": passTime, "sweep-loop-reaps": pass, "sweep-loop-reaps-on-first-pass": pass };
}

function pageSteps(replay: () => ReapReplay) {
  const report = () => replay().report("success");
  const failedReport = () => replay().report("failed");
  const cancel = () => replay().cancel();
  const upload = (bytes: BytesName) => replay().upload(bytes);

  return { "routing-person-reports": report, "report-arrives-on-settled-run": report, "report-fails-on-settled-run": failedReport, "person-cancels-run": cancel, "sweep-visit-uploads-blob": upload };
}

function uploadSteps(open: Open, replay: () => ReapReplay) {
  const start = (sweepUploadLeft: [BytesName, ModelVisit][]) => open({ pageUploaded: [], serviceUploaded: [], uploadLeft: sweepUploadLeft.map(([name]) => name), reaps: false });

  return { start, ...pageSteps(replay) };
}
