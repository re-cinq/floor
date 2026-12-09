import { useEffect, useState } from "react";
import { useAskOnReopen } from "./use-ask-on-reopen";
import type { BlobSource, FloorAnswer, StoredBlob, FloorConnection, VisitDetail, TestChangedListener, TestTurnListener, TestReadResult, TestEventFields, TestReportFields, TestReplayFields, TestReplayResult, EarlierAnswers, MockHarness, MockedAnswer } from "@/socket/studio-connection";
import type { ListFolder } from "./PathPicker";
import type { Permission } from "./PermissionChoice";
import type { ReplayChange, ReportVisit, SendEvent } from "./stand-in-report";

/** What the run screen needs of a live connection. */
export interface TestRunControls {
  read: (run: string) => Promise<TestReadResult>;
  readVisit: (run: string, visit: string) => Promise<VisitDetail>;
  report: (fields: TestReportFields) => Promise<unknown>;
  sendEvent: (fields: TestEventFields) => Promise<unknown>;
  openFolder: (path: string) => Promise<unknown>;
  openFile: (path: string) => unknown;
  listFolder: ListFolder;
  cancel: (run: string) => Promise<unknown>;
  replay: (fields: TestReplayFields) => Promise<TestReplayResult>;
  earlierAnswers: (line: string, node: string) => Promise<EarlierAnswers>;
  mockHarness: () => Promise<MockHarness>;
  mockAnswer: (run: string, visit: string, outcome: string) => Promise<MockedAnswer>;
  follow: (listener: TestChangedListener) => () => void;
  turns: (listener: TestTurnListener) => () => void;
  floorConnection: () => Promise<FloorConnection>;
  postToFloor: (text: string) => Promise<FloorAnswer>;
  storeBlob: (source: BlobSource) => Promise<StoredBlob>;
  reopened: (listener: () => void) => () => void;
}

export function useTestRun(controls: TestRunControls | undefined, run: string) {
  const [state, setState] = useState<TestReadResult>();
  const [refusal, setRefusal] = useState<string>();
  useEffect(() => controls?.follow((frame) => frame.run === run && setState(frame.state)), [controls, run]);

  // A refused read (an unknown run, or the connection closing) shows its reason on the screen; the state stays as it was.
  const read = () => void controls?.read(run).then(setState, (error: Error) => setRefusal(error.message));

  useAskOnReopen(controls?.reopened, read, [controls, run]);

  const showRefusal = (attempt: Promise<unknown> | undefined) => attempt?.then(() => setRefusal(undefined), (error: Error) => setRefusal(error.message));
  const report: ReportVisit = (visit, answer) => showRefusal(controls?.report({ run, visit, ...answer }));

  const sendEvent: SendEvent = (event, payload) => showRefusal(controls?.sendEvent({ run, event, payload }));
  const cancel = () => showRefusal(controls?.cancel(run));
  const replay = (visit: string, onReplayed: (replayed: string) => void, permission: Permission, change?: ReplayChange) => showRefusal(controls?.replay({ run, visit, permission, ...change }).then((started) => onReplayed(started.run)));
  const openRunFolder = () => state && showRefusal(controls?.openFolder(state.folder));
  const openVisitFolder = (folder: string) => showRefusal(controls?.openFolder(folder));

  return { state, refusal, report, sendEvent, cancel, replay, openRunFolder, openVisitFolder };
}
