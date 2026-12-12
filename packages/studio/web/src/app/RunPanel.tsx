import { useId, useState } from "react";
import type { Effort, NodeNeed, NodeView } from "@protocol";
import type { RunFrame } from "@/socket/server-frames";
import type {
  RunFrameListener,
  RunPreviewResult,
  RunReadResult,
  RunStartResult,
} from "@/socket/studio-connection";
import fieldStyles from "./labelled-field.module.css";
import LabelledTextField from "./LabelledTextField";
import PermissionChoice, { type Permission } from "./PermissionChoice";
import RunAnswer from "./RunAnswer";
import RunResult from "./RunResult";
import { finalAnswer } from "./answer-parts";
import RunTranscript from "./RunTranscript";
import { useFixture } from "./use-fixture";
import { useRun, type RunEnded } from "./use-run";

const EFFORTS: readonly Effort[] = ["low", "medium", "high"];

/** What a run is given: a value for each need, the folder, the permission and any model or effort override. */
export interface RunFields {
  fixture: Record<string, string>;
  folder: string;
  permission: Permission;
  model?: string;
  effort?: Effort;
}

/** Previews a run of the node's station for the given fields. */
export type PreviewRun = (fields: RunFields) => Promise<RunPreviewResult>;

/** Starts, cancels and follows the runs of the node's station. */
export interface RunControls {
  start: (fields: RunFields) => Promise<RunStartResult>;
  cancel: (run: string) => Promise<unknown>;
  follow: (listener: RunFrameListener) => () => void;
  read: (run: string, after: number) => Promise<RunReadResult>;
  /** The run the address keeps, and the means to keep another there. */
  current?: string;
  keep?: (run: string) => void;
  /** Told the edge a run took, when it ended with one. */
  onEnded?: (edge: { from: string; to: string; on: string }) => void;
}

/** Reads and writes the need values kept for the node's station. */
export interface FixtureStore {
  read: () => Promise<{ needs: Record<string, string> }>;
  write: (needs: Record<string, string>) => Promise<unknown>;
}

export type { RunFrame };

/** The inspector's Run panel: a value for each need, the folder, and the preview of what a run would do. */
export default function RunPanel({ node, onPreview, runs, fixtures }: { node: NodeView; onPreview?: PreviewRun; runs?: RunControls; fixtures?: FixtureStore }) {
  const fixture = useFixture(fixtures);
  const form = useRunFields(fixture.values);
  const [preview, setPreview] = useState<RunPreviewResult>();
  const run = useRun(runs);

  return (
    <>
      {node.needs.map((need) => (
        <LabelledTextField key={need.name} label={needLabel(need)} value={fixture.values[need.name] || ""} onChange={(value) => fixture.change(need.name, value)} />
      ))}
      <LabelledTextField label="Folder" value={form.folder} onChange={form.setFolder} />
      <PermissionChoice value={form.permission} onChange={form.setPermission} />
      <LabelledTextField label="Model" value={form.model} placeholder={agentModelOf(node)} onChange={form.setModel} />
      <EffortChoice value={form.effort} onChange={form.setEffort} />
      <RunActions {...runActions({ fixture, fields: form.fields, onPreview, setPreview, runs, run })} />
      {fixture.failure && <p role="alert">{fixture.failure}</p>}
      {run.refusal && <p role="alert">{run.refusal}</p>}
      {run.lines.length > 0 && <RunTranscript lines={run.lines} />}
      {run.ended && <RunEnding ended={run.ended} answer={finalAnswer(run.lines)} raises={node.events.raises} />}
      {preview && <PreviewView preview={preview} />}
    </>
  );
}

function useRunFields(fixture: Record<string, string>) {
  const [folder, setFolder] = useState("");
  const [permission, setPermission] = useState<Permission>("acceptEdits");
  const [model, setModel] = useState("");
  const [effort, setEffort] = useState<Effort>();
  const fields: RunFields = { fixture, folder, permission, ...(model && { model }), ...(effort && { effort }) };

  return { fields, folder, setFolder, permission, setPermission, model, setModel, effort, setEffort };
}

function agentModelOf({ agent }: NodeView): string | undefined {
  const model = agent?.settings.model;

  return typeof model === "string" ? model : undefined;
}

function EffortChoice({ value, onChange }: { value: Effort | undefined; onChange: (value: Effort | undefined) => void }) {
  const selectId = useId();

  return (
    <div className={fieldStyles.field}>
      <label htmlFor={selectId}>Effort</label>
      <select id={selectId} value={value ?? "Default"} onChange={(event) => onChange(EFFORTS.find((level) => level === event.target.value))}>
        {["Default", ...EFFORTS].map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </div>
  );
}

interface RunActionsInput {
  fixture: { save(): void };
  fields: RunFields;
  onPreview?: PreviewRun;
  setPreview: (preview: RunPreviewResult) => void;
  runs?: RunControls;
  run: { isRunning: boolean; start(fields: RunFields): void; cancel(): void };
}

/** What each button does: both save the typed needs first; Cancel only while a run is going. */
function runActions({ fixture, fields, onPreview, setPreview, runs, run }: RunActionsInput) {
  const saved = (then: () => void) => () => {
    fixture.save();
    then();
  };

  return {
    onPreview: onPreview && saved(() => void onPreview(fields).then(setPreview)),
    onRun: runs && saved(() => run.start(fields)),
    onCancel: run.isRunning ? run.cancel : undefined,
  };
}

/** Preview and Run side by side, and Cancel while a run is going. */
function RunActions({ onPreview, onRun, onCancel }: { onPreview?: () => void; onRun?: () => void; onCancel?: () => void }) {
  return (
    <div data-actions="">
      <button type="button" disabled={!onPreview} onClick={onPreview}>
        Preview
      </button>
      <button type="button" disabled={!onRun} onClick={onRun}>
        Run
      </button>
      {onCancel && (
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      )}
    </div>
  );
}

/** What the agent answered, then how the run ended. */
function RunEnding({ ended, answer, raises }: { ended: RunEnded; answer?: string; raises: NodeView["events"]["raises"] }) {
  return (
    <>
      {answer && <RunAnswer text={answer} />}
      <RunResult ended={ended} raises={raises} />
    </>
  );
}

function PreviewView({ preview }: { preview: RunPreviewResult }) {
  return (
    <>
      <section aria-label="Rendered prompt" style={{ whiteSpace: "pre-wrap" }}>
        {preview.prompt}
      </section>
      <section aria-label="Command">
        <code>{commandLine(preview.command)}</code>
        <p>The rendered prompt goes to the command on stdin.</p>
      </section>
      {preview.blockers.length > 0 && (
        <section aria-label="Blockers">
          <ul>
            {preview.blockers.map((blocker) => (
              <li key={blocker}>{blocker}</li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function commandLine(command: string[]): string {
  return command.map(quoted).join(" ");
}

function quoted(argument: string): string {
  return argument.includes(" ") ? `"${argument}"` : argument;
}

const NEED_LABELS: Record<NodeNeed["kind"], (need: NodeNeed) => string> = {
  value: (need) => need.name,
  file: (need) => `${need.name} (file to copy to ${need.path ?? need.name})`,
  git: (need) => `${need.name} (checkout to link at ${need.path ?? need.name})`,
};

function needLabel(need: NodeNeed): string {
  return NEED_LABELS[need.kind](need);
}
