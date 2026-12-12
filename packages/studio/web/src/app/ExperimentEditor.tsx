import { useId, type ReactNode } from "react";
import type { CollectionView, LineView } from "@protocol";
import type { StudioConnection } from "@/socket/studio-connection";
import fieldStyles from "./labelled-field.module.css";
import ModelPicker from "./ModelPicker";
import SaveButton from "./SaveButton";
import { agentModelOf, useExperimentEdit } from "./use-experiment-edit";

interface Props {
  studio: StudioConnection;
  collection: CollectionView;
  experimentId: string;
}

type Edit = ReturnType<typeof useExperimentEdit>;

/** The Line, Station and models an opened experiment runs, as edited on its own state. */
export default function ExperimentEditor({ studio, collection, experimentId }: Props) {
  return <ExperimentEditorView collection={collection} edit={useExperimentEdit(studio, collection, experimentId)} />;
}

/** The Line and Station an opened experiment runs, as dropdowns over the open collection, and its models. */
export function ExperimentEditorView({ collection, edit }: { collection: CollectionView; edit: Edit }) {
  const { experiment, line, station, arms, rows, added, problems, dirty } = edit;
  const stations = stationNodes(collection.lines.find((candidate) => candidate.id === line));
  const isLineMissing = line !== "" && !collection.lines.some((candidate) => candidate.id === line);

  function chooseLine(lineValue: string) {
    const lineStations = stationNodes(collection.lines.find((candidate) => candidate.id === lineValue));

    edit.setLine(lineValue);
    edit.setStation(lineStations.find((node) => node.kind === "agent")?.id ?? "");
  }

  if (!experiment) return null;

  return (
    <div>
      <SelectField label="Line" value={line} onChange={chooseLine}>
        {isLineMissing && <option value={line} disabled />}
        {collection.lines.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.id}</option>)}
      </SelectField>
      <SelectField label="Station" value={station} onChange={edit.setStation}>
        {stations.map((node) => <option key={node.id} value={node.id} disabled={node.kind === "human"}>{node.id}</option>)}
      </SelectField>
      <ModelPicker
        rows={rows} added={added} arms={arms} agentModel={agentModelOf(collection, line, station)} onArms={edit.setArms} onAdd={(model) => edit.setAdded([...added, model])} onRefresh={edit.refresh}
        summary={cellsOf(experiment, arms.length)}
      />
      <ProblemList problems={problems} />
      <SaveButton label="Save" disabled={!dirty} primary onSave={edit.save} />
    </div>
  );
}

function cellsOf(experiment: Record<string, unknown>, arms: number): string {
  const tasks = Array.isArray(experiment.tasks) ? experiment.tasks.length : 0;
  const replicates = Number(experiment.replicates) || 0;

  return `${tasks} ${tasks === 1 ? "task" : "tasks"} × ${arms} ${arms === 1 ? "model" : "models"} × ${replicates} ${replicates === 1 ? "replicate" : "replicates"} = ${tasks * arms * replicates} cells`;
}

function ProblemList({ problems }: { problems: string[] }) {
  if (problems.length === 0) return null;

  return (
    <ul aria-label="Problems">
      {problems.map((problem) => <li key={problem} className={fieldStyles.error}>{problem}</li>)}
    </ul>
  );
}

function SelectField({ label, value, onChange, children }: { label: string; value: string; onChange: (value: string) => void; children: ReactNode }) {
  const selectId = useId();

  return (
    <div className={fieldStyles.field}>
      <label htmlFor={selectId}>{label}</label>
      <select id={selectId} value={value} onChange={(event) => onChange(event.target.value)}>{children}</select>
    </div>
  );
}

function stationNodes(line: LineView | undefined) {
  return (line?.nodes ?? []).filter((node) => node.kind);
}
