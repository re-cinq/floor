import { useEffect, useState } from "react";
import BagTable from "./BagTable";
import GithubStatusLine from "./GithubStatusLine";
import PermissionChoice, { type Permission } from "./PermissionChoice";
import TestFloorPanel from "./TestFloorPanel";
import WhoAnswersTable from "./WhoAnswersTable";
import WorkspaceField from "./WorkspaceField";
import { useTestPreview, useTestStart, type TestStartControls } from "./use-test-start";
import { useWorkerClaims } from "./use-worker-claims";
import { enteredAfterLast, workspaceAfterLast } from "./last-test-fill";
import styles from "./screens.module.css";
import type { LineView } from "@protocol";
import type { TestPreviewFields } from "@/socket/studio-connection";

interface Props {
  line: LineView;
  controls: TestStartControls | undefined;
  onStarted: (run: string) => void;
}

export default function TestStartScreen({ line, controls, onStarted }: Props) {
  const [workspace, setWorkspace] = useState("");
  const [permission, setPermission] = useState<Permission>("acceptEdits");
  const [gitAndGh, setGitAndGh] = useState(false);
  const [entered, setEntered] = useState<TestPreviewFields["entered"]>({});
  useLastTest(controls, setWorkspace, setEntered);
  const { preview, missing, refusal: previewRefusal } = useTestPreview(controls, entered);
  const { workers, now } = useWorkerClaims(controls);
  const { start, refusal } = useTestStart(controls, { workspace, entered, permission, gitAndGh }, previewRefusal, onStarted);

  return (
    <div className={`${styles.screen} ${styles.testStart}`}>
      <h1>Test {line.id} locally</h1>
      {preview && (
        <>
          <BagTable line={line} asked={preview.asked} entered={entered} missing={missing} onEnter={setEntered} listFolder={controls?.listFolder} />
          <WhoAnswersTable now={now} workers={workers} rows={preview.whoAnswers} />
        </>
      )}
      <TestFloorPanel line={line} controls={controls} />
      <WorkspaceField controls={controls} workspace={workspace} onChange={setWorkspace} error={workspace ? undefined : "Choose a workspace folder"} />
      <PermissionChoice value={permission} onChange={setPermission} />
      <label><input type="checkbox" checked={gitAndGh} onChange={(event) => setGitAndGh(event.target.checked)} /> Agents may use git and gh</label>
      <GithubStatusLine controls={controls} />
      {refusal && <p role="alert">{refusal}</p>}
      <button type="button" onClick={start} disabled={missing.length > 0 || !workspace}>Start</button>
    </div>
  );
}

function useLastTest(controls: TestStartControls | undefined, setWorkspace: (update: (current: string) => string) => void, setEntered: (update: (current: TestPreviewFields["entered"]) => TestPreviewFields["entered"]) => void) {
  useEffect(() => {
    controls?.last().then(
      (last) => {
        if (!last) return;
        setWorkspace((current) => workspaceAfterLast(current, last));
        setEntered((current) => enteredAfterLast(current, last));
      },
      () => undefined,
    );
  }, [controls, setWorkspace, setEntered]);
}
