import { useId, type ReactNode } from "react";
import type { ClusterListing, CollectionView, LineView } from "@protocol";
import styles from "./experiment.module.css";
import fieldStyles from "./labelled-field.module.css";
import JsonEditor from "./JsonEditor";
import ModelPicker from "./ModelPicker";
import SaveButton from "./SaveButton";
import { agentModelOf, useExperimentEdit, type RunsOn } from "./use-experiment-edit";

type Edit = ReturnType<typeof useExperimentEdit>;

/** The Line and Station an opened experiment runs, as dropdowns over the open collection, and its models. */
export default function ExperimentEditor({ collection, edit }: { collection: CollectionView; edit: Edit }) {
  const { experiment, line, station, arms, rows, clis, refusal, added, problems, dirty } = edit;

  if (!experiment) return null;

  return (
    <div className={styles.editor}>
      <LineAndStation collection={collection} edit={edit} />
      <RunsOnSelect runsOn={edit.runsOn} clusters={edit.clusters} onChange={edit.setRunsOn} />
      <ModelPicker
        rows={rows} clis={clis} refusal={refusal} added={added} arms={arms} agentModel={agentModelOf(collection, line, station)} onArms={edit.setArms} onAdd={(model) => edit.setAdded([...added, model])} onRefresh={edit.refresh}
        summary={cellsOf(experiment, arms.length)}
      />
      <JsonEditor label="Experiment JSON" value={edit.json} onChange={edit.setJson} />
      <ProblemList problems={problems} />
      <SaveButton label="Save" disabled={!dirty} primary onSave={edit.save} />
    </div>
  );
}

function LineAndStation({ collection, edit }: { collection: CollectionView; edit: Edit }) {
  const { line, station } = edit;
  const lineIds = collection.lines.map((candidate) => candidate.id);
  const stations = stationNodes(collection.lines.find((candidate) => candidate.id === line));

  function chooseLine(lineValue: string) {
    const lineStations = stationNodes(collection.lines.find((candidate) => candidate.id === lineValue));

    edit.setLine(lineValue);
    edit.setStation(lineStations.find((node) => node.kind === "agent")?.id ?? "");
  }

  return (
    <div className={styles.fields}>
      <SelectField label="Line" value={line} onChange={chooseLine}>
        <MissingOption value={line} known={lineIds} />
        {lineIds.map((id) => <option key={id} value={id}>{id}</option>)}
      </SelectField>
      <SelectField label="Station" value={station} onChange={edit.setStation}>
        <MissingOption value={station} known={stations.map((node) => node.id)} />
        {stations.map((node) => <option key={node.id} value={node.id} disabled={node.kind === "human"}>{node.id}</option>)}
      </SelectField>
    </div>
  );
}

const LOCAL = "local";

const valueOf = (runsOn: RunsOn): string => (runsOn === LOCAL ? LOCAL : JSON.stringify(runsOn));

function RunsOnSelect({ runsOn, clusters, onChange }: { runsOn: RunsOn; clusters: ClusterListing | undefined; onChange: (runsOn: RunsOn) => void }) {
  const choices = (clusters?.floors ?? []).flatMap((floor) => floor.clusters.map((cluster) => ({ floor: floor.name, ...cluster })));
  const chosen = valueOf(runsOn);
  const known = choices.some((choice) => valueOf({ floor: choice.floor, cluster: choice.id }) === chosen);

  return (
    <>
      <SelectField label="Runs on" value={chosen} onChange={(value) => onChange(value === LOCAL ? LOCAL : (JSON.parse(value) as RunsOn))}>
        <option value={LOCAL}>This machine</option>
        {choices.map((choice) => <ClusterOption key={choice.floor + choice.id} floor={choice.floor} cluster={choice} />)}
        <UnlistedOption runsOn={runsOn} known={known} />
      </SelectField>
      <FloorProblems clusters={clusters} />
    </>
  );
}

function ClusterOption({ floor, cluster }: { floor: string; cluster: ClusterListing["floors"][number]["clusters"][number] }) {
  const seen = cluster.live ? "" : ` · last seen ${new Date(cluster.last_seen_at).toLocaleString()}`;

  return <option value={valueOf({ floor, cluster: cluster.id })} disabled={!cluster.live}>{floor} / {cluster.id}{seen}</option>;
}

function UnlistedOption({ runsOn, known }: { runsOn: RunsOn; known: boolean }) {
  if (runsOn === LOCAL || known) return null;

  return <option value={valueOf(runsOn)}>{runsOn.floor} / {runsOn.cluster} · not found</option>;
}

function FloorProblems({ clusters }: { clusters: ClusterListing | undefined }) {
  const problems = [...(clusters?.problem ? [clusters.problem] : []), ...(clusters?.floors ?? []).flatMap((floor) => (floor.problem ? [floor.problem] : []))];

  return <>{problems.map((problem) => <p key={problem} className={fieldStyles.error}>{problem}</p>)}</>;
}

function MissingOption({ value, known }: { value: string; known: string[] }) {
  if (value === "" || known.includes(value)) return null;

  return <option value={value} disabled>{value} (missing)</option>;
}

function cellsOf(experiment: Record<string, unknown>, arms: number): string {
  const tasks = Array.isArray(experiment.tasks) ? experiment.tasks.length : 0;
  const replicates = Number(experiment.replicates) || 0;
  const cells = tasks * arms * replicates;

  return `${counted(tasks, "task")} × ${counted(arms, "model")} × ${counted(replicates, "replicate")} = ${counted(cells, "cell")}`;
}

function counted(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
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
